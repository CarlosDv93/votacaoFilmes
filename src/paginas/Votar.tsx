import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api, ErroApi, type EstadoPublico, type Filme } from '../api';
import { Cinema } from '../componentes/Cinema';
import { NOME_TIPO, Resultado } from '../componentes/Resultado';
import { POLLING_TOTAL_VOTOS_MS } from '../config';
import { useEstadoAoVivo } from '../estadoAoVivo';
import { useFecharAoZerar } from '../fecharAoZerar';
import { formatarDuracao, segundosAte, useTique } from '../relogio';

type Encontrada = Extract<EstadoPublico, { encontrada: true }>;

/** De quanto em quanto tempo buscar o estado (o aviso do Realtime acelera quando algo muda). */
export function intervaloPublico(e: EstadoPublico | null): number {
  if (!e) return POLLING_TOTAL_VOTOS_MS;
  if (!e.encontrada) return 30000;
  if (e.rodada) return POLLING_TOTAL_VOTOS_MS; // rodada agendada ou aberta: total de votos a cada 3 s
  if (e.votacao.status === 'finalizada') return 60000;
  return 10000;
}

/**
 * Tela pública de votação (PLANO.md 3.7): muda sozinha conforme a situação, sem recarregar.
 * Celular primeiro: lista vertical com pôster e botão grande de votar.
 */
