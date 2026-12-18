import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// O módulo guarda estado (amostras); cada teste carrega uma cópia nova.
async function relogioNovo() {
  vi.resetModules();
  return import('./relogio');
}

describe('sincronizar com a hora do servidor', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-18T12:00:00.000Z'));
  });
  afterEach(() => vi.useRealTimers());

  it('corrige o relógio do aparelho atrasado', async () => {
    const r = await relogioNovo();
    r.sincronizar('2026-12-18T12:00:05.000Z'); // servidor 5 s à frente
    expect(r.agoraServidor()).toBe(Date.parse('2026-12-18T12:00:05.000Z'));
  });

  it('uma resposta velha do cache não atrasa o cronômetro', async () => {
    const r = await relogioNovo();
    r.sincronizar('2026-12-18T12:00:05.000Z');
    r.sincronizar('2026-12-18T12:00:03.500Z'); // veio do cache, 1,5 s velha
    expect(r.agoraServidor()).toBe(Date.parse('2026-12-18T12:00:05.000Z'));
  });

  it('esquece amostras com mais de 1 minuto (acompanha mudança no relógio do aparelho)', async () => {
    const r = await relogioNovo();
    r.sincronizar('2026-12-18T12:00:05.000Z'); // desvio +5 s
    vi.advanceTimersByTime(61_000);
    r.sincronizar('2026-12-18T12:01:02.000Z'); // agora o desvio é +1 s
    expect(r.agoraServidor() - Date.now()).toBe(1000);
  });

  it('ignora hora inválida', async () => {
    const r = await relogioNovo();
    r.sincronizar('não é data');
    r.sincronizar(undefined);
    expect(r.agoraServidor()).toBe(Date.now());
  });
});
