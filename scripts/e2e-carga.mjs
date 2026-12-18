// Teste de carga (PLANO.md 6, passo 12): 75 votos chegando nos últimos segundos da rodada,
// enquanto 20 telas pedem para fechar a rodada ao mesmo tempo.
// Uso: node --env-file=.env scripts/e2e-carga.mjs
// Contra o servidor local (npx netlify dev --port 8899).
// - 15 pessoas votam pelo servidor de verdade, cada uma conectando por um endereço 127.0.0.x diferente
//   (todos são a própria máquina), então o servidor vê IPs distintos.
// - 60 votos vão direto na função do banco que o servidor usa (registrar_voto_site), com IPs diferentes.
//   Motivo: a ferramenta local do Netlify não aguenta dezenas de conexões ao mesmo tempo (no Netlify de verdade,
//   cada chamada roda em paralelo). A corrida que importa (voto x fechamento) acontece no banco.
import { randomBytes } from 'node:crypto';
import http from 'node:http';
import { createClient } from '@supabase/supabase-js';

const PELO_SERVIDOR = 15;
const DIRETO_NO_BANCO = 60;
const TELAS = 20;
const HOST = 'localhost';
const PORTA = 8899;
const banco = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });

let falhas = 0;
const ok = (cond, msg, extra) => {
  console.log(`${cond ? '  ✔' : '  ✘'} ${msg}${!cond && extra !== undefined ? `  →  ${typeof extra === 'string' ? extra : JSON.stringify(extra)}` : ''}`);
  if (!cond) falhas++;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, Math.max(0, ms)));

/** Uma conexão "de outra pessoa": endereço de origem próprio e cookies próprios. */
function pessoa(enderecoLocal) {
  const cookies = new Map();
  return (metodo, caminho, corpo) =>
    new Promise((resolve, reject) => {
      const dados = corpo ? JSON.stringify(corpo) : undefined;
      const req = http.request(
        {
          host: '127.0.0.1',
          port: PORTA,
          method: metodo,
          path: caminho,
          localAddress: enderecoLocal,
          agent: false,
          headers: {
            host: `${HOST}:${PORTA}`,
            'content-type': 'application/json',
            ...(dados && { 'content-length': Buffer.byteLength(dados) }),
            cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join('; '),
          },
        },
        (res) => {
          for (const sc of res.headers['set-cookie'] ?? []) {
            const [kv] = sc.split(';');
            const i = kv.indexOf('=');
            cookies.set(kv.slice(0, i), kv.slice(i + 1));
          }
          let txt = '';
          res.on('data', (c) => (txt += c));
          res.on('end', () => {
            let json = {};
            try {
              json = JSON.parse(txt);
            } catch {}
            resolve({ status: res.statusCode, dados: json });
          });
        },
      );
      req.on('error', reject);
      if (dados) req.write(dados);
      req.end();
    });
}

