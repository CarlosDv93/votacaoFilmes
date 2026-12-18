import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import { api, ErroApi, type StatusVotacao, type VotacaoAdmin } from '../api';
import { Cinema } from '../componentes/Cinema';
import { ListaFilmes } from '../componentes/ListaFilmes';
import { PainelVotacao } from '../componentes/PainelVotacao';

const NOME_STATUS: Record<StatusVotacao, string> = {
  rascunho: 'Preparando (ainda não abriu)',
  em_andamento: 'Votação em andamento',
  aguardando_escolha_manual: 'Aguardando a sua escolha',
  finalizada: 'Encerrada (somente consulta)',
};

type Estado = { fase: 'carregando' } | { fase: 'senha' } | { fase: 'painel'; votacao: VotacaoAdmin } | { fase: 'erro'; mensagem: string };

/** Painel da streamer: pede a senha se não houver sessão; depois mostra o painel (PLANO.md 3.1 e 4). */
export function Admin() {
  const { adminSlug = '' } = useParams();
  const [estado, setEstado] = useState<Estado>({ fase: 'carregando' });

  useEffect(() => {
    let ativo = true;
    api
      .sessaoAdmin(adminSlug)
      .then(({ votacao }) => ativo && setEstado({ fase: 'painel', votacao }))
      .catch((e) => {
        if (!ativo) return;
        if (e instanceof ErroApi && e.status === 401) setEstado({ fase: 'senha' });
        else setEstado({ fase: 'erro', mensagem: e instanceof ErroApi ? e.message : 'Algo deu errado.' });
      });
    return () => {
      ativo = false;
    };
  }, [adminSlug]);

  return (
    <Cinema>
      {estado.fase === 'carregando' && <p>Carregando…</p>}
      {estado.fase === 'erro' && <p className="erro">{estado.mensagem}</p>}
      {estado.fase === 'senha' && <FormularioSenha adminSlug={adminSlug} aoEntrar={(votacao) => setEstado({ fase: 'painel', votacao })} />}
      {estado.fase === 'painel' && <Painel votacao={estado.votacao} aoSair={() => setEstado({ fase: 'senha' })} />}
    </Cinema>
  );
}

function FormularioSenha({ adminSlug, aoEntrar }: { adminSlug: string; aoEntrar: (v: VotacaoAdmin) => void }) {
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);

  async function entrar(e: FormEvent) {
    e.preventDefault();
    setErro('');
    setEnviando(true);
    try {
      const { votacao } = await api.entrarAdmin(adminSlug, senha);
      aoEntrar(votacao);
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
      setSenha('');
    } finally {
      setEnviando(false);
    }
  }

  return (
    <form className="formulario" onSubmit={entrar}>
      <h2>Painel da votação</h2>
      <label>
        Senha
        <input type="password" value={senha} onChange={(e) => setSenha(e.target.value)} maxLength={72} autoComplete="current-password" autoFocus required />
      </label>
      {erro && <p className="erro" role="alert">{erro}</p>}
      <button type="submit" className="botao botao--principal" disabled={enviando || !senha}>
        {enviando ? 'Entrando…' : 'Entrar'}
      </button>
    </form>
  );
}

function Painel({ votacao: inicial, aoSair }: { votacao: VotacaoAdmin; aoSair: () => void }) {
  const recemCriada = Boolean((useLocation().state as { recemCriada?: boolean } | null)?.recemCriada);
  const origem = window.location.origin;
  // A votação muda de situação (aberta, finalizada…) enquanto o painel está aberto.
  const [votacao, setVotacao] = useState(inicial);
  // Avisa o controle da votação quando a lista de filmes muda (para o botão "Abrir" já saber).
  const [versaoFilmes, setVersaoFilmes] = useState(0);
  const aoMudarVotacao = useCallback((v: VotacaoAdmin) => setVotacao(v), []);
  const aoMudarFilmes = useCallback(() => setVersaoFilmes((n) => n + 1), []);

  const lista = (
    <ListaFilmes
      key="filmes"
      adminSlug={votacao.admin_slug}
      editavel={votacao.status === 'rascunho'}
      aoSessaoExpirar={aoSair}
      aoMudar={aoMudarFilmes}
    />
  );
  const controle = (
    <PainelVotacao
      key="votacao"
      adminSlug={votacao.admin_slug}
      slug={votacao.slug}
      versaoFilmes={versaoFilmes}
      aoMudarVotacao={aoMudarVotacao}
      aoSessaoExpirar={aoSair}
    />
  );

  async function sair() {
    await api.sairAdmin(votacao.admin_slug).catch(() => {});
    aoSair();
  }

  return (
    <div className="painel">
      <h1>{votacao.nome}</h1>
      <p className="status">{NOME_STATUS[votacao.status]}</p>

      {recemCriada && (
        <p className="aviso" role="note">
          ✅ Votação criada! Lembre-se: <strong>guarde a senha</strong>, ela não pode ser recuperada.
        </p>
      )}

      {/* Preparando: primeiro os filmes, depois "Abrir". Durante/depois: o controle da votação vem antes. */}
      {votacao.status === 'rascunho' ? [lista, controle] : [controle, lista]}

      <details className="links" open={recemCriada}>
        <summary>🔗 Links da votação</summary>
        <div className="links__lista">
          <LinkCopiavel rotulo="Link para o chat votar" url={`${origem}/v/${votacao.slug}`} />
          <LinkCopiavel rotulo="Link do overlay (fonte de navegador no OBS)" url={`${origem}/overlay/${votacao.slug}`} />
          <LinkCopiavel rotulo="Link deste painel (secreto, não mande para ninguém)" url={`${origem}/admin/${votacao.admin_slug}`} />
        </div>
      </details>

      <button type="button" className="botao" onClick={sair}>
        Sair do painel
      </button>
    </div>
  );
}

/** Sempre o mesmo tamanho, para não revelar nem o comprimento do código. */
const MASCARA = '*'.repeat(15);

function ocultarLink(url: string): string {
  try {
    return `${new URL(url).origin}/${MASCARA}`;
  } catch {
    return MASCARA;
  }
}

function IconeOlho({ aberto }: { aberto: boolean }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
      <circle cx="12" cy="12" r="3" />
      {!aberto && <line x1="3" y1="3" x2="21" y2="21" />}
    </svg>
  );
}

/** Link oculto por padrão (para não vazar se a tela aparecer na live). Copiar funciona mesmo oculto. */
function LinkCopiavel({ rotulo, url }: { rotulo: string; url: string }) {
  const [copiado, setCopiado] = useState(false);
  const [visivel, setVisivel] = useState(false);

  async function copiar() {
    try {
      await navigator.clipboard.writeText(url);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      window.prompt('Copie o link:', url);
    }
  }

  return (
    <div className="link-copiavel">
      <span className="link-copiavel__rotulo">{rotulo}</span>
      <div className="link-copiavel__linha">
        <code className={visivel ? undefined : 'link-copiavel__oculto'}>{visivel ? url : ocultarLink(url)}</code>
        <button
          type="button"
          className="botao botao--pequeno botao--icone"
          onClick={() => setVisivel((v) => !v)}
          aria-label={visivel ? 'Ocultar link' : 'Mostrar link'}
          aria-pressed={visivel}
          title={visivel ? 'Ocultar link' : 'Mostrar link'}
        >
          <IconeOlho aberto={visivel} />
        </button>
        <button type="button" className="botao botao--pequeno" onClick={copiar}>
          {copiado ? 'Copiado!' : 'Copiar'}
        </button>
      </div>
    </div>
  );
}
