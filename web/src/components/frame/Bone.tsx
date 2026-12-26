import s from "./bone.module.css";

/** A quiet bar where text will be. */
export const Bone = ({ w, h = 12 }: { w: number | string; h?: number }) => <span className={s.bone} style={{ width: w, height: h }} aria-hidden />;
