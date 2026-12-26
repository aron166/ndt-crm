import f from "@/components/frame/form.module.css";

export type SaidMessage = { ok: boolean; text: string } | null;

/** What the server answered to the last press. */
export function Said({ msg }: { msg: SaidMessage }) {
  return msg && <p className={msg.ok ? f.ok : f.error} role="status">{msg.text}</p>;
}
