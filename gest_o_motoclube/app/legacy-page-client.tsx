"use client";

import { useEffect, useState } from "react";

declare global {
  interface Window {
    __legacyAppLoaded?: boolean;
  }
}

function extractBody(html: string) {
  const match = html.match(/<body[^>]*>([\s\S]*)<\/body>/i);
  if (!match) return "";
  return match[1].replace(/<script[\s\S]*?<\/script>/gi, "").trim();
}

export default function LegacyPageClient() {
  const [markup, setMarkup] = useState<string>("");

  useEffect(() => {
    let cancelled = false;

    const loadMarkup = async () => {
      const response = await fetch("/index.html", { cache: "no-store" });
      const html = await response.text();
      if (!cancelled) {
        setMarkup(extractBody(html));
      }
    };

    void loadMarkup();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!markup || window.__legacyAppLoaded) return;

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
  }, [markup]);

  return <div suppressHydrationWarning dangerouslySetInnerHTML={{ __html: markup }} />;
}
