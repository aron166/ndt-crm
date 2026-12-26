// Which part of a typed name is the family name. No DB import. Writing a stored name: familyFirst and fullName in lib/utils.

// Common given names in Hungary and a few foreign ones, without accents. With no known word the given name counts as first.
const GIVEN = new Set(`
abel adam adel adelheid adorjan adrian adrienn agnes agota akos aladar alajos albert alex alexa alexander alexandra alfred aliz almos amalia ambrus
anasztazia andor andras andrea andrej angela angelika aniko anita anna annamaria antal antonia arnold aron arpad arthur artur attila auguszta aurel aurelia
balazs balint barbara barna barnabas bela beata beatrix bence benedek beni benjamin bernadett bernat berta bertalan bettina betti bianka blanka boglarka borbala boglar botond brigitta bruno
cecilia cintia csaba csanad csenge csilla csongor dalma damjan daniel daniella david debora denes detti dezso diana dominik donat dora dorina dorka dorottya
ede edina edit edith eduard elek elemer eleonora elena eliza elizabet ella elod elvira emese emil emilia emma emoke endre eniko erik erika erno ernest ervin erzsebet eszter etelka eva evelin
fanni fanny ferenc fernando flora florian frida frigyes fruzsina fulop gabor gabriel gabriella gaspar gedeon gellert gergely gergo geza gitta gizella greta gusztav gyongyi gyorgy gyorgyi gyozo gyula
hajna hajnalka hanna hedvig helena helga henrietta henrik herman hilda huba hugo hunor ibolya ida ignac ildiko ilka ilona imola imre ingrid iren irina irma istvan ivan ivett iza izabella izidor
jakab janka janos jazmin jeno jolan jonas jozsef jozsefa judit julia julianna juliska juliusz justin kalman kamilla karola karolina karoly kata katalin katinka kati kevin kinga kitti klara klaudia klementina kolos konrad kornel kornelia kriszta krisztian krisztina kristof
lajos lara laszlo laura lehel lenard lenke levente lea leila lidia lili lilla liliana lilien linda livia lorant lorinc lola luca lucia lujza lukacs
magda magdolna malvin manuela marcell margit margareta maria mariann marianna marietta marina mario mark marta martin martina marton mate matild matyas melania melinda menyhert mercedesz mihaly miklos milan milos mira miriam mirtill monika mor
nandor nandi natalia nelli nikolett nikoletta nimrod noel noemi nora norbert norman odon oliver olivia olga orsolya oszkar otto ottilia
pal panna patricia patrik paula paulina peter petra philip piroska polla rafael ramona rajmund rebeka regina rege reka renata renato rene richard rita robert roland roman rozalia roza rozsa rudolf
sandor sara sarolta sebestyen simon stefan stefania szabina szabolcs szandra szebasztian szidonia szilard szilvia szilveszter szonja szofia sztella
tamas tamara tas teodora terezia terez tibor tiborc tihamer timea timoteus timur titusz tivadar tunde ubul valentin valeria vanda vanessza vazul veronika vencel vera viktor viktoria vilma vilmos vince viola virag viran virginia vivien
anett armin henriett lorand zeteny zsuzsanna
john james michael thomas william george paul mary sarah susan christian stefano giovanni marco hans klaus jan
xenia zalan zita zoe zoltan zorka zsanett zselyke zsofia zsolt zsombor zsuzsa zsuzsanna zsuzsi zsigmond
`.trim().split(/\s+/));

// Given names that are common family names as well: "Anna Simon" is Simon's Anna, not Anna's Simon.
const ALSO_FAMILY = new Set(`
abel adam adorjan agoston albert ambrus andor andras antal aron balazs balint barna barnabas bela benedek beni bence bernat boldizsar botond daniel david demeter denes domonkos elek emil endre erdos fabian ferenc fulop
gabor gaspar gellert gergely gergo geza gyorgy gyula henrik illes imre istvan ivan jakab janos jeno jonas jozsef kalman karoly kelemen kornel kristof lajos laszlo lazar lorinc lukacs marton martin mate matyas mihaly miklos mor
orban oszkar pal paul peter philip roman rozsa sandor sebestyen simon tamas thomas tibor tivadar george james vince vida viola virag viktor zsigmond
`.trim().split(/\s+/));

const TITLE = /^(dr|prof|ifj|id|özv|ing)\.?$/i;
const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
/** "Márton", "Anna-Mária", and a married name like "Jánosné". */
const isGiven = (word: string) => fold(word).split("-").every((w) => GIVEN.has(w) || (w.endsWith("ne") && GIVEN.has(w.slice(0, -2))));

/**
 * A name typed in one field. People here write the family name first ("Szabó Márton"), others last ("Márton Szabó"),
 * so the given name is recognised. When both words could be either ("László Péter"), the family name stands first.
 */
export function splitPersonName(typed: string | null | undefined): { firstName: string; lastName: string } | null {
  const words = (typed ?? "").trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return null;
  const titles = words.filter((w) => TITLE.test(w));
  const name = words.filter((w) => !TITLE.test(w));
  if (name.length < 2) return { firstName: words.join(" "), lastName: "-" };
  const cut = (at: number, familyIsFirst: boolean) => {
    const [a, b] = [name.slice(0, at), name.slice(at)];
    const [family, given] = familyIsFirst ? [a, b] : [b, a];
    return { firstName: given.join(" "), lastName: [...titles, ...family].join(" ") };
  };

  const first = name.findIndex(isGiven);
  if (first > 0) return cut(first, true);
  if (first < 0) return cut(1, false);
  const other = name.findIndex((w) => !isGiven(w));
  if (other > 0) return cut(other, false);
  // Every word is a given name.
  const last = name.length - 1;
  return ALSO_FAMILY.has(fold(name[last])) && !ALSO_FAMILY.has(fold(name[0])) ? cut(last, false) : cut(1, true);
}
