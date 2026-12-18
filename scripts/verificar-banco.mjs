// Verifica o banco no Supabase: segurança (chave pública) e regras (chave secreta).
// Uso: node --env-file=.env scripts/verificar-banco.mjs
// Cria uma votação de teste e apaga tudo no final. Nunca imprime as chaves.
import { createClient } from '@supabase/supabase-js';

const { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, SUPABASE_SECRET_KEY } = process.env;
for (const [nome, valor] of Object.entries({ SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, SUPABASE_SECRET_KEY })) {
  if (!valor) {
    console.error(`Falta ${nome} no .env`);
    process.exit(1);
  }
}
if (!SUPABASE_PUBLISHABLE_KEY.startsWith('sb_publishable_')) console.warn('Aviso: a publishable key normalmente começa com sb_publishable_');
if (!SUPABASE_SECRET_KEY.startsWith('sb_secret_')) console.warn('Aviso: a secret key normalmente começa com sb_secret_');

const opcoes = { auth: { persistSession: false, autoRefreshToken: false } };
const publico = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, opcoes);
const servidor = createClient(SUPABASE_URL, SUPABASE_SECRET_KEY, opcoes);

let falhas = 0;
const ok = (cond, msg, extra) => {
  console.log(`${cond ? '  ✔' : '  ✘'} ${msg}${!cond && extra ? `  →  ${extra}` : ''}`);
  if (!cond) falhas++;
};

const TABELAS = ['votacoes', 'votacoes_admin', 'filmes', 'rodadas', 'rodada_filmes', 'votos', 'tentativas_senha'];
const agora = () => Date.now();
const iso = (ms) => new Date(ms).toISOString();
let votacaoId;
const idsExtras = [];

