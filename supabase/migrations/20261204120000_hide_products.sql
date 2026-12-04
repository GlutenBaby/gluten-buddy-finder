-- Prodotti nascosti: restano nel database (e visibili agli admin / Mission
-- Control) ma non compaiono più nell'app.
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS hidden BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS products_visible_idx ON public.products (id) WHERE NOT hidden;

-- Utenti normali e ospiti vedono solo i prodotti non nascosti; gli admin tutti.
DROP POLICY IF EXISTS "Anyone can view products" ON public.products;
CREATE POLICY "Anyone can view products"
  ON public.products FOR SELECT
  USING (NOT hidden OR public.has_role(auth.uid(), 'admin'));

-- Nasconde i prodotti con link che non portano a una pagina di acquisto
-- (report del 4 dic 2026):
--  * faire.com: marketplace all'ingrosso, link a una pagina "discover" generica
--  * celiachia-milano.com: articoli/ricette del blog (URL a un solo livello,
--    i prodotti veri sono sotto /prodotto/)
--  * pharmapower.it/blogs/: ricette del blog
UPDATE public.products
SET hidden = true
WHERE product_url ~* '^https?://(www\.)?faire\.com/'
   OR product_url ~* '^https?://(www\.)?celiachia-milano\.com/[^/?#]+/?$'
   OR product_url ~* '^https?://(www\.)?pharmapower\.it/blogs/';
