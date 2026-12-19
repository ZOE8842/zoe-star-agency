import type { PlanInput } from "@/lib/planung/core";
import { academyPreview } from "@/lib/planung/akademie";
import styles from "./Akademie.module.css";

// Nur innerhalb der geschützten Admin-Seite verwenden. Keine IDs im HTML,
// keine API-Aufrufe und kein Versand beim Öffnen der Vorschau.
export function Akademie({ snapshot }: { snapshot: PlanInput }) {
  return (
    <section className={styles.panel} aria-label="Schulungen">
      <h2>Akademie</h2>
      <small>Stand {snapshot.asOf}</small>
      <div className={styles.grid}>
        {(["DE", "FR"] as const).map(market => {
          const preview = academyPreview(snapshot, market);
          return (
            <article key={market} data-market={market}>
              <h3>{market === "DE" ? "Deutschland" : "Frankreich"}</h3>
              {!preview.ok ? <p>{preview.reason}</p> : <>
                <p><strong>{preview.due} fällig</strong> · {preview.done} fertig · {preview.held} zurückgestellt</p>
                {preview.held > 0 && <small>Zugehörigkeit oder Versandhistorie unklar.</small>}
                {preview.due > 0 && <details>
                  <summary>Nächste Schulungen vorbereiten</summary>
                  <p>Z-Fold-Vorschau · Kein Versand</p>
                  <ul>
                    {preview.batches.map(batch => (
                      <li key={batch.lessonId}>
                        <details>
                          <summary>{batch.title} · {batch.recipients.length}</summary>
                          <p>{batch.recipients.map(p => "@" + p.handle).join(", ")}</p>
                        </details>
                      </li>
                    ))}
                  </ul>
                </details>}
              </>}
            </article>
          );
        })}
      </div>
    </section>
  );
}
