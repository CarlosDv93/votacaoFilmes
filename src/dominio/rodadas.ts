/**
 * Regras de rodada e desempate (PLANO.md, seção 3.4).
 * Funções puras: não acessam banco, rede nem relógio. São usadas pelo servidor e testadas isoladamente.
 */
import { RODADAS } from '../config';

export type TipoRodada = 'inicial' | 'desempate' | 'sem_votos';

/** Resultado da apuração de uma rodada. */
export type Apuracao =
  | { tipo: 'vencedor'; filmeId: string }
  | { tipo: 'empate'; filmeIds: string[] }
  | { tipo: 'zero_votos' };

/** Uma rodada já encerrada, com o que disputou e como terminou. */
export interface RodadaEncerrada {
  tipo: TipoRodada;
  filmeIds: string[];
  apuracao: Apuracao;
}

/** O que o servidor deve fazer depois de iniciar a votação ou de fechar uma rodada. */
export type ProximoPasso =
  | { acao: 'abrir_rodada'; tipo: TipoRodada; filmeIds: string[]; duracaoSegundos: number }
  | { acao: 'vencedor'; filmeId: string }
  | { acao: 'escolha_manual'; filmeIds: string[] };

export class ErroRegra extends Error {}

/**
 * Apura uma rodada. Filmes da rodada sem nenhum voto contam como 0.
 * Votos em filmes que não estão na rodada são ignorados (o servidor já não deveria aceitá-los).
 */
export function apurarRodada(filmeIds: string[], votosPorFilme: Record<string, number>): Apuracao {
  if (filmeIds.length === 0) throw new ErroRegra('Rodada sem filmes.');

  let maior = 0;
  for (const id of filmeIds) maior = Math.max(maior, votosPorFilme[id] ?? 0);

  if (maior === 0) return { tipo: 'zero_votos' };

  const lideres = filmeIds.filter((id) => (votosPorFilme[id] ?? 0) === maior);
  return lideres.length === 1 ? { tipo: 'vencedor', filmeId: lideres[0] } : { tipo: 'empate', filmeIds: lideres };
}

/** Ao abrir a votação: zero filmes é erro, um filme vence direto, senão abre a rodada inicial. */
export function iniciarVotacao(filmeIds: string[]): ProximoPasso {
  if (filmeIds.length === 0) throw new ErroRegra('Adicione pelo menos um filme antes de abrir a votação.');
  if (new Set(filmeIds).size !== filmeIds.length) throw new ErroRegra('Filme repetido na lista.');
  if (filmeIds.length === 1) return { acao: 'vencedor', filmeId: filmeIds[0] };
  return { acao: 'abrir_rodada', tipo: 'inicial', filmeIds: [...filmeIds], duracaoSegundos: RODADAS.duracaoInicialSeg };
}

/**
 * Para cada rodada, diz se ela gastou um desempate.
 * Uma rodada `desempate` conta. Uma repetição `sem_votos` conta quando repete uma rodada que já contava
 * como desempate (decisão: zero votos num desempate gasta um desempate). A repetição da rodada inicial não conta.
 */
function rodadasQueContamComoDesempate(historico: RodadaEncerrada[]): boolean[] {
  const conta: boolean[] = [];
  historico.forEach((r, i) => {
    if (r.tipo === 'desempate') conta.push(true);
    else if (r.tipo === 'sem_votos') conta.push(i > 0 && conta[i - 1]);
    else conta.push(false);
  });
  return conta;
}

/**
 * Decide o próximo passo depois que a última rodada do histórico foi encerrada.
 * `historico` traz todas as rodadas encerradas da votação, em ordem; a última é a que acabou de fechar.
 */
export function proximoPasso(historico: RodadaEncerrada[]): ProximoPasso {
  if (historico.length === 0) throw new ErroRegra('Nenhuma rodada encerrada.');
  if (historico[0].tipo !== 'inicial') throw new ErroRegra('A primeira rodada deve ser a inicial.');

  const ultima = historico[historico.length - 1];
  const { apuracao } = ultima;

  if (apuracao.tipo === 'vencedor') return { acao: 'vencedor', filmeId: apuracao.filmeId };

  if (apuracao.tipo === 'zero_votos') {
    const repeticoesUsadas = historico.filter((r) => r.tipo === 'sem_votos').length;
    if (repeticoesUsadas < RODADAS.maxRepeticoesSemVotos) {
      return {
        acao: 'abrir_rodada',
        tipo: 'sem_votos',
        filmeIds: [...ultima.filmeIds],
        duracaoSegundos: RODADAS.duracaoSemVotosSeg,
      };
    }
    // Zero votos: todos estão empatados em 0, então todos os filmes da rodada entram na escolha.
    return { acao: 'escolha_manual', filmeIds: [...ultima.filmeIds] };
  }

  // Empate: só os filmes empatados seguem.
  const desempatesUsados = rodadasQueContamComoDesempate(historico).filter(Boolean).length;
  if (desempatesUsados < RODADAS.maxDesempates) {
    return {
      acao: 'abrir_rodada',
      tipo: 'desempate',
      filmeIds: [...apuracao.filmeIds],
      duracaoSegundos: RODADAS.duracaoDesempateSeg,
    };
  }
  // Escolha manual só entre os filmes que continuam empatados (decisão da pessoa, PLANO.md 3.4).
  return { acao: 'escolha_manual', filmeIds: [...apuracao.filmeIds] };
}

/** Valida a escolha manual da streamer. */
export function validarEscolhaManual(opcoes: string[], escolhido: string): void {
  if (!opcoes.includes(escolhido)) throw new ErroRegra('Escolha um dos filmes empatados.');
}
