/**
 * Camada de "estado ao vivo" (PLANO.md 3.8 e 3.12), isolada das telas.
 * - Busca o estado no servidor de tempos em tempos (polling; 3 s durante a rodada, para o total de votos).
 * - Escuta o aviso "mudou" do Supabase Realtime (Broadcast) e busca na hora.
 * - Se o Realtime cair, o polling continua sozinho. Ao voltar para a aba, busca de novo.
 * Para trocar o Realtime por outra coisa (plano B), só este arquivo muda.
 */
import { createClient, type RealtimeChannel, type SupabaseClient } from '@supabase/supabase-js';
import { useCallback, useEffect, useRef, useState } from 'react';

/** Intervalo mínimo entre duas buscas disparadas por aviso (protege contra avisos em rajada). */
const INTERVALO_MINIMO_MS = 1000;

let cliente: SupabaseClient | null | undefined;

function clienteRealtime(): SupabaseClient | null {
  if (cliente !== undefined) return cliente;
  const url = import.meta.env.VITE_SUPABASE_URL;
  const chave = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  cliente = url && chave ? createClient(url, chave, { auth: { persistSession: false, autoRefreshToken: false } }) : null;
  return cliente;
}

export function canalDaVotacao(slug: string): string {
  return `votacao:${slug}`;
}

/**
 * Mantém o estado de uma votação atualizado.
 * @param slug     link público (canal do aviso)
 * @param buscar   busca o estado no servidor
 * @param intervalo devolve de quanto em quanto tempo buscar, conforme o estado atual
 */
export function useEstadoAoVivo<T>(
  slug: string | null,
  buscar: () => Promise<T>,
  intervalo: (estado: T | null) => number,
): { estado: T | null; erro: unknown; atualizar: () => Promise<void> } {
  const [estado, setEstado] = useState<T | null>(null);
  const [erro, setErro] = useState<unknown>(null);
  const ultimaBusca = useRef(0);
  const emAndamento = useRef<Promise<void> | null>(null);
  const buscarRef = useRef(buscar);
  buscarRef.current = buscar;

  const atualizar = useCallback(async () => {
    if (emAndamento.current) return emAndamento.current;
    ultimaBusca.current = Date.now();
    emAndamento.current = buscarRef
      .current()
      .then((e) => {
        setEstado(e);
        setErro(null);
      })
      .catch((e) => setErro(e))
      .finally(() => {
        emAndamento.current = null;
      });
    return emAndamento.current;
  }, []);

  // Polling: o intervalo depende do estado (rápido durante a rodada, lento no resto).
  const espera = intervalo(estado);
  useEffect(() => {
    const id = setTimeout(atualizar, espera);
    return () => clearTimeout(id);
  }, [estado, erro, espera, atualizar]);

  // Primeira busca, e de novo ao voltar para a aba ou reconectar a internet.
  useEffect(() => {
    atualizar();
    const aoVoltar = () => document.visibilityState === 'visible' && atualizar();
    document.addEventListener('visibilitychange', aoVoltar);
    window.addEventListener('online', atualizar);
    return () => {
      document.removeEventListener('visibilitychange', aoVoltar);
      window.removeEventListener('online', atualizar);
    };
  }, [atualizar]);

  // Aviso do Realtime: busca na hora (no máximo uma vez por segundo).
  useEffect(() => {
    const sb = clienteRealtime();
    if (!sb || !slug) return;
    let pendente: ReturnType<typeof setTimeout> | null = null;
    const aoAvisar = () => {
      if (pendente) return;
      const falta = Math.max(0, INTERVALO_MINIMO_MS - (Date.now() - ultimaBusca.current));
      pendente = setTimeout(() => {
        pendente = null;
        atualizar();
      }, falta);
    };
    const canal: RealtimeChannel = sb
      .channel(canalDaVotacao(slug), { config: { broadcast: { self: false } } })
      .on('broadcast', { event: 'mudou' }, aoAvisar)
      .subscribe((status) => {
        // Reconectou: pode ter perdido avisos enquanto estava fora.
        if (status === 'SUBSCRIBED') atualizar();
      });
    return () => {
      if (pendente) clearTimeout(pendente);
      sb.removeChannel(canal);
    };
  }, [slug, atualizar]);

  return { estado, erro, atualizar };
}
