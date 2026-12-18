import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, ErroApi, type Filme, type SugestaoTmdb } from '../api';
import { LIMITES } from '../config';
import { validarFilmeLivre } from '../dominio/filmes';

const ESPERA_DIGITACAO_MS = 400;

/** Pôster menor para as miniaturas (a TMDB serve vários tamanhos). */
function miniatura(url: string | null): string | null {
  return url ? url.replace('/w342/', '/w92/') : null;
}

/**
 * Lista de filmes do painel (PLANO.md 3.2).
 * Antes de abrir: buscar na TMDB (ou texto livre, se não achar) e remover. Depois de abrir: só consulta.
 */
export function ListaFilmes({
  adminSlug,
  editavel,
  aoSessaoExpirar,
  aoMudar,
}: {
  adminSlug: string;
  editavel: boolean;
  aoSessaoExpirar: () => void;
  aoMudar?: () => void;
}) {
  const [filmes, setFilmes] = useState<Filme[] | null>(null);
  const [modo, setModo] = useState<'busca' | 'livre'>('busca');
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);

  // Busca na TMDB
  const [busca, setBusca] = useState('');
  const [sugestoes, setSugestoes] = useState<SugestaoTmdb[]>([]);
  const [buscando, setBuscando] = useState(false);
  const [buscou, setBuscou] = useState(false);
  const ultimaBusca = useRef(0);
  const campoBusca = useRef<HTMLInputElement>(null);

  // Texto livre
  const [titulo, setTitulo] = useState('');
  const [ano, setAno] = useState('');
  const campoTitulo = useRef<HTMLInputElement>(null);

  function tratarErro(e: unknown) {
    if (e instanceof ErroApi && e.status === 401) return aoSessaoExpirar();
    setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
  }

  useEffect(() => {
    api.listarFilmes(adminSlug).then(({ filmes }) => setFilmes(filmes), tratarErro);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adminSlug]);

  // Busca com espera curta depois que a pessoa para de digitar. Respostas atrasadas são ignoradas.
  useEffect(() => {
    const texto = busca.trim();
    if (modo !== 'busca' || texto.length < 2) {
      setSugestoes([]);
      setBuscou(false);
      setBuscando(false);
      return;
    }
    const numero = ++ultimaBusca.current;
    setBuscando(true);
    const id = setTimeout(async () => {
      try {
        const { resultados } = await api.buscarTmdb(adminSlug, texto);
        if (numero !== ultimaBusca.current) return;
        setSugestoes(resultados);
        setBuscou(true);
      } catch (e) {
        if (numero !== ultimaBusca.current) return;
        if (e instanceof ErroApi && e.status === 502) {
          // TMDB fora do ar: segue com texto livre, já com o que foi digitado (3.12).
          setErro(e.message);
          irParaTextoLivre(texto);
        } else tratarErro(e);
      } finally {
        if (numero === ultimaBusca.current) setBuscando(false);
      }
    }, ESPERA_DIGITACAO_MS);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busca, modo, adminSlug]);

  function irParaTextoLivre(tituloInicial = '') {
    setModo('livre');
    setTitulo(tituloInicial);
    setAno('');
    setTimeout(() => campoTitulo.current?.focus(), 0);
  }

  function irParaBusca() {
    setModo('busca');
    setErro('');
    setTimeout(() => campoBusca.current?.focus(), 0);
  }

  async function concluir(acao: () => Promise<{ filmes: Filme[] }>, depois: () => void) {
    setErro('');
    setOcupado(true);
    try {
      const { filmes } = await acao();
      setFilmes(filmes);
      aoMudar?.();
      depois();
    } catch (e) {
      tratarErro(e);
    } finally {
      setOcupado(false);
    }
  }

  function escolher(s: SugestaoTmdb) {
    concluir(
      () => api.adicionarFilmeTmdb(adminSlug, s.tmdb_id),
      () => {
        setBusca('');
        setSugestoes([]);
        campoBusca.current?.focus();
      },
    );
  }

  function adicionarLivre(e: FormEvent) {
    e.preventDefault();
    const validacao = validarFilmeLivre(titulo, ano);
    if (!validacao.ok) return setErro(validacao.erro);
    concluir(
      () => api.adicionarFilmeLivre(adminSlug, titulo, ano),
      () => {
        setTitulo('');
        setAno('');
        irParaBusca();
      },
    );
  }

  async function remover(filme: Filme) {
    if (!window.confirm(`Remover "${filme.titulo}" da lista?`)) return;
    concluir(() => api.removerFilme(adminSlug, filme.id), () => {});
  }

  const cheia = (filmes?.length ?? 0) >= LIMITES.filmesMaxPorVotacao;
  const jaNaLista = new Set((filmes ?? []).map((f) => f.titulo.toLowerCase() + '|' + (f.ano ?? '')));

  return (
    <section className="filmes">
      <h2>Filmes {filmes && filmes.length > 0 && <span className="filmes__total">({filmes.length})</span>}</h2>

      {!editavel && <p className="aviso">🔒 A votação já abriu: a lista de filmes está travada.</p>}

      {editavel && modo === 'busca' && (
        <div className="busca">
          <input
            ref={campoBusca}
            className="busca__campo"
            type="search"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            maxLength={100}
            placeholder="Buscar filme pelo nome…"
            aria-label="Buscar filme pelo nome"
            autoComplete="off"
            disabled={ocupado || cheia}
          />
          {buscando && <p className="dica">Buscando…</p>}

          {sugestoes.length > 0 && (
            <ul className="busca__resultados" aria-label="Resultados da busca">
              {sugestoes.map((s) => {
                const repetido = jaNaLista.has(s.titulo.toLowerCase() + '|' + (s.ano ?? ''));
                return (
                  <li key={s.tmdb_id}>
                    <button type="button" className="sugestao" onClick={() => escolher(s)} disabled={ocupado || repetido}>
                      {s.poster_url ? (
                        <img className="sugestao__poster" src={miniatura(s.poster_url)!} alt="" loading="lazy" width={46} height={69} />
                      ) : (
                        <span className="sugestao__poster sugestao__poster--vazio" aria-hidden="true">🎬</span>
                      )}
                      <span className="sugestao__texto">
                        <span className="sugestao__titulo">
                          {s.titulo}
                          {s.ano && <span className="filme__ano"> ({s.ano})</span>}
                        </span>
                        {s.titulo_original && <span className="sugestao__original">{s.titulo_original}</span>}
                        {repetido && <span className="sugestao__original">Já está na lista</span>}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          {buscou && !buscando && sugestoes.length === 0 && <p className="dica">Nenhum filme encontrado na TMDB.</p>}

          <button type="button" className="link-botao" onClick={() => irParaTextoLivre(busca.trim())} disabled={ocupado || cheia}>
            Não achou? Adicionar {busca.trim() ? `"${busca.trim()}"` : 'um filme'} como texto livre
          </button>
        </div>
      )}

      {editavel && modo === 'livre' && (
        <form className="filmes__form" onSubmit={adicionarLivre}>
          <input
            ref={campoTitulo}
            value={titulo}
            onChange={(e) => setTitulo(e.target.value)}
            maxLength={LIMITES.tituloFilmeMaxCaracteres}
            placeholder="Nome do filme"
            aria-label="Nome do filme"
            disabled={ocupado || cheia}
          />
          <input
            value={ano}
            onChange={(e) => setAno(e.target.value.replace(/\D/g, '').slice(0, 4))}
            inputMode="numeric"
            placeholder="Ano"
            aria-label="Ano (opcional)"
            disabled={ocupado || cheia}
          />
          <button type="submit" className="botao botao--principal" disabled={ocupado || cheia || !titulo.trim()}>
            Adicionar
          </button>
          <button type="button" className="link-botao filmes__voltar" onClick={irParaBusca}>
            ← Voltar para a busca da TMDB
          </button>
          <p className="dica filmes__voltar">Texto livre não tem pôster, e o app não consegue checar a franquia: confira na mão.</p>
        </form>
      )}

      {cheia && editavel && <p className="dica">Limite de {LIMITES.filmesMaxPorVotacao} filmes atingido.</p>}
      {erro && <p className="erro" role="alert">{erro}</p>}

      {filmes === null ? (
        <p>Carregando filmes…</p>
      ) : filmes.length === 0 ? (
        <p className="filmes__vazio">Nenhum filme ainda. Busque o primeiro acima.</p>
      ) : (
        <ol className="filmes__lista">
          {filmes.map((f) => (
            <li key={f.id} className="filme">
              <span className="filme__numero">{f.numero}</span>
              {f.poster_url ? (
                <img className="filme__poster" src={miniatura(f.poster_url)!} alt="" loading="lazy" width={36} height={54} />
              ) : (
                <span className="filme__poster filme__poster--vazio" aria-hidden="true">🎬</span>
              )}
              <span className="filme__titulo">
                {f.titulo}
                {f.ano && <span className="filme__ano"> ({f.ano})</span>}
              </span>
              {editavel && (
                <button type="button" className="botao botao--pequeno" onClick={() => remover(f)} disabled={ocupado} aria-label={`Remover ${f.titulo}`}>
                  Remover
                </button>
              )}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
