import { describe, expect, it } from 'vitest';
import { linkPublicoValido, nomeParaLink, validarNomeLink } from './links';

describe('nomeParaLink', () => {
  it('tira acentos, espaços e símbolos', () => {
    expect(nomeParaLink('Sessão da Live!')).toBe('sessao-da-live');
    expect(nomeParaLink('  Filme de Sexta  ')).toBe('filme-de-sexta');
    expect(nomeParaLink('Pipoca & Guaraná 2')).toBe('pipoca-guarana-2');
    expect(nomeParaLink('Ação/Comédia___Terror')).toBe('acao-comedia-terror');
  });

  it('corta no tamanho máximo sem terminar em hífen', () => {
    const r = nomeParaLink('a'.repeat(39) + ' bbbbbb');
    expect(r.length).toBeLessThanOrEqual(40);
    expect(r.endsWith('-')).toBe(false);
  });

  it('texto só com símbolos vira vazio', () => {
    expect(nomeParaLink('!!! ???')).toBe('');
  });
});

describe('validarNomeLink', () => {
  it('aceita nomes normais', () => {
    expect(validarNomeLink('filme-de-sexta')).toBeNull();
    expect(validarNomeLink('abc')).toBeNull();
  });

  it('recusa curto, longo, maiúsculas, acentos e hífens soltos', () => {
    expect(validarNomeLink('ab')).not.toBeNull();
    expect(validarNomeLink('a'.repeat(41))).not.toBeNull();
    expect(validarNomeLink('Filme')).not.toBeNull();
    expect(validarNomeLink('sessão')).not.toBeNull();
    expect(validarNomeLink('-filme')).not.toBeNull();
    expect(validarNomeLink('filme--sexta')).not.toBeNull();
    expect(validarNomeLink('../admin')).not.toBeNull();
  });
});

describe('linkPublicoValido', () => {
  it('aceita nome + código', () => {
    expect(linkPublicoValido('filme-de-sexta-k7m2')).toBe(true);
  });

  it('recusa lixo', () => {
    expect(linkPublicoValido('abc')).toBe(false);
    expect(linkPublicoValido('../../etc')).toBe(false);
    expect(linkPublicoValido('a'.repeat(51))).toBe(false);
  });
});
