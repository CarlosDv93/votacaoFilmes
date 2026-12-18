import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Sessão temporária do painel da streamer (PLANO.md, 3.1 e 3.12).
 * Token = base64url(payload) + "." + HMAC-SHA256(payload). O payload amarra a sessão a UMA votação.
 */
interface Payload {
  v: string; // votacao_id
  exp: number; // expiração em segundos desde 1970 (UTC)
}

function assinar(dados: string, segredo: string): string {
  return createHmac('sha256', segredo).update(dados).digest('base64url');
}

function conferirSegredo(segredo: string): void {
  if (!segredo || segredo.length < 32) throw new Error('ADMIN_SESSION_SECRET ausente ou curto demais (mínimo 32 caracteres).');
}

export function criarTokenSessao(votacaoId: string, segredo: string, duracaoSeg: number, agoraMs = Date.now()): string {
  conferirSegredo(segredo);
  const payload: Payload = { v: votacaoId, exp: Math.floor(agoraMs / 1000) + duracaoSeg };
  const dados = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${dados}.${assinar(dados, segredo)}`;
}

/** Confere assinatura, validade e se a sessão é desta votação (nunca só a existência do cookie). */
export function sessaoValida(token: string | null | undefined, votacaoId: string, segredo: string, agoraMs = Date.now()): boolean {
  conferirSegredo(segredo);
  if (!token) return false;
  const [dados, assinatura, sobra] = token.split('.');
  if (!dados || !assinatura || sobra !== undefined) return false;

  const esperada = Buffer.from(assinar(dados, segredo));
  const recebida = Buffer.from(assinatura);
  if (esperada.length !== recebida.length || !timingSafeEqual(esperada, recebida)) return false;

  try {
    const payload = JSON.parse(Buffer.from(dados, 'base64url').toString()) as Payload;
    return payload.v === votacaoId && typeof payload.exp === 'number' && payload.exp > Math.floor(agoraMs / 1000);
  } catch {
    return false;
  }
}

/** Um cookie por votação, para a streamer poder ter mais de um painel aberto. */
export function nomeCookieSessao(votacaoId: string): string {
  return `adm_${votacaoId.replace(/[^a-zA-Z0-9]/g, '')}`;
}

export function montarCookieSessao(votacaoId: string, token: string, duracaoSeg: number): string {
  return `${nomeCookieSessao(votacaoId)}=${token}; Path=/; Max-Age=${duracaoSeg}; HttpOnly; Secure; SameSite=Strict`;
}

export function lerCookie(req: Request, nome: string): string | null {
  const cabecalho = req.headers.get('cookie');
  if (!cabecalho) return null;
  for (const parte of cabecalho.split(';')) {
    const [k, ...v] = parte.trim().split('=');
    if (k === nome) return v.join('=');
  }
  return null;
}
