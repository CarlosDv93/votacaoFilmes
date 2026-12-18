import { describe, expect, it } from 'vitest';
import { hashIp, obterIp } from './ip';
import { adminSlugValido, gerarAdminSlug, gerarSlugPublico } from './slug';
import { linkPublicoValido } from '../../../src/dominio/links';
import { criarTokenSessao, lerCookie, montarCookieSessao, sessaoValida } from './sessao';
import { conferirSenha, gerarHashSenha, validarSenhaNova } from './senha';

const SAL = 'sal-de-teste-com-tamanho-ok';
const SEGREDO = 'segredo-de-teste-com-pelo-menos-32-caracteres';

describe('hash do IP', () => {
  it('dois visitantes diferentes geram hashes diferentes', () => {
    expect(hashIp('200.100.50.1', SAL)).not.toBe(hashIp('200.100.50.2', SAL));
    expect(hashIp('2804:14c::1', SAL)).not.toBe(hashIp('2804:14c::2', SAL));
  });

  it('o mesmo IP gera o mesmo hash', () => {
    expect(hashIp('200.100.50.1', SAL)).toBe(hashIp('200.100.50.1', SAL));
  });

  it('não contém o IP puro e muda com o sal', () => {
    const h = hashIp('200.100.50.1', SAL);
    expect(h).not.toContain('200.100');
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(hashIp('200.100.50.1', SAL + 'x')).not.toBe(h);
  });

  it('recusa sal vazio ou curto', () => {
    expect(() => hashIp('1.1.1.1', '')).toThrow();
    expect(() => hashIp('1.1.1.1', 'curto')).toThrow();
  });
});

describe('obterIp', () => {
  const req = (headers: Record<string, string>) => new Request('https://exemplo.test', { headers });

  it('usa context.ip', () => {
    expect(obterIp(req({}), { ip: '1.2.3.4' })).toBe('1.2.3.4');
  });

  it('usa x-nf-client-connection-ip como reserva', () => {
    expect(obterIp(req({ 'x-nf-client-connection-ip': '5.6.7.8' }), {})).toBe('5.6.7.8');
  });

  it('ignora x-forwarded-for', () => {
    expect(obterIp(req({ 'x-forwarded-for': '9.9.9.9' }), {})).toBeNull();
  });
});

describe('links', () => {
  it('link do painel: 16 caracteres aleatórios, válidos e sem repetição', () => {
    const slugs = new Set(Array.from({ length: 1000 }, () => gerarAdminSlug()));
    expect(slugs.size).toBe(1000);
    for (const s of slugs) {
      expect(s).toHaveLength(16);
      expect(adminSlugValido(s)).toBe(true);
    }
  });

  it('link do chat: nome escolhido + 4 caracteres, e o mesmo nome gera links diferentes', () => {
    const a = gerarSlugPublico('filme-de-sexta');
    const b = gerarSlugPublico('filme-de-sexta');
    expect(a).toMatch(/^filme-de-sexta-[a-z0-9]{4}$/);
    expect(linkPublicoValido(a)).toBe(true);
    // 31^4 ≈ 923 mil combinações: duas iguais seguidas é praticamente impossível.
    expect(a).not.toBe(b);
  });

  it('link do chat não serve como link do painel', () => {
    expect(adminSlugValido(gerarSlugPublico('filme-de-sexta'))).toBe(false);
  });

  it('adminSlugValido recusa lixo', () => {
    expect(adminSlugValido('abc')).toBe(false);
    expect(adminSlugValido('../../etc/passwd')).toBe(false);
  });
});

describe('sessão do painel', () => {
  const agora = Date.UTC(2026, 11, 18, 15, 0, 0);

  it('vale para a votação certa dentro do prazo', () => {
    const t = criarTokenSessao('votacao-1', SEGREDO, 3600, agora);
    expect(sessaoValida(t, 'votacao-1', SEGREDO, agora + 1000)).toBe(true);
  });

  it('a sessão da votação 1 NÃO abre a votação 2', () => {
    const t = criarTokenSessao('votacao-1', SEGREDO, 3600, agora);
    expect(sessaoValida(t, 'votacao-2', SEGREDO, agora)).toBe(false);
  });

  it('expira', () => {
    const t = criarTokenSessao('votacao-1', SEGREDO, 3600, agora);
    expect(sessaoValida(t, 'votacao-1', SEGREDO, agora + 3601 * 1000)).toBe(false);
  });

  it('recusa token adulterado ou assinado com outro segredo', () => {
    const t = criarTokenSessao('votacao-1', SEGREDO, 3600, agora);
    const [dados, assinatura] = t.split('.');
    const falso = Buffer.from(JSON.stringify({ v: 'votacao-2', exp: 9e9 })).toString('base64url');
    expect(sessaoValida(`${falso}.${assinatura}`, 'votacao-2', SEGREDO, agora)).toBe(false);
    const trocado = (assinatura[0] === 'A' ? 'B' : 'A') + assinatura.slice(1);
    expect(sessaoValida(`${dados}.${trocado}`, 'votacao-1', SEGREDO, agora)).toBe(false);
    expect(sessaoValida(criarTokenSessao('votacao-1', SEGREDO + 'x', 3600, agora), 'votacao-1', SEGREDO, agora)).toBe(false);
    expect(sessaoValida(null, 'votacao-1', SEGREDO, agora)).toBe(false);
    expect(sessaoValida('lixo', 'votacao-1', SEGREDO, agora)).toBe(false);
  });

  it('cookie é HttpOnly, Secure e SameSite, e pode ser lido de volta', () => {
    const t = criarTokenSessao('abc-123', SEGREDO, 3600, agora);
    const cookie = montarCookieSessao('abc-123', t, 3600);
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('Secure');
    expect(cookie).toContain('SameSite=Strict');
    const req = new Request('https://exemplo.test', { headers: { cookie: `outro=1; ${cookie.split(';')[0]}` } });
    expect(lerCookie(req, 'adm_abc123')).toBe(t);
  });
});

describe('senha', () => {
  it('valida tamanho mínimo', () => {
    expect(validarSenhaNova('123')).not.toBeNull();
    expect(validarSenhaNova('1812')).toBeNull();
    expect(validarSenhaNova(undefined)).not.toBeNull();
  });

  it('hash confere com a senha certa e recusa a errada', async () => {
    const hash = await gerarHashSenha('18/12/2026');
    expect(hash).not.toContain('18/12/2026');
    expect(await conferirSenha('18/12/2026', hash)).toBe(true);
    expect(await conferirSenha('17/12/2026', hash)).toBe(false);
  });
});
