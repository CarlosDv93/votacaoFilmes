// Teste de ponta a ponta do voto pelo site e da tela pública, contra o servidor local (npx netlify dev --port 8899).
// Uso: node --env-file=.env scripts/e2e-voto.mjs [http://localhost:8899]
// Obs.: localmente todas as chamadas saem do mesmo IP, o que serve para testar o limite de votos por IP.
import { createClient } from '@supabase/supabase-js';

const BASE = process.argv[2] ?? 'http://localhost:8899';
const banco = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });

let falhas = 0;
const ok = (cond, msg, extra) => {
  console.log(`${cond ? '  ✔' : '  ✘'} ${msg}${!cond && extra !== undefined ? `  →  ${typeof extra === 'string' ? extra : JSON.stringify(extra)}` : ''}`);
  if (!cond) falhas++;
};

/** Um "navegador": guarda os cookies que o servidor manda. */
function navegador() {
  const cookies = new Map();
  const http = async (metodo, caminho, corpo) => {
    const r = await fetch(BASE + caminho, {
      method: metodo,
      headers: { 'content-type': 'application/json', cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join('; ') },
      body: corpo ? JSON.stringify(corpo) : undefined,
    });
    for (const sc of r.headers.getSetCookie?.() ?? []) {
      const [par] = sc.split(';');
      const [k, ...v] = par.split('=');
      cookies.set(k.trim(), v.join('='));
    }
    return { status: r.status, dados: await r.json().catch(() => ({})), headers: r.headers };
  };
  http.cookies = cookies;
  return http;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

try {
  // ---------- Preparar ----------
  const adm = navegador();
  const c = await adm('POST', '/api/votacoes', { nome: 'E2E Voto', senha: '1234' });
  const { slug, admin_slug } = c.dados;
  for (const t of ['Alien', 'Batman', 'Coringa']) await adm('POST', `/api/admin/${admin_slug}/filmes`, { titulo: t });
  const pub = (n) => n('GET', `/api/v/${slug}/estado`);

  // ---------- Tela pública antes de abrir ----------
  console.log('\nAntes de abrir:');
  let r = await pub(navegador());
  ok(r.status === 200 && r.dados.encontrada === true && r.dados.votacao.status === 'rascunho', 'tela pública abre: "aguarde, ainda não abriu"', r.dados);
  ok(r.dados.filmes.length === 3 && r.dados.rodada === null, 'mostra os 3 filmes, sem rodada');
  ok(!JSON.stringify(r.dados).includes(admin_slug), 'NUNCA devolve o link do painel');
  ok(/max-age=1/.test(r.headers.get('netlify-cdn-cache-control') ?? ''), 'estado público com 1 s de cache no Netlify');
  r = await navegador()('GET', `/api/v/link-que-nao-existe-1234/estado`);
  ok(r.status === 200 && r.dados.encontrada === false, 'link inexistente: "votação não encontrada"', r.dados);

  // ---------- Aviso em tempo real (Broadcast) ----------
  console.log('\nAviso em tempo real:');
  const rt = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } });
  let avisos = 0;
  const canal = rt.channel(`votacao:${slug}`).on('broadcast', { event: 'mudou' }, () => avisos++);
  const inscrito = await new Promise((res) => {
    canal.subscribe((s) => (s === 'SUBSCRIBED' ? res(true) : ['CHANNEL_ERROR', 'TIMED_OUT', 'CLOSED'].includes(s) && res(s)));
    setTimeout(() => res('demorou'), 8000);
  });
  ok(inscrito === true, 'tela consegue escutar o canal com a chave pública', inscrito);
  await adm('POST', `/api/admin/${admin_slug}/filmes`, { titulo: 'Duna' });
  for (let i = 0; i < 30 && avisos === 0; i++) await sleep(100);
  ok(avisos > 0, 'filme adicionado no painel: as telas recebem o aviso na hora', avisos);
  r = await pub(navegador());
  ok(r.dados.filmes.length === 4, '…e a tela pública já mostra o filme novo');

  // ---------- Voto antes de abrir ----------
  const v1 = navegador();
  await v1('GET', `/api/v/${slug}/meu-voto`); // entrega o cookie
  ok(v1.cookies.has('votante'), 'primeira visita recebe o cookie do votante');
  const alien = r.dados.filmes.find((f) => f.titulo === 'Alien').id;
  r = await v1('POST', `/api/v/${slug}/votar`, { filme_id: alien });
  ok(r.status === 409, 'votar antes de abrir: recusado', r.dados);

  // ---------- Abrir ----------
  console.log('\nRodada aberta:');
  avisos = 0;
  await adm('POST', `/api/admin/${admin_slug}/acao`, { acao: 'abrir' });
  for (let i = 0; i < 30 && avisos === 0; i++) await sleep(100);
  ok(avisos > 0, 'abrir a votação: aviso em tempo real');
  r = await pub(navegador());
  ok(r.dados.rodada?.tipo === 'inicial' && r.dados.total_votos === 0, 'tela pública: rodada aberta, 0 votos', r.dados.rodada);
  const filmes = Object.fromEntries(r.dados.filmes.map((f) => [f.titulo, f.id]));

  // ---------- Votar ----------
  console.log('\nVotar:');
  const semCookie = navegador();
  r = await semCookie('POST', `/api/v/${slug}/votar`, { filme_id: filmes.Alien });
  ok(r.status === 428 && r.dados.codigo === 'sem_cookie', 'sem cookie: voto NÃO aceito, pede para liberar cookies', r.dados);

  r = await v1('POST', `/api/v/${slug}/votar`, { filme_id: filmes.Alien });
  ok(r.status === 201, 'voto válido aceito', r.dados);
  r = await v1('POST', `/api/v/${slug}/votar`, { filme_id: filmes.Batman });
  ok(r.status === 409 && r.dados.codigo === 'ja_votou', 'mesmo navegador não vota de novo na rodada', r.dados);
  r = await v1('GET', `/api/v/${slug}/meu-voto?rodada=${(await pub(navegador())).dados.rodada.id}`);
  ok(r.dados.filme_id === filmes.Alien, 'depois de recarregar, a tela sabe que já votou (e em qual)', r.dados);
  r = await navegador()('GET', `/api/v/${slug}/meu-voto?rodada=${(await pub(navegador())).dados.rodada.id}`);
  ok(r.dados.filme_id === null, 'outro navegador não vê o voto de ninguém');
  r = await v1('POST', `/api/v/${slug}/votar`, { filme_id: 'nao-e-um-id' });
  ok(r.status === 400, 'voto com id inválido: recusado');

  // Limite por IP: todas as chamadas locais saem do mesmo IP (já houve 1 voto).
  const resultados = [];
  for (const t of ['Batman', 'Batman', 'Coringa', 'Batman', 'Duna']) {
    const n = navegador();
    await n('GET', `/api/v/${slug}/meu-voto`);
    resultados.push((await n('POST', `/api/v/${slug}/votar`, { filme_id: filmes[t] })).status);
  }
  ok(resultados.join(',') === '201,201,201,201,429', 'limite de 5 votos por IP na rodada (o 6º é barrado)', resultados.join(','));

  // ---------- Voto secreto ----------
  console.log('\nVoto secreto:');
  r = await pub(navegador());
  ok(r.dados.total_votos === 5, 'tela pública vê só o total: 5 votos', r.dados.total_votos);
  ok(r.dados.ultimo_resultado === null, 'nenhuma contagem por filme durante a rodada');
  const { data: anon } = await rt.from('votos').select('*');
  ok(!anon || anon.length === 0, 'nem pela API do Supabase com a chave pública dá para ler os votos');

  // ---------- Fim da rodada ----------
  console.log('\nFim da rodada:');
  avisos = 0;
  await adm('POST', `/api/admin/${admin_slug}/acao`, { acao: 'encerrar' });
  for (let i = 0; i < 30 && avisos === 0; i++) await sleep(100);
  ok(avisos > 0, 'rodada encerrada: aviso em tempo real');
  await sleep(1200); // deixa passar o cache de 1 s
  r = await pub(navegador());
  const placar = Object.fromEntries((r.dados.ultimo_resultado?.votos ?? []).map((v) => [r.dados.filmes.find((f) => f.id === v.filme_id).titulo, v.votos]));
  ok(placar.Batman === 3 && placar.Alien === 1 && placar.Coringa === 1 && placar.Duna === 0, 'resultado aparece para todos depois que a rodada fecha (Batman 3)', placar);
  ok(r.dados.votacao.status === 'finalizada' && r.dados.votacao.filme_vencedor_id === filmes.Batman, 'Batman vence: tela mostra o vencedor', r.dados.votacao);
  r = await navegador()('POST', `/api/v/${slug}/votar`, { filme_id: filmes.Alien });
  ok(r.status === 428 || r.status === 409, 'depois de encerrada: não vota mais', r.status);
  const n2 = navegador();
  await n2('GET', `/api/v/${slug}/meu-voto`);
  r = await n2('POST', `/api/v/${slug}/votar`, { filme_id: filmes.Alien });
  ok(r.status === 409, '…nem com cookie', r.dados);

  await rt.removeAllChannels();
} catch (e) {
  falhas++;
  console.error('\nErro inesperado:', e.message ?? e);
} finally {
  const { data } = await banco.from('votacoes').select('id').like('nome', 'E2E Voto%');
  if (data?.length) await banco.from('votacoes').delete().in('id', data.map((x) => x.id));
  console.log(`\n${data?.length ?? 0} votação(ões) de teste apagada(s).`);
}

console.log(falhas === 0 ? '\nTudo certo ✅\n' : `\n${falhas} verificação(ões) falharam ❌\n`);
process.exit(falhas === 0 ? 0 : 1);
