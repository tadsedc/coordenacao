-- Antes de executar: habilite pg_cron e pg_net e salve no Vault o segredo
-- tcc_ata_cron_secret, igual ao TCC_ATA_CRON_SECRET da Edge Function.
-- Esta rotina só considera bancas realizadas a partir da data da instalação.
do $$
begin
  if not exists (select 1 from vault.decrypted_secrets where name='tcc_ata_cron_secret') then
    raise exception 'Configure tcc_ata_cron_secret no Vault antes de ativar.';
  end if;
  perform cron.schedule('tcc-ata-pos-banca','15 * * * *',format($job$
    select net.http_post(
      url:='https://uvdnejmdqgwdcipctyur.supabase.co/functions/v1/tcc-ata-mail',
      headers:=jsonb_build_object('Content-Type','application/json','x-tcc-ata-secret',
        (select decrypted_secret from vault.decrypted_secrets where name='tcc_ata_cron_secret' limit 1)),
      body:=jsonb_build_object('desde',%L),
      timeout_milliseconds:=120000
    );
  $job$,(now() at time zone 'America/Campo_Grande')::date));
end;
$$;
