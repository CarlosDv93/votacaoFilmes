/** Chamadas às funções do servidor. O navegador nunca decide nada sozinho: só pede e mostra. */
import { sincronizar } from './relogio';

export type StatusVotacao = 'rascunho' | 'em_andamento' | 'aguardando_escolha_manual' | 'finalizada';

export interface Votacao {
  id: string;
  /** Link público do chat (nome escolhido + código curto). */
  slug: string;
  nome: string;
  status: StatusVotacao;
  placar_ao_vivo: boolean;
  filme_vencedor_id: string | null;
  criado_em: string;
}

/** O que só o painel recebe: inclui o link secreto do painel. */
export interface VotacaoAdmin extends Votacao {
  admin_slug: string;
}

export interface Filme {
  id: string;
  /** Número fixo mostrado na tela (1, 2, 3…). */
  numero: number;
  titulo: string;
  ano: number | null;
  poster_url: string | null;
  texto_livre: boolean;
}

/** Sugestão da busca na TMDB. */
export interface SugestaoTmdb {
  tmdb_id: number;
  titulo: string;
  titulo_original: string | null;
  ano: number | null;
  poster_url: string | null;
}

export type TipoRodada = 'inicial' | 'desempate' | 'sem_votos';

export type Apuracao = { tipo: 'vencedor'; filmeId: string } | { tipo: 'empate'; filmeIds: string[] } | { tipo: 'zero_votos' };

export interface ResultadoRodada {
  rodada_id: string;
  numero: number;
  tipo: TipoRodada;
  votos: { filme_id: string; votos: number }[];
  apuracao: Apuracao;
}

export interface EstadoAdmin {
  votacao: VotacaoAdmin;
  filmes: Filme[];
  rodada: { id: string; numero: number; tipo: TipoRodada; inicia_em: string; termina_em: string; filme_ids: string[] } | null;
  total_votos: number | null;
  ultimo_resultado: ResultadoRodada | null;
  opcoes_escolha: string[];
  /** Hora do servidor, para corrigir relógio errado do aparelho. */
  agora: string;
}

/** O que a tela pública recebe (igual para todos; nunca traz o link do painel nem contagem da rodada em andamento). */
export type EstadoPublico =
  | { encontrada: false; agora: string }
  | {
      encontrada: true;
      votacao: { slug: string; nome: string; status: StatusVotacao; filme_vencedor_id: string | null };
      filmes: Filme[];
      rodada: EstadoAdmin['rodada'];
      total_votos: number | null;
      ultimo_resultado: ResultadoRodada | null;
      agora: string;
    };

export type AcaoAdmin = { acao: 'abrir' } | { acao: 'encerrar' } | { acao: 'estender'; segundos: number } | { acao: 'escolher'; filme_id: string };

export class ErroApi extends Error {
  constructor(public status: number, mensagem: string) {
    super(mensagem);
  }
}

async function chamar<T>(caminho: string, opcoes: RequestInit = {}): Promise<T> {
  let resposta: Response;
  try {
    resposta = await fetch(caminho, {
      ...opcoes,
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json', ...opcoes.headers },
    });
  } catch {
    throw new ErroApi(0, 'Sem conexão com o servidor. Confira a sua internet.');
  }
  const dados = await resposta.json().catch(() => ({}));
  sincronizar(dados.agora);
  if (!resposta.ok) throw new ErroApi(resposta.status, dados.erro ?? 'Algo deu errado.');
  return dados as T;
}

const enc = encodeURIComponent;

export const api = {
  criarVotacao: (nome: string, senha: string, link: string) =>
    chamar<{ slug: string; admin_slug: string }>('/api/votacoes', { method: 'POST', body: JSON.stringify({ nome, senha, link }) }),

  sessaoAdmin: (adminSlug: string) => chamar<{ votacao: VotacaoAdmin }>(`/api/admin/${enc(adminSlug)}/sessao`),

  entrarAdmin: (adminSlug: string, senha: string) =>
    chamar<{ votacao: VotacaoAdmin }>(`/api/admin/${enc(adminSlug)}/entrar`, { method: 'POST', body: JSON.stringify({ senha }) }),

  listarFilmes: (adminSlug: string) => chamar<{ filmes: Filme[] }>(`/api/admin/${enc(adminSlug)}/filmes`),

  adicionarFilmeLivre: (adminSlug: string, titulo: string, ano: string) =>
    chamar<{ filmes: Filme[] }>(`/api/admin/${enc(adminSlug)}/filmes`, { method: 'POST', body: JSON.stringify({ titulo, ano }) }),

  buscarTmdb: (adminSlug: string, q: string) =>
    chamar<{ resultados: SugestaoTmdb[] }>(`/api/admin/${enc(adminSlug)}/tmdb?q=${enc(q)}`),

  adicionarFilmeTmdb: (adminSlug: string, tmdbId: number) =>
    chamar<{ filmes: Filme[] }>(`/api/admin/${enc(adminSlug)}/filmes`, { method: 'POST', body: JSON.stringify({ tmdb_id: tmdbId }) }),

  removerFilme: (adminSlug: string, filmeId: string) =>
    chamar<{ filmes: Filme[] }>(`/api/admin/${enc(adminSlug)}/filmes/${enc(filmeId)}`, { method: 'DELETE' }),

  estadoAdmin: (adminSlug: string) => chamar<EstadoAdmin>(`/api/admin/${enc(adminSlug)}/estado`),

  acaoAdmin: (adminSlug: string, acao: AcaoAdmin) =>
    chamar<{ ok: true }>(`/api/admin/${enc(adminSlug)}/acao`, { method: 'POST', body: JSON.stringify(acao) }),

  estadoPublico: (slug: string) => chamar<EstadoPublico>(`/api/v/${enc(slug)}/estado`),

  /** Se este navegador já votou na rodada. Na primeira visita, também entrega o cookie do votante. */
  meuVoto: (slug: string, rodadaId?: string) =>
    chamar<{ filme_id: string | null }>(`/api/v/${enc(slug)}/meu-voto${rodadaId ? `?rodada=${enc(rodadaId)}` : ''}`),

  votar: (slug: string, filmeId: string) =>
    chamar<{ ok: true; rodada_id: string; filme_id: string }>(`/api/v/${enc(slug)}/votar`, { method: 'POST', body: JSON.stringify({ filme_id: filmeId }) }),

  /** Qualquer tela chama quando o cronômetro zera; o servidor decide se fecha. */
  fecharRodada: (slug: string) => chamar<{ ok: true }>(`/api/v/${enc(slug)}/fechar-rodada`, { method: 'POST' }),

  sairAdmin: (adminSlug: string) => chamar<{ ok: true }>(`/api/admin/${enc(adminSlug)}/sair`, { method: 'POST' }),
};
