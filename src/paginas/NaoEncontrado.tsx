import { Link } from 'react-router-dom';
import { Cinema } from '../componentes/Cinema';

export function NaoEncontrado() {
  return (
    <Cinema>
      <h1>Página não encontrada</h1>
      <p>Esse endereço não existe.</p>
      <Link to="/" className="botao">
        Ir para o início
      </Link>
    </Cinema>
  );
}
