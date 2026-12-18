import { defineConfig, type Plugin } from 'vitest/config';
import react from '@vitejs/plugin-react';

/**
 * Política de segurança de conteúdo (CSP), só no site publicado (no modo de desenvolvimento o Vite usa
 * scripts embutidos que ela bloquearia). A página só pode carregar scripts do próprio site, pôsteres da
 * TMDB e falar com o próprio servidor e com o Supabase (tempo real).
 * O bloqueio de "abrir dentro de um quadro" fica nos cabeçalhos do netlify.toml.
 */
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' https://image.tmdb.org data:",
  "connect-src 'self' https://*.supabase.co wss://*.supabase.co",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join('; ');

function cspNoBuild(): Plugin {
  return {
    name: 'csp-no-build',
    apply: 'build',
    transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' }],
  };
}

export default defineConfig({
  plugins: [react(), cspNoBuild()],
  test: {
    include: ['src/**/*.test.ts', 'netlify/**/*.test.ts'],
    environment: 'node',
  },
});
