import type { Config, Context } from '@netlify/functions';
import { montarEstado } from './_lib/estado';
import { erroInterno, json, metodoNaoPermitido } from './_lib/http';
import { buscarVotacaoPublica } from './_lib/votacao';

/**
 * GET /api/v/:slug/estado — o que a tela pública (e o overlay) mostram.
 * Igual para todo mundo (não depende de cookie), então fica 1 segundo no cache do Netlify:
 * com 75 pessoas consultando a cada 3 s, o banco recebe ~1 consulta por segundo em vez de 25.
 * Voto secreto: nada de contagem por filme da rodada em andamento, só o total.
 * Nunca devolve o link do painel.
 */
export default async (req: Request, context: Context) => {
  if (req.method !== 'GET') return metodoNaoPermitido();
  try {
    const votacao = await buscarVotacaoPublica(context.params.slug);
    // 200 com "encontrada: false" (e não 404): o Netlify trata 404 de função como "tente outro endereço".
    if (!votacao) return json(200, { encontrada: false });

    const estado = await montarEstado(votacao.id);
    return json(
      200,
      {
        encontrada: true,
        votacao: { slug: votacao.slug, nome: votacao.nome, status: votacao.status, filme_vencedor_id: votacao.filme_vencedor_id },
        filmes: estado.filmes,
        rodada: estado.rodada,
        total_votos: estado.total_votos,
        ultimo_resultado: estado.ultimo_resultado,
      },
      { 'netlify-cdn-cache-control': 'public, max-age=1, stale-while-revalidate=1' },
    );
  } catch (e) {
    return erroInterno(e);
  }
};

export const config: Config = { path: '/api/v/:slug/estado' };
