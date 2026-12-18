import type { Config, Context } from '@netlify/functions';
import { avisarMudanca } from './_lib/aviso';
import { erroInterno, json, metodoNaoPermitido } from './_lib/http';
import { avancar } from './_lib/rodadas';
import { buscarVotacaoPublica } from './_lib/votacao';

/**
 * POST /api/v/:slug/fechar-rodada
 * Chamado por QUALQUER tela (público, painel, overlay) quando o cronômetro chega a zero (3.4).
 * Idempotente: o servidor confere a hora e só fecha/avança uma vez, mesmo com muitas chamadas juntas.
 * Não revela nada: responde sempre { ok: true } (mesmo para link inexistente).
 */
export default async (req: Request, context: Context) => {
  if (req.method !== 'POST') return metodoNaoPermitido();
  try {
    const votacao = await buscarVotacaoPublica(context.params.slug);
    if (votacao?.status === 'em_andamento' && (await avancar(votacao.id))) await avisarMudanca(votacao.slug);
    return json(200, { ok: true });
  } catch (e) {
    return erroInterno(e);
  }
};

export const config: Config = { path: '/api/v/:slug/fechar-rodada' };
