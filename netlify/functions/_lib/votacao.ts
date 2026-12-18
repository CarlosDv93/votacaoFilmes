import { bancoServidor } from './supabase';
import { adminSlugValido } from './slug';
import { ambiente } from './ambiente';
import { lerCookie, nomeCookieSessao, sessaoValida } from './sessao';
import { linkPublicoValido } from '../../../src/dominio/links';

/** Dados públicos de uma votação. NUNCA inclui a senha nem o link do painel. */
export interface VotacaoPublica {
  id: string;
  slug: string;
  nome: string;
  status: 'rascunho' | 'em_andamento' | 'aguardando_escolha_manual' | 'finalizada';
  placar_ao_vivo: boolean;
  filme_vencedor_id: string | null;
  criado_em: string;
}

/** O que o painel recebe: os dados públicos + o link secreto do painel. */
export interface VotacaoAdmin extends VotacaoPublica {
  admin_slug: string;
}

const COLUNAS_PUBLICAS = 'id, slug, nome, status, placar_ao_vivo, filme_vencedor_id, criado_em';
const COLUNAS_ADMIN = `${COLUNAS_PUBLICAS}, admin_slug`;

/** Para as telas públicas (voto, overlay): busca pelo link do chat. */
export async function buscarVotacaoPublica(slug: string | undefined): Promise<VotacaoPublica | null> {
  if (!slug || !linkPublicoValido(slug)) return null;
  const { data, error } = await bancoServidor().from('votacoes').select(COLUNAS_PUBLICAS).eq('slug', slug).maybeSingle();
  if (error) throw error;
  return data as VotacaoPublica | null;
}

/** Para o painel: busca SÓ pelo link secreto do painel (o link do chat não abre o painel). */
export async function buscarVotacaoPorAdminSlug(adminSlug: string | undefined): Promise<VotacaoAdmin | null> {
  if (!adminSlug || !adminSlugValido(adminSlug)) return null;
  const { data, error } = await bancoServidor().from('votacoes').select(COLUNAS_ADMIN).eq('admin_slug', adminSlug).maybeSingle();
  if (error) throw error;
  return data as VotacaoAdmin | null;
}

/**
 * Para endpoints do painel: devolve a votação SÓ se houver uma sessão válida para ELA (3.12).
 * Devolve null em qualquer outro caso (votação inexistente, sem cookie, cookie de outra votação, expirado).
 */
export async function votacaoDaSessao(req: Request, adminSlug: string | undefined): Promise<VotacaoAdmin | null> {
  const votacao = await buscarVotacaoPorAdminSlug(adminSlug);
  if (!votacao) return null;
  const token = lerCookie(req, nomeCookieSessao(votacao.id));
  return sessaoValida(token, votacao.id, ambiente('ADMIN_SESSION_SECRET')) ? votacao : null;
}
