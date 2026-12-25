/**
 * The PDF library writes the same document differently each time: it draws the six letters before an embedded font's name at
 * random ("ABCDEF+Roboto"), and it writes the objects in the order their compression happens to finish. This puts the objects in
 * the order of their numbers, names the font subsets AAAAAA, AAAAAB, and writes the object table again. The document itself is
 * untouched. A file that is not built as expected comes back as it was.
 */
export function stablePdf(pdf: Buffer): Buffer {
  const text = pdf.toString("latin1"); // one character is one byte
  const start = Number(/startxref\s+(\d+)\s+%%EOF\s*$/.exec(text)?.[1] ?? NaN);
  const table = /^xref\n0 (\d+)\n((?:\d{10} \d{5} [fn] ?\r?\n)+)(trailer[\s\S]*?)startxref/.exec(Number.isNaN(start) ? "" : text.slice(start));
  if (!table) return pdf;
  const at = table[2].trimEnd().split("\n").slice(1).map((row) => (/ n/.test(row) ? Number(row.slice(0, 10)) : NaN));
  if (at.length !== Number(table[1]) - 1 || at.some((o, i) => Number.isNaN(o) || !text.startsWith(`${i + 1} 0 obj`, o))) return pdf;

  const written = [...at].sort((a, b) => a - b);
  const endOf = new Map(written.map((o, i) => [o, written[i + 1] ?? start]));
  const tags = new Map<string, string>();
  let out = text.slice(0, written[0]);
  const rows = ["0000000000 65535 f "];
  for (const o of at) {
    rows.push(`${String(out.length).padStart(10, "0")} 00000 n `);
    out += text.slice(o, endOf.get(o)).replace(/(\/(?:FontName|BaseFont) \/)([A-Z]{6})(?=\+)/g, (_, key: string, tag: string) => {
      if (!tags.has(tag)) tags.set(tag, `AAAAA${String.fromCharCode(65 + tags.size)}`);
      return key + tags.get(tag);
    });
  }
  return Buffer.from(`${out}xref\n0 ${rows.length}\n${rows.join("\n")}\n${table[3]}startxref\n${out.length}\n%%EOF\n`, "latin1");
}