export function Votar() {
  const { slug = '' } = useParams();
  const buscar = useCallback(() => api.estadoPublico(slug), [slug]);
  const { estado, erro, atualizar } = useEstadoAoVivo<EstadoPublico>(slug, buscar, intervaloPublico);
  useTique(250);

  // Cookie do votante: pede logo na entrada (o servidor entrega na primeira visita).
  const [cookiesBloqueados, setCookiesBloqueados] = useState(!navigator.cookieEnabled);
  useEffect(() => {
    api.meuVoto(slug).catch(() => {});
  }, [slug]);

  // Meu voto na rodada atual (para mostrar "voto registrado" mesmo depois de recarregar).
  const rodada = estado?.encontrada ? estado.rodada : null;
  const [meuVoto, setMeuVoto] = useState<{ rodadaId: string; filmeId: string } | null>(null);
  useEffect(() => {
    if (!rodada) return;
    let ativo = true;
    api
      .meuVoto(slug, rodada.id)
      .then(({ filme_id }) => ativo && filme_id && setMeuVoto({ rodadaId: rodada.id, filmeId: filme_id }))
      .catch(() => {});
    return () => {
      ativo = false;
    };
  }, [slug, rodada?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Fim do cronômetro: qualquer tela avisa o servidor.
  const { restante, antesDeComecar } = useFecharAoZerar(slug, rodada, atualizar);

  const [votando, setVotando] = useState<string | null>(null);
  const [erroVoto, setErroVoto] = useState('');

  async function votar(filme: Filme) {
    if (!rodada || votando) return;
    setErroVoto('');
    setVotando(filme.id);
    try {
      const r = await api.votar(slug, filme.id);
      setMeuVoto({ rodadaId: r.rodada_id, filmeId: r.filme_id });
      atualizar();
    } catch (e) {
      if (e instanceof ErroApi && e.status === 428) setCookiesBloqueados(true);
      else if (e instanceof ErroApi && e.status === 409 && /já votou/.test(e.message)) {
        const { filme_id } = await api.meuVoto(slug, rodada.id).catch(() => ({ filme_id: null }));
        if (filme_id) setMeuVoto({ rodadaId: rodada.id, filmeId: filme_id });
      } else setErroVoto(e instanceof ErroApi ? e.message : 'Não consegui registrar o voto. Tente de novo.');
    } finally {
      setVotando(null);
    }
  }

  if (!estado) {
    return (
      <Cinema>
        <p>{erro ? 'Sem conexão com o servidor. Tentando de novo…' : 'Carregando…'}</p>
      </Cinema>
    );
  }

  if (!estado.encontrada) {
    return (
      <Cinema>
        <h1>Votação não encontrada</h1>
        <p>Confira se o link está certo.</p>
      </Cinema>
    );
  }

  const votoNestaRodada = rodada && meuVoto?.rodadaId === rodada.id ? meuVoto.filmeId : null;

  return (
    <Cinema>
      <div className="publico">
        <h1 className="publico__nome">{estado.votacao.nome}</h1>
        {erro != null && <p className="dica">Conexão instável. Tentando de novo…</p>}
        {cookiesBloqueados && (
          <p className="aviso" role="alert">
            🍪 Seu navegador está bloqueando cookies. <strong>Libere os cookies deste site</strong> para poder votar (eles só servem para
            garantir um voto por pessoa).
          </p>
        )}
        <Conteudo
          estado={estado}
          restante={restante}
          antesDeComecar={antesDeComecar}
          votoNestaRodada={votoNestaRodada}
          votando={votando}
          erroVoto={erroVoto}
          aoVotar={votar}
        />
      </div>
    </Cinema>
  );
}

function Conteudo({
  estado,
  restante,
  antesDeComecar,
  votoNestaRodada,
  votando,
  erroVoto,
  aoVotar,
}: {
  estado: Encontrada;
  restante: number;
  antesDeComecar: boolean;
  votoNestaRodada: string | null;
  votando: string | null;
  erroVoto: string;
  aoVotar: (f: Filme) => void;
}) {
  const { votacao, filmes, rodada } = estado;
  const filme = (id: string) => filmes.find((f) => f.id === id);

  // Antes de abrir: os filmes aparecem ao vivo, sem botão de votar.
  if (votacao.status === 'rascunho') {
    return (
      <>
        <p className="publico__status">⏳ Aguarde, a votação ainda não abriu.</p>
        {filmes.length === 0 ? (
          <p className="dica">Os filmes vão aparecer aqui conforme forem indicados.</p>
        ) : (
          <>
            <p className="dica">Filmes indicados até agora:</p>
            <Cartazes filmes={filmes} />
          </>
        )}
      </>
    );
  }

  // Depois de encerrada: vencedor em destaque e os outros embaixo.
  if (votacao.status === 'finalizada') {
    const vencedor = votacao.filme_vencedor_id ? filme(votacao.filme_vencedor_id) : undefined;
    const outros = filmes.filter((f) => f.id !== votacao.filme_vencedor_id);
    return (
      <>
        {vencedor && (
          <div className="destaque">
            <span className="destaque__rotulo">🏆 Filme escolhido</span>
            {vencedor.poster_url && <img className="destaque__poster" src={vencedor.poster_url} alt={`Pôster de ${vencedor.titulo}`} />}
            <span className="destaque__titulo">
              {vencedor.titulo}
              {vencedor.ano && <span className="filme__ano"> ({vencedor.ano})</span>}
            </span>
          </div>
        )}
        {outros.length > 0 && (
          <>
            <p className="dica">Também participaram:</p>
            <Cartazes filmes={outros} pequeno />
          </>
        )}
      </>
    );
  }

  // Empate persistente ou zero votos de novo: a streamer escolhe.
  if (votacao.status === 'aguardando_escolha_manual') {
    return (
      <>
        {estado.ultimo_resultado && <Resultado resultado={estado.ultimo_resultado} filmes={filmes} />}
        <p className="publico__status">🎬 A streamer vai escolher o vencedor.</p>
      </>
    );
  }

  // Entre rodadas: resultado, quem segue e "Próxima rodada em 5, 4, 3…".
  if (rodada && antesDeComecar) {
    const falta = segundosAte(rodada.inicia_em);
    return (
      <>
        {estado.ultimo_resultado && <Resultado resultado={estado.ultimo_resultado} filmes={filmes} />}
        <div className="cronometro cronometro--espera">
          <span className="cronometro__rotulo">
            {estado.ultimo_resultado?.apuracao.tipo === 'empate' ? 'Empate! ' : ''}
            {NOME_TIPO[rodada.tipo]} começa em
          </span>
          <span className="cronometro__tempo">{falta}</span>
        </div>
        <p className="dica">Disputam: {rodada.filme_ids.map((id) => filme(id)?.titulo ?? '?').join(' · ')}</p>
      </>
    );
  }

  // Rodada aberta: botões de votar, cronômetro e total.
  if (rodada) {
    const daRodada = rodada.filme_ids.map(filme).filter((f): f is Filme => Boolean(f));
    const acabou = restante <= 0;
    return (
      <>
        <div className={`cronometro ${restante <= 10 ? 'cronometro--fim' : ''}`}>
          <span className="cronometro__rotulo">
            {NOME_TIPO[rodada.tipo]}
            {rodada.tipo !== 'inicial' && ' · só os filmes empatados'}
          </span>
          <span className="cronometro__tempo">{acabou ? 'Apurando…' : formatarDuracao(restante)}</span>
          <span className="cronometro__votos">
            {estado.total_votos ?? 0} {estado.total_votos === 1 ? 'voto' : 'votos'}
          </span>
        </div>

        {votoNestaRodada ? (
          <p className="confirmacao" role="status">
            ✅ Voto registrado em <strong>{filme(votoNestaRodada)?.titulo}</strong>. O resultado aparece quando a rodada acabar.
          </p>
        ) : acabou ? null : (
          <p className="dica">Toque no filme para votar. Um voto por pessoa nesta rodada.</p>
        )}
        {erroVoto && <p className="erro" role="alert">{erroVoto}</p>}

        <Cartazes
          filmes={daRodada}
          votavel={!votoNestaRodada && !acabou}
          escolhido={votoNestaRodada}
          votando={votando}
          aoVotar={aoVotar}
        />
      </>
    );
  }

  return <p>Apurando…</p>;
}

/** Filmes como cartazes: lista vertical no celular, grade em telas largas. */
function Cartazes({
  filmes,
  votavel = false,
  escolhido = null,
  votando = null,
  pequeno = false,
  aoVotar,
}: {
  filmes: Filme[];
  votavel?: boolean;
  escolhido?: string | null;
  votando?: string | null;
  pequeno?: boolean;
  aoVotar?: (f: Filme) => void;
}) {
  return (
    <ul className={`cartazes ${pequeno ? 'cartazes--pequenos' : ''}`}>
      {filmes.map((f) => (
        <li key={f.id} className={`cartaz ${escolhido === f.id ? 'cartaz--escolhido' : ''}`}>
          <div className="cartaz__topo">
            {f.poster_url ? (
              <img className="cartaz__poster" src={f.poster_url} alt="" loading="lazy" />
            ) : (
              <span className="cartaz__poster cartaz__poster--vazio" aria-hidden="true">🎬</span>
            )}
            <span className="cartaz__info">
              <span className="cartaz__numero">{f.numero}</span>
              <span className="cartaz__titulo">
                {f.titulo}
                {f.ano && <span className="filme__ano"> ({f.ano})</span>}
              </span>
            </span>
          </div>
          {votavel && aoVotar && (
            <button type="button" className="botao botao--principal cartaz__votar" onClick={() => aoVotar(f)} disabled={votando !== null}>
              {votando === f.id ? 'Votando…' : `Votar no ${f.numero}`}
            </button>
          )}
          {escolhido === f.id && <span className="cartaz__selo">Seu voto</span>}
        </li>
      ))}
    </ul>
  );
}
