-- Controllo automatico della disponibilità (Edge Function check-stock).
-- Richiede la migrazione 20261204120000_hide_products.sql (colonna hidden).
--
-- out_of_stock è gestito SOLO dal controllo automatico: true quando il negozio
-- dice esaurito o la pagina non esiste più, false quando torna disponibile.
-- hidden resta la scelta manuale e non viene mai toccata dal controllo.

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS out_of_stock     BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS stock_status     TEXT,         -- in_stock | out_of_stock | removed | blocked | unknown | error
  ADD COLUMN IF NOT EXISTS stock_detail     TEXT,
  ADD COLUMN IF NOT EXISTS stock_checked_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS stock_changed_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS products_stock_checked_idx
  ON public.products (stock_checked_at NULLS FIRST) WHERE NOT hidden;

-- Utenti e ospiti vedono solo prodotti non nascosti e disponibili; admin tutti.
DROP POLICY IF EXISTS "Anyone can view products" ON public.products;
CREATE POLICY "Anyone can view products"
  ON public.products FOR SELECT
  USING ((NOT hidden AND NOT out_of_stock) OR public.has_role(auth.uid(), 'admin'));

-- Job programmato: ogni 10 minuti chiama check-stock, che controlla ~80
-- prodotti fermi da più di 44 ore → ogni prodotto ricontrollato ogni ~2 giorni.
-- Il secret NON è qui: va creato a mano nel Vault (vedi istruzioni nel README
-- della funzione / messaggio di deploy) con nome 'check_stock_secret'.
CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

SELECT cron.unschedule('check-stock')
WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'check-stock');

SELECT cron.schedule(
  'check-stock',
  '*/10 * * * *',
  $$
  SELECT net.http_post(
    url := 'https://yntqzzlbzzhrcrlkzisa.supabase.co/functions/v1/check-stock',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'check_stock_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 150000
  );
  $$
);
