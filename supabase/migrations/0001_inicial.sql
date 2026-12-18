-- =====================================================================
-- Votação do Filme — esquema inicial (PLANO.md, seção 5)
--
-- Segurança: RLS ligado em TODAS as tabelas e NENHUMA política para o
-- público (anon/authenticated). Todo acesso passa pelas funções do Netlify,
-- que usam a service role. Motivo: se o público pudesse ler `votacoes`,
-- conseguiria listar todos os links. O tempo real usa Broadcast enviado
-- pelo servidor (canal = slug), então nenhuma tabela precisa ser assinada.
-- =====================================================================

-- ---------- Tabelas ----------

create table public.votacoes (
  id                 uuid primary key default gen_random_uuid(),
  slug               text not null unique check (slug ~ '^[a-z0-9]{10,40}$'),
  nome               text not null check (char_length(btrim(nome)) between 1 and 100),
  status             text not null default 'rascunho'
                     check (status in ('rascunho', 'em_andamento', 'aguardando_escolha_manual', 'finalizada')),
  placar_ao_vivo     boolean not null default false,
  filme_vencedor_id  uuid,
  criado_em          timestamptz not null default now()
);

-- Senha fica separada, para nunca sair junto com os dados da votação.
create table public.votacoes_admin (
  votacao_id  uuid primary key references public.votacoes(id) on delete cascade,
  senha_hash  text not null
);

create table public.filmes (
  id               uuid primary key default gen_random_uuid(),
  votacao_id       uuid not null references public.votacoes(id) on delete cascade,
  numero           integer not null check (numero > 0),   -- número fixo mostrado na tela (prepara o !voto N)
  titulo           text not null check (char_length(btrim(titulo)) between 1 and 200),
  ano              integer check (ano between 1870 and 2200),
  poster_url       text,
  tmdb_id          integer,
  imdb_id          text,
  colecao_tmdb_id  integer,
  texto_livre      boolean not null default false,
  criado_em        timestamptz not null default now(),
  unique (votacao_id, numero) deferrable initially immediate,
  unique (votacao_id, id)
);
-- Filme repetido e mesma franquia bloqueados também no banco (a função dá a mensagem amigável).
create unique index filmes_tmdb_unico    on public.filmes (votacao_id, tmdb_id)         where tmdb_id is not null;
create unique index filmes_colecao_unica on public.filmes (votacao_id, colecao_tmdb_id) where colecao_tmdb_id is not null;

-- O vencedor precisa ser um filme DESTA votação.
alter table public.votacoes
  add constraint votacoes_vencedor_fk
  foreign key (id, filme_vencedor_id) references public.filmes (votacao_id, id);

create table public.rodadas (
  id                uuid primary key default gen_random_uuid(),
  votacao_id        uuid not null references public.votacoes(id) on delete cascade,
  numero            integer not null check (numero > 0),
  tipo              text not null check (tipo in ('inicial', 'desempate', 'sem_votos')),
  duracao_segundos  integer not null check (duracao_segundos > 0),
  inicia_em         timestamptz not null,
  termina_em        timestamptz not null,
  status            text not null default 'agendada' check (status in ('agendada', 'aberta', 'encerrada')),
  encerrada_em      timestamptz,
  check (termina_em > inicia_em),
  unique (votacao_id, numero)
);
-- No máximo uma rodada não encerrada por votação (garante que só uma "próxima rodada" é criada).
create unique index rodadas_uma_ativa on public.rodadas (votacao_id) where status <> 'encerrada';
-- Para o job de reserva achar rodadas vencidas.
create index rodadas_vencidas on public.rodadas (termina_em) where status <> 'encerrada';

create table public.rodada_filmes (
  rodada_id  uuid not null references public.rodadas(id) on delete cascade,
  filme_id   uuid not null references public.filmes(id) on delete cascade,
  primary key (rodada_id, filme_id)
);

