import type { Config, Context } from '@netlify/functions';
import { avisarMudanca } from './_lib/aviso';
import { montarEstado } from './_lib/estado';
import { erro, erroInterno, json, metodoNaoPermitido } from './_lib/http';
import { avancar } from './_lib/rodadas';
import { buscarVotacaoPorAdminSlug, votacaoDaSessao } from './_lib/votacao';

/**
 * GET /api/admin/:adminSlug/estado
 * Tudo o que o painel precisa: votação, filmes, rodada atual, total de votos, último resultado
 * e opções de escolha manual. Antes, faz a votação andar se o tempo da rodada acabou.
 * A streamer vê o total ("N votos") mas não a divisão por filme durante a rodada (voto secreto, 3.5).
 */
export default async (req: Request, context: Context) => {
  if (req.method !== 'GET') return metodoNaoPermitido();
  try {
    let votacao = await votacaoDaSessao(req, context.params.adminSlug);
    if (!votacao) return erro(401, 'Digite a senha para entrar no painel.');

    if (votacao.status === 'em_andamento' && (await avancar(votacao.id))) {
      await avisarMudanca(votacao.slug);
      votacao = (await buscarVotacaoPorAdminSlug(votacao.admin_slug))!;
    }

    return json(200, { votacao, ...(await montarEstado(votacao.id)) });
  } catch (e) {
    return erroInterno(e);
  }
};

export const config: Config = { path: '/api/admin/:adminSlug/estado' };
