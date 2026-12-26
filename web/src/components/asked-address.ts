/**
 * The filters somebody asked for while the page still shows the ones before. Two quick changes would each start from the old address,
 * and the second would throw the first away: so a change goes on top of the last one asked, until that one, or another address, is here.
 */
export class AskedAddress {
  private path = "";
  private live = "";
  private asked: string | null = null;
  /** What was asked on the way to `asked`: each of them may still arrive on its own. */
  private past = new Set<string>();

  get waiting() { return this.asked !== null; }

  /** The address the page has now. */
  arrived(path: string, live: string) {
    if (path !== this.path || !this.past.has(live)) this.forget();
    this.path = path; this.live = live;
  }

  forget() { this.asked = null; this.past.clear(); }

  /** The next address: some filters changed, the rest kept. A new filter starts at the first page. */
  next(change: Record<string, string | null>): string {
    const from = this.asked ?? this.live, to = new URLSearchParams(from);
    for (const [key, value] of Object.entries(change)) { if (value) to.set(key, value); else to.delete(key); }
    to.delete("page");
    this.asked = to.toString();
    this.past.add(from).delete(this.asked);
    return this.asked;
  }
}

/**
 * Runs `off` when somebody presses a link of this page. Next then drops the change that was still on its way, and where the link leads to
 * the address already open, nothing else would say so.
 */
export function onLinkPressed(off: () => void): () => void {
  const click = (e: MouseEvent) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const link = (e.target as Element | null)?.closest?.("a[href]");
    if (link && !link.hasAttribute("download") && link.getAttribute("target") !== "_blank" && !/^(tel|mailto):/.test(link.getAttribute("href")!)) off();
  };
  document.addEventListener("click", click, true);
  return () => document.removeEventListener("click", click, true);
}
