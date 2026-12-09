import { useEffect, useState } from "react";
import { Check } from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { KNOWN_BRANDS } from "@/lib/brands";
import { cn } from "@/lib/utils";

export interface FilterCategory {
  id: string;
  label: string;
  emoji: string;
}

interface FiltersSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  categories: FilterCategory[];
  category: string;
  brands: string[];
  onApply: (filters: { category: string; brands: string[] }) => void;
}

// Bottom panel opened by the "Filtri" button in Sfoglia. Edits a draft and
// only applies it on "Mostra risultati", so the grid doesn't reload on every tap.
export function FiltersSheet({
  open,
  onOpenChange,
  categories,
  category,
  brands,
  onApply,
}: FiltersSheetProps) {
  const [draftCategory, setDraftCategory] = useState(category);
  const [draftBrands, setDraftBrands] = useState<string[]>(brands);

  // Start from the applied filters each time the panel opens.
  useEffect(() => {
    if (open) {
      setDraftCategory(category);
      setDraftBrands(brands);
    }
  }, [open, category, brands]);

  function toggleBrand(id: string) {
    setDraftBrands((prev) =>
      prev.includes(id) ? prev.filter((b) => b !== id) : [...prev, id],
    );
  }

  const draftCount = (draftCategory !== "all" ? 1 : 0) + draftBrands.length;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        className="mx-auto flex max-h-[85vh] max-w-2xl flex-col gap-0 rounded-t-3xl p-0 pb-[env(safe-area-inset-bottom)]"
      >
        <SheetHeader className="border-b border-border px-5 pb-4 pt-5 text-left">
          <SheetTitle className="text-xl font-medium tracking-tight">Filtri</SheetTitle>
          <SheetDescription className="text-xs">
            Scegli categoria e marche da mostrare
          </SheetDescription>
        </SheetHeader>

        <div className="flex-1 space-y-6 overflow-y-auto px-5 py-5">
          <section>
            <h3 className="mb-3 text-sm font-medium text-foreground">Categoria</h3>
            <div className="flex flex-wrap gap-2">
              {categories.map((c) => {
                const active = draftCategory === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setDraftCategory(c.id)}
                    aria-pressed={active}
                    className={cn(
                      "flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition active:scale-95",
                      active
                        ? "border-foreground bg-foreground text-background"
                        : "border-border bg-card/60 text-foreground",
                    )}
                  >
                    <span aria-hidden="true">{c.emoji}</span>
                    <span>{c.label}</span>
                  </button>
                );
              })}
            </div>
          </section>

          <section>
            <div className="mb-3 flex items-baseline justify-between">
              <h3 className="text-sm font-medium text-foreground">Marca</h3>
              {draftBrands.length > 0 && (
                <button
                  type="button"
                  onClick={() => setDraftBrands([])}
                  className="text-xs text-muted-foreground underline-offset-2 hover:underline"
                >
                  Deseleziona
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              {KNOWN_BRANDS.map((b) => {
                const active = draftBrands.includes(b.id);
                return (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => toggleBrand(b.id)}
                    aria-pressed={active}
                    className={cn(
                      "flex items-center gap-1 rounded-full border px-3 py-1.5 text-xs font-medium transition active:scale-95",
                      active
                        ? "border-foreground bg-foreground text-background"
                        : "border-border bg-card/60 text-foreground",
                    )}
                  >
                    {active && <Check className="h-3 w-3" aria-hidden="true" />}
                    <span>{b.label}</span>
                  </button>
                );
              })}
            </div>
          </section>
        </div>

        <div className="flex gap-3 border-t border-border px-5 py-4">
          <button
            type="button"
            onClick={() => {
              setDraftCategory("all");
              setDraftBrands([]);
            }}
            disabled={draftCount === 0}
            className="flex-1 rounded-full border border-border bg-card/60 py-3 text-sm font-medium text-foreground transition active:scale-[0.98] disabled:opacity-40"
          >
            Azzera
          </button>
          <button
            type="button"
            onClick={() => {
              onApply({ category: draftCategory, brands: draftBrands });
              onOpenChange(false);
            }}
            className="flex-[2] rounded-full bg-foreground py-3 text-sm font-medium text-background transition active:scale-[0.98]"
          >
            Mostra risultati
          </button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
