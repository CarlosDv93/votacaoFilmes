import { describe, expect, it } from 'vitest';
import { RODADAS } from '../config';
import {
  apurarRodada,
  ErroRegra,
  iniciarVotacao,
  proximoPasso,
  validarEscolhaManual,
  type Apuracao,
  type RodadaEncerrada,
  type TipoRodada,
} from './rodadas';

const r = (tipo: TipoRodada, filmeIds: string[], apuracao: Apuracao): RodadaEncerrada => ({ tipo, filmeIds, apuracao });
const zero: Apuracao = { tipo: 'zero_votos' };
const empate = (...ids: string[]): Apuracao => ({ tipo: 'empate', filmeIds: ids });
const vence = (id: string): Apuracao => ({ tipo: 'vencedor', filmeId: id });

describe('apurarRodada', () => {
  it('um filme com mais votos vence', () => {
    expect(apurarRodada(['a', 'b', 'c'], { a: 3, b: 5, c: 1 })).toEqual(vence('b'));
  });

  it('dois ou mais com o maior número de votos empatam, e os demais saem', () => {
    expect(apurarRodada(['a', 'b', 'c'], { a: 4, b: 4, c: 2 })).toEqual(empate('a', 'b'));
  });

  it('empate entre todos', () => {
    expect(apurarRodada(['a', 'b'], { a: 1, b: 1 })).toEqual(empate('a', 'b'));
  });

  it('nenhum voto é zero votos', () => {
    expect(apurarRodada(['a', 'b'], {})).toEqual(zero);
  });

  it('filme ausente do placar conta como zero', () => {
    expect(apurarRodada(['a', 'b'], { a: 1 })).toEqual(vence('a'));
  });

  it('ignora votos em filme fora da rodada', () => {
    expect(apurarRodada(['a', 'b'], { a: 1, b: 1, x: 9 })).toEqual(empate('a', 'b'));
  });

  it('rodada sem filmes é erro', () => {
    expect(() => apurarRodada([], {})).toThrow(ErroRegra);
  });
});

describe('iniciarVotacao', () => {
  it('zero filmes não pode abrir', () => {
    expect(() => iniciarVotacao([])).toThrow(ErroRegra);
  });

  it('um filme vence direto, sem votação', () => {
    expect(iniciarVotacao(['a'])).toEqual({ acao: 'vencedor', filmeId: 'a' });
  });

  it('dois ou mais abrem a rodada inicial de 4 minutos com todos', () => {
    expect(iniciarVotacao(['a', 'b', 'c'])).toEqual({
      acao: 'abrir_rodada',
      tipo: 'inicial',
      filmeIds: ['a', 'b', 'c'],
      duracaoSegundos: 240,
    });
  });

  it('filme repetido é erro', () => {
    expect(() => iniciarVotacao(['a', 'a'])).toThrow(ErroRegra);
  });
});

