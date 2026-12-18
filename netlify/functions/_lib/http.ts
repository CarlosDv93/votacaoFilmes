/** Respostas JSON padronizadas. Todas levam a hora do servidor, para as telas corrigirem relógio errado (3.8). */
export function json(status: number, corpo: Record<string, unknown>, cabecalhos: HeadersInit = {}): Response {
  const headers = new Headers(cabecalhos);
  headers.set('content-type', 'application/json; charset=utf-8');
  headers.set('cache-control', 'no-store');
  return new Response(JSON.stringify({ ...corpo, agora: new Date().toISOString() }), { status, headers });
}

export const erro = (status: number, mensagem: string, cabecalhos?: HeadersInit) => json(status, { erro: mensagem }, cabecalhos);

export const metodoNaoPermitido = () => erro(405, 'Método não permitido.');

/** Lê o corpo JSON com limite de tamanho. Devolve null se for inválido. */
export async function lerJson(req: Request, limiteBytes = 4096): Promise<Record<string, unknown> | null> {
  const texto = await req.text();
  if (texto.length > limiteBytes) return null;
  try {
    const dados = JSON.parse(texto);
    return dados && typeof dados === 'object' && !Array.isArray(dados) ? dados : null;
  } catch {
    return null;
  }
}

/** Mensagem genérica para erro inesperado. O detalhe vai só para o log do servidor. */
export function erroInterno(e: unknown): Response {
  console.error('[erro interno]', e);
  return erro(500, 'Algo deu errado. Tente de novo em instantes.');
}
