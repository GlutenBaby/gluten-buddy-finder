import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";

// On the website "/" redirects to the landing page /scopri (see vercel.json).
// Links from outside that should open the scan screen use "/scatta" (landing
// page CTA and QR code): show it at "/" so the Home tab stays highlighted.
(function openScanFromScatta() {
  const { pathname, search, hash } = window.location;
  if (pathname === "/scatta" || pathname === "/scatta/") {
    window.history.replaceState(null, "", "/" + search + hash);
  }
})();

createRoot(document.getElementById("root")!).render(<App />);
