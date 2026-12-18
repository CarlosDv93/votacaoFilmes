-- =====================================================================
-- Permissões do servidor (service_role = secret key).
-- Projetos novos do Supabase não concedem acesso automático às tabelas
-- criadas por SQL. Só o servidor recebe acesso; anon/authenticated
-- (publishable key) continuam sem nenhum acesso.
-- =====================================================================

grant usage on schema public to service_role;

grant select, insert, update, delete on
  public.votacoes,
  public.votacoes_admin,
  public.filmes,
  public.rodadas,
  public.rodada_filmes,
  public.votos,
  public.tentativas_senha
to service_role;

-- Garantia extra: o público continua sem acesso.
revoke all on
  public.votacoes,
  public.votacoes_admin,
  public.filmes,
  public.rodadas,
  public.rodada_filmes,
  public.votos,
  public.tentativas_senha
from anon, authenticated;