create table public.votos (
  id              uuid primary key default gen_random_uuid(),
  rodada_id       uuid not null,
  filme_id        uuid not null,
  origem          text not null check (origem in ('site', 'twitch')),
  ip_hash         text,        -- HMAC do IP; anulado depois do prazo de retenção
  cookie_id       text,        -- anulado depois do prazo de retenção
  twitch_user_id  text,        -- fase 2
  criado_em       timestamptz not null default now(),
  -- O voto só pode ser num filme que disputa aquela rodada.
  foreign key (rodada_id, filme_id) references public.rodada_filmes (rodada_id, filme_id) on delete cascade
);
-- Um voto por canal, por pessoa, por rodada. Site e Twitch são independentes.
create unique index votos_site_um_por_cookie   on public.votos (rodada_id, cookie_id)      where origem = 'site'   and cookie_id is not null;
create unique index votos_twitch_um_por_conta  on public.votos (rodada_id, twitch_user_id) where origem = 'twitch' and twitch_user_id is not null;
-- Para contar votos por IP (não é único: até N por IP por rodada).
create index votos_por_ip on public.votos (rodada_id, ip_hash) where origem = 'site';
create index votos_por_rodada on public.votos (rodada_id, filme_id);

create table public.tentativas_senha (
  votacao_id     uuid not null references public.votacoes(id) on delete cascade,
  ip_hash        text not null,
  erros          integer not null default 0 check (erros >= 0),
  bloqueado_ate  timestamptz,
  atualizado_em  timestamptz not null default now(),
  primary key (votacao_id, ip_hash)
);

-- ---------- RLS: tudo fechado para o público ----------

alter table public.votacoes         enable row level security;
alter table public.votacoes_admin   enable row level security;
alter table public.filmes           enable row level security;
alter table public.rodadas          enable row level security;
alter table public.rodada_filmes    enable row level security;
alter table public.votos            enable row level security;
alter table public.tentativas_senha enable row level security;

revoke all on public.votacoes, public.votacoes_admin, public.filmes, public.rodadas,
              public.rodada_filmes, public.votos, public.tentativas_senha
  from anon, authenticated;

-- ---------- Funções (só o servidor, via service role, pode chamar) ----------

-- Registra um voto pelo site de forma atômica.
-- Devolve: 'ok' | 'fora_do_tempo' | 'filme_invalido' | 'ja_votou' | 'limite_ip'
create or replace function public.registrar_voto_site(
  p_rodada_id  uuid,
  p_filme_id   uuid,
  p_ip_hash    text,
  p_cookie_id  text,
  p_limite_ip  integer
) returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_rodada public.rodadas%rowtype;
  v_votos_ip integer;
begin
  if p_ip_hash is null or p_cookie_id is null then
    raise exception 'ip_hash e cookie_id são obrigatórios';
  end if;

  -- FOR SHARE: o fechamento (UPDATE) espera os votos em andamento, e vice-versa.
  select * into v_rodada from public.rodadas where id = p_rodada_id for share;

  -- O tempo do servidor é a única verdade: nada antes de inicia_em nem depois de termina_em.
  if not found or v_rodada.status = 'encerrada'
     or now() < v_rodada.inicia_em or now() >= v_rodada.termina_em then
    return 'fora_do_tempo';
  end if;

  if not exists (select 1 from public.rodada_filmes where rodada_id = p_rodada_id and filme_id = p_filme_id) then
    return 'filme_invalido';
  end if;

  if exists (select 1 from public.votos
             where rodada_id = p_rodada_id and origem = 'site' and cookie_id = p_cookie_id) then
    return 'ja_votou';
  end if;

  -- Trava por (rodada, IP) para votos simultâneos do mesmo IP não furarem o limite.
  perform pg_advisory_xact_lock(hashtextextended(p_rodada_id::text || ':' || p_ip_hash, 0));

  select count(*) into v_votos_ip from public.votos
   where rodada_id = p_rodada_id and origem = 'site' and ip_hash = p_ip_hash;
  if v_votos_ip >= p_limite_ip then
    return 'limite_ip';
  end if;

  begin
    insert into public.votos (rodada_id, filme_id, origem, ip_hash, cookie_id)
    values (p_rodada_id, p_filme_id, 'site', p_ip_hash, p_cookie_id);
  exception when unique_violation then
    return 'ja_votou';
  end;

  -- Obs.: a troca 'agendada' -> 'aberta' NÃO é feita aqui (vários votos com FOR SHARE tentando
  -- atualizar a mesma linha causariam deadlock). Quem decide se dá para votar é o horário
  -- (inicia_em/termina_em); o status 'aberta' é só informativo e é ajustado pelo endpoint de estado.
  return 'ok';
