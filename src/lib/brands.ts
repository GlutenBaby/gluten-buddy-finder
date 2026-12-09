// Brands for the Sfoglia "Filtri" panel.
//
// The `brand` column is empty for the imported catalog, but almost every
// product name contains its brand ("CHOCOPAF SENZA GLUTINE GIUSTO",
// "Nutrifree PanBauletto…"). So a brand filter matches the product name
// against these patterns, the same way the smart category filter does.
//
// Ordered by number of products in the catalog (Dec 2026), most first.
// Patterns are PostgREST ilike patterns: no commas allowed.
export interface Brand {
  id: string;
  label: string;
  patterns: string[];
}

export const KNOWN_BRANDS: Brand[] = [
  { id: "schar", label: "Schär", patterns: ["%schar%", "%schär%"] },
  { id: "piaceri-mediterranei", label: "Piaceri Mediterranei", patterns: ["%piaceri mediterranei%"] },
  { id: "nutrifree", label: "Nutrifree", patterns: ["%nutrifree%"] },
  { id: "farabella", label: "Farabella", patterns: ["%farabella%"] },
  { id: "probios", label: "Probios", patterns: ["%probios%"] },
  { id: "giusto", label: "Giusto", patterns: ["%giusto%"] },
  { id: "massimo-zero", label: "Massimo Zero", patterns: ["%massimo zero%"] },
  { id: "inglese", label: "Inglese", patterns: ["%inglese%"] },
  { id: "sarchio", label: "Sarchio", patterns: ["%sarchio%"] },
  { id: "agluten", label: "Agluten", patterns: ["%agluten%"] },
  { id: "biaglut", label: "Biaglut", patterns: ["%biaglut%"] },
  { id: "felicia", label: "Felicia", patterns: ["%felicia%"] },
  { id: "le-veneziane", label: "Le Veneziane", patterns: ["%le veneziane%"] },
  { id: "garofalo", label: "Garofalo", patterns: ["%garofalo%"] },
  { id: "cereal", label: "Céréal", patterns: ["%céréal%"] },
  { id: "doria", label: "Doria", patterns: ["%doria%"] },
  { id: "fior-di-loto", label: "Fior di Loto", patterns: ["%fior di loto%"] },
  { id: "bauli", label: "Bauli", patterns: ["%bauli%"] },
  { id: "rummo", label: "Rummo", patterns: ["%rummo%"] },
  { id: "fiorentini", label: "Fiorentini", patterns: ["%fiorentini%"] },
  { id: "lazzaroni", label: "Lazzaroni", patterns: ["%lazzaroni%"] },
  { id: "molino-spadoni", label: "Molino Spadoni", patterns: ["%spadoni%"] },
  { id: "galbusera", label: "Galbusera", patterns: ["%galbusera%"] },
  { id: "barilla", label: "Barilla", patterns: ["%barilla%"] },
  { id: "de-cecco", label: "De Cecco", patterns: ["%de cecco%"] },
  { id: "moramarco", label: "MoraMarco", patterns: ["%moramarco%"] },
  { id: "mulino-bianco", label: "Mulino Bianco", patterns: ["%mulino bianco%"] },
  { id: "vicenzi", label: "Vicenzi", patterns: ["%vicenzi%"] },
];

const BY_ID = new Map(KNOWN_BRANDS.map((b) => [b.id, b]));

export function brandById(id: string): Brand | undefined {
  return BY_ID.get(id);
}

// PostgREST .or() filter matching any of the given brands, or null if none.
export function brandFilter(ids: string[]): string | null {
  const parts = ids
    .flatMap((id) => BY_ID.get(id)?.patterns ?? [])
    .map((p) => `name.ilike.${p.replace(/,/g, "")}`);
  return parts.length > 0 ? parts.join(",") : null;
}
