import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { ambiente } from './ambiente';

let cliente: SupabaseClient | null = null;

/**
 * Cliente do Supabase com a SECRET key. Só existe no servidor.
 * Atenção: em inserts de várias linhas, use `{ defaultToNull: false }` para os campos ausentes
 * receberem o valor padrão do banco em vez de null.
 */
export function bancoServidor(): SupabaseClient {
  cliente ??= createClient(ambiente('SUPABASE_URL'), ambiente('SUPABASE_SECRET_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return cliente;
}