end;
$$;

-- Fecha a rodada se o tempo já acabou. Idempotente: só quem fechar de verdade recebe linhas
-- (votos por filme, incluindo filmes com 0). Quem chegar depois recebe zero linhas.
create or replace function public.fechar_rodada(p_rodada_id uuid)
returns table (filme_id uuid, votos integer)
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.rodadas
     set status = 'encerrada', encerrada_em = now()
   where id = p_rodada_id
     and status <> 'encerrada'
     and termina_em <= now();

  if not found then
    return;
  end if;

  return query
    select rf.filme_id, count(v.id)::integer
      from public.rodada_filmes rf
      left join public.votos v on v.rodada_id = rf.rodada_id and v.filme_id = rf.filme_id
     where rf.rodada_id = p_rodada_id
     group by rf.filme_id;
end;
$$;

-- Total de votos de uma rodada (para o polling leve do "N votos").
create or replace function public.total_votos(p_rodada_id uuid)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select count(*)::integer from public.votos where rodada_id = p_rodada_id;
$$;

-- Registra uma senha errada e devolve até quando está bloqueado (null se não bloqueou).
create or replace function public.registrar_erro_senha(
  p_votacao_id   uuid,
  p_ip_hash      text,
  p_max_erros    integer,
  p_bloqueio_seg integer
) returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  v_erros integer;
  v_bloqueado_ate timestamptz;
begin
  insert into public.tentativas_senha as t (votacao_id, ip_hash, erros, atualizado_em)
  values (p_votacao_id, p_ip_hash, 1, now())
  on conflict (votacao_id, ip_hash) do update
     set erros = case when t.bloqueado_ate is not null and t.bloqueado_ate <= now() then 1 else t.erros + 1 end,
         bloqueado_ate = case when t.bloqueado_ate is not null and t.bloqueado_ate <= now() then null else t.bloqueado_ate end,
         atualizado_em = now()
  returning erros into v_erros;

  if v_erros >= p_max_erros then
    v_bloqueado_ate := now() + make_interval(secs => p_bloqueio_seg);
    update public.tentativas_senha
       set bloqueado_ate = v_bloqueado_ate, erros = 0
     where votacao_id = p_votacao_id and ip_hash = p_ip_hash;
  end if;

  return v_bloqueado_ate;
end;
$$;

-- Apaga dados pessoais antigos (LGPD). O resultado das votações continua guardado.
-- Pode ser agendado com pg_cron (ver README da etapa do banco).
create or replace function public.limpar_dados_antigos(p_dias integer default 30)
returns void
language sql
security definer
set search_path = public
as $$
  update public.votos
     set ip_hash = null, cookie_id = null
   where criado_em < now() - make_interval(days => p_dias)
     and (ip_hash is not null or cookie_id is not null);
  delete from public.tentativas_senha
   where atualizado_em < now() - make_interval(days => p_dias);
$$;

revoke all on function public.registrar_voto_site(uuid, uuid, text, text, integer) from public, anon, authenticated;
revoke all on function public.fechar_rodada(uuid)                                  from public, anon, authenticated;
revoke all on function public.total_votos(uuid)                                    from public, anon, authenticated;
revoke all on function public.registrar_erro_senha(uuid, text, integer, integer)   from public, anon, authenticated;
revoke all on function public.limpar_dados_antigos(integer)                        from public, anon, authenticated;

grant execute on function public.registrar_voto_site(uuid, uuid, text, text, integer) to service_role;
grant execute on function public.fechar_rodada(uuid)                                  to service_role;
grant execute on function public.total_votos(uuid)                                    to service_role;
grant execute on function public.registrar_erro_senha(uuid, text, integer, integer)   to service_role;
grant execute on function public.limpar_dados_antigos(integer)                        to service_role;
