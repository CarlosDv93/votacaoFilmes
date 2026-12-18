-- =====================================================================
-- Links separados (decisão da pessoa):
--   * slug       = link PÚBLICO do chat: nome escolhido + 4 caracteres (ex.: filme-de-sexta-k7m2)
--   * admin_slug = link do PAINEL: 16+ caracteres aleatórios, sem relação com o público
-- Assim, quem recebe o link do chat não descobre o endereço do painel.
-- =====================================================================

alter table public.votacoes add column admin_slug text;

-- Votações que já existam (só testes) recebem um código aleatório.
update public.votacoes set admin_slug = md5(random()::text || id::text) where admin_slug is null;

alter table public.votacoes
  alter column admin_slug set not null,
  add constraint votacoes_admin_slug_formato check (admin_slug ~ '^[a-z0-9]{16,40}$'),
  add constraint votacoes_admin_slug_unico unique (admin_slug);

-- O link público agora aceita hífens: palavras separadas por "-", de 6 a 50 caracteres.
alter table public.votacoes drop constraint votacoes_slug_check;
alter table public.votacoes
  add constraint votacoes_slug_formato
  check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) between 6 and 50);
