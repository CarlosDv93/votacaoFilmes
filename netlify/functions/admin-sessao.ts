import type { Config, Context } from '@netlify/functions';
import { erro, erroInterno, json, metodoNaoPermitido } from './_lib/http';
import { votacaoDaSessao } from './_lib/votacao';

/**
 * GET /api/admin/:adminSlug/sessao  →  { votacao } ou 401
 * O painel chama ao abrir, para saber se precisa pedir a senha.
 */
export default async (req: Request, context: Context) => {
  if (req.method !== 'GET') return metodoNaoPermitido();
  try {
    const votacao = await votacaoDaSessao(req, context.params.adminSlug);
    return votacao ? json(200, { votacao }) : erro(401, 'Digite a senha para entrar no painel.');
  } catch (e) {
    return erroInterno(e);
  }
};

export const config: Config = { path: '/api/admin/:adminSlug/sessao' };
