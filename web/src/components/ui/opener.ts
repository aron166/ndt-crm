/** The button that opens the menu, popover or drawer an element is in. */
function holderOf(el: Element): HTMLElement | null {
  const box = el.closest('[role="menu"], [popover], dialog');
  if (!box) return null;
  const by = box.id ? document.querySelector<HTMLElement>(`[popovertarget="${CSS.escape(box.id)}"], [aria-controls="${CSS.escape(box.id)}"]`) : null;
  return by ?? document.getElementById(box.getAttribute("aria-labelledby") ?? "");
}

/**
 * Where the focus goes when a window closes: the button that opened it, or, when that one stood in a menu that is gone by then,
 * the button of that menu, and so on outwards. Read when the window opens; the first one still in sight at the end is right.
 */
export function openersNow(): HTMLElement[] {
  const chain: HTMLElement[] = [];
  let el = document.activeElement as HTMLElement | null;
  while (el && el !== document.body && !chain.includes(el)) { chain.push(el); el = holderOf(el); }
  return chain;
}

export const inSight = (el: HTMLElement) => el.isConnected && (el.checkVisibility?.() ?? true);
