begin;
create or replace function public.avaliacao_etapa(p_chave uuid,p_etapa integer default null,p_respostas jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.avaliacao_docente; nome text; n integer;
begin
 select * into r from public.avaliacao_docente where chave=p_chave and expira>now() for update;
 if not found then raise exception 'Link inválido ou expirado'; end if;
 select p.nome into nome from public.perfis p where p.id=r.docente and p.ativo and p.papel='professor';
 if not found then raise exception 'Convite indisponível'; end if;
 n:=jsonb_array_length(r.respostas);
 if p_etapa is not null then
   if p_etapa<0 or p_etapa>n or n>=5 then raise exception 'Etapa já enviada. Reabra o link para continuar.'; end if;
   if p_respostas is null or jsonb_typeof(p_respostas)<>'array' or pg_column_size(p_respostas)>30000 then
     raise exception 'Respostas inválidas';
   end if;
   if jsonb_array_length(p_respostas)<>(array[2,3,2,1,3])[p_etapa+1] then raise exception 'Etapa inválida'; end if;
   update public.avaliacao_docente set respostas=case when p_etapa=n then respostas||jsonb_build_array(p_respostas) else jsonb_set(respostas,array[p_etapa::text],p_respostas,false) end where id=r.id returning respostas into r.respostas;
   n:=jsonb_array_length(r.respostas);
 end if;
 return jsonb_build_object('nome',nome,'semestre',r.semestre,'etapa',n,'respostas',r.respostas,'disciplinas',
   (select jsonb_agg(d order by d) from (
     select distinct curso||' — '||disciplina as d from public.matriz_disciplinas where ativa
   ) m));
end;
$$;
revoke all on function public.avaliacao_etapa(uuid,integer,jsonb) from public;
grant execute on function public.avaliacao_etapa(uuid,integer,jsonb) to anon,authenticated;
commit;
