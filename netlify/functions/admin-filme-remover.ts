import type { Config, Context } from '@netlify/functions';
import { MENSAGEM_REMOVER } from '../../src/dominio/filmes';
import { avisarMudanca } from './_lib/aviso';
import { erro, erroInterno, json, metodoNaoPermitido } from './_lib/http';
import { listarFilmes } from './_lib/filmes';
import { bancoServidor } from './_lib/supabase';
import { votacaoDaSessao } from './_lib/votacao';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * DELETE /api/admin/:adminSlug/filmes/:filmeId  →  { filmes }
 * Remove o filme e renumera os outros sem buracos. Só antes de a votação abrir.
 */
export default async (req: Request, context: Context) => {
  if (req.method !== 'DELETE') return metodoNaoPermitido();
  try {
    const votacao = await votacaoDaSessao(req, context.params.adminSlug);
    if (!votacao) return erro(401, 'Digite a senha para entrar no painel.');

    // Atenção: funções da API nunca respondem 404. O Netlify trata 404 de função como
    // "endereço não existe" e tenta outras variações do endereço (.html, /index.html).
    const filmeId = context.params.filmeId;
    if (!filmeId || !UUID.test(filmeId)) return erro(400, MENSAGEM_REMOVER.filme_nao_encontrado);

    const { data, error } = await bancoServidor().rpc('remover_filme', { p_votacao_id: votacao.id, p_filme_id: filmeId });
    if (error) throw error;

    if (data !== 'ok') {
      // travada / filme_nao_encontrado / nao_encontrada: todos são "o estado mudou" (409).
      return erro(409, MENSAGEM_REMOVER[data as string] ?? 'Não foi possível remover.');
    }
    await avisarMudanca(votacao.slug);
    return json(200, { filmes: await listarFilmes(votacao.id) });
  } catch (e) {
    return erroInterno(e);
  }
};

export const config: Config = { path: '/api/admin/:adminSlug/filmes/:filmeId' };
