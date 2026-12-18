-- 0006: tarefas agendadas no Supabase (PLANO.md 3.4 e 3.12).
--
-- 1) Reserva para fechar rodadas: a cada 30 segundos, procura rodadas cujo tempo acabou e que ninguém
--    fechou (nenhuma tela aberta) e chama o endpoint público "fechar-rodada" do site. Quem decide o
--    próximo passo continua sendo o servidor do site, com a mesma regra de sempre (idempotente).
--    Só funciona depois de cadastrar o endereço do site (veja o final deste arquivo).
-- 2) Privacidade (LGPD): todo dia, às 4h da manhã (horário de Brasília), apaga o IP em hash e o cookie
--    dos votos com mais de 30 dias e as tentativas de senha antigas. O resultado das votações fica.
--
-- Precisa das extensões pg_cron (agendador) e pg_net (chamadas HTTP), que existem no plano grátis.

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Configuração do servidor: uma linha só, sem acesso público.
create table if not exists public.configuracao_servidor (
  id        boolean primary key default true check (id),
  site_url  text check (site_url is null or site_url ~ '^https://[a-z0-9.-]+(:[0-9]+)?$')
);
insert into public.configuracao_servidor (id) values (true) on conflict do nothing;
alter table public.configuracao_servidor enable row level security;
revoke all on public.configuracao_servidor from public, anon, authenticated;
grant select, update on public.configuracao_servidor to service_role;

-- Chama "fechar-rodada" para cada votação com rodada vencida (ou parada sem próximo passo).
-- Devolve quantas chamadas fez. Sem endereço cadastrado, não faz nada.
create or replace function public.reserva_fechar_rodadas()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_url  text;
  v_slug text;
  v_n    integer := 0;
begin
  select site_url into v_url from public.configuracao_servidor where id;
  if v_url is null then
    return 0;
  end if;

  for v_slug in
    select v.slug
      from public.votacoes v
     where v.status = 'em_andamento'
       and (
         -- rodada aberta/agendada cujo tempo acabou há mais de 3 segundos (as telas costumam fechar antes)
         exists (select 1 from public.rodadas r
                  where r.votacao_id = v.id and r.status <> 'encerrada'
                    and r.termina_em < now() - interval '3 seconds')
         -- ou a última rodada foi fechada mas o próximo passo não foi aplicado
         or not exists (select 1 from public.rodadas r
                         where r.votacao_id = v.id and r.status <> 'encerrada')
       )
     limit 50
  loop
    perform net.http_post(
      url     := v_url || '/api/v/' || v_slug || '/fechar-rodada',
      headers := '{"content-type": "application/json"}'::jsonb,
      body    := '{}'::jsonb,
      timeout_milliseconds := 10000
    );
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

revoke all on function public.reserva_fechar_rodadas() from public, anon, authenticated;
grant execute on function public.reserva_fechar_rodadas() to service_role;

-- Agendamentos (recriados se já existirem, para este arquivo poder rodar de novo sem erro).
do $$
begin
  perform cron.unschedule(jobid) from cron.job where jobname in ('votacao-reserva-fechar-rodadas', 'votacao-limpar-dados-antigos');
end $$;

select cron.schedule('votacao-reserva-fechar-rodadas', '30 seconds', $$select public.reserva_fechar_rodadas()$$);
-- O pg_cron usa UTC: 7h UTC = 4h em Brasília (GMT-3).
select cron.schedule('votacao-limpar-dados-antigos', '0 7 * * *', $$select public.limpar_dados_antigos(30)$$);

-- DEPOIS DE PUBLICAR O SITE, rode (trocando pelo endereço real, sem barra no final):
--   update public.configuracao_servidor set site_url = 'https://SEU-SITE.netlify.app';

-- ---------------------------------------------------------------------------
-- 3) Proteção contra abuso na criação de votações (PLANO.md 7.2):
--    no máximo N votações novas por IP (em hash) por janela de tempo.
-- ---------------------------------------------------------------------------
create table if not exists public.criacoes_votacao (
  ip_hash    text not null,
  criado_em  timestamptz not null default now()
);
create index if not exists criacoes_votacao_ip on public.criacoes_votacao (ip_hash, criado_em);
alter table public.criacoes_votacao enable row level security;
revoke all on public.criacoes_votacao from public, anon, authenticated;
grant select, insert, delete on public.criacoes_votacao to service_role;

-- Registra uma criação se ainda estiver dentro do limite. Devolve true (pode criar) ou false (limite atingido).
-- Atômico: duas chamadas ao mesmo tempo do mesmo IP não passam as duas do limite.
create or replace function public.registrar_criacao_votacao(p_ip_hash text, p_limite integer, p_janela_seg integer)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_qtd integer;
begin
  if p_ip_hash is null or p_limite < 1 or p_janela_seg < 1 then
    raise exception 'parâmetros inválidos';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('criacao:' || p_ip_hash, 0));
  select count(*) into v_qtd
    from public.criacoes_votacao
   where ip_hash = p_ip_hash and criado_em > now() - make_interval(secs => p_janela_seg);
  if v_qtd >= p_limite then
    return false;
  end if;
  insert into public.criacoes_votacao (ip_hash) values (p_ip_hash);
  return true;
end;
$$;

revoke all on function public.registrar_criacao_votacao(text, integer, integer) from public, anon, authenticated;
grant execute on function public.registrar_criacao_votacao(text, integer, integer) to service_role;

-- A limpeza diária passa a apagar também os registros de criação (só servem por algumas horas).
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
  delete from public.criacoes_votacao
   where criado_em < now() - interval '1 day';
$$;