try {
  // ---------- Preparar dados de teste (chave secreta) ----------
  console.log('\nPreparando votação de teste...');
  const aleatorio = () => Math.random().toString(36).slice(2, 10).padEnd(8, 'x');
  const slug = `teste-automatico-${aleatorio()}`;
  const admin_slug = (aleatorio() + aleatorio()).slice(0, 16);
  const v = await servidor.from('votacoes').insert({ slug, admin_slug, nome: 'Teste automático' }).select().single();
  if (v.error) throw new Error('Não consegui criar votação com a secret key: ' + v.error.message);
  votacaoId = v.data.id;
  await servidor.from('votacoes_admin').insert({ votacao_id: votacaoId, senha_hash: 'hash-falso' }).throwOnError();

  const f = await servidor
    .from('filmes')
    .insert([
      { votacao_id: votacaoId, numero: 1, titulo: 'Filme A', titulo_chave: 'filme a', tmdb_id: 111, colecao_tmdb_id: 900 },
      { votacao_id: votacaoId, numero: 2, titulo: 'Filme B', titulo_chave: 'filme b', tmdb_id: 222 },
      { votacao_id: votacaoId, numero: 3, titulo: 'Filme C', titulo_chave: 'filme c', texto_livre: true },
    ], { defaultToNull: false }) // campos ausentes usam o padrão do banco, não null
    .select()
    .throwOnError();
  const [A, B, C] = f.data;

  const rod = await servidor
    .from('rodadas')
    .insert({
      votacao_id: votacaoId, numero: 1, tipo: 'inicial', duracao_segundos: 240,
      inicia_em: iso(agora() - 5000), termina_em: iso(agora() + 120000), status: 'aberta',
    })
    .select()
    .single()
    .throwOnError();
  const rodadaId = rod.data.id;
  await servidor.from('rodada_filmes').insert([A, B].map((x) => ({ rodada_id: rodadaId, filme_id: x.id }))).throwOnError();

  // ---------- 1. Segurança: chave pública não lê nem executa nada ----------
  console.log('\n1) Chave pública (o que qualquer visitante tem):');
  for (const t of TABELAS) {
    const r = await publico.from(t).select('*').limit(1);
    ok(r.error !== null || (r.data ?? []).length === 0, `não lê "${t}"`, JSON.stringify(r.data));
  }
  const ins = await publico.from('votos').insert({ rodada_id: rodadaId, filme_id: A.id, origem: 'site', ip_hash: 'x', cookie_id: 'x' });
  ok(ins.error !== null, 'não grava em "votos"');
  const upd = await publico.from('votacoes').update({ nome: 'hackeado' }).eq('id', votacaoId).select();
  ok(upd.error !== null || (upd.data ?? []).length === 0, 'não altera "votacoes"');
  for (const [fn, args] of [
    ['registrar_voto_site', { p_rodada_id: rodadaId, p_filme_id: A.id, p_ip_hash: 'x', p_cookie_id: 'x', p_limite_ip: 5 }],
    ['fechar_rodada', { p_rodada_id: rodadaId }],
    ['total_votos', { p_rodada_id: rodadaId }],
    ['registrar_erro_senha', { p_votacao_id: votacaoId, p_ip_hash: 'x', p_max_erros: 5, p_bloqueio_seg: 600 }],
    ['limpar_dados_antigos', { p_dias: 30 }],
  ]) {
    const r = await publico.rpc(fn, args);
    ok(r.error !== null, `não executa "${fn}"`);
  }

  // ---------- 2. Regras do banco (chave secreta) ----------
  console.log('\n2) Regras do banco (servidor):');
  const votar = (filme, ip, cookie) =>
    servidor.rpc('registrar_voto_site', { p_rodada_id: rodadaId, p_filme_id: filme.id, p_ip_hash: ip, p_cookie_id: cookie, p_limite_ip: 5 });

  let r = await votar(A, 'ip1', 'c1');
  ok(r.data === 'ok', 'voto válido é aceito', r.error?.message ?? r.data);
  r = await votar(B, 'ip9', 'c1');
  ok(r.data === 'ja_votou', 'mesmo cookie não vota duas vezes na rodada', r.error?.message ?? r.data);
  r = await votar(C, 'ip2', 'c2');
  ok(r.data === 'filme_invalido', 'não vota em filme fora da rodada', r.error?.message ?? r.data);

  // Limite de 5 por IP, com votos simultâneos (testa a trava atômica).
  const simultaneos = await Promise.all(Array.from({ length: 8 }, (_, i) => votar(B, 'ip-compartilhado', `cx${i}`)));
  const aceitos = simultaneos.filter((x) => x.data === 'ok').length;
  const barrados = simultaneos.filter((x) => x.data === 'limite_ip').length;
  ok(aceitos === 5 && barrados === 3, '8 votos simultâneos do mesmo IP: 5 aceitos, 3 barrados', `aceitos=${aceitos} barrados=${barrados} ${simultaneos.find((x) => x.error)?.error?.message ?? ''}`);

  r = await servidor.rpc('total_votos', { p_rodada_id: rodadaId });
  ok(r.data === 6, 'total de votos = 6', r.error?.message ?? r.data);

  r = await servidor.rpc('fechar_rodada', { p_rodada_id: rodadaId });
  ok(!r.error && r.data.length === 0, 'não fecha antes de termina_em', r.error?.message ?? JSON.stringify(r.data));

  // Faz o tempo acabar e fecha várias vezes ao mesmo tempo: só uma chamada pode fechar.
  await servidor.from('rodadas').update({ termina_em: iso(agora() - 1000) }).eq('id', rodadaId).throwOnError();
  r = await votar(A, 'ip3', 'c3');
  ok(r.data === 'fora_do_tempo', 'voto depois de termina_em é recusado (mesmo com a rodada ainda não fechada)', r.error?.message ?? r.data);

  const fechamentos = await Promise.all(Array.from({ length: 6 }, () => servidor.rpc('fechar_rodada', { p_rodada_id: rodadaId })));
  const quemFechou = fechamentos.filter((x) => (x.data ?? []).length > 0);
  ok(quemFechou.length === 1, '6 telas pedem para fechar ao mesmo tempo: só uma fecha', `fecharam=${quemFechou.length}`);
  const placar = Object.fromEntries((quemFechou[0]?.data ?? []).map((x) => [x.filme_id, x.votos]));
  ok(placar[A.id] === 1 && placar[B.id] === 5, 'apuração correta (A=1, B=5)', JSON.stringify(placar));

  // Restrições de filmes.
  const dup = await servidor.from('filmes').insert({ votacao_id: votacaoId, numero: 4, titulo: 'A de novo', titulo_chave: 'a de novo', tmdb_id: 111 });
  ok(dup.error !== null, 'filme repetido (mesmo tmdb_id) é bloqueado');
  const fr = await servidor.from('filmes').insert({ votacao_id: votacaoId, numero: 4, titulo: 'A 2', titulo_chave: 'a 2', tmdb_id: 333, colecao_tmdb_id: 900 });
  ok(fr.error !== null, 'mesma franquia (mesma coleção) é bloqueada');
  const num = await servidor.from('filmes').insert({ votacao_id: votacaoId, numero: 1, titulo: 'Outro', titulo_chave: 'outro' });
  ok(num.error !== null, 'número de filme repetido é bloqueado');

  // Limite de senha: 5 erros bloqueiam.
  let bloqueado = null;
  for (let i = 1; i <= 5; i++) {
    const e = await servidor.rpc('registrar_erro_senha', { p_votacao_id: votacaoId, p_ip_hash: 'ip-senha', p_max_erros: 5, p_bloqueio_seg: 600 });
    if (e.error) throw new Error('registrar_erro_senha: ' + e.error.message);
    if (i < 5) ok(e.data === null, `erro de senha ${i} ainda não bloqueia`, e.data);
    else bloqueado = e.data;
  }
  ok(bloqueado && new Date(bloqueado).getTime() > agora() + 9 * 60000, '5º erro bloqueia por ~10 minutos', bloqueado);
  const outroIp = await servidor.rpc('registrar_erro_senha', { p_votacao_id: votacaoId, p_ip_hash: 'outro-ip', p_max_erros: 5, p_bloqueio_seg: 600 });
  ok(outroIp.data === null, 'o bloqueio é por IP: outro IP não fica bloqueado', outroIp.data);

  // ---------- 3. Adicionar e remover filmes (votação nova, em rascunho) ----------
  console.log('\n3) Filmes (adicionar, remover, renumerar, travar):');
  const v2 = await servidor
    .from('votacoes')
    .insert({ slug: `teste-filmes-${aleatorio()}`, admin_slug: (aleatorio() + aleatorio()).slice(0, 16), nome: 'Teste filmes' })
    .select()
    .single()
    .throwOnError();
  const votacao2 = v2.data.id;
  idsExtras.push(votacao2);

  const add = (titulo, ano = null, extra = {}) =>
    servidor
      .rpc('adicionar_filme', {
        p_votacao_id: votacao2, p_titulo: titulo, p_titulo_chave: titulo.toLowerCase(), p_ano: ano,
        p_poster_url: null, p_tmdb_id: null, p_imdb_id: null, p_colecao_tmdb_id: null, p_texto_livre: true, p_limite: 5,
        ...extra,
      })
      .single();
  const numeros = async () => {
    const { data } = await servidor.from('filmes').select('titulo, numero').eq('votacao_id', votacao2).order('numero');
    return data.map((x) => `${x.numero}:${x.titulo}`).join(' ');
  };

  for (const t of ['duna', 'matrix', 'alien', 'tubarao']) {
    const r2 = await add(t, t === 'duna' ? 2021 : null);
    if (r2.data?.resultado !== 'ok') ok(false, `adicionar ${t}`, r2.error?.message ?? r2.data?.resultado);
  }
  ok((await numeros()) === '1:duna 2:matrix 3:alien 4:tubarao', 'filmes recebem 1, 2, 3, 4 na ordem', await numeros());

  ok((await add('duna', 2021)).data?.resultado === 'repetido', 'mesmo título e ano: repetido');
  ok((await add('duna', null)).data?.resultado === 'repetido', 'mesmo título, um sem ano: repetido');
  ok((await add('matrix', 1999)).data?.resultado === 'repetido', 'mesmo título, outro sem ano: repetido');
  const duna84 = await add('duna', 1984);
  ok(duna84.data?.resultado === 'ok', 'mesmo título com ano diferente: pode (Duna 1984 ≠ Duna 2021)', duna84.data?.resultado);
  ok((await add('extra')).data?.resultado === 'limite', 'limite de filmes respeitado');

  const { data: matrix } = await servidor.from('filmes').select('id').eq('votacao_id', votacao2).eq('titulo', 'matrix').single();
  let rm = await servidor.rpc('remover_filme', { p_votacao_id: votacao2, p_filme_id: matrix.id });
  ok(rm.data === 'ok', 'remover filme', rm.error?.message ?? rm.data);
  ok((await numeros()) === '1:duna 2:alien 3:tubarao 4:duna', 'renumera sem buracos depois de remover o nº 2', await numeros());

  rm = await servidor.rpc('remover_filme', { p_votacao_id: votacao2, p_filme_id: matrix.id });
  ok(rm.data === 'filme_nao_encontrado', 'remover de novo: filme não encontrado', rm.data);
  rm = await servidor.rpc('remover_filme', { p_votacao_id: votacaoId, p_filme_id: duna84.data.filme_id });
  ok(rm.data !== 'ok', 'não remove filme de OUTRA votação', rm.data);

  // Adições simultâneas não podem gerar número repetido.
  await servidor.from('filmes').delete().eq('votacao_id', votacao2);
  const simult = await Promise.all(['a1', 'a2', 'a3', 'a4', 'a5'].map((t) => add(t)));
  ok(simult.every((x) => x.data?.resultado === 'ok'), '5 adições simultâneas: todas entram', simult.map((x) => x.error?.message ?? x.data?.resultado).join(','));
  const { data: nums } = await servidor.from('filmes').select('numero').eq('votacao_id', votacao2).order('numero');
  ok(nums.map((x) => x.numero).join(',') === '1,2,3,4,5', '…com números 1 a 5, sem repetir', nums.map((x) => x.numero).join(','));

  // Depois de abrir, a lista trava.
  await servidor.from('votacoes').update({ status: 'em_andamento' }).eq('id', votacao2).throwOnError();
  ok((await add('depois')).data?.resultado === 'travada', 'votação aberta: não adiciona');
  const { data: um } = await servidor.from('filmes').select('id').eq('votacao_id', votacao2).limit(1).single();
  rm = await servidor.rpc('remover_filme', { p_votacao_id: votacao2, p_filme_id: um.id });
  ok(rm.data === 'travada', 'votação aberta: não remove', rm.data);

  for (const fn of [['adicionar_filme', { p_votacao_id: votacao2, p_titulo: 'x', p_titulo_chave: 'x', p_ano: null, p_poster_url: null, p_tmdb_id: null, p_imdb_id: null, p_colecao_tmdb_id: null, p_texto_livre: true, p_limite: 50 }], ['remover_filme', { p_votacao_id: votacao2, p_filme_id: um.id }]]) {
    const r3 = await publico.rpc(fn[0], fn[1]);
    ok(r3.error !== null, `chave pública não executa "${fn[0]}"`);
  }

  // ---------- 4) Migração 0006: agendamentos e limite de criação ----------
  console.log('\n4) Agendamentos e limite de criação de votações (migração 0006):');
  const ipTeste = `teste-${Math.random().toString(36).slice(2)}`;
  const criar = () => servidor.rpc('registrar_criacao_votacao', { p_ip_hash: ipTeste, p_limite: 3, p_janela_seg: 3600 });
  const primeira = await criar();
  if (primeira.error && /registrar_criacao_votacao/.test(primeira.error.message)) {
    ok(false, 'migração 0006 ainda não foi aplicada (rode supabase/migrations/0006_agendamentos.sql)');
  } else {
    const resto = await Promise.all([criar(), criar(), criar(), criar()]);
    const liberadas = [primeira, ...resto].filter((r) => r.data === true).length;
    ok(liberadas === 3, 'limite de criação: 5 pedidos ao mesmo tempo com limite 3, só 3 passam', [primeira, ...resto].map((r) => r.error?.message ?? r.data));
    await servidor.from('criacoes_votacao').delete().eq('ip_hash', ipTeste);

    ok((await publico.rpc('registrar_criacao_votacao', { p_ip_hash: 'x', p_limite: 99, p_janela_seg: 60 })).error !== null, 'chave pública não executa "registrar_criacao_votacao"');
    ok((await publico.rpc('reserva_fechar_rodadas')).error !== null, 'chave pública não executa "reserva_fechar_rodadas"');
    ok((await publico.rpc('limpar_dados_antigos', { p_dias: 0 })).error !== null, 'chave pública não executa "limpar_dados_antigos"');
    for (const t of ['configuracao_servidor', 'criacoes_votacao']) {
      const { data, error } = await publico.from(t).select('*');
      ok(error !== null || data.length === 0, `chave pública não lê "${t}"`);
    }
    const reserva = await servidor.rpc('reserva_fechar_rodadas');
    ok(!reserva.error, 'reserva de fechamento roda sem erro', reserva.error?.message);
    const { data: cfg } = await servidor.from('configuracao_servidor').select('site_url').single();
    console.log(`    endereço do site cadastrado para a reserva: ${cfg?.site_url ?? '(nenhum ainda — cadastre depois de publicar)'}`);
  }
} catch (e) {
  falhas++;
  console.error('\nErro inesperado:', e.message ?? e);
} finally {
  if (idsExtras.length) await servidor.from('votacoes').delete().in('id', idsExtras);
  if (votacaoId) {
    const del = await servidor.from('votacoes').delete().eq('id', votacaoId);
    console.log(del.error ? `\nNão consegui apagar a votação de teste: ${del.error.message}` : '\nVotação de teste apagada.');
  }
}

console.log(falhas === 0 ? '\nTudo certo ✅\n' : `\n${falhas} verificação(ões) falharam ❌\n`);
process.exit(falhas === 0 ? 0 : 1);
