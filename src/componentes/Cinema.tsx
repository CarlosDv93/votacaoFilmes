import type { ReactNode } from 'react';

/** Moldura de cinema: cortinas vermelhas nas laterais (só em telas largas), a tela no centro e o rodapé. */
export function Cinema({ children }: { children: ReactNode }) {
  return (
    <div className="cinema">
      <div className="cortina cortina--esquerda" aria-hidden="true" />
      <div className="cinema__centro">
        <main className="tela">{children}</main>
        <Rodape />
      </div>
      <div className="cortina cortina--direita" aria-hidden="true" />
    </div>
  );
}

/**
 * Crédito exigido pelos termos da TMDB (API Terms of Use, parágrafo 3): logo oficial, menos destacado que a
 * marca do app, e o aviso de que a TMDB não endossa o produto. Logo baixado de themoviedb.org/about/logos-attribution.
 */
function Rodape() {
  return (
    <footer className="rodape">
      <a href="https://www.themoviedb.org/" target="_blank" rel="noopener noreferrer" className="rodape__tmdb" aria-label="The Movie Database (TMDB)">
        <img src="/tmdb-logo.svg" alt="TMDB" className="rodape__logo" />
      </a>
      <span>Este site usa a TMDB e as APIs da TMDB, mas não é endossado, certificado nem aprovado de outra forma pela TMDB.</span>
    </footer>
  );
}
