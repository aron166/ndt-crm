import { useEffect, useLayoutEffect, useRef } from "react";
import { usePathname } from "next/navigation";

const frame = () => document.getElementById("astryx-app-shell-main");

/** The pages scroll in the frame and not in the window, so the browser and Next leave the old place there. A new page starts at
 *  its top; Back and Forward return to where the page was left. A filter or an opened row keeps the address, so it keeps the place. */
export function usePageTop() {
  const path = usePathname();
  const now = useRef(path);
  const left = useRef(new Map<string, number>());
  const back = useRef(false);
  useEffect(() => {
    const el = frame();
    const keep = () => { if (el) left.current.set(now.current, el.scrollTop); };
    const pop = () => { back.current = window.location.pathname !== now.current; }; // Back inside one page (a filter) is no page change
    el?.addEventListener("scroll", keep, { passive: true });
    window.addEventListener("popstate", pop);
    return () => { el?.removeEventListener("scroll", keep); window.removeEventListener("popstate", pop); };
  }, []);
  useLayoutEffect(() => {
    const el = frame();
    if (now.current === path) return;
    now.current = path;
    if (el && (back.current || !window.location.hash)) el.scrollTop = back.current ? left.current.get(path) ?? 0 : 0;
    back.current = false;
  }, [path]);
}
