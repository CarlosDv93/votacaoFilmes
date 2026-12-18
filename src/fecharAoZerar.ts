/**
 * Cronômetro da rodada + "avisar o servidor quando zerar" (PLANO.md 3.4).
 * Qualquer tela pode avisar; o servidor confere a hora e só fecha uma vez.
 * Um pequeno atraso aleatório evita que todas as telas cheguem no mesmo instante.
 */
import { useEffect, useRef } from 'react';
import { api } from './api';
import { agoraServidor, segundosAte } from './relogio';

export function useFecharAoZerar(
  slug: string,
  rodada: { id: string; inicia_em: string; termina_em: string } | null,
  atualizar: () => Promise<void>,
): { restante: number; antesDeComecar: boolean } {
  const restante = segundosAte(rodada?.termina_em);
  const antesDeComecar = rodada ? new Date(rodada.inicia_em).getTime() > agoraServidor() : false;
  const pedido = useRef<string | null>(null);

  useEffect(() => {
    if (!rodada || antesDeComecar || restante > 0 || pedido.current === rodada.id) return;
    pedido.current = rodada.id;
    const id = setTimeout(() => api.fecharRodada(slug).catch(() => {}).finally(atualizar), Math.random() * 1500);
    return () => clearTimeout(id);
  }, [rodada, antesDeComecar, restante, slug, atualizar]);

  return { restante, antesDeComecar };
}
