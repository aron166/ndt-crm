import type { Job, Kind } from "./kinds";
import type { OfferType } from "./lifecycle";

// What to say on THIS call: picked from where the sale stands, how the lead came in and what they want.
// PURE. Every sentence is PROPOSAL copy until Áron and Péter approve it. Sources: workspace docs/birdsview
// CALL-SCRIPT-PAST-CUSTOMERS-2026-12-22.md and growth docs/campaign-v1/call-brief-peter.md (claims checked there against the
// product sheet). No price, no guarantee, no depth figure and no date is promised: Péter has not confirmed them.
// ponytail: one guide, for the BetonRadar business, in code. It moves to tenants.settings with the per-business settings (step 4).

/** `slug`: the answer is saved on the lead, so it is asked once and counted later. Without one it is only said. */
export interface GuideQuestion { say: string; slug?: string; options?: string[]; type?: "text" | "postcode" | "number" }
export interface Objection { they: string; say: string }
export interface CallGuide { goal: string; open: string[]; ask: GuideQuestion[]; objections: Objection[]; close: string[] }

export interface GuideFacts {
  kind: Kind;
  /** After their yes: how far the job is. */
  job?: Job | null;
  offerType: OfferType;
  /** The name of the door (sourceLabel). */
  source: string;
  caller: string | null;
  /** Somebody was reached on an earlier call. */
  spoke: boolean;
  /** "AJ-1, nettó 480 000 Ft" */
  offer: string | null;
}

const WHY: Record<string, string> = {
"Website": "A honlapunkon hagyta meg az elérhetőségét, ezért hívom.",
"Advert": "A hirdetésünkre jelentkezett, ezért hívom.",
"Email campaign": "Válaszolt a levelünkre, ezért hívom.",
  "Corvid": "Válaszolt a levelünkre, ezért hívom.",
"Referral": "Önt ajánlották nekünk, ezért hívom.",
};

const SCAN: GuideQuestion[] = [
  { slug: "goal", say: "Mit szeretne megtudni a szerkezetről?", options: ["mi van benne fúrás előtt", "az állapotát", "magát a technológiát értékelem"] },
  { slug: "concrete", say: "Milyen szerkezetről van szó?", options: ["fal", "födém / aljzat", "híd / műtárgy", "más / nem beton"] },
  { slug: "size", say: "Nagyjából mekkora felület, vagy hány pont?", type: "text" },
  { slug: "postcode", say: "Hol van a helyszín? Az irányítószám is elég.", type: "postcode" },
  { slug: "timing", say: "Mikor kezdik a munkát?", options: ["ezen a héten", "ebben a hónapban", "nincs még dátum"] },
];
const MACHINE: GuideQuestion[] = [
  { slug: "pain_story", say: "Mikor fordult elő legutóbb, hogy nem tudták, mi van a betonban? Mi lett belőle?", type: "text" },
  { slug: "situations_per_year", say: "Évente hányszor fordul elő ilyen?", type: "number" },
  { slug: "operator_role", say: "Ki mérne Önöknél a géppel?", type: "text" },
  { slug: "capex_signer", say: "Ki dönt egy ilyen eszközről?", type: "text" },
  { slug: "funding_route", say: "Ha megéri, miből vennék meg?", options: ["idei keret", "hitel", "bérlet", "mérési díjak beszámítása"] },
];
const RENTAL: GuideQuestion[] = [
  { slug: "goal", say: "Milyen munkához kellene a gép?", type: "text" },
  { slug: "timing", say: "Mikortól kellene?", options: ["ezen a héten", "ebben a hónapban", "nincs még dátum"] },
  { say: "Hány napra lenne szükségük rá?" },
  { slug: "operator_role", say: "Ki kezelné a gépet? Dolgozott már ilyennel?", type: "text" },
];

const PRICE: Objection = { they: "Mennyibe kerül?", say: "A felülettől és a helyszíntől függ. Pár kérdés után írásban küldök pontos ajánlatot." };
const LATER: Objection = { they: "Most nem aktuális.", say: "Értem. Mikor hívhatom újra, hogy jókor keressem?" };
const STOP: Objection = { they: "Ne keressenek többet.", say: "Természetesen, nem keressük többet." };
const FIRST: Objection[] = [
  PRICE,
  { they: "Megvannak a tervek.", say: "Nagyon jó, akkor összevetjük velük. A terv és a megépült szerkezet között gyakran van eltérés, és az sokszor csak a vágásnál derül ki." },
  { they: "Próbafúrást szoktunk.", say: "A próbafúrás egy pontot mutat meg. A mérés a teljes felületet, roncsolás nélkül, és elég hozzá a szerkezet egyik oldala." },
  { they: "Mennyire pontos?", say: "A betonvas helyét és a betontakarást milliméteres pontossággal mérjük. Az átmérő becsült érték." },
  { they: "Le kell állni miatta?", say: "Nem. Nincs sugárzás és nincs bontás, használatban lévő épületben is dolgozunk. Csak a felülethez kell hozzáférnünk." },
  { they: "Kábelt is talál?", say: "Kábelkeresést nem vállalunk, erre a rendszer nem alkalmas." },
  LATER, STOP,
];

