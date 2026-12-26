import { Section } from "@/components/frame/Section";
import type { TechnologyWordCount } from "@/lib/leads/technology-words";
import { formatDate } from "@/lib/utils";
import m from "./setup.module.css";

/** What customers call the technology, counted from the logged calls. */
export function TechnologyWords({ words }: { words: TechnologyWordCount[] }) {
  return (
    <Section title="Customers' words for the technology" count={words.length || undefined}>
      {words.length === 0 ? <p className={m.hint}>None yet. They come from the call log.</p> : (
        <table className={m.numbers}>
          <thead><tr><th scope="col">Word</th><th scope="col">Times</th><th scope="col">Last used</th></tr></thead>
          <tbody>{words.map((w) => <tr key={w.word}><th scope="row">{w.word}</th><td>{w.count}</td><td>{formatDate(w.lastUsedAt)}</td></tr>)}</tbody>
        </table>
      )}
    </Section>
  );
}
