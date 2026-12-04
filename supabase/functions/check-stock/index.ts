// check-stock — controllo periodico della disponibilità dei prodotti.
//
// Lanciato ogni 10 minuti da pg_cron (vedi migrazione
// 20261204130000_stock_check.sql). Ogni volta prende i prodotti controllati
// da più tempo (mai controllati per primi, poi quelli fermi da più di
// RECHECK_HOURS) e apre la loro pagina sul negozio:
//   * esaurito o pagina sparita (404/410)  → out_of_stock = true (nascosto)
//   * disponibile                          → out_of_stock = false (visibile)
//   * sito che blocca / errore / non chiaro → nessun cambio, si riprova al
//     prossimo giro
// Così ogni prodotto viene ricontrollato circa ogni 2 giorni e torna visibile
// da solo quando il negozio lo rimette in vendita.
//
// Protezione: la richiesta deve avere l'header x-cron-secret uguale al secret
// CHECK_STOCK_SECRET (impostato con `supabase secrets set`).

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const BATCH_SIZE = 80;
const TIME_BUDGET_MS = 100_000; // le Edge Functions hanno ~150 s di tempo massimo
const RECHECK_HOURS = 44; // < 48h: un giro ogni 10 min × 80 prodotti copre tutto in < 2 gg
const PER_DOMAIN_CONCURRENCY = 2;
const DOMAIN_DELAY_MS = 600;
const FETCH_TIMEOUT_MS = 20_000;
const UA =
  "Mozilla/5.0 (compatible; GlutenBabyStockCheck/1.0; +https://glutenbaby.com)";

// Negozi Shopify: l'endpoint /products/<handle>.js dice se è acquistabile.
const SHOPIFY = new Set([
  "pepperyspot.com",
  "ingrossosenzaglutine.com",
  "it.britishessentials.com",
  "scuderiprime.com",
]);

type Status = "in_stock" | "out_of_stock" | "removed" | "blocked" | "unknown" | "error";
interface Result { status: Status; detail: string; }
interface Product { id: string; product_url: string; out_of_stock: boolean; }

const IN_STOCK = new Set([
  "InStock", "LimitedAvailability", "PreOrder", "BackOrder", "OnlineOnly",
  "InStoreOnly", "PreSale",
]);

function htmlToText(h: string): string {
  return h
    .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&agrave;/g, "à")
    .replace(/&#8217;|&rsquo;/g, "’")
    .replace(/\s+/g, " ");
}

// Disponibilità dal JSON-LD schema.org del prodotto principale.
function jsonLdAvailability(h: string): string[] | null {
  const blocks = h.matchAll(
    /<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi,
  );
  for (const b of blocks) {
    let data: unknown;
    try { data = JSON.parse(b[1].trim()); } catch { continue; }
    const queue: unknown[] = [data];
    while (queue.length) {
      const x = queue.shift();
      if (Array.isArray(x)) { queue.unshift(...x); continue; }
      if (!x || typeof x !== "object") continue;
      const o = x as Record<string, unknown>;
      const t = ([] as unknown[]).concat(o["@type"]);
      if (t.includes("Product") || t.includes("ProductGroup")) {
        const av: string[] = [];
        const collect = (v: unknown) => {
          if (Array.isArray(v)) v.forEach(collect);
          else if (v && typeof v === "object") {
            const r = v as Record<string, unknown>;
            if (r.availability) av.push(String(r.availability).split("/").pop()!);
            if (r.offers) collect(r.offers);
          }
        };
        collect(o.offers);
        if (Array.isArray(o.hasVariant)) o.hasVariant.forEach(collect);
        if (av.length) return av;
      }
      if (o["@graph"]) queue.push(o["@graph"]);
    }
  }
  return null;
}

