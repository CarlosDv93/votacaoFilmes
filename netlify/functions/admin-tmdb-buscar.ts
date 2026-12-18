import type { Config, Context } from '@netlify/functions';
import { erro, erroInterno, json, metodoNaoPermitido } from './_lib/http';
import { buscarFilmes, ErroTmdb } from './_lib/tmdb';
import { votacaoDaSessao } from './_lib/votacao';

/**
 * GET /api/admin/:adminSlug/tmdb?q=nome  →  { resultados }
 * Só para quem está no painel (a chave da TMDB nunca vai ao navegador).
 * Se a TMDB falhar, responde 502 e o painel oferece o texto livre (3.12).
 */
export default async (req: Request, context: Context) => {
  if (req.method !== 'GET') return metodoNaoPermitido();
  try {
    const votacao = await votacaoDaSessao(req, context.params.adminSlug);
    if (!votacao) return erro(401, 'Digite a senha para entrar no painel.');

    const q = (new URL(req.url).searchParams.get('q') ?? '').trim().slice(0, 100);
    if (q.length < 2) return json(200, { resultados: [] });

    try {
      return json(200, { resultados: await buscarFilmes(q) });
    } catch (e) {
      if (e instanceof ErroTmdb) {
        console.error('[tmdb]', e.message);
        return erro(502, 'A busca da TMDB não está respondendo agora. Use o texto livre.');
      }
      throw e;
    }
  } catch (e) {
    return erroInterno(e);
  }
};

export const config: Config = { path: '/api/admin/:adminSlug/tmdb' };
