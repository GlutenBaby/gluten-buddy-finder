import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";

// On the website, people who open glutenbaby.com land on Sfoglia (the catalog).
// The scan screen stays at "/" for in-app navigation (Home tab, sticky CTA) and
// for the iOS app, which loads "/" too. Links from outside that should open the
// camera screen use "/scatta" (landing page, QR code). Auth links that come back
// to "/" with tokens are left alone so sign-in still completes.
(function redirectWebEntry() {
  const isNative = !!(window as { Capacitor?: { isNativePlatform?: () => boolean } })
    .Capacitor?.isNativePlatform?.();
  if (isNative) return;
  const { pathname, search, hash } = window.location;
  if (pathname === "/scatta" || pathname === "/scatta/") {
    window.history.replaceState(null, "", "/" + search + hash);
    return;
  }
  const hasAuthParams = /access_token|refresh_token|error_description|[?&]code=/.test(search + hash);
  if (pathname === "/" && !hasAuthParams) {
    window.history.replaceState(null, "", "/sfoglia" + search);
  }
})();

createRoot(document.getElementById("root")!).render(<App />);
