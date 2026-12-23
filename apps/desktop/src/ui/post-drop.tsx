import { useEffect, useRef, useState } from "react";
import type { LocalDate } from "../core/time.ts";
import { text } from "./text.ts";

// Files dragged over the page: the day under the pointer on the Calendar, else null.
export type FileDrag = { readonly day: LocalDate | null };

// Takes files dropped anywhere on a brand's page. Its listeners sit on `document`, before the window's own that refuse
// every drop nothing took (`main.tsx`).
export function useFileDrop(on: boolean, today: LocalDate, drop: (files: readonly File[], day: LocalDate | null) => void): FileDrag | null {
  const [over, setOver] = useState<FileDrag | null>(null);
  const latest = useRef({ today, drop });
  useEffect(() => {
    latest.current = { today, drop };
  });
  useEffect(() => {
    if (!on) return;
    const takes = (e: DragEvent) => !e.defaultPrevented && e.dataTransfer?.types.includes("Files") === true && document.querySelector("dialog[open]") === null;
    const dayAt = (e: DragEvent): LocalDate | null => {
      const day = e.target instanceof Element ? (e.target.closest<HTMLElement>(".calendar-column")?.dataset.moveDay as LocalDate | undefined) : undefined;
      return day !== undefined && day >= latest.current.today ? day : null;
    };
    const onOver = (e: DragEvent) => {
      if (!takes(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
      const day = dayAt(e);
      setOver((o) => (o && o.day === day ? o : { day }));
    };
    const onLeave = (e: DragEvent) => {
      if (e.relatedTarget === null) setOver(null);
    };
    const onDrop = (e: DragEvent) => {
      setOver(null);
      if (!takes(e)) return;
      e.preventDefault();
      latest.current.drop([...(e.dataTransfer?.files ?? [])], dayAt(e));
    };
    document.addEventListener("dragover", onOver);
    document.addEventListener("dragleave", onLeave);
    document.addEventListener("drop", onDrop);
    return () => {
      document.removeEventListener("dragover", onOver);
      document.removeEventListener("dragleave", onLeave);
      document.removeEventListener("drop", onDrop);
      setOver(null);
    };
  }, [on]);
  return over;
}

export function DropNote({ over, open }: { over: FileDrag | null; open: boolean }) {
  if (!over) return null;
  return (
    <div className="tip post-drop-note" role="status">
      {open ? text.post.dropHere : over.day ? text.post.dropDay(over.day) : text.post.dropNew}
    </div>
  );
}
