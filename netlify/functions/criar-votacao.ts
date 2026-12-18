import type { Config, Context } from '@netlify/functions';
import { LIMITES, SESSAO_ADMIN_DURACAO_SEG } from '../../src/config';
import { nomeParaLink, validarNomeLink } from '../../src/dominio/links';
import { ambiente } from './_lib/ambiente';
import { erro, erroInterno, json, lerJson, metodoNaoPermitido } from './_lib/http';
import { hashIp, obterIp } from './_lib/ip';
import { gerarHashSenha, validarSenhaNova } from './_lib/senha';
import { criarTokenSessao, montarCookieSessao } from './_lib/sessao';
import { gerarAdminSlug, gerarSlugPublico } from './_lib/slug';
import { bancoServidor } from './_lib/supabase';

/**
 * POST /api/votacoes  { nome, senha, link? }  →  { slug, admin_slug }
 * Cria a votação com dois links independentes:
 *   slug       = link do chat (nome escolhido + 4 caracteres aleatórios)
 *   admin_slug = link secreto do painel (16 caracteres aleatórios)
 * Guarda a senha com hash e já abre a sessão do painel (3.1).
 * Proteção contra abuso: no máximo LIMITES.criacoesPorIpPorHora votações novas por IP (em hash) por hora.
 * No servidor local de testes (netlify dev) o limite não vale, porque ali todas as chamadas têm o mesmo IP.
 */
export default async (req: Request, context: Context) => {
  if (req.method !== 'POST') return metodoNaoPermitido();
  try {
    const corpo = await lerJson(req);
    if (!corpo) return erro(400, 'Dados inválidos.');

    const nome = typeof corpo.nome === 'string' ? corpo.nome.trim() : '';
    if (!nome) return erro(400, 'Dê um nome para a votação.');
    if (nome.length > LIMITES.nomeMaxCaracteres) return erro(400, `O nome pode ter no máximo ${LIMITES.nomeMaxCaracteres} caracteres.`);

    // Nome do link: o escolhido, ou derivado do nome da votação. Sempre normalizado aqui no servidor.
    const linkEscolhido = typeof corpo.link === 'string' && corpo.link.trim() ? corpo.link : nome;
    const nomeLink = nomeParaLink(linkEscolhido);
    const problemaLink = validarNomeLink(nomeLink);
    if (problemaLink) return erro(400, problemaLink);

    const problemaSenha = validarSenhaNova(corpo.senha);
    if (problemaSenha) return erro(400, problemaSenha);
    const banco = bancoServidor();

    if (process.env.NETLIFY_DEV !== 'true') {
      const ip = obterIp(req, context);
      if (!ip) return erro(400, 'Não consegui identificar a sua conexão.');
      const { data: liberado, error } = await banco.rpc('registrar_criacao_votacao', {
        p_ip_hash: hashIp(ip, ambiente('IP_HASH_SALT')),
        p_limite: LIMITES.criacoesPorIpPorHora,
        p_janela_seg: 60 * 60,
      });
      if (error) throw error;
      if (!liberado) return erro(429, 'Muitas votações criadas a partir desta conexão. Tente de novo daqui a uma hora.');
    }

    const senhaHash = await gerarHashSenha(corpo.senha as string);

    // Tenta de novo se algum dos links já existir (raro: o código curto tem ~923 mil combinações).
    let votacao: { id: string; slug: string; admin_slug: string } | null = null;
    for (let tentativa = 0; tentativa < 5 && !votacao; tentativa++) {
      const { data, error } = await banco
        .from('votacoes')
        .insert({ slug: gerarSlugPublico(nomeLink), admin_slug: gerarAdminSlug(), nome })
        .select('id, slug, admin_slug')
        .single();
      if (!error) votacao = data;
      else if (error.code !== '23505') throw error; // 23505 = valor único repetido
    }
    if (!votacao) throw new Error('Não consegui gerar links únicos.');

    const { error: erroSenha } = await banco.from('votacoes_admin').insert({ votacao_id: votacao.id, senha_hash: senhaHash });
    if (erroSenha) {
      // Sem senha a votação ficaria inacessível: desfaz.
      await banco.from('votacoes').delete().eq('id', votacao.id);
      throw erroSenha;
    }

    const token = criarTokenSessao(votacao.id, ambiente('ADMIN_SESSION_SECRET'), SESSAO_ADMIN_DURACAO_SEG);
    return json(
      201,
      { slug: votacao.slug, admin_slug: votacao.admin_slug },
      { 'set-cookie': montarCookieSessao(votacao.id, token, SESSAO_ADMIN_DURACAO_SEG) },
    );
  } catch (e) {
    return erroInterno(e);
  }
};

export const config: Config = { path: '/api/votacoes' };