try {
  const adm = pessoa('127.0.0.1');
  const { dados: c } = await adm('POST', '/api/votacoes', { nome: 'E2E Carga', senha: '1234' });
  const { slug, admin_slug } = c;
  for (const t of ['Alien', 'Batman', 'Coringa']) await adm('POST', `/api/admin/${admin_slug}/filmes`, { titulo: t });
  await adm('POST', `/api/admin/${admin_slug}/acao`, { acao: 'abrir' });
  const { dados: e } = await adm('GET', `/api/admin/${admin_slug}/estado`);
  const rodadaId = e.rodada.id;
  const ids = e.filmes.map((f) => f.id);

  // Relógio: tudo é comparado na hora do servidor/banco, não na do PC.
  const desvio = Date.parse(e.agora) - Date.now();
  const agoraSrv = () => Date.now() + desvio;
  const filmeDe = (i) => (i % 10 < 5 ? ids[0] : i % 10 < 8 ? ids[1] : ids[2]); // 50% / 30% / 20%

  // Pessoas pelo servidor: cada uma abre a página (recebe o cookie). Uma de cada vez, para não engasgar a ferramenta local.
  const gente = Array.from({ length: PELO_SERVIDOR }, (_, i) => pessoa(`127.0.0.${i + 2}`));
  for (const p of gente) await p('GET', `/api/v/${slug}/meu-voto`);

  // Encurta a rodada: termina daqui a 7 segundos (direto no banco, só para o teste).
  const fim = agoraSrv() + 7000;
  const { error } = await banco.from('rodadas').update({ termina_em: new Date(fim).toISOString() }).eq('id', rodadaId);
  if (error) throw error;
  console.log(`\n${PELO_SERVIDOR + DIRETO_NO_BANCO} votos chegando ao redor do fim da rodada, ${TELAS} telas pedindo para fechar...`);

  const emHorario = (ms) => sleep(ms - agoraSrv());
  const votosServidor = gente.map((p, i) =>
    emHorario(fim - 5000 + Math.random() * 6000).then(async () => {
      const enviadoEm = agoraSrv();
      const r = await p('POST', `/api/v/${slug}/votar`, { filme_id: filmeDe(i) });
      return { via: 'servidor', aceito: r.status === 201, recusadoPorTempo: r.status === 409 && r.dados.codigo === 'fora_do_tempo', status: r.status, erro: r.dados.erro, enviadoEm };
    }),
  );
  const votosBanco = Array.from({ length: DIRETO_NO_BANCO }, (_, i) =>
    emHorario(fim - 3000 + Math.random() * 4500).then(async () => {
      const enviadoEm = agoraSrv();
      const { data, error } = await banco.rpc('registrar_voto_site', {
        p_rodada_id: rodadaId,
        p_filme_id: filmeDe(i + 3),
        p_ip_hash: randomBytes(32).toString('hex'),
        p_cookie_id: randomBytes(12).toString('hex'),
        p_limite_ip: 5,
      });
      return { via: 'banco', aceito: data === 'ok', recusadoPorTempo: data === 'fora_do_tempo', status: error ? 'erro' : data, erro: error?.message, enviadoEm };
    }),
  );
  // Telas (público/overlay/painel) pedindo para fechar assim que o cronômetro zera.
  const telas = Array.from({ length: TELAS }, (_, i) =>
    emHorario(fim + Math.random() * 1500).then(() => pessoa(`127.0.1.${i + 2}`)('POST', `/api/v/${slug}/fechar-rodada`)),
  );
  const [resultados, fechamentos] = await Promise.all([Promise.all([...votosServidor, ...votosBanco]), Promise.all(telas)]);
  await sleep(1500);

  // ---------- Conferência ----------
  console.log('\nResultado:');
  const aceitos = resultados.filter((r) => r.aceito);
  const recusados = resultados.filter((r) => r.recusadoPorTempo);
  const outros = resultados.filter((r) => !r.aceito && !r.recusadoPorTempo);
  const porVia = (lista, via) => lista.filter((r) => r.via === via).length;
  console.log(`    aceitos: ${aceitos.length} (${porVia(aceitos, 'servidor')} pelo servidor, ${porVia(aceitos, 'banco')} direto no banco)`);
  console.log(`    recusados por chegarem depois do fim: ${recusados.length}   outros: ${outros.length}`);
  ok(outros.length === 0, 'nenhum erro inesperado (nem 500, nem limite de IP, nem falta de cookie)', outros.map((r) => `${r.via} ${r.status} ${r.erro ?? ''}`));
  ok(aceitos.length > 0 && recusados.length > 0, 'houve votos dos dois lados do fim (o teste pegou a hora da virada)');
  ok(fechamentos.every((r) => r.status === 200), `as ${TELAS} telas que pediram para fechar receberam resposta normal`);

  const { data: guardados } = await banco.from('votos').select('filme_id, criado_em').eq('rodada_id', rodadaId);
  ok(guardados.length === aceitos.length, `todo voto aceito foi guardado, nenhum a mais (${guardados.length})`, { guardados: guardados.length, aceitos: aceitos.length });
  ok(guardados.every((v) => new Date(v.criado_em).getTime() <= fim), 'nenhum voto guardado depois do fim da rodada (hora do banco)');
  ok(aceitos.every((r) => r.enviadoEm <= fim + 500), 'nenhum voto enviado depois do fim foi aceito');
  ok(recusados.every((r) => r.enviadoEm >= fim - 6000), 'votos recusados foram os que chegaram tarde');

  const { data: rodadas } = await banco.from('rodadas').select('id, numero, status').eq('votacao_id', e.votacao.id).order('numero');
  const { data: votacao } = await banco.from('votacoes').select('status, filme_vencedor_id').eq('id', e.votacao.id).single();
  ok(rodadas[0].status === 'encerrada', 'a rodada fechou');
  ok(rodadas.length <= 2, `a rodada fechou uma vez só (${rodadas.length} rodada(s) no total, sem duplicar a próxima)`, rodadas);

  const placar = Object.fromEntries(ids.map((id) => [id, guardados.filter((v) => v.filme_id === id).length]));
  const { dados: pub } = await adm('GET', `/api/v/${slug}/estado`);
  const mostrado = Object.fromEntries((pub.ultimo_resultado?.votos ?? []).map((v) => [v.filme_id, v.votos]));
  ok(ids.every((id) => mostrado[id] === placar[id]), 'o resultado mostrado nas telas bate com os votos guardados', { mostrado, placar });
  const nomes = Object.fromEntries(e.filmes.map((f) => [f.id, f.titulo]));
  console.log(`    placar: ${ids.map((id) => `${nomes[id]} ${placar[id]}`).join(' · ')}`);
  const max = Math.max(...Object.values(placar));
  const lideres = ids.filter((id) => placar[id] === max);
  if (lideres.length === 1) ok(votacao.status === 'finalizada' && votacao.filme_vencedor_id === lideres[0], `vencedor certo: ${nomes[lideres[0]]}`, votacao);
  else ok(rodadas.length === 2, 'empate: abriu um desempate', rodadas);
} catch (e) {
  falhas++;
  console.error('\nErro inesperado:', e.message ?? e);
} finally {
  const { data } = await banco.from('votacoes').select('id').like('nome', 'E2E Carga%');
  if (data?.length) await banco.from('votacoes').delete().in('id', data.map((x) => x.id));
  console.log(`\n${data?.length ?? 0} votação(ões) de teste apagada(s).`);
}

console.log(falhas === 0 ? '\nTudo certo ✅\n' : `\n${falhas} verificação(ões) falharam ❌\n`);
process.exit(falhas === 0 ? 0 : 1);
