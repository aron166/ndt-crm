import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Table, type Col } from "./Table";

interface Row { id: number; name: string; owner: string }
const rows: Row[] = [{ id: 1, name: "Minta Kft.", owner: "Anna" }, { id: 2, name: "Teszt Kft.", owner: "Anna" }];
const cols: Col<Row>[] = [
  { key: "owner", label: "Owner", width: 80, drop: 3, cell: (r) => r.owner, sort: { href: "?sort=owner", dir: "desc" } },
  { key: "call", label: "Call", width: 50, bare: true, phone: "act", cell: () => <button>Call</button> },
];
const base = { label: "Clients", nameLabel: "Client", cols, rowKey: (r: Row) => r.id, name: (r: Row) => r.name };

describe("Table", () => {
  it("a row is one link, and its button is not inside it", () => {
    const out = renderToStaticMarkup(<Table {...base} rows={rows} href={(r) => `/companies/${r.id}`} />);
    const links = [...out.matchAll(/<a[^>]*href="\/companies\/\d"[^>]*>(.*?)<\/a>/g)].map((m) => m[1]);
    expect(links).toEqual(["Minta Kft.", "Teszt Kft."]);
  });

  it("says which way it is sorted and names a column of buttons", () => {
    const out = renderToStaticMarkup(<Table {...base} rows={rows} />);
    expect(out).toContain('aria-sort="descending"');
    expect(out).toContain('<span class="sr-only">Call</span>');
    expect(out).toContain('data-drop="3"');
  });

  it("an empty list says so instead of showing a bare head", () => {
    const out = renderToStaticMarkup(<Table {...base} rows={[]} empty="No client yet." />);
    expect(out).toContain("No client yet.");
    expect(out).not.toContain("<table");
  });
});
