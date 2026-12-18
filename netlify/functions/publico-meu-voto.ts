import type { Config, Context } from '@netlify/functions';
import { lerCookieVoto, novoCookieVoto } from './_lib/cookieVoto';
import { erroInterno, json, metodoNaoPermitido } from './_lib/http';
import { bancoServidor } from './_lib/supabase';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * GET /api/v/:slug/meu-voto?rodada=<id>  →  { filme_id | null }
 * Diz se ESTE navegador já votou na rodada (para mostrar "voto registrado" depois de recarregar).
 * Também entrega o cookie do votante logo na primeira visita, para o voto já sair com ele.
 * Só devolve o voto do próprio navegador, nunca contagens.
 */
export default async (req: Request, _context: Context) => {
  if (req.method !== 'GET') return metodoNaoPermitido();
  try {
    const cookie = lerCookieVoto(req);
    if (!cookie) {
      const novo = novoCookieVoto();
      return json(200, { filme_id: null }, { 'set-cookie': novo.cabecalho });
    }

    const rodada = new URL(req.url).searchParams.get('rodada');
    if (!rodada || !UUID.test(rodada)) return json(200, { filme_id: null });

    const { data, error } = await bancoServidor()
      .from('votos')
      .select('filme_id')
      .eq('rodada_id', rodada)
      .eq('origem', 'site')
      .eq('cookie_id', cookie)
      .maybeSingle();
    if (error) throw error;
    return json(200, { filme_id: data?.filme_id ?? null });
  } catch (e) {
    return erroInterno(e);
  }
};

export const config: Config = { path: '/api/v/:slug/meu-voto' };
