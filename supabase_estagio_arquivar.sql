begin;
alter table public.estagio_uploads add column if not exists arquivado_em timestamptz;

create or replace function public.arquivar_envio_estagio(p_id bigint, p_arquivar boolean default true)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists(select 1 from public.perfis where id=auth.uid() and ativo and papel='coordenador') then
    raise exception 'Acesso exclusivo da coordenação';
  end if;
  update public.estagio_uploads set arquivado_em=case when p_arquivar then now() else null end where id=p_id;
  if not found then raise exception 'Envio não encontrado'; end if;
end;
$$;
revoke all on function public.arquivar_envio_estagio(bigint,boolean) from public,anon;
grant execute on function public.arquivar_envio_estagio(bigint,boolean) to authenticated;

-- Limpeza reversível somente dos quatro testes do print. Não remove PDFs.
do $$
declare encontrados integer;
begin
  select count(*) into encontrados from public.estagio_uploads u
  join (values
    ('cristian césar de lima filho','aula_processos_threads_escalonamento.pdf','2026-12-02 21:57:56'::timestamp),
    ('paulo henrique amaral martins','SO_Concorrencia_Sincronizacao_Deadlocks.pdf','2026-12-02 21:55:14'::timestamp),
    ('paulo henrique amaral martins','Relatorio_Estagio_1_assinado_assinado.pdf','2026-12-02 21:53:29'::timestamp),
    ('paulo henrique amaral martins','Relatorio_Estagio_1_assinado_assinado.pdf','2026-12-02 21:50:44'::timestamp)
  ) t(nome,arquivo,horario) on lower(trim(u.nome_estudante))=t.nome and u.nome_arquivo=t.arquivo
    and date_trunc('second',u.criado_em at time zone 'America/Campo_Grande')=t.horario;
  if encontrados<>4 then
    raise exception 'Esperados 4 testes, encontrados %. Nenhuma alteração aplicada. Confira nomes, arquivos e horários do print.',encontrados;
  end if;
  update public.estagio_uploads u set arquivado_em=coalesce(arquivado_em,now())
  from (values
    ('cristian césar de lima filho','aula_processos_threads_escalonamento.pdf','2026-12-02 21:57:56'::timestamp),
    ('paulo henrique amaral martins','SO_Concorrencia_Sincronizacao_Deadlocks.pdf','2026-12-02 21:55:14'::timestamp),
    ('paulo henrique amaral martins','Relatorio_Estagio_1_assinado_assinado.pdf','2026-12-02 21:53:29'::timestamp),
    ('paulo henrique amaral martins','Relatorio_Estagio_1_assinado_assinado.pdf','2026-12-02 21:50:44'::timestamp)
  ) t(nome,arquivo,horario)
  where lower(trim(u.nome_estudante))=t.nome and u.nome_arquivo=t.arquivo
    and date_trunc('second',u.criado_em at time zone 'America/Campo_Grande')=t.horario;
end;
$$;
commit;
