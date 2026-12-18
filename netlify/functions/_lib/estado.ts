/**
 * Estado de uma votação para as telas (público e painel).
 * Voto secreto (3.5): a contagem por filme só sai para rodadas JÁ encerradas.
 * Durante a rodada, só o total ("N votos").
 */
import { listarFilmes, type Filme } from './filmes';
import { lerSituacao, opcoesEscolhaManual, type ResultadoRodada } from './rodadas';
import { bancoServidor } from './supabase';
import type { TipoRodada } from '../../../src/dominio/rodadas';

export interface RodadaAtual {
  id: string;
  numero: number;
  tipo: TipoRodada;
  inicia_em: string;
  termina_em: string;
  filme_ids: string[];
}

export interface EstadoBase {
  filmes: Filme[];
  rodada: RodadaAtual | null;
  total_votos: number | null;
  ultimo_resultado: ResultadoRodada | null;
  opcoes_escolha: string[];
}

export async function montarEstado(votacaoId: string): Promise<EstadoBase> {
  const [filmes, s] = await Promise.all([listarFilmes(votacaoId), lerSituacao(votacaoId)]);
  const ultima = s.rodadas[s.rodadas.length - 1];
  const emCurso = ultima && ultima.status !== 'encerrada' ? ultima : null;

  let totalVotos: number | null = null;
  if (emCurso) {
    const { data, error } = await bancoServidor().rpc('total_votos', { p_rodada_id: emCurso.id });
    if (error) throw error;
    totalVotos = data as number;
  }

  return {
    filmes,
    rodada: emCurso && {
      id: emCurso.id,
      numero: emCurso.numero,
      tipo: emCurso.tipo,
      inicia_em: emCurso.inicia_em,
      termina_em: emCurso.termina_em,
      filme_ids: s.filmesDaRodada.get(emCurso.id) ?? [],
    },
    total_votos: totalVotos,
    ultimo_resultado: s.resultados[s.resultados.length - 1] ?? null,
    opcoes_escolha: opcoesEscolhaManual(s),
  };
}
