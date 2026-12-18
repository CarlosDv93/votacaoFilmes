/** Regras de filmes (PLANO.md 3.2). Usadas no navegador e no servidor. */
import { LIMITES } from '../config';

/**
 * Chave para detectar filme repetido: sem acentos, minúsculo, símbolos viram espaço.
 * "Duna: Parte Dois" e "duna parte dois" têm a mesma chave.
 */
export function chaveTitulo(titulo: string): string {
  return titulo
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export type ResultadoValidacao = { ok: true; titulo: string; ano: number | null } | { ok: false; erro: string };

/** Valida um filme em texto livre. O ano é opcional. */
export function validarFilmeLivre(titulo: unknown, ano: unknown, anoAtual = new Date().getFullYear()): ResultadoValidacao {
  const t = typeof titulo === 'string' ? titulo.trim().replace(/\s+/g, ' ') : '';
  if (!t) return { ok: false, erro: 'Digite o nome do filme.' };
  if (t.length > LIMITES.tituloFilmeMaxCaracteres) return { ok: false, erro: `O nome pode ter no máximo ${LIMITES.tituloFilmeMaxCaracteres} caracteres.` };
  if (!chaveTitulo(t)) return { ok: false, erro: 'O nome precisa ter letras ou números.' };

  if (ano === null || ano === undefined || ano === '') return { ok: true, titulo: t, ano: null };
  const n = typeof ano === 'number' ? ano : typeof ano === 'string' && /^\d+$/.test(ano.trim()) ? Number(ano.trim()) : NaN;
  if (!Number.isInteger(n) || n < 1870 || n > anoAtual + 10) return { ok: false, erro: 'Ano inválido.' };
  return { ok: true, titulo: t, ano: n };
}

/** Mensagens para os resultados da função do banco. */
export const MENSAGEM_ADICIONAR: Record<string, string> = {
  travada: 'A votação já abriu: a lista de filmes está travada.',
  limite: `Limite de ${LIMITES.filmesMaxPorVotacao} filmes por votação.`,
  repetido: 'Esse filme já está na lista.',
  mesma_franquia: 'Já existe um filme dessa franquia na lista.',
  nao_encontrada: 'Votação não encontrada.',
};

export const MENSAGEM_REMOVER: Record<string, string> = {
  travada: 'A votação já abriu: a lista de filmes está travada.',
  filme_nao_encontrado: 'Esse filme não está mais na lista.',
  nao_encontrada: 'Votação não encontrada.',
};
