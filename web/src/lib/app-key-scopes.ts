import type { AppKeyScope } from "./app-key-auth";

// What each app-key scope lets an app do, for the key screen. Client-safe: no db import (type-only above).
// Hungarian copy is PROPOSAL until Áron approves it.
export const SCOPE_INFO: Record<AppKeyScope, { label: string; hint: string }> = {
  "leads:write": { label: "Leadek írása", hint: "Az app új leadet küldhet a CRM-be, vagy külső azonosítóval jelezheti, hogy ugyanazt már elküldte." },
  "prospects:write": { label: "Kampánytagok írása", hint: "Az app személyeket adhat egy kampányhoz, vagy törölhet onnan." },
  read: { label: "Olvasás", hint: "Az app a leadeket, dealeket, kampánytagokat és a hívások leiratát is megnézheti, viszont semmit sem módosíthat." },
  "companies:read": { label: "Cégek olvasása", hint: "Az app lekérheti a cégek listáját, így a saját adatait össze tudja vetni a CRM-mel." },
  "suppressions:read": { label: "Tiltólista olvasása", hint: "Az app lekérheti, kit nem szabad megkeresni, ezért nem ír senkinek, aki leiratkozott." },
  "activities:write": { label: "Tevékenységek írása", hint: "Az app e-mailt, választ vagy jegyzetet rögzíthet egy személyhez, cégekhez vagy leadhez, viszont meglévőt nem módosíthat." },
  "stage-proposals": { label: "Szakaszjavaslatok", hint: "Az app javasolhatja, hogy egy deal másik szakaszba kerüljön, a döntés pedig a CRM felhasználóié marad." },
};

/** One click ticks what the Corvid connector needs: companies, do-not-contact, leads with external id, activities, stage proposals. */
export const CORVID_PRESET: readonly AppKeyScope[] = ["companies:read", "suppressions:read", "leads:write", "activities:write", "stage-proposals"];

/** Display order in the form. */
export const SCOPE_ORDER = Object.keys(SCOPE_INFO) as AppKeyScope[];
