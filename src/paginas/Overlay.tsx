import { useCallback, useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { api, type EstadoPublico, type Filme, type ResultadoRodada } from '../api';
import { NOME_TIPO } from '../componentes/Resultado';
import { useEstadoAoVivo } from '../estadoAoVivo';
import { useFecharAoZerar } from '../fecharAoZerar';
import { formatarDuracao, segundosAte, useTique } from '../relogio';
import { intervaloPublico } from './Votar';

type Encontrada = Extract<EstadoPublico, { encontrada: true }>;

/**
 * Overlay para o OBS (PLANO.md 3.6 e 3.9): fonte de navegador de 1920x1080, fundo transparente.
 * Um cartão compacto no canto inferior esquerdo, com letras grandes e fundo escuro meio transparente
 * para ficar legível sobre qualquer cena. Só lê o estado público: respeita o voto secreto
 * (durante a rodada, só o total de votos; o resultado aparece quando a rodada fecha).
 */
export function Overlay() {
  const { slug = '' } = useParams();
  const buscar = useCallback(() => api.estadoPublico(slug), [slug]);
  const { estado, atualizar } = useEstadoAoVivo<EstadoPublico>(slug, buscar, intervaloPublico);
  useTique(250);

  // Fundo transparente só nesta página (o resto do site tem fundo escuro).
  useEffect(() => {
    document.documentElement.classList.add('pagina-overlay');
    return () => document.documentElement.classList.remove('pagina-overlay');
  }, []);

  const rodada = estado?.encontrada ? estado.rodada : null;
  const { restante, antesDeComecar } = useFecharAoZerar(slug, rodada, atualizar);

  // Carregando ou sem conexão: não mostra nada na live.
  if (!estado) return null;

  if (!estado.encontrada) {
    return (
      <div className="overlay">
        <div className="ov-cartao ov-cartao--erro">Overlay: votação não encontrada. Confira o link colado no OBS.</div>
      </div>
    );
  }

  return (
    <div className="overlay">
      <div className="ov-cartao">
        <div className="ov-cabecalho">
          <span className="ov-nome">🎬 {estado.votacao.nome}</span>
        </div>
        <Conteudo estado={estado} restante={restante} antesDeComecar={antesDeComecar} />
        {estado.votacao.status !== 'finalizada' && (
          <div className="ov-link">
            Vote em <strong>{window.location.host}/v/{estado.votacao.slug}</strong>
          </div>
        )}
        {estado.filmes.some((f) => f.poster_url) && <div className="ov-credito">Pôsteres: TMDB</div>}
      </div>
    </div>
  );
}

function Conteudo({ estado, restante, antesDeComecar }: { estado: Encontrada; restante: number; antesDeComecar: boolean }) {
  const { votacao, filmes, rodada } = estado;
  const filme = (id: string) => filmes.find((f) => f.id === id);

  if (votacao.status === 'rascunho') {
    return (
      <>
        <div className="ov-status">A votação abre em breve</div>
        {filmes.length > 0 && <ListaFilmes filmes={filmes} />}
      </>
    );
  }

  if (votacao.status === 'finalizada') {
    const vencedor = votacao.filme_vencedor_id ? filme(votacao.filme_vencedor_id) : undefined;
    if (!vencedor) return <div className="ov-status">Votação encerrada</div>;
    return (
      <div className="ov-vencedor">
        {vencedor.poster_url && <img className="ov-vencedor__poster" src={vencedor.poster_url} alt="" />}
        <div>
          <div className="ov-vencedor__rotulo">🏆 Filme escolhido</div>
          <div className="ov-vencedor__titulo">
            {vencedor.titulo}
            {vencedor.ano && <span className="ov-ano"> ({vencedor.ano})</span>}
          </div>
        </div>
      </div>
    );
  }

  if (votacao.status === 'aguardando_escolha_manual') {
    return (
      <>
        {estado.ultimo_resultado && <Barras resultado={estado.ultimo_resultado} filmes={filmes} />}
        <div className="ov-status">A streamer vai escolher o vencedor</div>
      </>
    );
  }

  // Entre rodadas: resultado + contagem para a próxima.
  if (rodada && antesDeComecar) {
    return (
      <>
        {estado.ultimo_resultado && <Barras resultado={estado.ultimo_resultado} filmes={filmes} />}
        <div className="ov-contagem">
          {estado.ultimo_resultado?.apuracao.tipo === 'empate' ? 'Empate! ' : ''}
          {NOME_TIPO[rodada.tipo]} em <span className="ov-contagem__numero">{segundosAte(rodada.inicia_em)}</span>
        </div>
      </>
    );
  }

  if (rodada) {
    const daRodada = rodada.filme_ids.map(filme).filter((f): f is Filme => Boolean(f));
    return (
      <>
        <div className={`ov-cronometro ${restante <= 10 ? 'ov-cronometro--fim' : ''}`}>
          <div>
            <div className="ov-cronometro__rotulo">{NOME_TIPO[rodada.tipo]}</div>
            <div className="ov-cronometro__tempo">{restante <= 0 ? 'Apurando…' : formatarDuracao(restante)}</div>
          </div>
          <div className="ov-votos">
            <span className="ov-votos__numero">{estado.total_votos ?? 0}</span>
            <span>{estado.total_votos === 1 ? 'voto' : 'votos'}</span>
          </div>
        </div>
        <ListaFilmes filmes={daRodada} />
      </>
    );
  }

  return <div className="ov-status">Apurando…</div>;
}

/** Filmes com pôster e o número fixo (prepara o "!voto N" do chat da Twitch). Até 10 linhas, para caber na tela. */
function ListaFilmes({ filmes }: { filmes: Filme[] }) {
  const MAX = 10;
  return (
    <ol className="ov-filmes">
      {filmes.slice(0, MAX).map((f) => (
        <li key={f.id} className="ov-filme">
          {f.poster_url ? (
            <img className="ov-filme__poster" src={f.poster_url} alt="" />
          ) : (
            <span className="ov-filme__poster ov-filme__poster--vazio" aria-hidden="true">🎬</span>
          )}
          <span className="ov-numero">{f.numero}</span>
          <span className="ov-filme__titulo">{f.titulo}</span>
        </li>
      ))}
      {filmes.length > MAX && <li className="ov-filme ov-filme--mais">e mais {filmes.length - MAX} filmes</li>}
    </ol>
  );
}

/** Resultado da rodada que fechou, em barras. */
function Barras({ resultado, filmes }: { resultado: ResultadoRodada; filmes: Filme[] }) {
  const filme = (id: string) => filmes.find((f) => f.id === id);
  const maior = Math.max(1, ...resultado.votos.map((v) => v.votos));
  const { apuracao } = resultado;
  const destaque = new Set(apuracao.tipo === 'vencedor' ? [apuracao.filmeId] : apuracao.tipo === 'empate' ? apuracao.filmeIds : []);
  const ordenados = [...resultado.votos]
    .sort((a, b) => b.votos - a.votos || (filme(a.filme_id)?.numero ?? 0) - (filme(b.filme_id)?.numero ?? 0))
    .slice(0, 8);

  return (
    <div className="ov-resultado">
      <div className="ov-resultado__titulo">{apuracao.tipo === 'zero_votos' ? 'Ninguém votou nesta rodada' : 'Resultado da rodada'}</div>
      {ordenados.map((v) => {
        const f = filme(v.filme_id);
        return (
          <div key={v.filme_id} className={`ov-barra ${destaque.has(v.filme_id) ? 'ov-barra--destaque' : ''}`}>
            <span className="ov-barra__preenchida" style={{ width: `${(v.votos / maior) * 100}%` }} aria-hidden="true" />
            <span className="ov-barra__nome">
              {f?.numero}. {f?.titulo ?? '?'}
            </span>
            <span className="ov-barra__votos">{v.votos}</span>
          </div>
        );
      })}
    </div>
  );
}
