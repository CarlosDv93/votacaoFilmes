/**
 * Relógio corrigido pela hora do servidor (PLANO.md 3.8).
 * Cada resposta do servidor traz `agora`; guardamos a diferença para o relógio do aparelho.
 * Os cronômetros usam só durações (até termina_em), então não dependem de fuso.
 */
import { useEffect, useState } from 'react';
import { FUSO_HORARIO } from './config';

let desvioMs = 0;

/**
 * Amostras recentes do desvio. Uma resposta que veio do cache (o estado público fica 1 s no cache do
 * Netlify) ou que demorou na rede só pode fazer o servidor parecer ATRASADO, nunca adiantado.
 * Por isso vale a MAIOR amostra do último minuto: é a mais próxima da hora real.
 * Amostras antigas saem, para acompanhar se o relógio do aparelho for mudado.
 */
const amostras: { desvio: number; em: number }[] = [];
const JANELA_AMOSTRAS_MS = 60_000;

/** Atualiza o desvio com a hora do servidor (chamar a cada resposta que traz `agora`). */
export function sincronizar(agoraServidor: string | undefined): void {
  if (!agoraServidor) return;
  const t = new Date(agoraServidor).getTime();
  if (!Number.isFinite(t)) return;
  const agoraLocal = Date.now();
  amostras.push({ desvio: t - agoraLocal, em: agoraLocal });
  while (amostras.length > 1 && agoraLocal - amostras[0].em > JANELA_AMOSTRAS_MS) amostras.shift();
  desvioMs = Math.max(...amostras.map((a) => a.desvio));
}

/** "Agora" na hora do servidor. */
export function agoraServidor(): number {
  return Date.now() + desvioMs;
}

/** Segundos que faltam até `ate` (nunca negativo). */
export function segundosAte(ate: string | null | undefined): number {
  if (!ate) return 0;
  return Math.max(0, Math.ceil((new Date(ate).getTime() - agoraServidor()) / 1000));
}

/** Re-renderiza o componente a cada `intervaloMs`, para os cronômetros andarem. */
export function useTique(intervaloMs = 250): number {
  const [t, setT] = useState(() => agoraServidor());
  useEffect(() => {
    const id = setInterval(() => setT(agoraServidor()), intervaloMs);
    return () => clearInterval(id);
  }, [intervaloMs]);
  return t;
}

/** 245 → "4:05" */
export function formatarDuracao(segundos: number): string {
  const m = Math.floor(segundos / 60);
  const s = segundos % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

/** Data e hora sempre no horário de Brasília. */
export function formatarDataHora(iso: string): string {
  return new Intl.DateTimeFormat('pt-BR', { timeZone: FUSO_HORARIO, dateStyle: 'short', timeStyle: 'short' }).format(new Date(iso));
}
