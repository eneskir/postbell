import { useRef, useState, useSyncExternalStore, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import type { Port } from "../core/port.ts";
import { resetWidth, resize, SIDEBAR_STRIP, toggleCollapsed, yieldsToPanel } from "../core/sidebar.ts";
import { SIDEBAR_MAX, SIDEBAR_MIN, type Sidebar } from "../core/store.ts";
import { stickers } from "./assets.gen.ts";
import { DRAG, Icon, Toast, type ToastView } from "./components.tsx";
import type { View } from "./route.ts";
import { text } from "./text.ts";

// `bar`: fixed under the scrolling content, such as the content card's decision bar.
export type PanelView = { readonly eyebrow: string; readonly content: ReactNode; readonly bar?: ReactNode; readonly onClose: () => void };
export type ToastSlot = { readonly view: ToastView; readonly onDismiss: (id: number) => void };

type Props = {
  readonly port: Port;
  readonly nav: ReactNode;
  readonly sidebar: Sidebar | null;
  readonly onSidebar: (next: Sidebar) => void;
  readonly view: View;
  readonly now: string;
  readonly panel: PanelView | null;
  readonly toast: ToastSlot | null;
  // The weekly session's small window: the panel alone, whose close button brings the whole window back.
  readonly small: boolean;
  // Shown in place of the page, which keeps its state behind it; `back` returns to it.
  readonly over: { readonly content: ReactNode; readonly back: string; readonly onBack: () => void } | null;
  readonly children: ReactNode;
};

export function Shell({ port, nav, sidebar, onSidebar, view, now, panel, toast, small, over, children }: Props) {
  const [live, setLive] = useState<Sidebar | null>(null);
  const side = live ?? sidebar;
  const width = side ? (side.collapsed ? SIDEBAR_STRIP : side.width) : undefined;
  const toasts = (
    <div className="toast-region" role="status">
      {toast && <Toast key={toast.view.id} toast={toast.view} onDismiss={toast.onDismiss} />}
    </div>
  );
  const aside = panel && (
    <aside className="panel" aria-label={small ? text.session.start : text.panel.label}>
      <header className="bar bar-panel bar-last" {...DRAG}>
        <button type="button" className={small ? "panel-close panel-grow" : "panel-close"} aria-label={small ? text.session.exit : text.panel.close} title={small ? text.session.exit : undefined} onClick={panel.onClose}>
          <Icon name="collapse" />
        </button>
        <span className="panel-eyebrow">{panel.eyebrow}</span>
        <span className="bar-spacer" />
        <WindowControls port={port} small={small ? panel.onClose : null} />
      </header>
      <div className="panel-content">{panel.content}</div>
      {panel.bar && <div className="panel-bar">{panel.bar}</div>}
    </aside>
  );
  if (small)
    return (
      <div className="shell shell-small">
        {aside}
        {toasts}
      </div>
    );
  return (
    <div className="shell">
      <nav className="nav" aria-label={text.nav.label} style={width === undefined ? undefined : { width: `${width}px` }} data-collapsed={side?.collapsed || undefined} data-resizing={live ? true : undefined}>
        {nav}
        {sidebar && <ResizeHandle sidebar={sidebar} live={live} setLive={setLive} commit={onSidebar} />}
      </nav>
      <div className="main">
        <header className={panel ? "bar bar-crumbs" : "bar bar-crumbs bar-last"} {...DRAG}>
          {over && (
            <button type="button" className="button button-tertiary bar-back" aria-label={over.back} title={over.back} onClick={over.onBack}>
              <span aria-hidden="true">‹</span>
            </button>
          )}
          <ol className="crumbs" aria-label={text.crumbs}>
            {view.crumbs.map((c, i) => (
              <li key={i} aria-current={i === view.crumbs.length - 1 ? "page" : undefined}>
                {"sticker" in c ? <img className="crumb-sticker" src={stickers[c.sticker]} alt="" /> : <Icon name={c.icon} />}
                {c.label}
              </li>
            ))}
          </ol>
          <span className="bar-spacer" />
          <span className="now">{now}</span>
          {!panel && <WindowControls port={port} small={null} />}
        </header>
        <main className="page" tabIndex={-1} data-grid={view.grid || undefined} hidden={over !== null}>
          {children}
        </main>
        {over && <main className="page page-large">{over.content}</main>}
        {toasts}
      </div>
      {aside}
    </div>
  );
}

const onWindowResize = (changed: () => void) => {
  window.addEventListener("resize", changed);
  return () => window.removeEventListener("resize", changed);
};
const roomBesidePanel = () => window.innerWidth - parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--layout-panel-width"));

// Whether this window is too narrow for the open menu, the page and a panel side by side; follows the window's size.
export const useMenuYields = (sidebar: Sidebar | null): boolean => useSyncExternalStore(onWindowResize, () => sidebar !== null && yieldsToPanel(sidebar, roomBesidePanel()));

const KEY_STEP = 8;

// WAI-ARIA window splitter pattern.
function ResizeHandle({ sidebar, live, setLive, commit }: { sidebar: Sidebar; live: Sidebar | null; setLive: (s: Sidebar | null) => void; commit: (s: Sidebar) => void }) {
  const dragging = useRef(false);
  const current = live ?? sidebar;
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    dragging.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragging.current) return;
    const left = e.currentTarget.parentElement?.getBoundingClientRect().left ?? 0;
    setLive(resize(sidebar, e.clientX - left));
  };
  const onPointerUp = () => {
    if (!dragging.current) return;
    dragging.current = false;
    if (live && (live.width !== sidebar.width || live.collapsed !== sidebar.collapsed)) commit(live);
    setLive(null);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowLeft" && !sidebar.collapsed) commit(resize(sidebar, sidebar.width - KEY_STEP));
    else if (e.key === "ArrowRight") commit(sidebar.collapsed ? toggleCollapsed(sidebar) : resize(sidebar, sidebar.width + KEY_STEP));
    else if (e.key === "Enter") commit(toggleCollapsed(sidebar));
    else return;
    e.preventDefault();
  };
  return (
    <div
      className="nav-handle"
      role="separator"
      aria-orientation="vertical"
      aria-label={text.nav.resize}
      aria-valuemin={SIDEBAR_MIN}
      aria-valuemax={SIDEBAR_MAX}
      aria-valuenow={current.collapsed ? SIDEBAR_STRIP : current.width}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onDoubleClick={() => commit(resetWidth(sidebar))}
      onKeyDown={onKeyDown}
    />
  );
}

// `small`: ends the weekly session, whose window does not maximize.
function WindowControls({ port, small }: { port: Port; small: (() => void) | null }) {
  // Out of the Tab order like the native Windows title bar; Alt+F4 and Win+arrow keys still work.
  const button = (label: string, glyph: string, act: () => Promise<void> | void, extra = "") => (
    <button type="button" className={`window-button${extra}`} tabIndex={-1} aria-label={label} title={label} onClick={() => void act()}>
      <span aria-hidden="true">{glyph}</span>
    </button>
  );
  return (
    <div className="window-controls">
      {button(text.window.minimize, "–", port.window.minimize)}
      {!small && button(text.window.maximize, "□", port.window.toggleMaximize)}
      {small ? button(text.session.exit, "×", small, " window-button-close") : button(text.window.close, "×", port.window.close, " window-button-close")}
    </div>
  );
}
