/** Peças compartilhadas entre o painel, a tela pública e (depois) o overlay. */
import type { Filme, ResultadoRodada, TipoRodada } from '../api';

export const NOME_TIPO: Record<TipoRodada, string> = {
  inicial: 'Rodada inicial',
  desempate: 'Desempate',
  sem_votos: 'Repetição (ninguém votou)',
};

export function Vencedor({ filme }: { filme?: Filme }) {
  if (!filme) return null;
  return (
    <div className="vencedor">
      <span className="vencedor__rotulo">🏆 Filme escolhido</span>
      <span className="vencedor__titulo">
        {filme.numero}. {filme.titulo}
        {filme.ano && <span className="filme__ano"> ({filme.ano})</span>}
      </span>
    </div>
  );
}

export function ListaCurta({ titulo, ids, filme }: { titulo: string; ids: string[]; filme: (id: string) => Filme | undefined }) {
  return (
    <div className="lista-curta">
      <span className="lista-curta__titulo">{titulo}:</span>{' '}
      {ids.map((id) => {
        const f = filme(id);
        return f ? `${f.numero}. ${f.titulo}` : '?';
      }).join(' · ')}
    </div>
  );
}

/** Resultado de uma rodada encerrada: votos por filme, do mais votado para o menos votado. */
export function Resultado({ resultado, filmes }: { resultado: ResultadoRodada; filmes: Filme[] }) {
  const filme = (id: string) => filmes.find((f) => f.id === id);
  const maior = Math.max(1, ...resultado.votos.map((v) => v.votos));
  const ordenados = [...resultado.votos].sort((a, b) => b.votos - a.votos || (filme(a.filme_id)?.numero ?? 0) - (filme(b.filme_id)?.numero ?? 0));
  const { apuracao } = resultado;
  const destaque = new Set(apuracao.tipo === 'vencedor' ? [apuracao.filmeId] : apuracao.tipo === 'empate' ? apuracao.filmeIds : []);

  let resumo = 'Ninguém votou.';
  if (apuracao.tipo === 'vencedor') resumo = `Mais votado: ${filme(apuracao.filmeId)?.titulo ?? '?'}`;
  if (apuracao.tipo === 'empate') resumo = `Empate entre ${apuracao.filmeIds.map((id) => filme(id)?.titulo ?? '?').join(', ')}`;

  return (
    <div className="resultado">
      <h3>
        Resultado · {NOME_TIPO[resultado.tipo]} (rodada {resultado.numero})
      </h3>
      <p className="resultado__resumo">{resumo}</p>
      <ul className="resultado__lista">
        {ordenados.map((v) => {
          const f = filme(v.filme_id);
          return (
            <li key={v.filme_id} className={destaque.has(v.filme_id) ? 'resultado__item resultado__item--destaque' : 'resultado__item'}>
              <span className="resultado__nome">{f ? `${f.numero}. ${f.titulo}` : '?'}</span>
              <span className="resultado__barra" style={{ width: `${(v.votos / maior) * 100}%` }} aria-hidden="true" />
              <span className="resultado__votos">{v.votos}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
