/**
 * Avisa as telas que o estado de uma votação mudou (PLANO.md 3.8 e 3.12).
 * Usa o Broadcast do Supabase Realtime pela API HTTP, no canal público "votacao:<slug>".
 * A mensagem NÃO carrega dados: só diz "mudou", e cada tela busca o estado de novo no servidor.
 * Assim, nenhum dado secreto passa pelo Realtime, e uma mensagem falsa no canal não engana ninguém.
 * É "melhor esforço": se falhar, as telas ainda se atualizam pelo polling.
 */
import { ambiente } from './ambiente';

export function canalDaVotacao(slug: string): string {
  return `votacao:${slug}`;
}

export async function avisarMudanca(slug: string): Promise<void> {
  try {
    const resposta = await fetch(`${ambiente('SUPABASE_URL')}/realtime/v1/api/broadcast`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', apikey: ambiente('SUPABASE_SECRET_KEY') },
      body: JSON.stringify({ messages: [{ topic: canalDaVotacao(slug), event: 'mudou', payload: {}, private: false }] }),
      signal: AbortSignal.timeout(3000),
    });
    if (!resposta.ok) console.error('[aviso] Broadcast respondeu', resposta.status, await resposta.text().catch(() => ''));
  } catch (e) {
    console.error('[aviso] falhou:', (e as Error).message);
  }
}
