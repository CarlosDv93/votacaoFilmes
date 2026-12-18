/**
 * Configuração central do app. Todo valor ajustável fica AQUI, em um lugar só.
 * Este arquivo é usado pelo navegador e pelas funções do servidor: nunca coloque segredos aqui.
 */

/** Nome do app (provisório). Trocar aqui troca em todo o site. */
export const APP_NAME = 'Cinema com o Chat';

/** Toda exibição de data e hora usa o horário de Brasília (GMT-3). */
export const FUSO_HORARIO = 'America/Sao_Paulo';

/** Regras de rodada (PLANO.md, seção 3.4). */
export const RODADAS = {
  duracaoInicialSeg: 4 * 60,
  duracaoDesempateSeg: 3 * 60,
  duracaoSemVotosSeg: 2 * 60,
  /** Desempates permitidos antes da escolha manual. A repetição por zero votos de um desempate conta como desempate. */
  maxDesempates: 2,
  /** Quantas repetições por zero votos são permitidas na votação inteira. */
  maxRepeticoesSemVotos: 1,
} as const;

/** Transição entre rodadas: resultado na tela, depois "Próxima rodada em 5, 4, 3, 2, 1". */
export const TRANSICAO = {
  resultadoSeg: 10,
  contagemSeg: 5,
} as const;

/** Botões de estender o tempo da rodada (em segundos). */
export const EXTENSOES_SEG = [60, 30] as const;

/** Limites de abuso e segurança. */
export const LIMITES = {
  /** Votos pelo site por IP (em hash) em cada rodada. O cookie é a trava principal. */
  votosPorIpPorRodada: 5,
  /** Senhas erradas antes de bloquear o painel (por votação + IP em hash). */
  errosSenhaMax: 5,
  bloqueioSenhaSeg: 10 * 60,
  senhaMinCaracteres: 4,
  nomeMaxCaracteres: 100,
  /** Código aleatório do link do PAINEL (secreto). Mínimo 16. */
  adminSlugTamanho: 16,
  /** Link do CHAT = nome escolhido + "-" + este número de caracteres aleatórios. */
  linkSufixoTamanho: 4,
  linkNomeMinCaracteres: 3,
  linkNomeMaxCaracteres: 40,
  tituloFilmeMaxCaracteres: 200,
  /** Limite técnico de segurança (não é regra de negócio): evita listas gigantes por engano. */
  filmesMaxPorVotacao: 50,
  /** Votações novas por IP (em hash) por hora. Proteção contra abuso; não vale no servidor local de testes. */
  criacoesPorIpPorHora: 5,
} as const;

/** Duração da sessão do painel da streamer. */
export const SESSAO_ADMIN_DURACAO_SEG = 6 * 60 * 60;

/** Intervalo do polling leve do total de votos durante a rodada. */
export const POLLING_TOTAL_VOTOS_MS = 3000;

/** Prazo para apagar IP em hash e cookie dos votos e tentativas de senha (LGPD). */
export const RETENCAO_DADOS_DIAS = 30;
