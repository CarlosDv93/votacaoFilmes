// Teste de ponta a ponta da busca na TMDB, contra o servidor local (npx netlify dev --port 8899).
// Uso: node --env-file=.env scripts/e2e-tmdb.mjs [http://localhost:8899]
// Usa a TMDB de verdade (precisa de TMDB_API_KEY no .env). Apaga as votações de teste no final.
import { createClient } from '@supabase/supabase-js';

const BASE = process.argv[2] ?? 'http://localhost:8899';
const banco = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });

let falhas = 0;
const ok = (cond, msg, extra) => {
  console.log(`${cond ? '  ✔' : '  ✘'} ${msg}${!cond && extra !== undefined ? `  →  ${typeof extra === 'string' ? extra : JSON.stringify(extra)}` : ''}`);
  if (!cond) falhas++;
};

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

const buscar = (http, adm, q) => http('GET', `/api/admin/${adm}/tmdb?q=${encodeURIComponent(q)}`);
const lista = (filmes) => filmes.map((f) => `${f.numero}:${f.titulo}${f.ano ? `(${f.ano})` : ''}`).join(' | ');

try {
  const http = cliente();
  const c = await http('POST', '/api/votacoes', { nome: 'E2E TMDB', senha: '1234' });
  const adm = c.dados.admin_slug;

  console.log('\nBusca:');
  let r = await buscar(http, adm, 'Como Treinar o Seu Dragão');
  ok(r.status === 200 && r.dados.resultados.length > 0, 'busca em português traz resultados', r.dados);
  const dragoes = r.dados.resultados;
  console.log('    ' + dragoes.slice(0, 4).map((s) => `${s.titulo} (${s.ano ?? '?'})`).join(' · '));
  ok(dragoes.every((s) => Number.isInteger(s.tmdb_id) && s.titulo), 'cada resultado tem id e título');
  ok(dragoes.some((s) => s.poster_url?.startsWith('https://image.tmdb.org/')), 'resultados trazem pôster da TMDB');
  ok(!JSON.stringify(r.dados).includes(process.env.TMDB_API_KEY), 'a chave da TMDB não aparece na resposta');

  r = await buscar(http, adm, 'a');
  ok(r.status === 200 && r.dados.resultados.length === 0, 'busca com 1 letra não chama a TMDB');
  r = await buscar(http, adm, 'xqzwvkjhgf filme inexistente');
  ok(r.status === 200 && r.dados.resultados.length === 0, 'nada encontrado: lista vazia');
  r = await buscar(cliente(), adm, 'Duna');
  ok(r.status === 401, 'busca sem sessão é recusada');

  console.log('\nAdicionar da TMDB:');
  // Os dois primeiros filmes da franquia (ordem por ano).
  const daFranquia = dragoes.filter((s) => /drag/i.test(s.titulo) && s.ano).sort((a, b) => a.ano - b.ano);
  const [d1, d2] = daFranquia;
  r = await http('POST', `/api/admin/${adm}/filmes`, { tmdb_id: d1.tmdb_id });
  ok(r.status === 201, `adiciona "${d1.titulo}" (${d1.ano})`, r.dados);
  const f1 = r.dados.filmes?.[0];
  ok(f1?.poster_url && f1.ano === d1.ano && f1.texto_livre === false, 'gravado com pôster, ano e marcado como TMDB', f1);

  r = await http('POST', `/api/admin/${adm}/filmes`, { tmdb_id: d1.tmdb_id });
  ok(r.status === 400, 'o mesmo filme de novo: bloqueado', r.dados);
  console.log(`    → ${r.dados.erro}`);

  r = await http('POST', `/api/admin/${adm}/filmes`, { tmdb_id: d2.tmdb_id });
  ok(r.status === 400 && /franquia/i.test(r.dados.erro), `"${d2.titulo}" (mesma franquia): bloqueado`, r.dados);
  console.log(`    → ${r.dados.erro}`);

  // Texto livre sem ano + o mesmo filme pela TMDB = repetido.
  await http('POST', `/api/admin/${adm}/filmes`, { titulo: 'Duna' });
  const duna = (await buscar(http, adm, 'Duna')).dados.resultados.find((s) => s.titulo === 'Duna' && s.ano === 2021);
  r = await http('POST', `/api/admin/${adm}/filmes`, { tmdb_id: duna.tmdb_id });
  ok(r.status === 400, '"Duna" em texto livre (sem ano) + "Duna (2021)" da TMDB: repetido', r.dados);

  const matrix = (await buscar(http, adm, 'Matrix')).dados.resultados.find((s) => s.ano === 1999);
  r = await http('POST', `/api/admin/${adm}/filmes`, { tmdb_id: matrix.tmdb_id });
  ok(r.status === 201, `adiciona "${matrix.titulo}" (1999)`, r.dados);
  console.log('    lista: ' + lista(r.dados.filmes));

  console.log('\nDados inválidos:');
  r = await http('POST', `/api/admin/${adm}/filmes`, { tmdb_id: 'abc' });
  ok(r.status === 400, 'tmdb_id que não é número: recusado');
  r = await http('POST', `/api/admin/${adm}/filmes`, { tmdb_id: -5 });
  ok(r.status === 400, 'tmdb_id negativo: recusado');
  r = await http('POST', `/api/admin/${adm}/filmes`, { tmdb_id: 999999999 });
  ok(r.status === 502, 'tmdb_id que não existe na TMDB: erro claro, sem quebrar', r.dados);
  // Mandar um título junto com o tmdb_id não muda nada: o servidor busca o título na TMDB.
  const alien = (await buscar(http, adm, 'Alien, o Oitavo Passageiro')).dados.resultados.find((s) => s.ano === 1979);
  r = await http('POST', `/api/admin/${adm}/filmes`, { tmdb_id: alien.tmdb_id, titulo: 'Título falso', ano: 2000 });
  const gravado = r.dados.filmes?.find((f) => f.numero === 4);
  ok(r.status === 201 && gravado?.titulo === alien.titulo && gravado.ano === 1979, 'título e ano mandados pelo navegador são ignorados: vale o da TMDB', gravado);

  console.log('\nDepois de abrir:');
  await http('POST', `/api/admin/${adm}/acao`, { acao: 'abrir' });
  r = await http('POST', `/api/admin/${adm}/filmes`, { tmdb_id: duna.tmdb_id });
  ok(r.status === 409, 'votação aberta: não adiciona da TMDB', r.dados);
} catch (e) {
  falhas++;
  console.error('\nErro inesperado:', e.message ?? e);
} finally {
  const { data } = await banco.from('votacoes').select('id').like('nome', 'E2E TMDB%');
  if (data?.length) await banco.from('votacoes').delete().in('id', data.map((x) => x.id));
  console.log(`\n${data?.length ?? 0} votação(ões) de teste apagada(s).`);
}

console.log(falhas === 0 ? '\nTudo certo ✅\n' : `\n${falhas} verificação(ões) falharam ❌\n`);
process.exit(falhas === 0 ? 0 : 1);
