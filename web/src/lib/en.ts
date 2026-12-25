// Display only. Some texts the system itself wrote are stored in Hungarian (stage names, next steps, task titles) and stay
// that way in the database; the interface is English. Unknown text is somebody's own words and comes back unchanged.
const WORDS: Record<string, string> = {
  // stages (seeded lead_statuses labels; a tenant's own name is not in here, so it shows as typed)
  "Új": "New", "Hívás alatt": "Calling", "Egyeztetés foglalva": "Meeting booked", "Minősítve": "Qualified", "Ajánlat kiküldve": "Offer sent",
  "Demó foglalva": "Demo booked", "Demó kész": "Demo done", "Megrendelve": "Ordered", "Megnyert": "Won", "Visszahívás": "Call back", "Elveszett": "Lost",
  // next steps
  "Első hívás": "First call", "Első hívás (SLA)": "First call (SLA)", "Második hívás": "Second call", "Újrahívás": "Call again", "Egyeztetés": "Meeting",
  "Feltáró hívás": "Discovery call", "Ajánlat készítés": "Prepare the offer", "Ajánlat utánkövetés": "Follow up the offer", "Demó előkészítés": "Prepare the demo",
  "Demó utáni hívás": "Call after the demo", "Szerződés egyeztetés": "Agree the contract", "Időpont egyeztetés": "Agree a time", "Ütemezett hívás": "Scheduled call",
  "Fizetés": "Payment", "Fizetés ellenőrzése": "Check the payment", "Számla kiállítása": "Issue the invoice",
  "Számla kiállítása a teljesítésigazolás alapján": "Issue the invoice from the sign-off sheet",
  "Ajánlat vagy bemutató egyeztetése": "Agree an offer or a demo", "Automatikus lépés: ellenőrizd": "Automatic step: check it",
};

const PATTERNS: [RegExp, (m: RegExpMatchArray) => string][] = [
  [/^(\d+)\. hívás, más napszakban$/, (m) => `Call ${m[1]}, another time of day`],
  [/^(\d+)\. hívás$/, (m) => `Call ${m[1]}`],
  [/^Ajánlat utánkövetés \((\d+)\. nap\)$/, (m) => `Follow up the offer (day ${m[1]})`],
];

export function en(text: string): string;
export function en(text: string | null | undefined): string | null;
export function en(text: string | null | undefined): string | null {
  if (text == null) return null;
  const known = WORDS[text.trim()];
  if (known) return known;
  for (const [re, say] of PATTERNS) { const m = text.trim().match(re); if (m) return say(m); }
  return text;
}
