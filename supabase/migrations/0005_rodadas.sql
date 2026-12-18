-- =====================================================================
-- Abrir votação e avançar rodadas (PLANO.md 3.4)
-- A DECISÃO (vencedor, desempate, repetição, escolha manual) fica no
-- código TypeScript testado (src/dominio/rodadas.ts). O banco só aplica
-- a decisão de forma atômica e idempotente: se dois pedidos chegarem
-- juntos, só um aplica; os outros recebem 'ja_aplicado'.
-- =====================================================================

-- Votos por filme de todas as rodadas de uma votação (filmes com 0 votos incluídos).
create or replace function public.contagem_votacao(p_votacao_id uuid)
returns table (rodada_id uuid, filme_id uuid, votos integer)
language sql
stable
security definer
set search_path = public
as $$
  select rf.rodada_id, rf.filme_id, count(v.id)::integer
    from public.rodadas r
    join public.rodada_filmes rf on rf.rodada_id = r.id
    left join public.votos v on v.rodada_id = rf.rodada_id and v.filme_id = rf.filme_id
   where r.votacao_id = p_votacao_id
   group by rf.rodada_id, rf.filme_id;
$$;

-- Aplica o próximo passo decidido pelo servidor.
--   p_status_esperado    'rascunho' (abrir) ou 'em_andamento' (depois de uma rodada)
--   p_rodada_anterior_id null ao abrir; senão, a rodada que acabou de fechar
--   p_acao               'abrir_rodada' | 'vencedor' | 'escolha_manual'
-- Resultados: 'ok' | 'ja_aplicado' | 'lista_mudou' | 'filme_invalido' | 'nao_encontrada' | 'acao_invalida'
create or replace function public.aplicar_passo(
  p_votacao_id         uuid,
  p_status_esperado    text,
  p_rodada_anterior_id uuid,
  p_acao               text,
  p_tipo               text,
  p_filmes             uuid[],
  p_duracao            integer,
  p_espera_seg         integer,
  p_vencedor           uuid
) returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status   text;
  v_ultima   public.rodadas%rowtype;
  v_tem      boolean;
  v_inicia   timestamptz;
  v_rodada   uuid;
begin
  -- Trava a votação: só um pedido aplica o passo.
  select status into v_status from public.votacoes where id = p_votacao_id for update;
  if not found then return 'nao_encontrada'; end if;
  if v_status <> p_status_esperado then return 'ja_aplicado'; end if;

  select * into v_ultima from public.rodadas where votacao_id = p_votacao_id order by numero desc limit 1;
  v_tem := found;

  if p_rodada_anterior_id is null then
    -- Abertura: não pode haver rodada, e a lista tem que ser exatamente a que o servidor viu.
    if v_tem then return 'ja_aplicado'; end if;
    if (select count(*) from public.filmes where votacao_id = p_votacao_id) <> coalesce(array_length(p_filmes, 1), 0) then
      return 'lista_mudou';
    end if;
  else
    -- Depois de uma rodada: ela tem que ser a última e estar encerrada.
    if not v_tem or v_ultima.id <> p_rodada_anterior_id or v_ultima.status <> 'encerrada' then
      return 'ja_aplicado';
    end if;
  end if;

  -- Todos os filmes citados têm que ser desta votação.
  if coalesce(array_length(p_filmes, 1), 0) = 0
     or exists (select 1 from unnest(p_filmes) f(id)
                 where not exists (select 1 from public.filmes where filmes.id = f.id and votacao_id = p_votacao_id)) then
    return 'filme_invalido';
  end if;

  if p_acao = 'vencedor' then
    if p_vencedor is null or not (p_vencedor = any (p_filmes)) then return 'filme_invalido'; end if;
    update public.votacoes set status = 'finalizada', filme_vencedor_id = p_vencedor where id = p_votacao_id;

  elsif p_acao = 'escolha_manual' then
    update public.votacoes set status = 'aguardando_escolha_manual' where id = p_votacao_id;

  elsif p_acao = 'abrir_rodada' then
    if p_tipo not in ('inicial', 'desempate', 'sem_votos') or p_duracao is null or p_duracao <= 0 then
      return 'acao_invalida';
    end if;
    v_inicia := now() + make_interval(secs => greatest(coalesce(p_espera_seg, 0), 0));
    insert into public.rodadas (votacao_id, numero, tipo, duracao_segundos, inicia_em, termina_em, status)
    values (p_votacao_id, coalesce(case when v_tem then v_ultima.numero end, 0) + 1, p_tipo, p_duracao,
            v_inicia, v_inicia + make_interval(secs => p_duracao),
            case when coalesce(p_espera_seg, 0) > 0 then 'agendada' else 'aberta' end)
    returning id into v_rodada;
    insert into public.rodada_filmes (rodada_id, filme_id) select v_rodada, unnest(p_filmes);
    update public.votacoes set status = 'em_andamento' where id = p_votacao_id;

  else
    return 'acao_invalida';
  end if;

  return 'ok';
end;
$$;

-- "Encerrar antes": faz o tempo da rodada em andamento acabar agora.
-- Resultados: 'ok' | 'sem_rodada_aberta'
create or replace function public.encerrar_rodada_agora(p_votacao_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.rodadas
     set termina_em = greatest(now(), inicia_em + interval '1 millisecond')
   where votacao_id = p_votacao_id
     and status <> 'encerrada'
     and inicia_em <= now()
     and termina_em > now();
  return case when found then 'ok' else 'sem_rodada_aberta' end;
end;
$$;

-- "Estender": soma segundos ao fim da rodada que ainda não acabou.
-- Resultados: 'ok' | 'sem_rodada_aberta'
create or replace function public.estender_rodada(p_votacao_id uuid, p_segundos integer)
returns text
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_segundos is null or p_segundos <= 0 or p_segundos > 600 then
    raise exception 'segundos inválidos';
  end if;
  update public.rodadas
     set termina_em = termina_em + make_interval(secs => p_segundos),
         duracao_segundos = duracao_segundos + p_segundos
   where votacao_id = p_votacao_id
     and status <> 'encerrada'
     and termina_em > now();
  return case when found then 'ok' else 'sem_rodada_aberta' end;
end;
$$;

revoke all on function public.contagem_votacao(uuid) from public, anon, authenticated;
revoke all on function public.aplicar_passo(uuid, text, uuid, text, text, uuid[], integer, integer, uuid) from public, anon, authenticated;
revoke all on function public.encerrar_rodada_agora(uuid) from public, anon, authenticated;
revoke all on function public.estender_rodada(uuid, integer) from public, anon, authenticated;
grant execute on function public.contagem_votacao(uuid) to service_role;
grant execute on function public.aplicar_passo(uuid, text, uuid, text, text, uuid[], integer, integer, uuid) to service_role;
grant execute on function public.encerrar_rodada_agora(uuid) to service_role;
grant execute on function public.estender_rodada(uuid, integer) to service_role;
