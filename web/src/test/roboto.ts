import { readFileSync } from "node:fs";
import path from "node:path";

const seen = new Map<string, Promise<Uint8Array>>();

/**
 * The font files the offer PDF loads, for a test that must not depend on the network: the CDN's own file when it can be
 * reached, else the same Roboto release and subset from npm (woff instead of ttf).
 */
export function robotoFile(url: string, realFetch: typeof fetch): Promise<Uint8Array> {
  let file = seen.get(url);
  if (!file) {
    file = realFetch(url, { signal: AbortSignal.timeout(4000) }).then(async (r) => {
      if (!r.ok) throw new Error(String(r.status));
      return new Uint8Array(await r.arrayBuffer());
    }).catch(() => {
      const name = /(latin-ext-\d+-normal)\.ttf$/.exec(url)?.[1];
      return new Uint8Array(readFileSync(path.join(process.cwd(), `node_modules/@fontsource/roboto/files/roboto-${name}.woff`)));
    });
    seen.set(url, file);
  }
  return file;
}
