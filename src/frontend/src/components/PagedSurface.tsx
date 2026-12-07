import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { bi } from "../preferences";

/** Turn overflow into discrete pages. Keep forms mounted so drafts survive navigation. */
export function PagedSurface({ children }: { children: ReactNode }) {
  const frame = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [stops, setStops] = useState([0]);
  const [page, setPage] = useState(0);
  const current = Math.min(page, stops.length - 1);

  useLayoutEffect(() => {
    const box = frame.current!;
    const body = content.current!;
    function measure() {
      const height = box.clientHeight;
      if (!height) return;
      const end = Math.max(0, body.offsetHeight - height);
      const next = [0];
      if (end > 2) {
        const top = body.getBoundingClientRect().top;
        const edges = Array.from(body.querySelectorAll("tr, h2, fieldset, section, label, article"))
          .filter(el => el.getClientRects().length)
          .filter(el => el.closest(".paged-content") === body)
          .map(el => Math.floor(el.getBoundingClientRect().top - top)).sort((a, b) => a - b);
        let start = 0;
        while (start < end) {
          const limit = start + height;
          const aligned = edges.filter(y => y > limit - 64 && y < limit - 4).at(-1);
          start = Math.min(end, Math.max(start + 1, aligned ?? limit - Math.min(24, height / 4)));
          next.push(start);
        }
      }
      setStops(old => old.length === next.length && old.every((n, i) => n === next[i]) ? old : next);
      setPage(old => Math.min(old, next.length - 1));
    }
    const observer = new ResizeObserver(measure);
    observer.observe(body);
    observer.observe(box);
    measure();
    return () => observer.disconnect();
  }, []);

  function reveal(target: EventTarget | null) {
    if (!(target instanceof HTMLElement) || target.closest(".paged-content") !== content.current) return;
    const bounds = frame.current!.getBoundingClientRect();
    const rect = target.getBoundingClientRect();
    if (rect.top >= bounds.top && rect.bottom <= bounds.bottom) return;
    const y = rect.top - content.current!.getBoundingClientRect().top;
    let targetPage = 0;
    for (let i = 1; i < stops.length && stops[i] <= y + 1; i++) targetPage = i;
    setPage(targetPage);
  }

  return <div className="paged-surface">
    <div className="paged-frame" ref={frame} onFocusCapture={e => reveal(e.target)} onInvalidCapture={e => reveal(e.target)}>
      <div ref={content} className="paged-content" style={{ top: -stops[current] }}>{children}</div>
    </div>
    {stops.length > 1 && <nav className="screen-controls" aria-label={bi("Screen pages", "صفحات الشاشة")}>
      <button type="button" disabled={current === 0} onClick={() => setPage(current - 1)}>{bi("Previous page", "الصفحة السابقة")}</button>
      <span aria-live="polite">{current + 1} / {stops.length}</span>
      <button type="button" disabled={current === stops.length - 1} onClick={() => setPage(current + 1)}>{bi("Next page", "الصفحة التالية")}</button>
    </nav>}
  </div>;
}
