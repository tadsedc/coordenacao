begin;
create table if not exists public.tcc_atas_teste_historico (
 id uuid primary key default gen_random_uuid(),
 trabalho uuid not null references public.tcc_trabalhos(id) on delete cascade,
 drive_id text,
 pdf bytea,
 enviado_em timestamptz not null,
 arquivado_em timestamptz not null default now(),
 check (drive_id is not null or pdf is not null)
);
alter table public.tcc_atas_teste_historico enable row level security;
revoke all on public.tcc_atas_teste_historico from public,anon,authenticated;
create or replace function public.tcc_redefinir_teste(p_id uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from public.perfis where id=auth.uid() and ativo and papel='coordenador') then
   raise exception 'Acesso exclusivo da coordenação.';
 end if;
 perform 1 from public.tcc_trabalhos where id=p_id and teste for update;
 if not found then raise exception 'Somente trabalhos de teste podem ser redefinidos.'; end if;
 insert into public.tcc_atas_teste_historico(trabalho,drive_id,pdf,enviado_em)
 select a.trabalho,d.drive_id,a.pdf,a.enviado_em
 from public.tcc_atas_assinadas a left join public.tcc_drive_arquivos d on d.trabalho=a.trabalho and d.etapa='ata'
 where a.trabalho=p_id;
 delete from public.tcc_drive_arquivos where trabalho=p_id and etapa='ata';
 delete from public.tcc_atas_assinadas where trabalho=p_id;
 -- O reteste é manual: não dispara um lembrete automático ao reabrir a pendência.
 insert into public.tcc_ata_avisos(trabalho,automatico_em,solicitado_em) values(p_id,now(),null)
 on conflict(trabalho) do update set automatico_em=coalesce(public.tcc_ata_avisos.automatico_em,excluded.automatico_em),solicitado_em=null;
end;
$$;
revoke all on function public.tcc_redefinir_teste(uuid) from public,anon,authenticated;
grant execute on function public.tcc_redefinir_teste(uuid) to authenticated;
commit;
