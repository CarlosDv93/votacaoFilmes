/**
 * Cliente da TMDB (PLANO.md 2 e 3.2). A chave só existe aqui no servidor.
 * Aceita o token de leitura v4 (começa com "eyJ", vai no cabeçalho) ou a chave v3 (vai na URL).
 */
import { ambiente } from './ambiente';

const BASE = 'https://api.themoviedb.org/3';
const IMAGENS = 'https://image.tmdb.org/t/p';
const IDIOMA = 'pt-BR';
const TEMPO_LIMITE_MS = 6000;

export class ErroTmdb extends Error {}

/** Resultado de busca que vai para o painel. */
export interface SugestaoTmdb {
  tmdb_id: number;
  titulo: string;
  titulo_original: string | null;
  ano: number | null;
  poster_url: string | null;
}

/** Dados completos de um filme, usados para gravar no banco (nunca confiamos no que o navegador manda). */
export interface FilmeTmdb extends SugestaoTmdb {
  imdb_id: string | null;
  colecao_tmdb_id: number | null;
  colecao_nome: string | null;
}

async function chamar<T>(caminho: string, parametros: Record<string, string>): Promise<T> {
  const chave = ambiente('TMDB_API_KEY').trim();
  const url = new URL(BASE + caminho);
  for (const [k, v] of Object.entries({ language: IDIOMA, ...parametros })) url.searchParams.set(k, v);
  const headers: Record<string, string> = { accept: 'application/json' };
  if (chave.startsWith('eyJ')) headers.authorization = `Bearer ${chave}`;
  else url.searchParams.set('api_key', chave);

  let resposta: Response;
  try {
    resposta = await fetch(url, { headers, signal: AbortSignal.timeout(TEMPO_LIMITE_MS) });
  } catch (e) {
    throw new ErroTmdb(`TMDB não respondeu: ${(e as Error).message}`);
  }
  if (resposta.status === 404) throw new ErroTmdb('Filme não encontrado na TMDB.');
  if (!resposta.ok) throw new ErroTmdb(`TMDB respondeu ${resposta.status}`);
  return (await resposta.json()) as T;
}

function anoDe(data: string | null | undefined): number | null {
  const ano = data ? Number(data.slice(0, 4)) : NaN;
  return Number.isInteger(ano) && ano > 1800 ? ano : null;
}

function posterDe(caminho: string | null | undefined, tamanho = 'w342'): string | null {
  return caminho ? `${IMAGENS}/${tamanho}${caminho}` : null;
}

interface FilmeBruto {
  id: number;
  title?: string;
  original_title?: string;
  release_date?: string;
  poster_path?: string | null;
}

function sugestao(f: FilmeBruto): SugestaoTmdb {
  const titulo = (f.title || f.original_title || '').trim();
  const original = (f.original_title || '').trim();
  return {
    tmdb_id: f.id,
    titulo,
    titulo_original: original && original !== titulo ? original : null,
    ano: anoDe(f.release_date),
    poster_url: posterDe(f.poster_path),
  };
}

/** Busca filmes pelo nome (em português). */
export async function buscarFilmes(texto: string, limite = 8): Promise<SugestaoTmdb[]> {
  const dados = await chamar<{ results?: FilmeBruto[] }>('/search/movie', { query: texto, include_adult: 'false', page: '1' });
  return (dados.results ?? []).filter((f) => f.id && (f.title || f.original_title)).slice(0, limite).map(sugestao);
}

/** Detalhes de um filme, incluindo a coleção (franquia) e o id do IMDB. */
export async function detalhesFilme(tmdbId: number): Promise<FilmeTmdb> {
  const f = await chamar<FilmeBruto & { imdb_id?: string | null; belongs_to_collection?: { id: number; name: string } | null }>(
    `/movie/${tmdbId}`,
    {},
  );
  return {
    ...sugestao(f),
    imdb_id: f.imdb_id || null,
    colecao_tmdb_id: f.belongs_to_collection?.id ?? null,
    colecao_nome: f.belongs_to_collection?.name ?? null,
  };
}
