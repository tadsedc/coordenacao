begin;
create table public.avaliacao_docente (
 id uuid primary key default gen_random_uuid(),
 docente uuid not null references public.perfis(id),
 semestre text not null check (semestre ~ '^[0-9]{4}-[12]$'),
 chave uuid not null unique default gen_random_uuid(),
 expira timestamptz not null default now()+interval '30 days',
 enviado_em timestamptz,
 respostas jsonb not null default '[]',
 unique(docente,semestre)
);
alter table public.avaliacao_docente enable row level security;
revoke all on public.avaliacao_docente from anon,authenticated;
grant select,insert,update on public.avaliacao_docente to service_role;

create function public.avaliacao_etapa(p_chave uuid,p_etapa integer default null,p_respostas jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.avaliacao_docente; nome text; n integer;
begin
 select * into r from public.avaliacao_docente where chave=p_chave and expira>now() for update;
 if not found then raise exception 'Link inválido ou expirado'; end if;
 select p.nome into nome from public.perfis p where p.id=r.docente and p.ativo and p.papel='professor';
 if not found then raise exception 'Convite indisponível'; end if;
 n:=jsonb_array_length(r.respostas);
 if p_etapa is not null then
   if p_etapa<>n or n>=5 then raise exception 'Etapa já enviada. Reabra o link para continuar.'; end if;
   if p_respostas is null or jsonb_typeof(p_respostas)<>'array' or pg_column_size(p_respostas)>30000 then
     raise exception 'Respostas inválidas';
   end if;
   if jsonb_array_length(p_respostas)<>(array[2,3,2,1,3])[n+1] then raise exception 'Etapa inválida'; end if;
   update public.avaliacao_docente set respostas=respostas||jsonb_build_array(p_respostas) where id=r.id;
   n:=n+1;
 end if;
 return jsonb_build_object('nome',nome,'semestre',r.semestre,'etapa',n,'disciplinas',
   case when n=2 then (select jsonb_agg(d order by d) from (
     select distinct curso||' — '||disciplina as d from public.matriz_disciplinas where ativa
   ) m) else null end);
end;
$$;
revoke all on function public.avaliacao_etapa(uuid,integer,jsonb) from public;
grant execute on function public.avaliacao_etapa(uuid,integer,jsonb) to anon,authenticated;
commit;
