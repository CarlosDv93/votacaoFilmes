import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ErroApi, type AcaoAdmin, type EstadoAdmin, type VotacaoAdmin } from '../api';
import { EXTENSOES_SEG, POLLING_TOTAL_VOTOS_MS, RODADAS } from '../config';
import { useEstadoAoVivo } from '../estadoAoVivo';
import { agoraServidor, formatarDuracao, segundosAte, useTique } from '../relogio';

import { ListaCurta, NOME_TIPO, Resultado, Vencedor } from './Resultado';

/**
 * Controle da votação no painel (PLANO.md 3.4 e 3.5): abrir, cronômetro, total de votos,
 * encerrar antes, estender, resultado entre rodadas, escolha manual e vencedor.
 * Estado ao vivo (aviso do Realtime + polling leve); o cronômetro anda localmente a partir de termina_em.
 */
export function PainelVotacao({
  adminSlug,
  slug,
  versaoFilmes,
  aoMudarVotacao,
  aoSessaoExpirar,
}: {
  adminSlug: string;
  /** Link público: canal do aviso em tempo real. */
  slug: string;
  versaoFilmes: number;
  aoMudarVotacao: (v: VotacaoAdmin) => void;
  aoSessaoExpirar: () => void;
}) {
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const fechamentoPedido = useRef<string | null>(null);
  useTique(250);

  // Estado ao vivo: aviso do Realtime + polling a cada 3 s (o painel sempre mostra o total de votos).
  const buscar = useCallback(() => api.estadoAdmin(adminSlug), [adminSlug]);
  const { estado, erro: erroEstado, atualizar } = useEstadoAoVivo<EstadoAdmin>(slug, buscar, () => POLLING_TOTAL_VOTOS_MS);

  useEffect(() => {
    if (estado) aoMudarVotacao(estado.votacao);
  }, [estado, aoMudarVotacao]);

  useEffect(() => {
    // Falha de rede passageira: o próximo ciclo tenta de novo. Sessão expirada: volta para a senha.
    if (erroEstado instanceof ErroApi && erroEstado.status === 401) aoSessaoExpirar();
  }, [erroEstado, aoSessaoExpirar]);

  // A lista de filmes mudou: relê já, sem esperar o próximo ciclo.
  useEffect(() => {
    if (versaoFilmes > 0) atualizar();
  }, [versaoFilmes, atualizar]);

  // Quando o cronômetro zera, pede ao servidor para fechar (uma vez por rodada).
  const rodada = estado?.rodada ?? null;
  const restante = segundosAte(rodada?.termina_em);
  const antesDeComecar = rodada ? new Date(rodada.inicia_em).getTime() > agoraServidor() : false;
  useEffect(() => {
    if (!estado || !rodada || antesDeComecar || restante > 0) return;
    if (fechamentoPedido.current === rodada.id) return;
    fechamentoPedido.current = rodada.id;
    api.fecharRodada(estado.votacao.slug).catch(() => {}).finally(atualizar);
  }, [estado, rodada, antesDeComecar, restante, atualizar]);

  async function executar(acao: AcaoAdmin, confirmacao?: string) {
    if (confirmacao && !window.confirm(confirmacao)) return;
    setErro('');
    setOcupado(true);
    try {
      await api.acaoAdmin(adminSlug, acao);
      await atualizar();
    } catch (e) {
      if (e instanceof ErroApi && e.status === 401) return aoSessaoExpirar();
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    } finally {
      setOcupado(false);
    }
  }

  if (!estado) return <section className="votacao"><p>Carregando votação…</p></section>;

  const { votacao, filmes } = estado;
  const filme = (id: string) => filmes.find((f) => f.id === id);

  return (
    <section className="votacao">
      <h2>Votação</h2>
      {erro && <p className="erro" role="alert">{erro}</p>}

      {votacao.status === 'rascunho' && (
        <>
          <p>
            Ao abrir, <strong>a lista de filmes trava</strong> e a rodada inicial de {formatarDuracao(RODADAS.duracaoInicialSeg)} começa na hora.
            {filmes.length === 1 && ' Com um filme só, ele vence direto.'}
          </p>
          <button
            type="button"
            className="botao botao--principal botao--grande"
            disabled={ocupado || filmes.length === 0}
            onClick={() => executar({ acao: 'abrir' }, `Abrir a votação com ${filmes.length} filme(s)? A lista vai travar.`)}
          >
            Abrir votação
          </button>
          {filmes.length === 0 && <p className="dica">Adicione pelo menos um filme para abrir.</p>}
        </>
      )}

      {votacao.status === 'em_andamento' && rodada && antesDeComecar && (
        <>
          {estado.ultimo_resultado && <Resultado resultado={estado.ultimo_resultado} filmes={filmes} />}
          <div className="cronometro cronometro--espera">
            <span className="cronometro__rotulo">
              {NOME_TIPO[rodada.tipo]} (rodada {rodada.numero}) começa em
            </span>
            <span className="cronometro__tempo">{segundosAte(rodada.inicia_em)}</span>
          </div>
          <ListaCurta titulo="Disputam" ids={rodada.filme_ids} filme={filme} />
        </>
      )}

      {votacao.status === 'em_andamento' && rodada && !antesDeComecar && (
        <>
          <div className={`cronometro ${restante <= 10 ? 'cronometro--fim' : ''}`}>
            <span className="cronometro__rotulo">
              {NOME_TIPO[rodada.tipo]} · rodada {rodada.numero}
            </span>
            <span className="cronometro__tempo" aria-live="off">
              {restante > 0 ? formatarDuracao(restante) : 'Apurando…'}
            </span>
            <span className="cronometro__votos">
              {estado.total_votos ?? 0} {estado.total_votos === 1 ? 'voto' : 'votos'}
            </span>
          </div>
          <div className="acoes">
            {EXTENSOES_SEG.map((s) => (
              <button key={s} type="button" className="botao" disabled={ocupado || restante <= 0} onClick={() => executar({ acao: 'estender', segundos: s })}>
                +{s >= 60 ? `${s / 60} min` : `${s} s`}
              </button>
            ))}
            <button
              type="button"
              className="botao"
              disabled={ocupado || restante <= 0}
              onClick={() => executar({ acao: 'encerrar' }, 'Encerrar a rodada agora?')}
            >
              Encerrar agora
            </button>
          </div>
          <ListaCurta titulo="Disputam" ids={rodada.filme_ids} filme={filme} />
          <p className="dica">Voto secreto: o placar por filme só aparece quando a rodada fecha.</p>
        </>
      )}

      {votacao.status === 'em_andamento' && !rodada && <p>Apurando…</p>}

      {votacao.status === 'aguardando_escolha_manual' && (
        <>
          {estado.ultimo_resultado && <Resultado resultado={estado.ultimo_resultado} filmes={filmes} />}
          <p className="aviso">
            {estado.ultimo_resultado?.apuracao.tipo === 'zero_votos'
              ? 'Ninguém votou de novo. Escolha o vencedor:'
              : 'O empate continuou. Escolha o vencedor entre os empatados:'}
          </p>
          <div className="acoes acoes--coluna">
            {estado.opcoes_escolha.map((id) => {
              const f = filme(id);
              return (
                <button
                  key={id}
                  type="button"
                  className="botao"
                  disabled={ocupado}
                  onClick={() => executar({ acao: 'escolher', filme_id: id }, `Escolher "${f?.titulo}" como vencedor?`)}
                >
                  {f ? `${f.numero}. ${f.titulo}` : id}
                </button>
              );
            })}
          </div>
        </>
      )}

      {votacao.status === 'finalizada' && (
        <>
          <Vencedor filme={votacao.filme_vencedor_id ? filme(votacao.filme_vencedor_id) : undefined} />
          {estado.ultimo_resultado && <Resultado resultado={estado.ultimo_resultado} filmes={filmes} />}
          <p className="dica">Votação encerrada: somente consulta.</p>
        </>
      )}
    </section>
  );
}

