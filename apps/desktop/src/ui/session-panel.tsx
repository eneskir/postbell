import { useEffect, useRef } from "react";
import type { SessionView } from "../core/session.ts";
import { isStale, type Share } from "../core/shares.ts";
import { Button } from "./components.tsx";
import { text } from "./text.ts";

// The next post comes up under the pointer, so a double click must not mark that one too.
const SETTLE_MS = 500;

export function SessionBar({ share, waiting, schedule, later }: { share: Share; waiting: number; schedule: () => void; later: () => void }) {
  const shown = useRef(0);
  useEffect(() => {
    shown.current = performance.now();
  }, [share.id]);
  const settled = (act: () => void) => () => {
    if (performance.now() - shown.current >= SETTLE_MS) act();
  };
  return (
    <div className="session-bar">
      <p className="session-when" role="status">
        {text.session.when(share.plannedAt)}
      </p>
      <div className="share-actions">
        <Button variant="primary" onClick={settled(schedule)}>
          {isStale(share) ? text.share.changedThere : text.share.scheduledIt}
        </Button>
        {waiting > 1 && (
          <Button variant="tertiary" onClick={settled(later)}>
            {text.session.later}
          </Button>
        )}
      </div>
    </div>
  );
}

export function SessionEnd({ view, exit }: { view: SessionView; exit: () => void }) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus(), []);
  return (
    <>
      <div className="share-head">
        <h2 className="panel-heading" ref={title} tabIndex={-1}>
          {text.session.endTitle}
        </h2>
        <p className="share-hint share-hint-muted">{text.session.endBody(view.done)}</p>
      </div>
      {view.left.length > 0 && (
        <section className="share-step">
          <h3 className="share-step-title">{text.session.left}</h3>
          <ul className="share-minis">
            {view.left.map((s) => (
              <li key={s.id} className="share-mini">
                <span className="share-mini-name">{text.contents.shareLine(s)}</span>
                <span className="session-left-when">{text.session.shortWhen(s.plannedAt)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <Button variant="primary" onClick={exit}>
        {text.session.exit}
      </Button>
    </>
  );
}
