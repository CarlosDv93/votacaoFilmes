import { describe, expect, it } from 'vitest';
import { chaveTitulo, validarFilmeLivre } from './filmes';

describe('chaveTitulo', () => {
  it('ignora maiúsculas, acentos e símbolos', () => {
    expect(chaveTitulo('Duna: Parte Dois')).toBe(chaveTitulo('duna parte dois'));
    expect(chaveTitulo('O Auto da Compadecida')).toBe(chaveTitulo('o auto da compadecida'));
    expect(chaveTitulo('Ação')).toBe('acao');
    expect(chaveTitulo('  Matrix   Reloaded ')).toBe('matrix reloaded');
  });

  it('títulos diferentes têm chaves diferentes', () => {
    expect(chaveTitulo('Matrix')).not.toBe(chaveTitulo('Matrix Reloaded'));
  });
});

describe('validarFilmeLivre', () => {
  it('aceita título com e sem ano', () => {
    expect(validarFilmeLivre('Duna', '2021', 2026)).toEqual({ ok: true, titulo: 'Duna', ano: 2021 });
    expect(validarFilmeLivre('Duna', '', 2026)).toEqual({ ok: true, titulo: 'Duna', ano: null });
    expect(validarFilmeLivre('Duna', null, 2026)).toEqual({ ok: true, titulo: 'Duna', ano: null });
    expect(validarFilmeLivre('Duna', 1984, 2026)).toEqual({ ok: true, titulo: 'Duna', ano: 1984 });
  });

  it('limpa espaços extras do título', () => {
    expect(validarFilmeLivre('  Cidade   de  Deus ', '', 2026)).toMatchObject({ titulo: 'Cidade de Deus' });
  });

  it('recusa título vazio, só símbolos ou longo demais', () => {
    expect(validarFilmeLivre('', '', 2026).ok).toBe(false);
    expect(validarFilmeLivre('   ', '', 2026).ok).toBe(false);
    expect(validarFilmeLivre('!!!', '', 2026).ok).toBe(false);
    expect(validarFilmeLivre('a'.repeat(201), '', 2026).ok).toBe(false);
    expect(validarFilmeLivre(123, '', 2026).ok).toBe(false);
  });

  it('recusa ano inválido', () => {
    expect(validarFilmeLivre('Duna', '1800', 2026).ok).toBe(false);
    expect(validarFilmeLivre('Duna', '2040', 2026).ok).toBe(false);
    expect(validarFilmeLivre('Duna', '20a1', 2026).ok).toBe(false);
    expect(validarFilmeLivre('Duna', 2021.5, 2026).ok).toBe(false);
  });
});
