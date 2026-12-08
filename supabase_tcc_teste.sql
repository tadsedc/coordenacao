begin;
alter table public.tcc_trabalhos add column if not exists teste boolean not null default false;
create or replace function public.tcc_criar_teste(p_orientador uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare docente public.perfis; novo uuid;
begin
 if not exists(select 1 from public.perfis where id=auth.uid() and ativo and papel='coordenador') then
   raise exception 'Acesso exclusivo da coordenação.';
 end if;
 select * into docente from public.perfis where id=p_orientador and ativo and papel='professor';
 if not found or nullif(btrim(docente.email),'') is null then raise exception 'Selecione um professor ativo com e-mail cadastrado.'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_orientador::text,0));
 select id into novo from public.tcc_trabalhos where teste and orientador=p_orientador order by enviado_em desc limit 1;
 if novo is not null then return novo; end if;
 insert into public.tcc_trabalhos(titulo,autores,email,orientador,teste)
 values ('[TESTE] Fluxo de entrega de ata',array['Autor de teste'],lower(btrim(docente.email)),p_orientador,true)
 returning id into novo;
 return novo;
end;
$$;
revoke all on function public.tcc_criar_teste(uuid) from public,anon,authenticated;
grant execute on function public.tcc_criar_teste(uuid) to authenticated;
commit;
