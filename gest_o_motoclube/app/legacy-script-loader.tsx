"use client";

import { useEffect } from "react";

declare global {
  interface Window {
    __legacyAppLoaded?: boolean;
  }
}

export default function LegacyScriptLoader() {
  useEffect(() => {
    if (window.__legacyAppLoaded) return;

    const existing = document.querySelector('script[data-legacy-app="true"]');
    if (existing) {
      window.__legacyAppLoaded = true;
      return;
    }

    const script = document.createElement("script");
    script.src = "/app.js";
    script.async = false;
    script.dataset.legacyApp = "true";
    window.__legacyAppLoaded = true;
    document.body.appendChild(script);
  }, []);

  return null;
}
