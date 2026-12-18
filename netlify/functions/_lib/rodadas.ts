/**
 * Motor das rodadas no servidor (PLANO.md 3.4).
 * A decisão vem de src/dominio/rodadas.ts (testado). Aqui só lemos o banco e aplicamos o passo.
 * Tudo é idempotente e se recupera sozinho: o próximo passo é sempre recalculado a partir
 * dos votos guardados, então chamar de novo (ou de várias telas ao mesmo tempo) é seguro.
 */
import { TRANSICAO } from '../../../src/config';
import { apurarRodada, proximoPasso, type Apuracao, type ProximoPasso, type RodadaEncerrada, type TipoRodada } from '../../../src/dominio/rodadas';
import { bancoServidor } from './supabase';

export interface RodadaBanco {
  id: string;
  numero: number;
  tipo: TipoRodada;
  inicia_em: string;
  termina_em: string;
  status: 'agendada' | 'aberta' | 'encerrada';
}

export interface ResultadoRodada {
  rodada_id: string;
  numero: number;
  tipo: TipoRodada;
  /** Votos por filme, na ordem dos números dos filmes. */
  votos: { filme_id: string; votos: number }[];
  apuracao: Apuracao;
}

export interface SituacaoVotacao {
  status: string;
  rodadas: RodadaBanco[];
  /** Filmes de cada rodada, na ordem dos números. */
  filmesDaRodada: Map<string, string[]>;
  /** Resultado de cada rodada ENCERRADA, em ordem. */
  resultados: ResultadoRodada[];
}

/** Lê a situação completa (rodadas, filmes e contagem) de uma votação. */
export async function lerSituacao(votacaoId: string): Promise<SituacaoVotacao> {
  const banco = bancoServidor();
  const [v, r, f, c] = await Promise.all([
    banco.from('votacoes').select('status').eq('id', votacaoId).single(),
    banco.from('rodadas').select('id, numero, tipo, inicia_em, termina_em, status').eq('votacao_id', votacaoId).order('numero'),
    banco.from('filmes').select('id, numero').eq('votacao_id', votacaoId),
    banco.rpc('contagem_votacao', { p_votacao_id: votacaoId }),
  ]);
  for (const x of [v, r, f, c]) if (x.error) throw x.error;

  const numeroDoFilme = new Map((f.data as { id: string; numero: number }[]).map((x) => [x.id, x.numero]));
  const linhas = c.data as { rodada_id: string; filme_id: string; votos: number }[];

  const filmesDaRodada = new Map<string, string[]>();
  const votosDaRodada = new Map<string, Record<string, number>>();
  for (const l of linhas) {
    (filmesDaRodada.get(l.rodada_id) ?? filmesDaRodada.set(l.rodada_id, []).get(l.rodada_id)!).push(l.filme_id);
    (votosDaRodada.get(l.rodada_id) ?? votosDaRodada.set(l.rodada_id, {}).get(l.rodada_id)!)[l.filme_id] = l.votos;
  }
  for (const ids of filmesDaRodada.values()) ids.sort((a, b) => (numeroDoFilme.get(a) ?? 0) - (numeroDoFilme.get(b) ?? 0));

  const rodadas = r.data as RodadaBanco[];
  const resultados: ResultadoRodada[] = rodadas
    .filter((x) => x.status === 'encerrada')
    .map((x) => {
      const ids = filmesDaRodada.get(x.id) ?? [];
      const votos = votosDaRodada.get(x.id) ?? {};
      return {
        rodada_id: x.id,
        numero: x.numero,
        tipo: x.tipo,
        votos: ids.map((id) => ({ filme_id: id, votos: votos[id] ?? 0 })),
        apuracao: apurarRodada(ids, votos),
      };
    });

  return { status: (v.data as { status: string }).status, rodadas, filmesDaRodada, resultados };
}

function historico(s: SituacaoVotacao): RodadaEncerrada[] {
  return s.resultados.map((r) => ({ tipo: r.tipo, filmeIds: r.votos.map((v) => v.filme_id), apuracao: r.apuracao }));
}

/** Filmes entre os quais a streamer pode escolher (só quando a votação aguarda escolha manual). */
export function opcoesEscolhaManual(s: SituacaoVotacao): string[] {
  if (s.status !== 'aguardando_escolha_manual' || s.resultados.length === 0) return [];
  const passo = proximoPasso(historico(s));
  return passo.acao === 'escolha_manual' ? passo.filmeIds : [];
}

/** Chama a função atômica do banco que aplica um passo. */
export async function aplicarPasso(
  votacaoId: string,
  statusEsperado: 'rascunho' | 'em_andamento',
  rodadaAnteriorId: string | null,
  passo: ProximoPasso,
): Promise<string> {
  const espera = rodadaAnteriorId ? TRANSICAO.resultadoSeg + TRANSICAO.contagemSeg : 0;
  const { data, error } = await bancoServidor().rpc('aplicar_passo', {
    p_votacao_id: votacaoId,
    p_status_esperado: statusEsperado,
    p_rodada_anterior_id: rodadaAnteriorId,
    p_acao: passo.acao,
    p_tipo: passo.acao === 'abrir_rodada' ? passo.tipo : null,
    p_filmes: passo.acao === 'vencedor' ? [passo.filmeId] : passo.filmeIds,
    p_duracao: passo.acao === 'abrir_rodada' ? passo.duracaoSegundos : null,
    p_espera_seg: espera,
    p_vencedor: passo.acao === 'vencedor' ? passo.filmeId : null,
  });
  if (error) throw error;
  return data as string;
}

/**
 * Faz a votação andar, se for a hora: fecha a rodada cujo tempo acabou e aplica o próximo passo.
 * Pode ser chamado a qualquer momento, por qualquer tela, quantas vezes for: só age quando precisa.
 * Devolve true só para quem de fato aplicou um passo novo (para avisar as telas uma vez).
 */
export async function avancar(votacaoId: string): Promise<boolean> {
  const banco = bancoServidor();
  let s = await lerSituacao(votacaoId);
  if (s.status !== 'em_andamento') return false;

  const ultima = s.rodadas[s.rodadas.length - 1];
  if (!ultima) return false;

  if (ultima.status !== 'encerrada') {
    const agora = Date.now();
    // Informativo: marca como aberta quando o horário de início passou.
    if (ultima.status === 'agendada' && new Date(ultima.inicia_em).getTime() <= agora) {
      await banco.from('rodadas').update({ status: 'aberta' }).eq('id', ultima.id).eq('status', 'agendada');
    }
    if (new Date(ultima.termina_em).getTime() > agora) return false; // ainda não acabou

    const { error } = await banco.rpc('fechar_rodada', { p_rodada_id: ultima.id });
    if (error) throw error;
    // Relê: só segue se a rodada estiver mesmo encerrada (o relógio do banco é a verdade).
    s = await lerSituacao(votacaoId);
    const atual = s.rodadas.find((r) => r.id === ultima.id);
    if (s.status !== 'em_andamento' || atual?.status !== 'encerrada') return false;
  }

  const ultimaEncerrada = s.rodadas[s.rodadas.length - 1];
  if (ultimaEncerrada.status !== 'encerrada') return false;
  const r = await aplicarPasso(votacaoId, 'em_andamento', ultimaEncerrada.id, proximoPasso(historico(s)));
  return r === 'ok';
}
