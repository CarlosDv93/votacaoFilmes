import { randomBytes } from 'node:crypto';
import { LIMITES } from '../../../src/config';

/** Sem caracteres que se confundem (0/o, 1/l/i), para ler e digitar sem erro. */
const ALFABETO = 'abcdefghjkmnpqrstuvwxyz23456789';

/** Código aleatório criptográfico, sem viés na distribuição. */
export function gerarCodigo(tamanho: number): string {
  if (tamanho < 1) throw new Error('Tamanho inválido.');
  // Descarta bytes acima do maior múltiplo do alfabeto para não enviesar.
  const limite = 256 - (256 % ALFABETO.length);
  let codigo = '';
  while (codigo.length < tamanho) {
    for (const byte of randomBytes(tamanho * 2)) {
      if (byte < limite) codigo += ALFABETO[byte % ALFABETO.length];
      if (codigo.length === tamanho) break;
    }
  }
  return codigo;
}

/** Link SECRETO do painel: só aleatoriedade, sem relação com o link do chat. */
export function gerarAdminSlug(): string {
  if (LIMITES.adminSlugTamanho < 16) throw new Error('O código do painel precisa ter pelo menos 16 caracteres.');
  return gerarCodigo(LIMITES.adminSlugTamanho);
}

/** Link PÚBLICO do chat: nome escolhido (já validado) + código curto. */
export function gerarSlugPublico(nomeLink: string): string {
  return `${nomeLink}-${gerarCodigo(LIMITES.linkSufixoTamanho)}`;
}

export function adminSlugValido(slug: string): boolean {
  return /^[a-z0-9]{16,40}$/.test(slug);
}
