import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

interface Ingredient {
  name: string;
  category: string;
  description?: string;
  search_keywords?: string[];
  visual_traits?: string[];
  flavor?: string;
  shape?: string;
}

// ── Somiglianza col prodotto fotografato ──────────────────────────────────
// Varianti riconoscibili dal nome prodotto: gusto, base/impasto e formato.
// Se il prodotto in catalogo ha una variante che la foto NON ha (es. foto di
// crackers classici → "Crackers gusto pizza", "Crackers di avena con timo")
// lo spingiamo in fondo; se la condivide lo portiamo in cima.
// Segnalato 19 Nov 2026: foto di crackers → primi risultati gusto pizza/avena.
const VARIANT_MARKERS: RegExp[] = [
  // gusto
  /pizz/, /rosmarin/, /\bolive\b/, /pomodor/, /origan/, /\btimo\b/, /paprika/,
  /formagg|cheese/, /bbq|barbecue/, /\bpepe\b|pepper/, /tartuf/, /\berbe\b|herb/,
  /spicy|piccant|mexican/, /sesam/, /\bsemi\b|seed/, /\bchia\b/, /zucca/,
  /cipoll/, /nocciol/, /cioccolat|cacao/, /basilic/, /curcuma/, /aglio/,
  // base / impasto
  /avena|\boat/, /legum|\bceci\b|lenticch|pisell/, /quinoa/, /saracen/,
  /integral|wholegrain/, /multicereal|\bcereali\b/, /\briso\b/, /\bmais\b/, /keto/,
  /piadin/,
  // formato
  /\bmini\b|crackerini|bocconcin/, /quadrett/, /crispy|soffiat|gallett/, /\bstick/,
];
const PLAIN_RE = /classic|original|salat|\bsale\b|natural|semplic/;

function similarityScore(productName: string, photoDescriptor: string): number {
  let sim = 0;
  let mismatches = 0;
  for (const re of VARIANT_MARKERS) {
    const inProduct = re.test(productName);
    if (!inProduct) continue;
    if (re.test(photoDescriptor)) sim += 8;
    else { sim -= 8; mismatches++; }
  }
  // Foto di un prodotto "classico" (o senza alcun gusto/variante indicato)
  // → premia i classici senza varianti extra
  const photoIsPlain = PLAIN_RE.test(photoDescriptor) ||
    !VARIANT_MARKERS.some((re) => re.test(photoDescriptor));
  if (mismatches === 0 && photoIsPlain) {
    sim += PLAIN_RE.test(productName) ? 8 : 4;
  }
  return sim;
}

// Categorie che esistono effettivamente nell'enum del DB
const DB_CATEGORIES = new Set([
  "pasta",
  "biscotti",
  "pane",
  "farina",
  "dolci",
  "snack",
  "cereali",
  "pizza",
  "altro",
]);

