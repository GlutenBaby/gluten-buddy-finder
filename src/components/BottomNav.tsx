import { Link, NavLink, useLocation } from "react-router-dom";
import { ArrowUpRight, Camera, Home, LayoutGrid, ShoppingCart, Star, User, Shield } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { CART_ENABLED, useCart } from "@/hooks/useCart";
import { cn } from "@/lib/utils";

// Pages where the "Scatta una foto" CTA is hidden: the scan screen it leads to,
// the scan flow's own confirm step, sign-in and admin.
const CTA_HIDDEN_ON = ["/", "/confirm", "/auth", "/admin"];

export function showsScanCta(pathname: string) {
  return !CTA_HIDDEN_ON.includes(pathname);
}

export function BottomNav() {
  const { isAdmin } = useAuth();
  const { pathname } = useLocation();
  const showCta = showsScanCta(pathname);
  const { items: cartItems } = useCart();

  const items = [
    { to: "/", icon: Home, label: "Home" },
    { to: "/sfoglia", icon: LayoutGrid, label: "Sfoglia" },
    ...(CART_ENABLED
      ? [{ to: "/carrello", icon: ShoppingCart, label: "Carrello" }]
      : []),
    { to: "/favorites", icon: Star, label: "Salvati" },
    { to: "/account", icon: User, label: "Account" },
    ...(isAdmin
      ? [{ to: "/admin", icon: Shield, label: "Admin" }]
      : []),
  ];

  return (
    <nav className="fixed bottom-0 left-0 right-0 z-40 border-t border-border bg-card/70 backdrop-blur-md shadow-soft">
      {showCta && (
        <div className="mx-auto max-w-lg px-4 pt-3">
          <Link
            to="/"
            className="flex w-full items-center gap-3 rounded-full bg-foreground px-4 py-2.5 text-background shadow-lg transition active:scale-[0.98]"
          >
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-background/15">
              <Camera className="h-5 w-5" />
            </span>
            <span className="flex min-w-0 flex-1 flex-col text-left leading-tight">
              <span className="text-sm font-semibold tracking-tight">Scatta una foto</span>
              <span className="truncate text-[11px] opacity-70">
                Trova l'equivalente senza glutine
              </span>
            </span>
            <ArrowUpRight className="h-5 w-5 shrink-0 opacity-60" />
          </Link>
        </div>
      )}
      <ul className="mx-auto flex max-w-lg items-stretch justify-around">
        {items.map((it) => (
          <li key={it.to} className="flex-1">
            <NavLink
              to={it.to}
              end={it.to === "/"}
              className={({ isActive }) =>
                cn(
                  "relative flex flex-col items-center gap-1 py-3 text-[11px] font-medium transition-colors",
                  isActive
                    ? "text-primary"
                    : "text-muted-foreground hover:text-foreground",
                )
              }
            >
              <it.icon className="h-[22px] w-[22px]" />
              {it.to === "/carrello" && cartItems.length > 0 && (
                <span className="absolute left-1/2 top-1.5 ml-1 grid h-4 min-w-4 place-items-center rounded-full bg-accent px-1 text-[10px] font-bold text-accent-foreground">
                  {cartItems.length}
                </span>
              )}
              <span>{it.label}</span>
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
