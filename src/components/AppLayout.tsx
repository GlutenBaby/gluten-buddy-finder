import { ReactNode } from "react";
import { BottomNav, showsScanCta } from "./BottomNav";
import { PRIVACY_URL } from "./LegalNotice";
import appBackground from "@/assets/app-background.jpeg";

import { Link, useLocation } from "react-router-dom";
import { cn } from "@/lib/utils";

export function AppLayout({
  children,
  title,
  topbar,
}: {
  children: ReactNode;
  title?: string;
  topbar?: ReactNode;
}) {
  const { pathname } = useLocation();
  return (
    <div className={cn("relative min-h-screen", showsScanCta(pathname) ? "pb-44" : "pb-24")}>
      <div
        className="fixed inset-0 -z-10 bg-no-repeat bg-bottom bg-background"
        style={{
          backgroundImage: `url(${appBackground})`,
          backgroundSize: 'min(100%, 420px) auto',
        }}
      />
      <header className="sticky top-0 z-30 bg-transparent backdrop-blur-md">
        <div className="mx-auto max-w-lg px-4 py-3">
          {topbar ?? (
            <div className="relative flex items-center justify-center">
              <Link to="/" className="flex items-center gap-2">
                <span className="text-lg font-bold tracking-tight text-primary">Gluten Baby</span>
              </Link>
              {title && (
                <span className="absolute right-0 text-sm font-medium text-muted-foreground">
                  {title}
                </span>
              )}
            </div>
          )}
        </div>
      </header>
      <main className="mx-auto max-w-lg px-4 py-6">{children}</main>
      <footer className="mx-auto flex max-w-lg justify-center gap-3 px-4 pb-4 text-xs text-muted-foreground">
        <Link to="/termini" className="underline">
          Termini e Condizioni
        </Link>
        <a href={PRIVACY_URL} target="_blank" rel="noopener noreferrer" className="underline">
          Privacy
        </a>
      </footer>
      <BottomNav />
    </div>
  );
}
