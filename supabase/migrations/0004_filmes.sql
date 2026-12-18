-- =====================================================================
-- Adicionar e remover filmes (PLANO.md 3.2)
--   * número fixo 1, 2, 3… na ordem em que foi adicionado
--   * remover antes de abrir renumera sem buracos (decisão da pessoa)
--   * lista trava quando a votação sai de 'rascunho'
--   * filme repetido bloqueado: mesmo tmdb_id, ou mesmo título normalizado
--     com o mesmo ano (ou sem ano em um deles)
-- Tudo dentro de funções com trava na votação, para não haver corrida.
-- =====================================================================

-- Título normalizado (sem acento, minúsculo, sem símbolos), calculado no servidor.
alter table public.filmes add column titulo_chave text;
update public.filmes set titulo_chave = lower(titulo) where titulo_chave is null;
alter table public.filmes alter column titulo_chave set not null;
create index filmes_titulo_chave on public.filmes (votacao_id, titulo_chave);

-- Adiciona um filme. Devolve o resultado e o id do filme (quando 'ok').
-- Resultados: 'ok' | 'nao_encontrada' | 'travada' | 'limite' | 'repetido' | 'mesma_franquia'
create or replace function public.adicionar_filme(
  p_votacao_id      uuid,
  p_titulo          text,
  p_titulo_chave    text,
  p_ano             integer,
  p_poster_url      text,
  p_tmdb_id         integer,
  p_imdb_id         text,
  p_colecao_tmdb_id integer,
  p_texto_livre     boolean,
  p_limite          integer
) returns table (resultado text, filme_id uuid)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status text;
  v_total  integer;
  v_id     uuid;
begin
  -- Trava a votação: serializa adições/remoções e impede corrida com "abrir votação".
  select status into v_status from public.votacoes where id = p_votacao_id for update;
  if not found then
    return query select 'nao_encontrada'::text, null::uuid; return;
  end if;
  if v_status <> 'rascunho' then
    return query select 'travada'::text, null::uuid; return;
  end if;

  select count(*) into v_total from public.filmes where votacao_id = p_votacao_id;
  if v_total >= p_limite then
    return query select 'limite'::text, null::uuid; return;
  end if;

  if p_tmdb_id is not null and exists (
       select 1 from public.filmes where votacao_id = p_votacao_id and tmdb_id = p_tmdb_id) then
    return query select 'repetido'::text, null::uuid; return;
  end if;

  if exists (
       select 1 from public.filmes
        where votacao_id = p_votacao_id
          and titulo_chave = p_titulo_chave
          and (ano is null or p_ano is null or ano = p_ano)) then
    return query select 'repetido'::text, null::uuid; return;
  end if;

  if p_colecao_tmdb_id is not null and exists (
       select 1 from public.filmes where votacao_id = p_votacao_id and colecao_tmdb_id = p_colecao_tmdb_id) then
    return query select 'mesma_franquia'::text, null::uuid; return;
  end if;

  insert into public.filmes (votacao_id, numero, titulo, titulo_chave, ano, poster_url,
                             tmdb_id, imdb_id, colecao_tmdb_id, texto_livre)
  values (p_votacao_id, v_total + 1, p_titulo, p_titulo_chave, p_ano, p_poster_url,
          p_tmdb_id, p_imdb_id, p_colecao_tmdb_id, coalesce(p_texto_livre, false))
  returning id into v_id;

  return query select 'ok'::text, v_id;
end;
$$;

-- Remove um filme e renumera os outros sem buracos.
-- Resultados: 'ok' | 'nao_encontrada' | 'travada' | 'filme_nao_encontrado'
create or replace function public.remover_filme(p_votacao_id uuid, p_filme_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status text;
begin
  select status into v_status from public.votacoes where id = p_votacao_id for update;
  if not found then return 'nao_encontrada'; end if;
  if v_status <> 'rascunho' then return 'travada'; end if;

  delete from public.filmes where id = p_filme_id and votacao_id = p_votacao_id;
  if not found then return 'filme_nao_encontrado'; end if;

  -- Renumera 1..N mantendo a ordem. A restrição única de número é checada no fim do comando.
  update public.filmes f
     set numero = r.novo
    from (select id, row_number() over (order by numero) as novo
            from public.filmes where votacao_id = p_votacao_id) r
   where f.id = r.id and f.numero <> r.novo;

  return 'ok';
end;
$$;

revoke all on function public.adicionar_filme(uuid, text, text, integer, text, integer, text, integer, boolean, integer) from public, anon, authenticated;
revoke all on function public.remover_filme(uuid, uuid) from public, anon, authenticated;
grant execute on function public.adicionar_filme(uuid, text, text, integer, text, integer, text, integer, boolean, integer) to service_role;
grant execute on function public.remover_filme(uuid, uuid) to service_role;
