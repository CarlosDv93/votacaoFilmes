import { createHmac } from 'node:crypto';

/**
 * Lê o IP real do visitante (PLANO.md, 3.11).
 * Usa `context.ip` das Netlify Functions v2; o cabeçalho `x-nf-client-connection-ip` é a reserva.
 * NUNCA usa `x-forwarded-for` bruto, que pode ser forjado.
 */
export function obterIp(req: Request, context: { ip?: string }): string | null {
  const ip = context.ip?.trim() || req.headers.get('x-nf-client-connection-ip')?.trim();
  return ip ? ip : null;
}

/**
 * Hash do IP com HMAC-SHA256 e o sal como chave secreta (PLANO.md, 3.12).
 * O IP puro nunca é guardado.
 */
export function hashIp(ip: string, sal: string): string {
  if (!sal || sal.length < 16) throw new Error('IP_HASH_SALT ausente ou curto demais (mínimo 16 caracteres).');
  return createHmac('sha256', sal).update(ip.trim().toLowerCase()).digest('hex');
}