describe('proximoPasso', () => {
  const todos = ['a', 'b', 'c'];

  it('configuração bate com o PLANO (4 / 3 / 2 minutos, 2 desempates, 1 repetição)', () => {
    expect(RODADAS).toMatchObject({
      duracaoInicialSeg: 240,
      duracaoDesempateSeg: 180,
      duracaoSemVotosSeg: 120,
      maxDesempates: 2,
      maxRepeticoesSemVotos: 1,
    });
  });

  it('vencedor na rodada inicial encerra a votação', () => {
    expect(proximoPasso([r('inicial', todos, vence('b'))])).toEqual({ acao: 'vencedor', filmeId: 'b' });
  });

  it('empate na inicial abre o 1º desempate de 3 minutos só com os empatados', () => {
    expect(proximoPasso([r('inicial', todos, empate('a', 'c'))])).toEqual({
      acao: 'abrir_rodada',
      tipo: 'desempate',
      filmeIds: ['a', 'c'],
      duracaoSegundos: 180,
    });
  });

  it('empate no 1º desempate abre o 2º desempate com quem continua empatado', () => {
    expect(
      proximoPasso([r('inicial', todos, empate('a', 'b', 'c')), r('desempate', todos, empate('a', 'b'))]),
    ).toEqual({ acao: 'abrir_rodada', tipo: 'desempate', filmeIds: ['a', 'b'], duracaoSegundos: 180 });
  });

  it('empate depois do 2º desempate vai para a escolha manual, só com os empatados', () => {
    expect(
      proximoPasso([
        r('inicial', todos, empate('a', 'b', 'c')),
        r('desempate', todos, empate('a', 'b', 'c')),
        r('desempate', todos, empate('a', 'b')),
      ]),
    ).toEqual({ acao: 'escolha_manual', filmeIds: ['a', 'b'] });
  });

  it('vencedor no 2º desempate encerra', () => {
    expect(
      proximoPasso([
        r('inicial', todos, empate('a', 'b')),
        r('desempate', ['a', 'b'], empate('a', 'b')),
        r('desempate', ['a', 'b'], vence('a')),
      ]),
    ).toEqual({ acao: 'vencedor', filmeId: 'a' });
  });

  it('zero votos na inicial repete uma vez, 2 minutos, mesmos filmes', () => {
    expect(proximoPasso([r('inicial', todos, zero)])).toEqual({
      acao: 'abrir_rodada',
      tipo: 'sem_votos',
      filmeIds: todos,
      duracaoSegundos: 120,
    });
  });

  it('zero votos de novo vai para a escolha manual', () => {
    expect(proximoPasso([r('inicial', todos, zero), r('sem_votos', todos, zero)])).toEqual({
      acao: 'escolha_manual',
      filmeIds: todos,
    });
  });

  it('repetição da inicial NÃO gasta desempate: depois dela ainda há 2 desempates', () => {
    const h = [r('inicial', todos, zero), r('sem_votos', todos, empate('a', 'b'))];
    expect(proximoPasso(h)).toMatchObject({ acao: 'abrir_rodada', tipo: 'desempate', filmeIds: ['a', 'b'] });

    h.push(r('desempate', ['a', 'b'], empate('a', 'b')));
    expect(proximoPasso(h)).toMatchObject({ acao: 'abrir_rodada', tipo: 'desempate' });

    h.push(r('desempate', ['a', 'b'], empate('a', 'b')));
    expect(proximoPasso(h)).toEqual({ acao: 'escolha_manual', filmeIds: ['a', 'b'] });
  });

  it('zero votos no 1º desempate repete, e essa repetição CONTA como o 2º desempate', () => {
    const h = [r('inicial', todos, empate('a', 'b')), r('desempate', ['a', 'b'], zero)];
    expect(proximoPasso(h)).toEqual({
      acao: 'abrir_rodada',
      tipo: 'sem_votos',
      filmeIds: ['a', 'b'],
      duracaoSegundos: 120,
    });

    // Empate na repetição: já foram 2 desempates, então escolha manual.
    h.push(r('sem_votos', ['a', 'b'], empate('a', 'b')));
    expect(proximoPasso(h)).toEqual({ acao: 'escolha_manual', filmeIds: ['a', 'b'] });
  });

  it('vencedor na repetição de um desempate encerra', () => {
    expect(
      proximoPasso([
        r('inicial', todos, empate('a', 'b')),
        r('desempate', ['a', 'b'], zero),
        r('sem_votos', ['a', 'b'], vence('b')),
      ]),
    ).toEqual({ acao: 'vencedor', filmeId: 'b' });
  });

  it('zero votos no 2º desempate repete uma vez; se empatar de novo, escolha manual', () => {
    const h = [
      r('inicial', todos, empate('a', 'b')),
      r('desempate', ['a', 'b'], empate('a', 'b')),
      r('desempate', ['a', 'b'], zero),
    ];
    expect(proximoPasso(h)).toMatchObject({ acao: 'abrir_rodada', tipo: 'sem_votos', filmeIds: ['a', 'b'] });

    h.push(r('sem_votos', ['a', 'b'], empate('a', 'b')));
    expect(proximoPasso(h)).toEqual({ acao: 'escolha_manual', filmeIds: ['a', 'b'] });
  });

  it('a repetição por zero votos só acontece uma vez na votação inteira', () => {
    // Já repetiu na inicial; depois um desempate com zero votos vai direto para a escolha manual.
    expect(
      proximoPasso([
        r('inicial', todos, zero),
        r('sem_votos', todos, empate('a', 'b')),
        r('desempate', ['a', 'b'], zero),
      ]),
    ).toEqual({ acao: 'escolha_manual', filmeIds: ['a', 'b'] });
  });

  it('histórico vazio ou sem rodada inicial é erro', () => {
    expect(() => proximoPasso([])).toThrow(ErroRegra);
    expect(() => proximoPasso([r('desempate', todos, zero)])).toThrow(ErroRegra);
  });
});

describe('validarEscolhaManual', () => {
  it('aceita um filme da última rodada', () => {
    expect(() => validarEscolhaManual(['a', 'b'], 'a')).not.toThrow();
  });

  it('recusa filme de fora', () => {
    expect(() => validarEscolhaManual(['a', 'b'], 'c')).toThrow(ErroRegra);
  });
});
