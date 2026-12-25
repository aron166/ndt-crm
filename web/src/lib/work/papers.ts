/**
 * A signed paper as a photo or a PDF on the job. The file lies in the private bucket under the job of its business; the history
 * row `paper` holds the path, so a paper has a date and a name beside it and is never silently replaced.
 */
export const PAPER_EVENT = "paper";
/** The private bucket of lib/content/storage.ts; that file is for the server only, the browser needs the name to send to. */
export const PAPER_BUCKET = "content-assets";
export const PAPER_MAX_BYTES = 20 * 1024 * 1024;
export const PAPER_MIME = ["application/pdf", "image/jpeg", "image/png", "image/webp"];
export const PAPER_WRONG = "Choose a photo (JPG, PNG) or a PDF of at most 20 MB";

export const isPaper = (mimeType: string, size: number) => PAPER_MIME.includes(mimeType) && size > 0 && size <= PAPER_MAX_BYTES;

export const paperPrefix = (tenantId: number, workId: number) => `t${tenantId}/works/${workId}/`;
/** Where it goes. Two dots in a row are a way up in a path, so a name never has them. */
export const paperPath = (tenantId: number, workId: number, id: string, name: string) => `${paperPrefix(tenantId, workId)}${id}-${name.replace(/\.{2,}/g, ".")}`;
/** One file straight under the job: no other folder, no way up. */
export const isPaperOf = (path: string, tenantId: number, workId: number) =>
  path.startsWith(paperPrefix(tenantId, workId)) && /^[A-Za-z0-9._-]+$/.test(path.slice(paperPrefix(tenantId, workId).length)) && !path.includes("..");
/** The name it was sent with, without the id in front. */
export const paperName = (path: string) => (path.split("/").at(-1) ?? "").replace(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}-/, "") || "Paper";
