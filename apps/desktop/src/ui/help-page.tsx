import { GUIDE_IDS, type GuideId } from "../core/guides.ts";
import { Button, CopyButton } from "./components.tsx";
import { SettingsGroup } from "./settings.tsx";
import { text } from "./text.ts";

export function HelpPage({ selected, open }: { selected: GuideId | null; open: (id: GuideId) => void }) {
  return (
    <div className="page-body">
      <div className="settings">
        <SettingsGroup label={text.help.guidesGroup}>
          {GUIDE_IDS.map((id) => (
            <button key={id} type="button" className={`guide-row${selected === id ? " guide-row-selected" : ""}`} aria-current={selected === id ? "true" : undefined} onClick={() => open(id)}>
              <span className="setting-title">{text.help.guides[id].title}</span>
              <span className="setting-description">{text.help.guides[id].summary}</span>
            </button>
          ))}
        </SettingsGroup>
      </div>
    </div>
  );
}

// What the guide does, in short; the AI app reads the full guide itself.
// `connect` opens the settings that connect an AI app; without them there is no button.
export function GuidePanel({ id, copy, connect }: { id: GuideId; copy: (value: string) => Promise<boolean>; connect: (() => void) | undefined }) {
  const guide = text.help.guides[id];
  return (
    <>
      <h2 className="panel-heading">{guide.title}</h2>
      <p className="guide-text">{guide.summary}</p>
      <hr className="share-divider" />
      {guide.steps.map((s, i) => (
        <section key={s.title} className="share-step">
          <h3 className="share-step-title">{`${i + 1} · ${s.title}`}</h3>
          <p className="guide-text">{s.body}</p>
        </section>
      ))}
      <hr className="share-divider" />
      <CopyButton variant="primary" label={text.help.copyRequest} copy={() => copy(text.help.request(id))} />
      <p className="share-note">{text.help.requestNote}</p>
      {connect && (
        <Button variant="tertiary" onClick={connect}>
          {text.help.connect}
        </Button>
      )}
    </>
  );
}
