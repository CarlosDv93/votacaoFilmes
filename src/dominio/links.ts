/**
 * Regras do link público do chat: nome escolhido + código curto (ex.: filme-de-sexta-k7m2).
 * Usado no navegador (prévia) e no servidor (validação). O código curto é sempre gerado pelo servidor.
 */
import { LIMITES } from '../config';

/** Transforma um texto em nome de link: sem acentos, minúsculo, palavras separadas por "-". */
export function nomeParaLink(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '') // tira acentos
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, LIMITES.linkNomeMaxCaracteres)
    .replace(/-+$/g, '');
}

/** Devolve a mensagem de erro, ou null se o nome do link for válido (já normalizado). */
export function validarNomeLink(nome: string): string | null {
  if (nome.length < LIMITES.linkNomeMinCaracteres) return `O link precisa ter pelo menos ${LIMITES.linkNomeMinCaracteres} letras ou números.`;
  if (nome.length > LIMITES.linkNomeMaxCaracteres) return `O link pode ter no máximo ${LIMITES.linkNomeMaxCaracteres} caracteres.`;
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(nome)) return 'Use só letras, números e hífens.';
  return null;
}

/** Formato do link público completo (nome + "-" + código). */
export function linkPublicoValido(slug: string): boolean {
  return /^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) && slug.length >= 6 && slug.length <= 50;
}
