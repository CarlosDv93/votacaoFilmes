import type { Config, Context } from '@netlify/functions';
import { LIMITES, SESSAO_ADMIN_DURACAO_SEG } from '../../src/config';
import { ambiente } from './_lib/ambiente';
import { erro, erroInterno, json, lerJson, metodoNaoPermitido } from './_lib/http';
import { hashIp, obterIp } from './_lib/ip';
import { conferirSenha } from './_lib/senha';
import { criarTokenSessao, montarCookieSessao } from './_lib/sessao';
import { bancoServidor } from './_lib/supabase';
import { buscarVotacaoPorAdminSlug } from './_lib/votacao';

// Mesma mensagem para senha errada e para votação inexistente (3.1).
const MSG_ERRO = 'Senha incorreta ou votação não encontrada.';
const MSG_BLOQUEIO = 'Muitas tentativas erradas. Tente de novo em alguns minutos.';

// Hash qualquer, para gastar o mesmo tempo quando a votação não existe (não revela quais links existem).
const HASH_FALSO = '$2a$10$V5HShyxpbbWWtIKBii9eJuZeTCXSowE/YQExnc6p.to6RyoBbBNPy';

/**
 * POST /api/admin/:adminSlug/entrar  { senha }
 * Confere a senha com limite de tentativas por votação + IP em hash (3.1) e abre a sessão do painel.
 */
export default async (req: Request, context: Context) => {
  if (req.method !== 'POST') return metodoNaoPermitido();
  try {
    const corpo = await lerJson(req);
    const senha = typeof corpo?.senha === 'string' ? corpo.senha : '';
    if (!senha || senha.length > 72) return erro(401, MSG_ERRO);

    const ip = obterIp(req, context);
    if (!ip) return erro(400, 'Não consegui identificar a sua conexão.');
    const ipHash = hashIp(ip, ambiente('IP_HASH_SALT'));

    const votacao = await buscarVotacaoPorAdminSlug(context.params.adminSlug);
    if (!votacao) {
      await conferirSenha(senha, HASH_FALSO);
      return erro(401, MSG_ERRO);
    }

    const banco = bancoServidor();

    // Já bloqueado? Nem confere a senha.
    const { data: tentativa, error: erroTentativa } = await banco
      .from('tentativas_senha')
      .select('bloqueado_ate')
      .eq('votacao_id', votacao.id)
      .eq('ip_hash', ipHash)
      .maybeSingle();
    if (erroTentativa) throw erroTentativa;
    if (tentativa?.bloqueado_ate && new Date(tentativa.bloqueado_ate).getTime() > Date.now()) {
      return erro(429, MSG_BLOQUEIO);
    }

    const { data: admin, error: erroAdmin } = await banco
      .from('votacoes_admin')
      .select('senha_hash')
      .eq('votacao_id', votacao.id)
      .single();
    if (erroAdmin) throw erroAdmin;

    if (!(await conferirSenha(senha, admin.senha_hash))) {
      const { data: bloqueadoAte, error } = await banco.rpc('registrar_erro_senha', {
        p_votacao_id: votacao.id,
        p_ip_hash: ipHash,
        p_max_erros: LIMITES.errosSenhaMax,
        p_bloqueio_seg: LIMITES.bloqueioSenhaSeg,
      });
      if (error) throw error;
      return bloqueadoAte ? erro(429, MSG_BLOQUEIO) : erro(401, MSG_ERRO);
    }

    // Senha certa: zera as tentativas deste IP e abre a sessão.
    await banco.from('tentativas_senha').delete().eq('votacao_id', votacao.id).eq('ip_hash', ipHash);
    const token = criarTokenSessao(votacao.id, ambiente('ADMIN_SESSION_SECRET'), SESSAO_ADMIN_DURACAO_SEG);
    return json(200, { votacao }, { 'set-cookie': montarCookieSessao(votacao.id, token, SESSAO_ADMIN_DURACAO_SEG) });
  } catch (e) {
    return erroInterno(e);
  }
};

export const config: Config = { path: '/api/admin/:adminSlug/entrar' };
