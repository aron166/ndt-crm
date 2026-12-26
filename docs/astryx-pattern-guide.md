# How a screen is built

One frame, one set of parts, one token file. Reference screens: `/leads` (list), `/leads/[id]` (record).

## The look
Light and quiet in our own colours. The menu on the left, the title with its lists as plain words on the sky, one white
sheet to the bottom of the window. Where a screen has a real first answer, a dark band across the top of the sheet says it.
Under it hairlines and columns, never cards in cards. Tables use the width: one line per row, customer first. Status is a word
plus colour, never colour alone. Rust means late and nothing else. The stage line is ours: the colours of the stages are
for lines and dots only.

## The shape of a page
```tsx
export const metadata = { title: "Companies" }; // a record: generateMetadata with the customer's name; the root adds ": Helm CRM"

<>
  <PageHeader at="/companies" facts="19 companies" main={<CreateCompanyButton />} />
  <Sheet>
    <Band>...</Band>          {/* only with a real answer */}
    <FilterRow ... />
    <Table ... />
  </Sheet>
</>
```
A record: `<PageHeader at="/companies" record={c.name} />`, then `<Band>` and `<Columns side={...}>` with `<Section>`s.
`loading.tsx` shows the same frame: `ListSkeleton`, `RecordSkeleton` or `FormSkeleton`, with the real main button in `main` and
the height of the band in `band`, so nothing jumps.

## The parts
- `components/frame`: `PageHeader`, `Sheet`, `Band` + `BandPart` + `Sum`, `FilterRow` + `SearchField` + `Pick` + `Switch` +
  `Views`, `Table`, `Pager`, `Columns` + `Section` + `Facts` + `Fact`, `DotDays`, the skeletons. Each file says what its props do.
- `components/ui`: `Dialog`, `Button`, `Input`, `Textarea`, `Select`, `DropdownMenu`, `FormField`, `FormError`.
- `components/layout/nav-items.ts`: the rooms of the menu and the lists in the header.
- Classes for plain elements: `btn` (`primary`, `ghost`, `sm`, `icon`), `btn-text`, `input-ds`, `sr-only`.

## Rules
1. `PageHeader` holds the one `h1` and the one main button of the page, always in the same place. No "Back" row: the first part
   of the breadcrumb is the way back.
2. Views and filters live in the address. Use `FilterRow` and links, not state.
3. Lists are a `Table`. A row opens by a click anywhere on it. The one action of the row is in sight; edit and delete show on hover,
   on keyboard focus and on touch.
4. A number beside a list counts exactly what that list shows. What is late is counted in `lib/late.ts` for the menu; change it
   together with the list.
5. Two heights: 36 (header, band, forms) and 32 (filter row, inside a line), 44 on touch. Radii 10, 8, 12 for a menu, 16 for the sheet and a dialog.
6. App CSS reads only `--ui-*` tokens (`web/src/styles/tokens.css`). A CSS module beside the component holds what the parts lack.
7. Body 14.5 px, nothing readable under 13.5, inputs 16 on touch.
8. Glass only on a bar something scrolls under. A dialog, a menu and a list are solid.
9. Every dialog is `components/ui/dialog` (or a native `<dialog>` with `use-modal`): it holds the focus and gives it back to the button that opened it.
   Cancel first, the action last. A field may take the focus with `autoFocus`.
10. No page scrolls sideways, at any width. Long names wrap in a band and end in an ellipsis, with `title`, in a row.

## Words
English on screen, short, verbs first. Stored customer text stays as it is and goes through `en()` where it has an English form.
No emojis, no em dashes, no taglines, no sentences that explain the screen.

## Checks
`npm test`, `node scripts/check-design.mjs`, `node scripts/check-style.mjs`, and a look at 1440, 1100 and 375 in both themes.
