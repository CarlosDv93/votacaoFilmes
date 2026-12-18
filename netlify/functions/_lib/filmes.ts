import { bancoServidor } from './supabase';

/** O que as telas recebem de cada filme. */
export interface Filme {
  id: string;
  numero: number;
  titulo: string;
  ano: number | null;
  poster_url: string | null;
  texto_livre: boolean;
}

const COLUNAS = 'id, numero, titulo, ano, poster_url, texto_livre';

export async function listarFilmes(votacaoId: string): Promise<Filme[]> {
  const { data, error } = await bancoServidor().from('filmes').select(COLUNAS).eq('votacao_id', votacaoId).order('numero');
  if (error) throw error;
  return data as Filme[];
}
