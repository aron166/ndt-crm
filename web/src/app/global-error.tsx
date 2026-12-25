"use client";

// Deliberately literal colours, and deliberately always dark. global-error
// REPLACES the root layout when it fires, so globals.css is never applied
// here — every var(--token) would resolve to nothing and the page would
// render unstyled. This is the one screen the theme setting does not reach.

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="hu">
      <body style={{ background: "#0f111a", color: "#f5f5f5", /* design-allow: global-error renders outside the theme, so no CSS vars */ fontFamily: "system-ui, sans-serif", display: "grid", placeItems: "center", height: "100vh", margin: 0 }}>
        <div style={{ textAlign: "center", display: "flex", flexDirection: "column", gap: 12, alignItems: "center" }}>
          <div style={{ fontFamily: "monospace", fontSize: 12, padding: "2px 8px", background: "oklch(0.72 0.18 25 / 0.14)", color: "oklch(0.72 0.18 25)", border: "1px solid oklch(0.72 0.18 25 / 0.35)", borderRadius: 4 /* design-allow: global-error renders outside the theme, so no CSS vars */ }}>
            CRITICAL ERROR
          </div>
          <p style={{ fontSize: 14, color: "#aaa", /* design-allow: global-error renders outside the theme, so no CSS vars */ margin: 0 }}>The application crashed.</p>
          {error.digest && (
            <p style={{ fontFamily: "monospace", fontSize: 12, color: "#666", /* design-allow: global-error renders outside the theme, so no CSS vars */ margin: 0 }}>{error.digest}</p>
          )}
          <button
            onClick={reset}
            style={{ marginTop: 8, padding: "6px 16px", background: "oklch(0.66 0.19 278 / 0.18)", border: "1px solid oklch(0.66 0.19 278 / 0.4)", color: "oklch(0.66 0.19 278)", borderRadius: 6, cursor: "pointer", fontSize: 14 /* design-allow: global-error renders outside the theme, so no CSS vars */ }}
          >
            Try again
          </button>
        </div>
      </body>
    </html>
  );
}
