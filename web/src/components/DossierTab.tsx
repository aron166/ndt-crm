"use client";

import { readDossier, sortDossierItems, safeHttpUrl } from "@/lib/enrichment/dossier";
import { formatDate } from "@/lib/utils";

interface Props {
  enrichment: unknown;
  closenessScore: number | null;
  enrichmentUpdatedAt: string | Date | null;
  emptyText: string;
}

export function DossierTab({ enrichment, closenessScore, enrichmentUpdatedAt, emptyText }: Props) {
  const dossier = readDossier(enrichment);
  const hasContent = !!dossier && (
    (dossier.apropo?.length ?? 0) > 0 ||
    !!dossier.summary ||
    (dossier.items?.length ?? 0) > 0 ||
    (dossier.sources?.length ?? 0) > 0
  );

  return (
    <div className="panel mount" style={{ padding: "20px 24px" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8, marginBottom: 18 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span className="h-section" style={{ margin: 0 }}>Relationship score</span>
          <span style={{ fontSize: 20, fontWeight: 600, color: "var(--ui-text)" }}>
            {closenessScore ?? "-"}
          </span>
        </div>
        <span style={{ fontSize: 12, color: "var(--ui-text-muted)" }}>
          Updated: {formatDate(enrichmentUpdatedAt)}
        </span>
      </div>

      {!hasContent ? (
        <p style={{ fontSize: 14, color: "var(--ui-text-muted)" }}>{emptyText}</p>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 22 }}>
          {(dossier!.apropo?.length ?? 0) > 0 && (
            <div>
              <div className="field-label" style={{ marginBottom: 8 }}>Talking point</div>
              <ul style={{ margin: 0, paddingLeft: 20, display: "flex", flexDirection: "column", gap: 6 }}>
                {dossier!.apropo!.map((line, i) => (
                  <li key={i} style={{ fontSize: 16, fontWeight: 500, color: "var(--ui-text)", lineHeight: 1.5 }}>
                    {line}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {dossier!.summary && (
            <p style={{ fontSize: 14, color: "var(--ui-text-muted)", lineHeight: 1.6, margin: 0 }}>
              {dossier!.summary}
            </p>
          )}

          {(dossier!.items?.length ?? 0) > 0 && (
            <div>
              <div className="field-label" style={{ marginBottom: 8 }}>Background</div>
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                {sortDossierItems(dossier!.items!).map((item, i) => {
                  const href = safeHttpUrl(item.url);
                  return (
                    <div key={i} style={{ borderBottom: "1px solid var(--ui-border)", paddingBottom: 10 }}>
                      <div style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
                        {item.date && (
                          <span style={{ fontSize: 12, color: "var(--ui-text-muted)" }}>
                            {item.date}
                          </span>
                        )}
                        <span style={{ fontSize: 14, fontWeight: 500, color: "var(--ui-text)" }}>{item.title}</span>
                      </div>
                      {item.detail && (
                        <p style={{ fontSize: 13, color: "var(--ui-text-muted)", margin: "4px 0 0", lineHeight: 1.5 }}>
                          {item.detail}
                        </p>
                      )}
                      {(item.source || href) && (
                        <div style={{ marginTop: 4, fontSize: 12, color: "var(--ui-text-muted)" }}>
                          {href ? (
                            <a href={href} target="_blank" rel="noreferrer" style={{ color: "var(--ui-text-link)" }}>
                              {item.source || href}
                            </a>
                          ) : (
                            item.source
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {(dossier!.sources?.length ?? 0) > 0 && (
            <div>
              <div className="field-label" style={{ marginBottom: 8 }}>Source</div>
              <ul style={{ margin: 0, paddingLeft: 20, display: "flex", flexDirection: "column", gap: 4 }}>
                {dossier!.sources!.map((s, i) => (
                  <li key={i} style={{ fontSize: 12, color: "var(--ui-text-muted)" }}>{s}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
