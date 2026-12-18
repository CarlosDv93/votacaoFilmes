import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, ErroApi } from '../api';
import { Cinema } from '../componentes/Cinema';
import { APP_NAME, LIMITES } from '../config';
import { nomeParaLink, validarNomeLink } from '../dominio/links';

/** Página inicial: criar uma votação nova com nome e senha (PLANO.md 3.1). */
export function Inicio() {
  const navegar = useNavigate();
  const [nome, setNome] = useState('');
  // O link acompanha o nome até a pessoa editar o campo do link.
  const [link, setLink] = useState('');
  const [linkEditado, setLinkEditado] = useState(false);
  const [senha, setSenha] = useState('');
  const [confirmacao, setConfirmacao] = useState('');
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);

  const linkFinal = nomeParaLink(linkEditado ? link : nome);

  async function criar(e: FormEvent) {
    e.preventDefault();
    setErro('');
    if (!nome.trim()) return setErro('Dê um nome para a votação.');
    const problemaLink = validarNomeLink(linkFinal);
    if (problemaLink) return setErro(problemaLink);
    if (senha.length < LIMITES.senhaMinCaracteres) return setErro(`A senha precisa ter pelo menos ${LIMITES.senhaMinCaracteres} caracteres.`);
    if (senha !== confirmacao) return setErro('As duas senhas não são iguais.');

    setEnviando(true);
    try {
      const { admin_slug } = await api.criarVotacao(nome.trim(), senha, linkFinal);
      navegar(`/admin/${admin_slug}`, { state: { recemCriada: true } });
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
      setEnviando(false);
    }
  }

  return (
    <Cinema>
      <h1>{APP_NAME}</h1>
      <p className="subtitulo">Escolha o filme da live junto com o chat.</p>

      <form className="formulario" onSubmit={criar}>
        <h2>Nova votação</h2>

        <label>
          Nome da votação
          <input
            value={nome}
            onChange={(e) => setNome(e.target.value)}
            maxLength={LIMITES.nomeMaxCaracteres}
            placeholder="Ex.: Filme de sexta"
            autoFocus
            required
          />
        </label>

        <label>
          Link do chat
          <input
            value={linkEditado ? link : linkFinal}
            onChange={(e) => {
              // Apagou tudo: volta a acompanhar o nome da votação.
              setLinkEditado(e.target.value !== '');
              setLink(e.target.value);
            }}
            onBlur={() => linkEditado && setLink(nomeParaLink(link))}
            maxLength={LIMITES.linkNomeMaxCaracteres + 10}
            placeholder="filme-de-sexta"
            autoCapitalize="none"
            spellCheck={false}
          />
          <span className="dica">
            O chat vai receber: <code>{window.location.host}/v/{linkFinal || '…'}-????</code>
            <br />
            Os 4 caracteres do final são sorteados para o link nunca repetir. O link do painel é outro, secreto.
          </span>
        </label>

        <label>
          Senha do painel
          <input type="password" value={senha} onChange={(e) => setSenha(e.target.value)} maxLength={72} autoComplete="new-password" required />
        </label>

        <label>
          Repita a senha
          <input type="password" value={confirmacao} onChange={(e) => setConfirmacao(e.target.value)} maxLength={72} autoComplete="new-password" required />
        </label>

        <p className="aviso" role="note">
          ⚠️ <strong>Guarde esta senha.</strong> Não existe conta nem e-mail, então <strong>não dá para recuperar</strong>.
          Ela abre o painel só desta votação.
        </p>

        {erro && <p className="erro" role="alert">{erro}</p>}

        <button type="submit" className="botao botao--principal" disabled={enviando}>
          {enviando ? 'Criando…' : 'Criar votação'}
        </button>
      </form>
    </Cinema>
  );
}
