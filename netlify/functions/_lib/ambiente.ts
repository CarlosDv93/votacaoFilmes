/** Lê uma variável de ambiente do servidor. Falha alto se estiver faltando (melhor que rodar sem segurança). */
export function ambiente(nome: string): string {
  const valor = process.env[nome];
  if (!valor) throw new Error(`Variável de ambiente ausente: ${nome}`);
  return valor;
}
