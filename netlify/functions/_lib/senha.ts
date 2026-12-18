import bcrypt from 'bcryptjs';
import { LIMITES } from '../../../src/config';

const CUSTO_BCRYPT = 10;

/** Devolve a mensagem de erro, ou null se a senha for aceitável. */
export function validarSenhaNova(senha: unknown): string | null {
  if (typeof senha !== 'string') return 'Senha inválida.';
  if (senha.length < LIMITES.senhaMinCaracteres) return `A senha precisa ter pelo menos ${LIMITES.senhaMinCaracteres} caracteres.`;
  if (senha.length > 72) return 'A senha pode ter no máximo 72 caracteres.'; // limite do bcrypt
  return null;
}

export function gerarHashSenha(senha: string): Promise<string> {
  return bcrypt.hash(senha, CUSTO_BCRYPT);
}

export function conferirSenha(senha: string, hash: string): Promise<boolean> {
  return bcrypt.compare(senha, hash);
}
