import type { Config, Context } from '@netlify/functions';
import { LIMITES } from '../../src/config';
import { ambiente } from './_lib/ambiente';
import { lerCookieVoto, novoCookieVoto } from './_lib/cookieVoto';
import { erro, erroInterno, json, lerJson, metodoNaoPermitido } from './_lib/http';
import { hashIp, obterIp } from './_lib/ip';
import { bancoServidor } from './_lib/supabase';
import { buscarVotacaoPublica } from './_lib/votacao';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const MENSAGENS: Record<string, [number, string]> = {
  fora_do_tempo: [409, 'A rodada não está aberta para votos agora.'],
  filme_invalido: [400, 'Esse filme não está nesta rodada.'],
  ja_votou: [409, 'Você já votou nesta rodada.'],
  limite_ip: [429, 'Muitos votos saindo da mesma conexão nesta rodada.'],
};

const foraDoTempo = () => json(409, { erro: MENSAGENS.fora_do_tempo[1], codigo: 'fora_do_tempo' });

/**
 * POST /api/v/:slug/votar  { filme_id }
 * Voto pelo site (PLANO.md 3.3). O servidor valida tudo:
 *   - um voto por cookie por rodada (trava principal);
 *   - até N votos por IP (em hash) por rodada, conferido de forma atômica no banco;
 *   - só dentro do horário da rodada (o relógio do banco é a verdade).
 * Sem cookie (navegador bloqueando), o voto NÃO é aceito: a tela pede para liberar cookies.
 */
export default async (req: Request, context: Context) => {
  if (req.method !== 'POST') return metodoNaoPermitido();
  try {
    const cookie = lerCookieVoto(req);
    if (!cookie) {
      const novo = novoCookieVoto();
      return json(428, { erro: 'Seu navegador está bloqueando cookies. Libere os cookies deste site para votar.', codigo: 'sem_cookie' }, { 'set-cookie': novo.cabecalho });
    }

    const corpo = await lerJson(req);
    const filmeId = corpo?.filme_id;
    if (typeof filmeId !== 'string' || !UUID.test(filmeId)) return erro(400, 'Voto inválido.');

    const ip = obterIp(req, context);
    if (!ip) return erro(400, 'Não consegui identificar a sua conexão.');

    const votacao = await buscarVotacaoPublica(context.params.slug);
    if (!votacao || votacao.status !== 'em_andamento') return foraDoTempo();

    const banco = bancoServidor();
    const { data: rodada, error: erroRodada } = await banco
      .from('rodadas')
      .select('id')
      .eq('votacao_id', votacao.id)
      .neq('status', 'encerrada')
      .maybeSingle();
    if (erroRodada) throw erroRodada;
    if (!rodada) return foraDoTempo();

    const { data, error } = await banco.rpc('registrar_voto_site', {
      p_rodada_id: rodada.id,
      p_filme_id: filmeId,
      p_ip_hash: hashIp(ip, ambiente('IP_HASH_SALT')),
      p_cookie_id: cookie,
      p_limite_ip: LIMITES.votosPorIpPorRodada,
    });
    if (error) throw error;

    if (data !== 'ok') {
      const [status, mensagem] = MENSAGENS[data as string] ?? [400, 'Voto não registrado.'];
      return json(status, { erro: mensagem, codigo: data });
    }
    return json(201, { ok: true, rodada_id: rodada.id, filme_id: filmeId });
  } catch (e) {
    return erroInterno(e);
  }
};

export const config: Config = { path: '/api/v/:slug/votar' };
