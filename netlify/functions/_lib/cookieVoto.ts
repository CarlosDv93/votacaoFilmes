/**
 * Cookie do votante (PLANO.md 3.3): é a trava principal de "um voto por pessoa, por rodada, no site".
 * Valor aleatório, sem nenhum dado pessoal. HttpOnly: o JavaScript da página não consegue ler nem trocar.
 */
import { gerarCodigo } from './slug';
import { lerCookie } from './sessao';

const NOME = 'votante';
const DURACAO_SEG = 60 * 60 * 24 * 365;

export function lerCookieVoto(req: Request): string | null {
  const v = lerCookie(req, NOME);
  return v && /^[a-z0-9]{24}$/.test(v) ? v : null;
}

export function novoCookieVoto(): { valor: string; cabecalho: string } {
  const valor = gerarCodigo(24);
  return { valor, cabecalho: `${NOME}=${valor}; Path=/; Max-Age=${DURACAO_SEG}; HttpOnly; Secure; SameSite=Lax` };
}
