// Teste de ponta a ponta das rodadas, contra o servidor local (npx netlify dev --port 8899).
// Uso: node --env-file=.env scripts/e2e-rodadas.mjs [http://localhost:8899]
// Os votos são registrados direto pela função do banco (o voto pelo site é a próxima etapa).
// Cria votações de teste com nome "E2E Rodadas…" e apaga tudo no final.
import { createClient } from '@supabase/supabase-js';

const BASE = process.argv[2] ?? 'http://localhost:8899';
const banco = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });

let falhas = 0;
const ok = (cond, msg, extra) => {
  console.log(`${cond ? '  ✔' : '  ✘'} ${msg}${!cond && extra !== undefined ? `  →  ${typeof extra === 'string' ? extra : JSON.stringify(extra)}` : ''}`);
  if (!cond) falhas++;
};

/** Cliente HTTP com cookie (sessão do painel). */
function cliente() {
  let cookie = '';
  return async (metodo, caminho, corpo) => {
    const r = await fetch(BASE + caminho, {
      method: metodo,
      headers: { 'content-type': 'application/json', ...(cookie && { cookie }) },
      body: corpo ? JSON.stringify(corpo) : undefined,
    });
    const sc = r.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    return { status: r.status, dados: await r.json().catch(() => ({})) };
  };
}

async function criarVotacao(nome, titulos) {
  const http = cliente();
  const c = await http('POST', '/api/votacoes', { nome, senha: '1234' });
  if (c.status !== 201) throw new Error('criar votação: ' + JSON.stringify(c.dados));
  const { slug, admin_slug } = c.dados;
  for (const t of titulos) {
    const r = await http('POST', `/api/admin/${admin_slug}/filmes`, { titulo: t });
    if (r.status !== 201) throw new Error('adicionar filme: ' + JSON.stringify(r.dados));
  }
  return { http, slug, admin_slug };
}

const estado = (v) => v.http('GET', `/api/admin/${v.admin_slug}/estado`).then((r) => r.dados);
const acao = (v, corpo) => v.http('POST', `/api/admin/${v.admin_slug}/acao`, corpo);
const idDe = (e, titulo) => e.filmes.find((f) => f.titulo === titulo).id;
const titulos = (e, ids) => ids.map((id) => e.filmes.find((f) => f.id === id)?.titulo).join(',');

let n = 0;
async function votar(rodadaId, filmeId, quantos) {
  for (let i = 0; i < quantos; i++) {
    n++;
    const { data, error } = await banco.rpc('registrar_voto_site', {
      p_rodada_id: rodadaId, p_filme_id: filmeId, p_ip_hash: `ip-e2e-${n}`, p_cookie_id: `cookie-e2e-${n}`, p_limite_ip: 5,
    });
    if (error || data !== 'ok') throw new Error(`voto: ${error?.message ?? data}`);
  }
}

/** Faz a rodada agendada começar já (para o teste não esperar 15 s). */
async function comecarJa(rodadaId) {
  const { data } = await banco.from('rodadas').select('inicia_em, termina_em').eq('id', rodadaId).single();
  const adiantar = new Date(data.inicia_em).getTime() - Date.now() + 1000;
  await banco
    .from('rodadas')
    .update({
      inicia_em: new Date(new Date(data.inicia_em).getTime() - adiantar).toISOString(),
      termina_em: new Date(new Date(data.termina_em).getTime() - adiantar).toISOString(),
    })
    .eq('id', rodadaId)
    .throwOnError();
}

