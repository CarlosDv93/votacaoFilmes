import type { Config, Context } from '@netlify/functions';
import { EXTENSOES_SEG } from '../../src/config';
import { ErroRegra, iniciarVotacao } from '../../src/dominio/rodadas';
import { avisarMudanca } from './_lib/aviso';
import { erro, erroInterno, json, lerJson, metodoNaoPermitido } from './_lib/http';
import { listarFilmes } from './_lib/filmes';
import { aplicarPasso, avancar, lerSituacao, opcoesEscolhaManual } from './_lib/rodadas';
import { bancoServidor } from './_lib/supabase';
import { votacaoDaSessao } from './_lib/votacao';

/**
 * POST /api/admin/:adminSlug/acao  { acao, ... }
 *   { acao: 'abrir' }                    abre a votação (trava a lista)
 *   { acao: 'encerrar' }                 encerra a rodada em andamento agora
 *   { acao: 'estender', segundos: 60|30 }  soma tempo à rodada
 *   { acao: 'escolher', filme_id }       escolha manual do vencedor
 * Sempre responde { ok: true } e o painel relê o estado.
 */
export default async (req: Request, context: Context) => {
  if (req.method !== 'POST') return metodoNaoPermitido();
  try {
    const votacao = await votacaoDaSessao(req, context.params.adminSlug);
    if (!votacao) return erro(401, 'Digite a senha para entrar no painel.');

    const corpo = await lerJson(req);
    if (!corpo) return erro(400, 'Dados inválidos.');
    const banco = bancoServidor();

    switch (corpo.acao) {
      case 'abrir': {
        if (votacao.status !== 'rascunho') return erro(409, 'A votação já foi aberta.');
        const filmes = await listarFilmes(votacao.id);
        let passo;
        try {
          passo = iniciarVotacao(filmes.map((f) => f.id));
        } catch (e) {
          if (e instanceof ErroRegra) return erro(400, e.message);
          throw e;
        }
        const r = await aplicarPasso(votacao.id, 'rascunho', null, passo);
        if (r === 'lista_mudou') return erro(409, 'A lista de filmes mudou. Confira e tente de novo.');
        if (r !== 'ok') return erro(409, 'A votação já foi aberta.');
        await avisarMudanca(votacao.slug);
        return json(200, { ok: true });
      }

      case 'encerrar': {
        const { data, error } = await banco.rpc('encerrar_rodada_agora', { p_votacao_id: votacao.id });
        if (error) throw error;
        if (data !== 'ok') return erro(409, 'Não há rodada em andamento para encerrar.');
        await avancar(votacao.id);
        await avisarMudanca(votacao.slug);
        return json(200, { ok: true });
      }

      case 'estender': {
        const segundos = corpo.segundos;
        if (typeof segundos !== 'number' || !(EXTENSOES_SEG as readonly number[]).includes(segundos)) {
          return erro(400, 'Tempo inválido.');
        }
        const { data, error } = await banco.rpc('estender_rodada', { p_votacao_id: votacao.id, p_segundos: segundos });
        if (error) throw error;
        if (data !== 'ok') return erro(409, 'Não há rodada em andamento para estender.');
        await avisarMudanca(votacao.slug);
        return json(200, { ok: true });
      }

      case 'escolher': {
        if (votacao.status !== 'aguardando_escolha_manual') return erro(409, 'Não há escolha manual pendente.');
        const opcoes = opcoesEscolhaManual(await lerSituacao(votacao.id));
        if (typeof corpo.filme_id !== 'string' || !opcoes.includes(corpo.filme_id)) {
          return erro(400, 'Escolha um dos filmes empatados.');
        }
        const { data, error } = await banco
          .from('votacoes')
          .update({ status: 'finalizada', filme_vencedor_id: corpo.filme_id })
          .eq('id', votacao.id)
          .eq('status', 'aguardando_escolha_manual')
          .select('id');
        if (error) throw error;
        if (!data?.length) return erro(409, 'Não há escolha manual pendente.');
        await avisarMudanca(votacao.slug);
        return json(200, { ok: true });
      }

      default:
        return erro(400, 'Ação inválida.');
    }
  } catch (e) {
    return erroInterno(e);
  }
};

export const config: Config = { path: '/api/admin/:adminSlug/acao' };
