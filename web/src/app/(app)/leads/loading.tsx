import s from "./table/loading.module.css";

/** The shape of the page while it loads: the panel, the tools, the sheets. */
export default function Loading() {
  return (
    <div className="mount" data-canvas role="status" aria-label="Loading the leads">
      <div className={s.overview}><div /><div /></div>
      <div className={s.tools} />
      {Array.from({ length: 7 }, (_, i) => <div key={i} className={s.row}><i style={{ width: `${24 - (i % 3) * 5}%` }} /><i style={{ width: "10%" }} /><i style={{ width: "16%" }} /></div>)}
    </div>
  );
}
