import { useEffect, useRef } from "react";

/** A bar of words is wider than a phone: brings the open one into sight, sideways only. */
export function useOpenInSight(current: string) {
  const bar = useRef<HTMLElement>(null);
  useEffect(() => {
    const on = bar.current?.querySelector<HTMLElement>('[aria-current="page"]');
    if (bar.current && on) bar.current.scrollLeft = on.offsetLeft - (bar.current.clientWidth - on.offsetWidth) / 2;
  }, [current]);
  return bar;
}