export function callGuide(f: GuideFacts): CallGuide {
  const hello = `Jó napot kívánok, ${f.caller ?? "[a neved]"} vagyok a BetonRadartól.`;
  const machine = f.offerType !== "service";
  switch (f.kind === "accepted" ? f.job ?? "ordered" : f.kind) {
    case "offer":
      return {
        goal: "Döntés, vagy dátum a döntésre",
        open: [hello, `Az ajánlatunk miatt hívom${f.offer ? ` (${f.offer})` : ""}. Át tudta már nézni?`],
        ask: [{ say: "Van benne olyan pont, amely nem egyértelmű?" }, { say: "Ki dönt még erről Önöknél?" }, { say: machine ? "Mikorra kellene a gép?" : "Mikorra kellene az eredmény?" }],
        objections: [
          { they: "Drága.", say: "Mihez képest? Ha megmondja, mire van feltétlenül szüksége, megnézem, lehet-e kisebb felülettel számolni." },
          { they: "Még gondolkodunk.", say: "Rendben. Mi hiányzik még a döntéshez? Mikor hívhatom újra?" },
          { they: "Mást választottunk.", say: "Köszönöm, hogy szólt. Megkérdezhetem, mi döntött?" },
          STOP,
        ],
        close: ["Ha így megfelel, egyeztessünk időpontot is.", "Akkor [nap]-ra beírom, és addig nem zavarom."],
      };
    case "ordered":
      return {
        goal: machine ? "Biztos átadási időpont" : "Biztos időpont és bejutás",
        open: [hello, "A megrendelés részleteit egyeztetném. Alkalmas most két perc?"],
        ask: machine
          ? [{ say: "Hova vigyük a gépet, és ki veszi át?" }, { say: "Melyik nap lenne jó?" }]
          : [{ say: "Mi a helyszín pontos címe?" }, { say: "Kit keressek a helyszínen, és mi a telefonszáma?" }, { say: "Hozzá lehet férni a teljes felülethez?" }, { say: "Melyik nap lenne jó?" }],
        objections: [{ they: "Csúszik a munka.", say: "Semmi gond. Mikorra várható? Áttesszük az időpontot." }],
        close: ["Köszönöm, akkor [nap, óra]. Írásban is megerősítem."],
      };
    case "done":
    case "paid":
      return {
        goal: "Elégedett ügyfél, következő munka",
        open: [hello, machine ? "Azt szeretném megkérdezni, hogy vált be a gép." : "Azt szeretném megkérdezni, mindent megkapott-e, amire szüksége volt."],
        ask: [{ say: "Volt valami, amit másképp kellett volna csinálnunk?" }, { say: "Lesz a következő hónapokban hasonló munkájuk?" }, { say: "Kinek lenne még hasznos egy ilyen mérés az ismeretségi körében?" }],
        objections: [{ they: "A számla nem jött meg.", say: "Utánanézek, és még egyszer elküldöm. Melyik e-mail-címre kéri?" }],
        close: ["Köszönöm, hogy velünk dolgozott. Ha jön új munka, elég egy fotót küldenie."],
      };
    default:
      return {
        goal: machine ? "Kiderül, megéri-e nekik a gép" : "Elég adat egy írásos ajánlathoz",
        open: [
          hello,
          f.spoke ? "Korábban már beszéltünk, onnan folytatnám." : WHY[f.source] ?? "A megkeresése miatt hívom.",
          "Alkalmas most két perc?",
        ],
        ask: f.offerType === "purchase" ? MACHINE : f.offerType === "rental" ? RENTAL : SCAN,
        objections: machine ? [PRICE, LATER, STOP] : FIRST,
        close: ["Köszönöm, ebből már látom a feladatot. Írásban küldök ajánlatot. Melyik e-mail-címre kéri?", ...(machine ? [] : ["Ha van kéznél fotó vagy tervrészlet, küldje el, az sokat segít."])],
      };
  }
}
