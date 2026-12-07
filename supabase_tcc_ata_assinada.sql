begin;
create table if not exists public.tcc_atas_assinadas (
  trabalho uuid primary key references public.tcc_trabalhos(id) on delete cascade,
  pdf bytea not null check (octet_length(pdf) between 5 and 5242880),
  enviado_em timestamptz not null default now()
);
create table if not exists public.tcc_ata_avisos (
  trabalho uuid primary key references public.tcc_trabalhos(id) on delete cascade,
  automatico_em timestamptz,
  solicitado_em timestamptz
);
alter table public.tcc_atas_assinadas enable row level security;
alter table public.tcc_ata_avisos enable row level security;
revoke all on public.tcc_atas_assinadas,public.tcc_ata_avisos from public,anon,authenticated;

create or replace function public.tcc_ata_assinada(p_acao text,p_id uuid default null,p_pdf text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare papel_atual text; arquivo bytea;
begin
  select papel into papel_atual from public.perfis where id=auth.uid() and ativo and papel in ('professor','coordenador');
  if papel_atual is null then raise exception 'Acesso exclusivo da equipe.'; end if;
  if p_acao='listar' then
    return coalesce((select jsonb_object_agg(t.id,jsonb_build_object('data',b.dados->>'data','enviado_em',a.enviado_em,'solicitado_em',v.solicitado_em))
      from public.tcc_trabalhos t join public.tcc_bancas b on b.trabalho=t.id
      left join public.tcc_atas_assinadas a on a.trabalho=t.id left join public.tcc_ata_avisos v on v.trabalho=t.id
      where papel_atual='coordenador' or t.orientador=auth.uid()),'{}'::jsonb);
  end if;
  perform 1 from public.tcc_trabalhos t join public.tcc_bancas b on b.trabalho=t.id
    where t.id=p_id and (papel_atual='coordenador' or t.orientador=auth.uid()) for update of t;
  if not found then raise exception 'Banca não encontrada ou sem acesso.'; end if;
  if p_acao='baixar' then
    return (select jsonb_build_object('pdf',encode(pdf,'base64')) from public.tcc_atas_assinadas where trabalho=p_id);
  end if;
  if p_acao<>'enviar' or papel_atual<>'professor' then raise exception 'Apenas o orientador pode enviar a ata.'; end if;
  if p_pdf is null or length(p_pdf)>6990508 then raise exception 'Selecione um PDF de até 5 MB.'; end if;
  arquivo:=decode(p_pdf,'base64');
  if substring(arquivo from 1 for 5)<>decode('255044462d','hex') then raise exception 'Arquivo PDF inválido.'; end if;
  insert into public.tcc_atas_assinadas(trabalho,pdf) values(p_id,arquivo)
    on conflict(trabalho) do update set pdf=excluded.pdf,enviado_em=now();
  return 'true'::jsonb;
end;
$$;
revoke all on function public.tcc_ata_assinada(text,uuid,text) from public,anon,authenticated;
grant execute on function public.tcc_ata_assinada(text,uuid,text) to authenticated;

create or replace function public.tcc_ata_destinos(p_id uuid default null,p_desde date default null)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  return coalesce((select jsonb_agg(x) from (
    select t.id,t.titulo,p.email,b.dados->>'data' as data
    from public.tcc_trabalhos t join public.tcc_bancas b on t.id=b.trabalho
    join public.perfis p on p.id=t.orientador and p.ativo and p.papel='professor'
    left join public.tcc_ata_avisos v on v.trabalho=t.id
    where t.situacao='aprovado' and nullif(btrim(p.email),'') is not null
      and not exists(select 1 from public.tcc_atas_assinadas a where a.trabalho=t.id)
      and ((p_id is not null and t.id=p_id) or (p_id is null and v.automatico_em is null and (b.dados->>'data')::date>=p_desde
        and (b.dados->>'data')::date < (now() at time zone 'America/Campo_Grande')::date))
    order by b.dados->>'data',t.id limit 25
  ) x),'[]'::jsonb);
end;
$$;
revoke all on function public.tcc_ata_destinos(uuid,date) from public,anon,authenticated;
grant execute on function public.tcc_ata_destinos(uuid,date) to service_role;
grant select,insert,update on public.tcc_ata_avisos to service_role;
commit;