try {
  // ---------- Abrir ----------
  console.log('\nAbrir votação:');
  const vazia = await criarVotacao('E2E Rodadas vazia', []);
  let r = await acao(vazia, { acao: 'abrir' });
  ok(r.status === 400, 'sem filmes não abre', r.dados);

  const unica = await criarVotacao('E2E Rodadas única', ['Filme Único']);
  r = await acao(unica, { acao: 'abrir' });
  let e = await estado(unica);
  ok(r.status === 200 && e.votacao.status === 'finalizada' && e.votacao.filme_vencedor_id === idDe(e, 'Filme Único'), 'um filme só: vence direto', e.votacao);
  ok(e.rodada === null, '…sem nenhuma rodada');

  const v = await criarVotacao('E2E Rodadas completa', ['Alien', 'Batman', 'Coringa']);
  r = await acao(v, { acao: 'abrir' });
  e = await estado(v);
  ok(r.status === 200 && e.votacao.status === 'em_andamento', 'três filmes: abre', r.dados);
  ok(e.rodada?.tipo === 'inicial' && e.rodada.filme_ids.length === 3, 'rodada inicial com os 3 filmes', e.rodada);
  const duracao = (new Date(e.rodada.termina_em) - new Date(e.rodada.inicia_em)) / 1000;
  ok(duracao === 240, 'rodada inicial de 4 minutos', duracao);
  ok((await acao(v, { acao: 'abrir' })).status === 409, 'abrir de novo é recusado');
  r = await v.http('POST', `/api/admin/${v.admin_slug}/filmes`, { titulo: 'Depois' });
  ok(r.status === 409, 'lista travada depois de abrir', r.dados);

  // ---------- Estender ----------
  console.log('\nEstender:');
  const fimAntes = new Date(e.rodada.termina_em).getTime();
  await acao(v, { acao: 'estender', segundos: 60 });
  await acao(v, { acao: 'estender', segundos: 30 });
  await acao(v, { acao: 'estender', segundos: 30 });
  e = await estado(v);
  ok(new Date(e.rodada.termina_em).getTime() - fimAntes === 120000, '+1 min, +30 s, +30 s = 2 minutos a mais');
  ok((await acao(v, { acao: 'estender', segundos: 45 })).status === 400, 'só aceita os tempos dos botões');

  // ---------- Rodada inicial: empate Alien x Batman ----------
  console.log('\nRodada inicial (empate):');
  const [A, B, C] = ['Alien', 'Batman', 'Coringa'].map((t) => idDe(e, t));
  await votar(e.rodada.id, A, 3);
  await votar(e.rodada.id, B, 3);
  await votar(e.rodada.id, C, 1);
  e = await estado(v);
  ok(e.total_votos === 7, 'painel vê o total: 7 votos', e.total_votos);
  ok(e.ultimo_resultado === null, 'voto secreto: nenhuma contagem por filme durante a rodada', e.ultimo_resultado);
  const inicialId = e.rodada.id;

  r = await acao(v, { acao: 'encerrar' });
  ok(r.status === 200, 'encerrar agora', r.dados);
  // Muitas telas pedindo para fechar ao mesmo tempo: só pode criar UMA rodada nova.
  await Promise.all(Array.from({ length: 10 }, () => v.http('POST', `/api/v/${v.slug}/fechar-rodada`)));
  const { data: rods } = await banco.from('rodadas').select('numero').eq('votacao_id', e.votacao.id);
  ok(rods.length === 2, '10 pedidos de fechar ao mesmo tempo: só uma rodada nova', rods.length);

  e = await estado(v);
  ok(e.ultimo_resultado?.rodada_id === inicialId && e.ultimo_resultado.apuracao.tipo === 'empate', 'resultado da inicial: empate', e.ultimo_resultado?.apuracao);
  ok(titulos(e, e.ultimo_resultado.votos.map((x) => x.filme_id)) === 'Alien,Batman,Coringa', 'resultado mostra os 3 filmes com os votos', e.ultimo_resultado.votos);
  ok(e.rodada?.tipo === 'desempate' && titulos(e, e.rodada.filme_ids) === 'Alien,Batman', '1º desempate só com Alien e Batman', e.rodada);
  // Intervalo entre o fechamento da rodada anterior e o início da próxima (não depende da lentidão do teste).
  const { data: anterior } = await banco.from('rodadas').select('encerrada_em').eq('id', inicialId).single();
  const espera = (new Date(e.rodada.inicia_em).getTime() - new Date(anterior.encerrada_em).getTime()) / 1000;
  // A próxima rodada é marcada para "agora + 15 s" quando o passo é aplicado (logo depois do fechamento),
  // para o público ter os 10 s de resultado + 5 s de contagem inteiros a partir de quando o resultado aparece.
  ok(espera >= 14.5 && espera <= 18, 'próxima rodada começa ~15 s depois do fechamento (10 de resultado + 5 de contagem)', espera);
  ok(new Date(e.rodada.inicia_em) > new Date(e.agora), '…e ainda não começou (status agendada)');
  r = await banco.rpc('registrar_voto_site', { p_rodada_id: e.rodada.id, p_filme_id: A, p_ip_hash: 'cedo', p_cookie_id: 'cedo', p_limite_ip: 5 });
  ok(r.data === 'fora_do_tempo', 'voto antes de a rodada começar é recusado', r.data);
  ok((await acao(v, { acao: 'encerrar' })).status === 409, 'não dá para encerrar uma rodada que ainda não começou');

  // ---------- 1º desempate: ninguém vota → repetição (conta como 2º desempate) ----------
  console.log('\n1º desempate (zero votos):');
  await comecarJa(e.rodada.id);
  await acao(v, { acao: 'encerrar' });
  e = await estado(v);
  ok(e.ultimo_resultado?.apuracao.tipo === 'zero_votos', 'resultado: ninguém votou', e.ultimo_resultado?.apuracao);
  ok(e.rodada?.tipo === 'sem_votos' && titulos(e, e.rodada.filme_ids) === 'Alien,Batman', 'repete com os mesmos filmes', e.rodada);
  const durRep = (new Date(e.rodada.termina_em) - new Date(e.rodada.inicia_em)) / 1000;
  ok(durRep === 120, 'repetição de 2 minutos', durRep);

  // ---------- Repetição: empate de novo → escolha manual ----------
  console.log('\nRepetição (empate de novo):');
  await comecarJa(e.rodada.id);
  await votar(e.rodada.id, A, 2);
  await votar(e.rodada.id, B, 2);
  await acao(v, { acao: 'encerrar' });
  e = await estado(v);
  ok(e.votacao.status === 'aguardando_escolha_manual', 'empate depois de 2 desempates: escolha manual', e.votacao.status);
  ok(titulos(e, e.opcoes_escolha) === 'Alien,Batman', 'opções: só os empatados', titulos(e, e.opcoes_escolha));
  ok(e.rodada === null, 'nenhuma rodada nova aberta');

  r = await acao(v, { acao: 'escolher', filme_id: C });
  ok(r.status === 400, 'não aceita filme que não empatou (Coringa)', r.dados);
  r = await acao(v, { acao: 'escolher', filme_id: B });
  e = await estado(v);
  ok(r.status === 200 && e.votacao.status === 'finalizada' && e.votacao.filme_vencedor_id === B, 'streamer escolhe Batman: votação finalizada', e.votacao);
  ok((await acao(v, { acao: 'escolher', filme_id: A })).status === 409, 'depois de finalizada, não muda mais');
  ok((await acao(v, { acao: 'estender', segundos: 60 })).status === 409, 'finalizada: não estende');

  // ---------- Vencedor direto + fim de tempo natural ----------
  console.log('\nVencedor na rodada inicial (tempo acabando sozinho):');
  const v2 = await criarVotacao('E2E Rodadas vencedor', ['Duna', 'Matrix']);
  await acao(v2, { acao: 'abrir' });
  e = await estado(v2);
  await votar(e.rodada.id, idDe(e, 'Matrix'), 2);
  await votar(e.rodada.id, idDe(e, 'Duna'), 1);
  // Simula o tempo acabando (sem apertar "encerrar"): termina_em no passado.
  await banco.from('rodadas').update({ termina_em: new Date(Date.now() - 1000).toISOString() }).eq('id', e.rodada.id).throwOnError();
  await v2.http('POST', `/api/v/${v2.slug}/fechar-rodada`);
  e = await estado(v2);
  ok(e.votacao.status === 'finalizada' && e.votacao.filme_vencedor_id === idDe(e, 'Matrix'), 'Matrix vence com 2 x 1', e.votacao);

  // ---------- Recuperação: se o passo não foi aplicado, a próxima leitura aplica ----------
  console.log('\nRecuperação automática:');
  const v3 = await criarVotacao('E2E Rodadas recuperação', ['X1', 'X2']);
  await acao(v3, { acao: 'abrir' });
  e = await estado(v3);
  // Fecha a rodada direto no banco, sem aplicar o próximo passo (como se o servidor tivesse caído no meio).
  await banco.from('rodadas').update({ termina_em: new Date(Date.now() - 1000).toISOString() }).eq('id', e.rodada.id).throwOnError();
  await banco.rpc('fechar_rodada', { p_rodada_id: e.rodada.id });
  e = await estado(v3); // o estado do painel percebe e aplica o passo que faltou
  ok(e.rodada?.tipo === 'sem_votos', 'rodada fechada sem próximo passo: o painel completa sozinho', e.rodada);

  // ---------- Segurança ----------
  console.log('\nSegurança:');
  const estranho = cliente();
  ok((await estranho('GET', `/api/admin/${v.admin_slug}/estado`)).status === 401, 'estado do painel sem sessão: recusado');
  ok((await estranho('POST', `/api/admin/${v.admin_slug}/acao`, { acao: 'abrir' })).status === 401, 'ação sem sessão: recusada');
  ok((await v2.http('POST', `/api/admin/${v.admin_slug}/acao`, { acao: 'estender', segundos: 60 })).status === 401, 'sessão de outra votação: recusada');
  r = await estranho('POST', `/api/v/link-que-nao-existe-1234/fechar-rodada`);
  ok(r.status === 200, 'fechar-rodada com link inexistente não revela nada', r.status);
} catch (e) {
  falhas++;
  console.error('\nErro inesperado:', e.message ?? e);
} finally {
  const { data } = await banco.from('votacoes').select('id').like('nome', 'E2E Rodadas%');
  if (data?.length) await banco.from('votacoes').delete().in('id', data.map((x) => x.id));
  console.log(`\n${data?.length ?? 0} votação(ões) de teste apagada(s).`);
}

console.log(falhas === 0 ? '\nTudo certo ✅\n' : `\n${falhas} verificação(ões) falharam ❌\n`);
process.exit(falhas === 0 ? 0 : 1);
