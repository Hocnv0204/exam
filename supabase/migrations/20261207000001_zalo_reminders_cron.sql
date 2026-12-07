-- 008 — Job định kỳ gọi Edge Function zalo-reminders mỗi 15 phút.
-- URL và secret đọc từ Supabase Vault (tạo một lần, không nằm trong git):
--   select vault.create_secret('https://<project-ref>.supabase.co/functions/v1/zalo-reminders', 'zalo_reminders_url');
--   select vault.create_secret('<chuỗi ngẫu nhiên, trùng ZALO_CRON_SECRET của function>', 'zalo_cron_secret');
-- Chưa tạo secret → job không gọi gì (điều kiện WHERE EXISTS).

CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;
CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'zalo-reminders') THEN
    PERFORM cron.unschedule('zalo-reminders');
  END IF;
END $$;

SELECT cron.schedule(
  'zalo-reminders',
  '*/15 * * * *',
  $job$
    SELECT net.http_post(
      url := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'zalo_reminders_url' LIMIT 1),
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-cron-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'zalo_cron_secret' LIMIT 1)
      ),
      body := '{}'::jsonb,
      timeout_milliseconds := 55000
    )
    WHERE EXISTS (SELECT 1 FROM vault.decrypted_secrets WHERE name = 'zalo_reminders_url')
      AND EXISTS (SELECT 1 FROM vault.decrypted_secrets WHERE name = 'zalo_cron_secret');
  $job$
);
