import type { Config, Context } from '@netlify/functions';
import { erroInterno, json, metodoNaoPermitido } from './_lib/http';
import { buscarVotacaoPorAdminSlug } from './_lib/votacao';
import { nomeCookieSessao } from './_lib/sessao';

/** POST /api/admin/:adminSlug/sair — apaga o cookie da sessão desta votação. */
export default async (req: Request, context: Context) => {
  if (req.method !== 'POST') return metodoNaoPermitido();
  try {
    const votacao = await buscarVotacaoPorAdminSlug(context.params.adminSlug);
    const cabecalhos: HeadersInit = votacao
      ? { 'set-cookie': `${nomeCookieSessao(votacao.id)}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict` }
      : {};
    return json(200, { ok: true }, cabecalhos);
  } catch (e) {
    return erroInterno(e);
  }
};

export const config: Config = { path: '/api/admin/:adminSlug/sair' };
