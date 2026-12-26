import { useEffect, useRef, type CSSProperties } from "react";

// A drawn page at the size it is shown, so that small letters stay clear.
export function PagePicture({ page, className, label, style }: { page: HTMLCanvasElement | null; className: string; label?: string; style?: CSSProperties }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !page) return;
    const show = () => {
      const width = Math.round(el.clientWidth * devicePixelRatio);
      if (width === 0) return;
      el.width = width;
      el.height = Math.round((width * page.height) / page.width);
      const ctx = el.getContext("2d")!;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(page, 0, 0, el.width, el.height);
    };
    show();
    const sized = new ResizeObserver(show);
    sized.observe(el);
    return () => sized.disconnect();
  }, [page]);
  return <canvas ref={ref} className={className} style={style} {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })} />;
}