serve(async (req) => {
  if (req.method === "OPTIONS")
    return new Response(null, { headers: corsHeaders });

  try {
    const { ingredients } = await req.json() as { ingredients: Ingredient[] };
    if (!Array.isArray(ingredients)) {
      return new Response(JSON.stringify({ error: "ingredients mancante" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    // Termini "generici" che da soli non identificano un prodotto specifico:
    // se l'utente cerca "orecchiette" non vogliamo proporre tutti i tipi di pasta.
    const GENERIC_TERMS = new Set([
      "pasta", "biscotti", "biscotto", "pane", "farina", "dolci", "dolce",
      "snack", "cereali", "pizza", "cracker", "crackers", "grissini",
      "frollini", "frollino", "merendine", "merendina", "fette",
      "altro", "prodotto", "prodotti", "senza", "glutine", "lattosio",
    ]);

    // Genera varianti morfologiche italiane (singolare/plurale base)
    const morphVariants = (term: string): string[] => {
      const t = term.toLowerCase().trim();
      if (t.length < 4) return [t];
      const variants = new Set<string>([t]);
      if (t.endsWith("e")) variants.add(t.slice(0, -1) + "a");
      if (t.endsWith("i")) variants.add(t.slice(0, -1) + "o");
      if (t.endsWith("a")) variants.add(t.slice(0, -1) + "e");
      if (t.endsWith("o")) variants.add(t.slice(0, -1) + "i");
      // Plurali inglesi: "crackers" → "cracker" (molti nomi sono al singolare)
      if (t.endsWith("s")) variants.add(t.slice(0, -1));
      return Array.from(variants);
    };

    const matches = await Promise.all(
      ingredients.map(async (ing) => {
        const ingNameLower = ing.name.toLowerCase().trim();
        const isGenericIngredient = GENERIC_TERMS.has(ingNameLower);
        // Tutto ciò che sappiamo del prodotto fotografato, per la somiglianza
        const photoDescriptor = [
          ing.name,
          ing.flavor,
          ing.shape,
          ...(ing.search_keywords || []),
          ...(ing.visual_traits || []),
        ].filter(Boolean).join(" ").toLowerCase();

        // MANDATORY terms: il nome dell'ingrediente (e sue varianti morfologiche
        // dirette) DEVE comparire nel nome del prodotto. Le search_keywords NON
        // possono ammettere prodotti che non contengono il nome dell'ingrediente,
        // perchè spesso sono sinonimi ambigui (es. "cornetto" per "brioche" che
        // matcherebbe anche "cornetti di mais").
        const mandatorySet = new Set<string>();
        morphVariants(ingNameLower).forEach((v) => mandatorySet.add(v));
        // Aggiungi anche singole parole significative del nome (>3 char, non generiche)
        ingNameLower
          .split(/[\s'']+/)
          .filter((t) => t.length > 3 && !GENERIC_TERMS.has(t))
          .forEach((t) => morphVariants(t).forEach((v) => mandatorySet.add(v)));

        // Sinonimi per categoria: prodotti che sono dello stesso tipo ma non
        // contengono il termine esatto dell'ingrediente nel nome.
        const SYNONYM_TERMS: Record<string, string[]> = {
          cereali: ["corn flakes", "cornflakes", "fiocchi", "muesli", "granola", "anellini", "palline", "soffietti", "riso soffiato", "avena"],
          cereale: ["corn flakes", "cornflakes", "fiocchi", "muesli", "granola", "anellini", "palline", "soffietti", "riso soffiato", "avena"],
          fritto: ["panatura", "panare", "friggere"],
          fritti: ["panatura", "panare", "friggere"],
          "fritto misto": ["panatura"],
        };
        const synonyms = SYNONYM_TERMS[ingNameLower] || [];
        synonyms.forEach((s) => mandatorySet.add(s));

        const mandatoryTerms = Array.from(mandatorySet).filter(Boolean);

        // VISUAL traits: tratti visivi/formato dal riconoscimento immagine
        // (es. "frollini", "gocce di cioccolato", "cacao", "stelline").
        // Ammettono prodotti (matching estetico) e danno forte boost al punteggio.
        const visualSet = new Set<string>();
        ((ing as any).visual_traits || []).forEach((t: string) => {
          const tt = t?.toLowerCase().trim();
          if (tt && tt.length > 2) {
            visualSet.add(tt);
            morphVariants(tt).forEach((v) => visualSet.add(v));
          }
        });
        const visualTerms = Array.from(visualSet).filter(Boolean);

        // BOOST terms: search_keywords usate solo per dare punteggio extra,
        // non per ammettere prodotti.
        const boostSet = new Set<string>();
        (ing.search_keywords || []).forEach((k) => {
          const kk = k?.toLowerCase().trim();
          if (kk && kk.length > 2 && !GENERIC_TERMS.has(kk)) {
            morphVariants(kk).forEach((v) => boostSet.add(v));
          }
        });
        const boostTerms = Array.from(boostSet).filter(Boolean);

        // Per la query iniziale recuperiamo candidati che matchano i termini
        // obbligatori O i tratti visivi (così se l'ingrediente è "biscotti" generico
        // ma ha visual_traits ["frollini","gocce di cioccolato"], troviamo i frollini).
        const queryTerms = Array.from(new Set([
          ...(mandatoryTerms.length > 0 ? mandatoryTerms : [ingNameLower]),
          ...visualTerms,
        ]));
        const orFilters = queryTerms.flatMap((k) => [
          `name.ilike.%${k}%`,
          `brand.ilike.%${k}%`,
        ]).join(",");

        let candidates: any[] = [];
        if (orFilters) {
          const { data, error } = await supabase
            .from("products")
            .select("*")
            .not("image_url", "is", null)
            .neq("image_url", "")
            .eq("hidden", false)
            .eq("out_of_stock", false)
            .or(orFilters)
            .limit(250);
          if (error) console.error("keyword query error", error);
          else candidates = data || [];
        }

        // Pizza: oltre 300 prodotti contengono "pizz" nel nome (mix, farine,
        // snack al gusto pizza…) e il limite di 120 può tagliare fuori le
        // pizze vere. Aggiungiamo quindi i prodotti della categoria "pizza".
        if (ing.category?.toLowerCase() === "pizza" || ingNameLower.startsWith("pizz")) {
          const { data, error } = await supabase
            .from("products")
            .select("*")
            .not("image_url", "is", null)
            .neq("image_url", "")
            .eq("hidden", false)
            .eq("out_of_stock", false)
            .eq("category", "pizza")
            .limit(200);
          if (error) console.error("pizza category query error", error);
          else {
            const seen = new Set(candidates.map((c) => c.id));
            candidates = candidates.concat((data || []).filter((d) => !seen.has(d.id)));
          }
        }

        // Filtro: il prodotto DEVE contenere il NOME dell'ingrediente
        // OPPURE almeno un visual trait (per matching estetico/formato).
        const ranked = candidates
          .map((p) => {
            const nameLower = (p.name || "").toLowerCase();
            const brandLower = (p.brand || "").toLowerCase();

            let score = 0;
            let mandatoryHit = false;
            for (const kw of mandatoryTerms) {
              if (nameLower.includes(kw)) { score += 10; mandatoryHit = true; }
            }
            // Per ingredienti generici (es. "pasta") accettiamo anche match nel brand
            if (!mandatoryHit && isGenericIngredient) {
              for (const kw of mandatoryTerms.length ? mandatoryTerms : [ingNameLower]) {
                if (nameLower.includes(kw) || brandLower.includes(kw)) {
                  score += 6;
                  mandatoryHit = true;
                }
              }
            }
            // Visual traits: ognuno che combacia dà un grosso boost
            let visualHits = 0;
            for (const vt of visualTerms) {
              if (nameLower.includes(vt)) {
                visualHits++;
                score += 6;
              }
            }
            // I visual traits possono ammettere il prodotto da soli (matching estetico)
            if (!mandatoryHit && visualHits > 0) {
              mandatoryHit = true;
              score += 4;
            }
            // Combinazione di più tratti visivi = somiglianza forte
            if (visualHits >= 2) score += 5;
            if (visualHits >= 3) score += 5;

            // Boost terms aggiungono punti solo se già c'è un mandatory hit
            if (mandatoryHit) {
              for (const kw of boostTerms) {
                if (nameLower.includes(kw)) score += 2;
              }
            }
            if (DB_CATEGORIES.has(ing.category) && p.category === ing.category) {
              score += 2;
            }

            // ── Priorità prodotto finito vs preparato/farina ──
            // Quando l'ingrediente è un prodotto finito (es. "pane"),
            // premiamo i prodotti pronti e penalizziamo mix/farine/preparati.
            // `exclude`: prodotti che NON sono il prodotto cercato anche se ne
            // contengono il nome (es. "crackers gusto pizza" per "pizza").
            // `keep` salva comunque i nomi che lo matchano (es. "pizza snack surgelata").
            const READY_PRODUCT_TERMS: Record<string, { boost: RegExp; penalize: RegExp; exclude?: RegExp; keep?: RegExp }> = {
              pane: {
                boost: /\b(pane|pancarr[eé]|fett[eai]\b|cassetta|sandwich|tramezzin|pan\s)/i,
                penalize: /\b(mix|preparato|preparati|farina|farine|lievito|impast)/i,
              },
              pizza: {
                boost: /\b(pizza|pizz[ae]|focaccia|base\s+pizza)/i,
                penalize: /\b(mix|preparato|preparati|farina|farine|lievito|impast)/i,
                // Snack/crackers "al gusto pizza", pizzoccheri, lieviti,
                // formaggi "per pizza", ecc. Segnalato 18 Nov 2026.
                exclude: /\b(gusto\s+pizz|aroma|al(?:la)?\s+pizza|pizzaiola|crackers?|chips|stixi|tock[eè]t|tarall|crostin|gallett|snack|schiacciatell|sfiziett|spikki|cornett|grissin|salatin|scaldatell|bruschett|pizzocch|pizzicott|lievit|istantane|grattugiat|mozzarella\s+vegetale|ristorante)|^farin/i,
                keep: /surgelat/i,
              },
              pasta: {
                boost: /\b(pasta|spaghet|pennett?[eai]|fusill|rigatoni|maccheroni|tagliatell|lasagn|gnocch)/i,
                penalize: /\b(mix|preparato|preparati|farina|farine|semola)/i,
              },
            cereali: {
              boost: /\b(cereali|fiocch|corn\s?flakes|muesli|granola|anellin|palline|soffiett)/i,
              penalize: /\b(pasta|spaghet|pennett?[eai]|fusill|rigatoni|maccheroni|tagliatell|lasagn|mafalda|multicereali|spaghetti|farina|farine)/i,
            },
            merendina: {
              boost: /\b(merendin|plumcake|brioche|brioss|kinder|fiesta|buond|girella|tegolino|camill|saccottin|panettonc|crostatin|krumir|wafer|barrett|snack|pan\s+di\s+spagna|soffic)/i,
              penalize: /\b(farina|farine|mix|preparato|preparati|semola|lievito|impast|cracker|grissin)/i,
            },
            merendine: {
              boost: /\b(merendin|plumcake|brioche|brioss|kinder|fiesta|buond|girella|tegolino|camill|saccottin|panettonc|crostatin|krumir|wafer|barrett|snack|pan\s+di\s+spagna|soffic)/i,
              penalize: /\b(farina|farine|mix|preparato|preparati|semola|lievito|impast|cracker|grissin)/i,
            },
            dolci: {
              boost: /\b(merendin|plumcake|brioche|brioss|girella|tegolino|saccottin|panettonc|crostatin|wafer|barrett|snack|pan\s+di\s+spagna|soffic|torta|muffin|cupcake|biscott|frollin|cioccolat)/i,
              penalize: /\b(farina|farine|mix|preparato|preparati|semola|lievito|impast|pasta\s+secca|spaghet|penn[ei]|fusill|rigatoni)/i,
            },
            // Crackers: solo crackers veri, non grissini/gallette/ricette.
            crackers: {
              boost: /cracker/i,
              penalize: /\b(farina|farine|mix|preparato|preparati|grissin|tarall|biscott|ricetta)/i,
            },
            cracker: {
              boost: /cracker/i,
              penalize: /\b(farina|farine|mix|preparato|preparati|grissin|tarall|biscott|ricetta)/i,
            },
            snack: {
              boost: /\b(snack|merendin|barrett|wafer|crackers?|grissin|tarallin|patatin|pop\s?corn|crostin|sfizio|chips)/i,
              penalize: /\b(farina|farine|mix|preparato|preparati|semola|lievito|pasta\s+secca|spaghet)/i,
            },
            // ── Biscotti family ─────────────────────────────────────────
            // Reported pattern (26 Jun 2026): "frollini gocce di cioccolato"
            // → matcher returned dolci-style products (plumcake, merendine)
            // instead of actual cookies. Boost cookie-shapes, penalise cakes.
            biscotti: {
              boost: /\b(biscott|frollin|cookie|wafer|savoiard|tarall|krumir|pavesin|macine|galletti|gocciol|baiocchi|plasmon|abbracc|nascondin|campagnol)/i,
              penalize: /\b(torta|cake|plumcake|merendin|muffin|brioche|brioss|girella|tegolino|saccottin|panettonc|farina|farine|mix|preparato|preparati|impast)/i,
            },
            biscotto: {
              boost: /\b(biscott|frollin|cookie|wafer|savoiard|tarall|krumir|pavesin|macine|galletti|gocciol|baiocchi|plasmon|abbracc|nascondin|campagnol)/i,
              penalize: /\b(torta|cake|plumcake|merendin|muffin|brioche|brioss|girella|tegolino|saccottin|panettonc|farina|farine|mix|preparato|preparati|impast)/i,
            },
            frollini: {
              boost: /\b(frollin|biscott|cookie|gocciol|baiocchi|nascondin|abbracc|pavesin|macine|galletti|campagnol)/i,
              penalize: /\b(torta|cake|plumcake|merendin|muffin|brioche|brioss|girella|tegolino|saccottin|panettonc|wafer|farina|farine|mix|preparato|preparati)/i,
            },
            frollino: {
              boost: /\b(frollin|biscott|cookie|gocciol|baiocchi|nascondin|abbracc|pavesin|macine|galletti|campagnol)/i,
              penalize: /\b(torta|cake|plumcake|merendin|muffin|brioche|brioss|girella|tegolino|saccottin|panettonc|wafer|farina|farine|mix|preparato|preparati)/i,
            },
            cacao: {
              boost: /^(cacao|cocoa)\b|\bcacao\s+(amaro|in\s+polvere|dolce|puro|magro)\b|\bpolvere\s+di\s+cacao\b/i,
              penalize: /\b(biscott|merendin|snack|frollin|wafer|barrett|cioccolat|crema|torta|brioche|plumcake|muffin|cereali|fiocch)/i,
            },
            mascarpone: {
              boost: /^mascarpone\b|\bmascarpone\b(?!.*(tiramis|torta|crema\s+di|biscott|dolce|dessert))/i,
              penalize: /\b(tiramis|torta|biscott|merendin|dessert|crema\s+di\s+mascarpone)/i,
            },
            caffè: {
              boost: /^caff[eè]\b|\bcaff[eè]\s+(macinato|in\s+grani|solubile|moka|espresso)\b/i,
              penalize: /\b(biscott|merendin|snack|crema|torta|gelato|cioccolat|tiramis|wafer)/i,
            },
            caffe: {
              boost: /^caff[eè]\b|\bcaff[eè]\s+(macinato|in\s+grani|solubile|moka|espresso)\b/i,
              penalize: /\b(biscott|merendin|snack|crema|torta|gelato|cioccolat|tiramis|wafer)/i,
            },
            panatura: {
              boost: /\b(panatura|panare|impanare|panato|panata|panatura\s+senza\s+glutine)/i,
              penalize: /\b(farina|farine|mix|preparato|preparati)/i,
            },
            fritto: {
              boost: /\b(panatura|panare|impanare|panato|panata|panatura\s+senza\s+glutine)/i,
              penalize: /\b(farina|farine|mix|preparato|preparati)/i,
            },
            fritti: {
              boost: /\b(panatura|panare|impanare|panato|panata|panatura\s+senza\s+glutine)/i,
              penalize: /\b(farina|farine|mix|preparato|preparati)/i,
            },
            "fritto misto": {
              boost: /\b(panatura|panare|impanare|panato|panata|panatura\s+senza\s+glutine)/i,
              penalize: /\b(farina|farine|mix|preparato|preparati)/i,
            },
          };
            const readyRule = READY_PRODUCT_TERMS[ingNameLower] ||
              (ing.category && READY_PRODUCT_TERMS[ing.category.toLowerCase()]);
            if (readyRule) {
              if (
                readyRule.exclude?.test(nameLower) &&
                !readyRule.keep?.test(nameLower)
              ) {
                return { ...p, _score: 0, _mandatoryHit: false };
              }
              if (readyRule.boost.test(nameLower)) score += 15;
              if (readyRule.penalize.test(nameLower)) score -= 10;
            }

            return { ...p, _score: score, _mandatoryHit: mandatoryHit };
          })
          .filter((p) => p._mandatoryHit && p._score >= 8)
          // La somiglianza al prodotto fotografato (gusto/forma/impasto) serve
          // solo a ordinare: non esclude prodotti già ammessi.
          .map((p) => ({ ...p, _rank: p._score + similarityScore((p.name || "").toLowerCase(), photoDescriptor) }))
          .sort((a, b) => b._rank - a._rank)
          .slice(0, 12);

        return {
          ingredient: ing,
          products: ranked,
        };
      }),
    );

    return new Response(JSON.stringify({ matches }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("match-products error:", e);
    return new Response(
      JSON.stringify({
        error: e instanceof Error ? e.message : "Unknown error",
      }),
      {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    );
  }
});
