import type { Config, Context } from '@netlify/functions';
import { LIMITES } from '../../src/config';
import { chaveTitulo, MENSAGEM_ADICIONAR, validarFilmeLivre } from '../../src/dominio/filmes';
import { avisarMudanca } from './_lib/aviso';
import { erro, erroInterno, json, lerJson, metodoNaoPermitido } from './_lib/http';
import { listarFilmes } from './_lib/filmes';
import { bancoServidor } from './_lib/supabase';
import { detalhesFilme, ErroTmdb, type FilmeTmdb } from './_lib/tmdb';
import { votacaoDaSessao } from './_lib/votacao';

const SEM_SESSAO = 'Digite a senha para entrar no painel.';

interface NovoFilme {
  titulo: string;
  ano: number | null;
  poster_url: string | null;
  tmdb_id: number | null;
  imdb_id: string | null;
  colecao_tmdb_id: number | null;
  texto_livre: boolean;
}

/**
 * GET  /api/admin/:adminSlug/filmes                    →  { filmes }
 * POST /api/admin/:adminSlug/filmes  { tmdb_id }         →  { filmes }   (escolhido na busca da TMDB)
 * POST /api/admin/:adminSlug/filmes  { titulo, ano? }    →  { filmes }   (texto livre)
 * Só com sessão válida para ESTA votação.
 * Com TMDB, os dados vêm da própria TMDB (nunca do navegador): título, ano, pôster, IMDB e coleção.
 */
export default async (req: Request, context: Context) => {
  if (req.method !== 'GET' && req.method !== 'POST') return metodoNaoPermitido();
  try {
    const votacao = await votacaoDaSessao(req, context.params.adminSlug);
    if (!votacao) return erro(401, SEM_SESSAO);

    if (req.method === 'GET') return json(200, { filmes: await listarFilmes(votacao.id) });

    const corpo = await lerJson(req);
    if (!corpo) return erro(400, 'Dados inválidos.');
    if (votacao.status !== 'rascunho') return erro(409, MENSAGEM_ADICIONAR.travada);

    let novo: NovoFilme;
    let colecaoNome: string | null = null;

    if (corpo.tmdb_id !== undefined) {
      const id = corpo.tmdb_id;
      if (typeof id !== 'number' || !Number.isInteger(id) || id <= 0) return erro(400, 'Filme inválido.');
      let f: FilmeTmdb;
      try {
        f = await detalhesFilme(id);
      } catch (e) {
        if (e instanceof ErroTmdb) {
          console.error('[tmdb]', e.message);
          return erro(502, 'Não consegui buscar esse filme na TMDB agora. Tente de novo ou use o texto livre.');
        }
        throw e;
      }
      const validacao = validarFilmeLivre(f.titulo, f.ano);
      if (!validacao.ok) return erro(400, 'A TMDB devolveu dados incompletos para esse filme. Use o texto livre.');
      colecaoNome = f.colecao_nome;
      novo = {
        titulo: validacao.titulo,
        ano: validacao.ano,
        poster_url: f.poster_url,
        tmdb_id: f.tmdb_id,
        imdb_id: f.imdb_id,
        colecao_tmdb_id: f.colecao_tmdb_id,
        texto_livre: false,
      };
    } else {
      const validacao = validarFilmeLivre(corpo.titulo, corpo.ano);
      if (!validacao.ok) return erro(400, validacao.erro);
      novo = { titulo: validacao.titulo, ano: validacao.ano, poster_url: null, tmdb_id: null, imdb_id: null, colecao_tmdb_id: null, texto_livre: true };
    }

    const { data, error } = await bancoServidor()
      .rpc('adicionar_filme', {
        p_votacao_id: votacao.id,
        p_titulo: novo.titulo,
        p_titulo_chave: chaveTitulo(novo.titulo),
        p_ano: novo.ano,
        p_poster_url: novo.poster_url,
        p_tmdb_id: novo.tmdb_id,
        p_imdb_id: novo.imdb_id,
        p_colecao_tmdb_id: novo.colecao_tmdb_id,
        p_texto_livre: novo.texto_livre,
        p_limite: LIMITES.filmesMaxPorVotacao,
      })
      .single<{ resultado: string; filme_id: string | null }>();
    if (error) throw error;

    if (data.resultado !== 'ok') {
      let mensagem = MENSAGEM_ADICIONAR[data.resultado] ?? 'Não foi possível adicionar.';
      if (data.resultado === 'mesma_franquia' && colecaoNome) mensagem = `Já existe um filme da franquia "${colecaoNome}" na lista.`;
      return erro(data.resultado === 'travada' ? 409 : 400, mensagem);
    }
    await avisarMudanca(votacao.slug);
    return json(201, { filmes: await listarFilmes(votacao.id) });
  } catch (e) {
    return erroInterno(e);
  }
};

export const config: Config = { path: '/api/admin/:adminSlug/filmes' };
