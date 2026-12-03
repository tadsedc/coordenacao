begin;
create table if not exists public.estagio_drive_config (
  id boolean primary key default true check(id),
  ativo boolean not null default false
);
insert into public.estagio_drive_config(id) values(true) on conflict do nothing;
alter table public.estagio_drive_config enable row level security;
drop policy if exists "Consulta modo de envio estágio" on public.estagio_drive_config;
create policy "Consulta modo de envio estágio" on public.estagio_drive_config
for select to anon, authenticated using(true);
grant select on public.estagio_drive_config to anon, authenticated;
revoke insert,update,delete on public.estagio_drive_config from anon,authenticated;
alter table public.estagio_uploads
  add column if not exists drive_file_id text,
  add column if not exists envio_id uuid;
create unique index if not exists estagio_upload_envio_unico on public.estagio_uploads(envio_id);
create table if not exists public.estagio_drive_pastas (
  chave text primary key,
  drive_id text not null unique
);
alter table public.estagio_drive_pastas enable row level security;
revoke all on public.estagio_drive_pastas from anon, authenticated;
grant all on public.estagio_drive_pastas to service_role;
commit;
