begin;
alter table public.tcc_atas_assinadas alter column pdf drop not null;
create table if not exists public.tcc_drive_config (id boolean primary key default true check(id),ativo boolean not null default false);
insert into public.tcc_drive_config(id) values(true) on conflict do nothing;
alter table public.tcc_drive_config enable row level security;
revoke all on public.tcc_drive_config from public,anon,authenticated;
create or replace function public.tcc_drive_ativo() returns boolean
language sql stable security definer set search_path='' as $$
 select ativo from public.tcc_drive_config where id;
$$;
revoke all on function public.tcc_drive_ativo() from public;
grant execute on function public.tcc_drive_ativo() to anon,authenticated,service_role;
create table if not exists public.tcc_drive_arquivos (
 trabalho uuid not null references public.tcc_trabalhos(id) on delete cascade,
 etapa text not null check(etapa in ('inicial','final','ata')),
 drive_id text not null unique,
 primary key(trabalho,etapa)
);
alter table public.tcc_drive_arquivos enable row level security;
revoke all on public.tcc_drive_arquivos from public,anon,authenticated;

create or replace function public.tcc_drive_registrar(p_acao text,p_dados jsonb,p_drive text,p_usuario uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 periodo public.tcc_periodos%rowtype;
 trabalho public.tcc_trabalhos%rowtype;
 autores text[];
 orientador_id uuid;
 agora timestamptz;
 anterior text;
 email_responsavel text := lower(btrim(coalesce(p_dados->>'email','')));
begin
 if p_drive is not null and p_drive !~ '^[A-Za-z0-9_-]{10,200}$' then raise exception 'Referência inválida.'; end if;
 if p_acao='ata' then
   select t.* into trabalho from public.tcc_trabalhos t join public.tcc_bancas b on b.trabalho=t.id
     join public.perfis p on p.id=t.orientador and p.ativo and p.papel='professor'
     where t.id=(p_dados->>'id')::uuid and t.orientador=p_usuario for update of t;
   if not found then raise exception 'Apenas o orientador pode enviar a ata.'; end if;
   if p_drive is null then return 'true'::jsonb; end if;
   select drive_id into anterior from public.tcc_drive_arquivos where trabalho=trabalho.id and etapa='ata';
   insert into public.tcc_drive_arquivos values(trabalho.id,'ata',p_drive)
     on conflict on constraint tcc_drive_arquivos_pkey do update set drive_id=excluded.drive_id;
   insert into public.tcc_atas_assinadas(trabalho,pdf) values(trabalho.id,null)
     on conflict on constraint tcc_atas_assinadas_pkey do update set pdf=excluded.pdf,enviado_em=now();
   return jsonb_build_object('anterior',anterior);
 end if;
 if p_acao not in ('inicial','final') then raise exception 'Operação inválida.'; end if;
  if p_acao in ('inicial','final') then
    select * into periodo from public.tcc_periodos where id for share;
    agora := clock_timestamp();
    if p_acao='inicial' and (agora >= periodo.inicial_abre and agora < periodo.inicial_fecha) is not true then
      raise exception 'O período de submissão inicial está fechado.';
    elsif p_acao='final' and (agora >= periodo.final_abre and agora < periodo.final_fecha) is not true then
      raise exception 'O período de versão final está fechado.';
    end if;
  end if;
  if p_acao='inicial' then
    if length(email_responsavel)>254 or email_responsavel !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then raise exception 'Informe um e-mail válido.'; end if;
    select array_agg(btrim(x)) into autores from jsonb_array_elements_text(p_dados->'autores') x;
    if coalesce(cardinality(autores),0) not between 1 and 12 or exists (select 1 from unnest(autores) x where x is null or length(x) not between 3 and 160)
      or coalesce(length(btrim(p_dados->>'titulo')),0) not between 3 and 300 then raise exception 'Confira o título e os autores.'; end if;
    orientador_id := (p_dados->>'orientador')::uuid;
    if not exists(select 1 from public.perfis p where p.id=orientador_id and p.ativo and p.papel='professor'
      and exists(select 1 from public.aulas a where a.professor_id=p.id and a.ativa)) then
      raise exception 'Selecione um orientador da lista.';
    end if;
    if p_drive is null then return 'true'::jsonb; end if;
    insert into public.tcc_trabalhos(titulo,autores,email,orientador)
      values (btrim(p_dados->>'titulo'),autores,email_responsavel,orientador_id) returning * into trabalho;
    insert into public.tcc_drive_arquivos values (trabalho.id,'inicial',p_drive);
    return jsonb_build_object('codigo',trabalho.codigo,'enviado_em',trabalho.enviado_em);
  end if;
  if p_acao in ('final') then
    select * into trabalho from public.tcc_trabalhos t where t.codigo=(p_dados->>'codigo')::uuid and t.email=email_responsavel for update;
    if not found then raise exception 'Código ou e-mail não conferem.'; end if;
    if p_acao='final' then
      if trabalho.situacao<>'aprovado' or trabalho.final_em is not null then raise exception 'Este trabalho não pode receber a versão final.'; end if;
      if clock_timestamp() >= periodo.final_fecha then raise exception 'O prazo da versão final encerrou.'; end if;
      if p_drive is null then return 'true'::jsonb; end if;
      insert into public.tcc_drive_arquivos values (trabalho.id,'final',p_drive);
      update public.tcc_trabalhos set final_em=clock_timestamp() where id=trabalho.id returning * into trabalho;
    end if;
    return (to_jsonb(trabalho)-'codigo'-'email'-'id'-'orientador') ||
      jsonb_build_object('orientador_nome',(select nome from public.perfis where id=trabalho.orientador));
  end if;

 return null;
end;
$$;

create or replace function public.tcc_drive_localizar(p_id uuid,p_etapa text,p_usuario uuid)
returns text language sql security definer set search_path='' as $$
 select a.drive_id from public.tcc_drive_arquivos a join public.tcc_trabalhos t on t.id=a.trabalho
 join public.perfis p on p.id=p_usuario and p.ativo
 where a.trabalho=p_id and a.etapa=p_etapa and (p.papel='coordenador' or (p.papel='professor' and t.orientador=p.id));
$$;
revoke all on function public.tcc_drive_registrar(text,jsonb,text,uuid), public.tcc_drive_localizar(uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.tcc_drive_registrar(text,jsonb,text,uuid), public.tcc_drive_localizar(uuid,text,uuid) to service_role;

create or replace function public.tcc_drive_proteger_exclusao() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if exists(select 1 from public.tcc_drive_arquivos where trabalho=old.id) then
   raise exception 'Este trabalho tem documentos no Drive e não pode ser excluído pelo fluxo antigo.';
 end if;
 return old;
end;
$$;
revoke all on function public.tcc_drive_proteger_exclusao() from public,anon,authenticated;
drop trigger if exists tcc_drive_proteger_exclusao on public.tcc_trabalhos;
create trigger tcc_drive_proteger_exclusao before delete on public.tcc_trabalhos
for each row execute function public.tcc_drive_proteger_exclusao();

create or replace function public.tcc_drive_impedir_pdf_legado() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.pdf is not null and (public.tcc_drive_ativo() or
   (tg_table_name='tcc_atas_assinadas' and exists(
      select 1 from public.tcc_drive_arquivos where trabalho=new.trabalho and etapa='ata'
   ))) then
   raise exception 'Atualize o portal para enviar este PDF pelo Google Drive.';
 end if;
 return new;
end;
$$;
revoke all on function public.tcc_drive_impedir_pdf_legado() from public,anon,authenticated;
drop trigger if exists tcc_drive_impedir_pdf_legado on public.tcc_arquivos;
create trigger tcc_drive_impedir_pdf_legado before insert or update of pdf on public.tcc_arquivos
for each row execute function public.tcc_drive_impedir_pdf_legado();
drop trigger if exists tcc_drive_impedir_pdf_legado on public.tcc_atas_assinadas;
create trigger tcc_drive_impedir_pdf_legado before insert or update of pdf on public.tcc_atas_assinadas
for each row execute function public.tcc_drive_impedir_pdf_legado();
commit;