function classify(domain: string, url: string, finalUrl: string, h: string): Result {
  // Rimandato a home / elenco generale = prodotto tolto dal negozio.
  const orig = new URL(url).pathname.replace(/\/$/, "");
  const fin = new URL(finalUrl).pathname.replace(/\/$/, "");
  if (
    orig !== fin &&
    (fin === "" || /^\/(it|en)?$/.test(fin) ||
      fin.split("/").length < orig.split("/").length - 1)
  ) {
    return { status: "removed", detail: `reindirizzato a ${finalUrl}` };
  }

  if (domain === "www.farmacieglutenfree.it") {
    const m = htmlToText(h).match(/DISPONIBILITÀ (\d+)PZ/);
    if (m) return { status: m[1] === "0" ? "out_of_stock" : "in_stock", detail: m[0] };
  }
  if (domain === "www.macrolibrarsi.it") {
    const m = h.match(/stock_status"\s*:\s*"([^"]+)/);
    if (m) {
      const v = m[1].toLowerCase();
      const out = v.includes("out") || v.includes("not") || v.includes("unavail");
      return { status: out ? "out_of_stock" : "in_stock", detail: m[1] };
    }
  }
  if (domain === "www.iafstore.com") {
    const m = h.match(/stock_status"\s*:\s*"([^"]+)/);
    if (m) {
      return { status: /out/i.test(m[1]) ? "out_of_stock" : "in_stock", detail: m[1] };
    }
  }
  if (domain === "www.1000farmacie.it") {
    const t = htmlToText(h).toLowerCase();
    if (t.includes("prodotto non disponibile")) return { status: "out_of_stock", detail: "Prodotto non disponibile" };
    if (t.includes("prodotto disponibile")) return { status: "in_stock", detail: "Prodotto disponibile" };
  }
  if (domain === "www.redcare.it" || domain === "redcare.it") {
    // Attenzione: "Al momento non disponibile" compare in OGNI pagina come
    // etichetta di traduzione; conta solo il box di stato del prodotto.
    const m = h.match(/product-status-qa-id"><div[^>]*>([^<]+)/);
    if (m) {
      return {
        status: /non disponibile/i.test(m[1]) ? "out_of_stock" : "in_stock",
        detail: m[1].trim(),
      };
    }
  }

  const av = jsonLdAvailability(h);
  if (av) {
    const ok = av.some((a) => IN_STOCK.has(a));
    return { status: ok ? "in_stock" : "out_of_stock", detail: [...new Set(av)].join(",") };
  }
  const meta = h.match(/product:availability"\s+content="([^"]+)/i);
  if (meta) {
    const out = /out|oos/i.test(meta[1]);
    return { status: out ? "out_of_stock" : "in_stock", detail: `meta ${meta[1]}` };
  }
  return { status: "unknown", detail: "" };
}

async function fetchWithTimeout(url: string): Promise<Response> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  try {
    return await fetch(url, {
      headers: { "User-Agent": UA, "Accept-Language": "it-IT,it" },
      redirect: "follow",
      signal: ctrl.signal,
    });
  } finally {
    clearTimeout(t);
  }
}

function httpStatus(code: number): Result | null {
  if (code === 404 || code === 410) return { status: "removed", detail: String(code) };
  if ([401, 403, 429, 503].includes(code)) return { status: "blocked", detail: `HTTP ${code}` };
  if (code >= 400) return { status: "error", detail: `HTTP ${code}` };
  return null;
}

async function checkUrl(url: string): Promise<Result> {
  const u = new URL(url);
  const domain = u.hostname;
  try {
    if (SHOPIFY.has(domain) && u.pathname.includes("/products/")) {
      const base = `${u.origin}${u.pathname.replace(/\/$/, "")}.js`;
      const r = await fetchWithTimeout(base);
      const s = httpStatus(r.status);
      if (s) { await r.body?.cancel(); return s; }
      const j = await r.json();
      return { status: j.available ? "in_stock" : "out_of_stock", detail: `shopify available=${j.available}` };
    }
    const r = await fetchWithTimeout(url);
    const s = httpStatus(r.status);
    if (s) { await r.body?.cancel(); return s; }
    const h = await r.text();
    return classify(domain, url, r.url || url, h);
  } catch (e) {
    return { status: "error", detail: String(e).slice(0, 200) };
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

Deno.serve(async (req) => {
  const secret = Deno.env.get("CHECK_STOCK_SECRET");
  if (!secret || req.headers.get("x-cron-secret") !== secret) {
    return new Response("unauthorized", { status: 401 });
  }

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  const cutoff = new Date(Date.now() - RECHECK_HOURS * 3600_000).toISOString();
  const { data, error } = await supabase
    .from("products")
    .select("id, product_url, out_of_stock")
    .eq("hidden", false)
    .not("product_url", "is", null)
    .or(`stock_checked_at.is.null,stock_checked_at.lt.${cutoff}`)
    .order("stock_checked_at", { ascending: true, nullsFirst: true })
    .limit(BATCH_SIZE);
  if (error) {
    console.error("select error", error);
    return new Response(JSON.stringify({ error: error.message }), { status: 500 });
  }
  const products = (data ?? []) as Product[];

  // Raggruppa per negozio: poche richieste alla volta per ciascuno.
  const byDomain = new Map<string, Product[]>();
  for (const p of products) {
    let d: string;
    try { d = new URL(p.product_url).hostname; } catch { d = "invalid"; }
    if (!byDomain.has(d)) byDomain.set(d, []);
    byDomain.get(d)!.push(p);
  }

  const started = Date.now();
  const counts: Record<string, number> = {};
  const changed: { id: string; now: "nascosto" | "visibile"; detail: string }[] = [];

  const handle = async (p: Product) => {
    let res: Result;
    try { new URL(p.product_url); res = await checkUrl(p.product_url); }
    catch { res = { status: "error", detail: "URL non valido" }; }
    counts[res.status] = (counts[res.status] ?? 0) + 1;

    const update: Record<string, unknown> = {
      stock_checked_at: new Date().toISOString(),
      stock_status: res.status,
      stock_detail: res.detail.slice(0, 300),
    };
    // Cambiamo visibilità solo con una risposta chiara dal negozio.
    if (res.status === "in_stock" || res.status === "out_of_stock" || res.status === "removed") {
      const out = res.status !== "in_stock";
      update.out_of_stock = out;
      if (out !== p.out_of_stock) {
        update.stock_changed_at = new Date().toISOString();
        changed.push({ id: p.id, now: out ? "nascosto" : "visibile", detail: res.detail });
      }
    }
    const { error: upErr } = await supabase.from("products").update(update).eq("id", p.id);
    if (upErr) console.error("update error", p.id, upErr.message);
  };

  await Promise.all(
    [...byDomain.values()].map(async (list) => {
      const queue = [...list];
      await Promise.all(
        Array.from({ length: Math.min(PER_DOMAIN_CONCURRENCY, queue.length) }, async () => {
          // Oltre il budget lasciamo i rimanenti al giro successivo.
          while (queue.length && Date.now() - started < TIME_BUDGET_MS) {
            await handle(queue.shift()!);
            if (queue.length) await sleep(DOMAIN_DELAY_MS);
          }
        }),
      );
    }),
  );

  const checked = Object.values(counts).reduce((a, b) => a + b, 0);
  const summary = { checked, selected: products.length, counts, changed: changed.length };
  console.log("check-stock", JSON.stringify(summary), JSON.stringify(changed.slice(0, 50)));
  return new Response(JSON.stringify({ ...summary, changes: changed }), {
    headers: { "Content-Type": "application/json" },
  });
});
