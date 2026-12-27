import { useState } from "react";
import { LANGUAGE_SETTINGS } from "../core/language.ts";
import type { PortErrorCode, PortResult } from "../core/port.ts";
import { readTimeInput } from "../core/schedule.ts";
import { REMINDER_INTERVALS, START_SCREENS, type Settings } from "../core/settings.ts";
import type { BackupState } from "../core/store.ts";
import type { LocalDate } from "../core/time.ts";
import { Button, CopyButton } from "./components.tsx";
import { SettingRow, SettingSelect, SettingsGroup, Switch, TextField } from "./settings.tsx";
import { LANGUAGE_NAMES, text, type Message } from "./text.ts";
import { ConfirmDialog } from "./confirm-dialog.tsx";
import { aiApps } from "./ai-apps.ts";

type Props = {
  readonly settings: Settings;
  readonly change: (patch: Partial<Settings>) => void;
  readonly changeLaunch: (on: boolean) => Promise<PortResult<void>>;
  // Each returns the row's error text, or null.
  readonly exportData: () => Promise<Message | null>;
  readonly importData: () => Promise<Message | null>;
  // Only in a Store package, whose uninstall keeps the passwords.
  readonly removeAll?: () => Promise<Message | null>;
  // Only in a Store package: the full path of its `postbell.exe` alias, which starts the tool server AI apps connect to.
  readonly mcpPath?: string;
  readonly copy: (value: string) => Promise<boolean>;
  readonly backup: BackupState;
  readonly today: LocalDate;
  readonly openSave: () => void;
  readonly openRestore: () => void;
};

// `settings/V1 · default`; every value applies as soon as it changes, there is no save button.
export function SettingsPage({ settings, change, changeLaunch, exportData, importData, removeAll, mcpPath, copy, backup, today, openSave, openRestore }: Props) {
  const t = text.settings;
  const [launchError, setLaunchError] = useState<PortErrorCode | null>(null);
  const launch = async (on: boolean) => {
    const r = await changeLaunch(on);
    setLaunchError(r.ok ? null : r.error.code);
  };
  return (
    <div className="page-body">
      <div className="settings">
        <SettingsGroup label={t.notifyGroup}>
          <SettingRow title={t.notifyOnTime} fieldId="setting-notify">
            <Switch id="setting-notify" on={settings.notifyOnTime} onChange={(notifyOnTime) => change({ notifyOnTime })} />
          </SettingRow>
          <SettingRow title={t.reminder} description={t.reminderNote} fieldId="setting-reminder">
            <SettingSelect
              id="setting-reminder"
              label={t.reminder}
              value={settings.reminderInterval}
              options={REMINDER_INTERVALS.map((value) => ({ value, label: t.reminderOption(value) }))}
              onChange={(reminderInterval) => change({ reminderInterval })}
            />
          </SettingRow>
          <MorningRow on={settings.morningNotice} time={settings.morningTime} change={change} />
        </SettingsGroup>
        <SettingsGroup label={t.appGroup}>
          <SettingRow title={t.language} fieldId="setting-language">
            <SettingSelect
              id="setting-language"
              label={t.language}
              value={settings.language}
              options={LANGUAGE_SETTINGS.map((value) => ({ value, label: value === "system" ? t.languageSystem : LANGUAGE_NAMES[value] }))}
              onChange={(language) => {
                change({ language });
                // A new language rebuilds the window; the keyboard stays on this row.
                requestAnimationFrame(() => document.getElementById("setting-language")?.focus());
              }}
            />
          </SettingRow>
          <SettingRow title={t.startScreen} fieldId="setting-start">
            <SettingSelect
              id="setting-start"
              label={t.startScreen}
              value={settings.startScreen}
              options={START_SCREENS.map((value) => ({ value, label: t.startScreenOption[value] }))}
              onChange={(startScreen) => change({ startScreen })}
            />
          </SettingRow>
          <SettingRow title={t.launchAtLogin} description={t.launchAtLoginNote} error={launchError === "autostart-blocked" ? t.launchAtLoginBlocked : launchError && t.launchAtLoginFailed(launchError)} fieldId="setting-launch">
            <Switch id="setting-launch" on={settings.launchAtLogin} onChange={(on) => void launch(on)} />
          </SettingRow>
          <SettingRow title={t.closeToTray} description={t.closeToTrayNote} fieldId="setting-tray">
            <Switch id="setting-tray" on={settings.closeToTray} onChange={(closeToTray) => change({ closeToTray })} />
          </SettingRow>
          <SettingRow title={t.shortcuts} description={t.shortcutsNote} />
        </SettingsGroup>
        {mcpPath !== undefined && <AiSettings path={mcpPath} copy={copy} anywhere={settings.aiFilesAnywhere} rulesFromChat={settings.aiRulesFromChat} change={change} />}
        <SettingsGroup label={text.backup.group}>
          <SettingRow title={text.backup.row} description={text.backup.rowNote}>
            <span className="setting-value">{backup.last === undefined ? text.backup.never : text.backup.last(backup.last, today)}</span>
            <Button variant="tertiary" onClick={openSave}>
              {text.backup.save}
            </Button>
            <Button variant="tertiary" onClick={openRestore}>
              {text.backup.restore}
            </Button>
          </SettingRow>
        </SettingsGroup>
        <DataSettings exportData={exportData} importData={importData} removeAll={removeAll} />
      </div>
    </div>
  );
}

// The time shows only while the summary is on. A time that cannot be read is not saved, and leaving the field brings the
// saved one back.
function MorningRow({ on, time, change }: { on: boolean; time: Settings["morningTime"]; change: Props["change"] }) {
  const t = text.settings;
  const [draft, setDraft] = useState<string | null>(null);
  const [entered, setEntered] = useState(false);
  const input = draft === null ? null : readTimeInput(draft, text.meridiem);
  const invalid = input?.kind === "invalid" || (entered && input !== null && input.kind !== "time");
  const type = (value: string) => {
    setDraft(value);
    setEntered(false);
    const r = readTimeInput(value, text.meridiem);
    if (r.kind === "time") change({ morningTime: r.time });
  };
  const settle = () => {
    setDraft(null);
    setEntered(false);
  };
  return (
    <SettingRow title={t.morning} description={t.morningNote} error={on && invalid ? text.brandForm.timeInvalid : null} fieldId="setting-morning">
      {on && (
        <TextField id="setting-morning-time" label={t.morningTime} noteId="setting-morning-note" size="time" value={draft ?? text.time(time)} onChange={type} invalid={invalid} maxLength={text.meridiem ? 8 : 5} onBlur={settle} onEnter={() => (input?.kind === "time" ? settle() : setEntered(true))} />
      )}
      <Switch id="setting-morning" on={on} onChange={(morningNotice) => change({ morningNotice })} />
    </SettingRow>
  );
}

type AiProps = { path: string; copy: (value: string) => Promise<boolean>; anywhere: boolean; rulesFromChat: boolean; change: Props["change"] };

export const AI_SETTINGS = "settings-ai";

function AiSettings({ path, copy, anywhere, rulesFromChat, change }: AiProps) {
  const t = text.settings;
  return (
    <SettingsGroup label={t.aiGroup} anchor={AI_SETTINGS}>
      {aiApps(path).map((app) => (
        <SettingRow key={app.name} title={app.name} description={app.terminal ? t.aiTerminalNote : t.aiDesktopNote}>
          <CopyButton label={app.terminal ? t.aiCopyCommand : t.aiCopyConfig} copy={() => copy(app.value)} />
        </SettingRow>
      ))}
      <SettingRow title={t.aiAnywhere} description={t.aiAnywhereNote} fieldId="setting-ai-anywhere">
        <Switch id="setting-ai-anywhere" on={anywhere} onChange={(aiFilesAnywhere) => change({ aiFilesAnywhere })} />
      </SettingRow>
      <SettingRow title={t.aiRules} description={t.aiRulesNote} fieldId="setting-ai-rules">
        <Switch id="setting-ai-rules" on={rulesFromChat} onChange={(aiRulesFromChat) => change({ aiRulesFromChat })} />
      </SettingRow>
    </SettingsGroup>
  );
}

// `settings/V1 · recovery`: with the store unreadable only an import can bring the data back.
export function RecoverySettings({ importData }: Pick<Props, "importData">) {
  const t = text.settings;
  return (
    <div className="page-body">
      <p className="page-summary">{t.recovery}</p>
      <div className="settings">
        <DataSettings importData={importData} />
      </div>
    </div>
  );
}

// Without `exportData` there is nothing to export, so the row offers only the import.
function DataSettings({ exportData, importData, removeAll }: Partial<Pick<Props, "exportData" | "removeAll">> & Pick<Props, "importData">) {
  const t = text.settings;
  const [error, setError] = useState<Message | null>(null);
  const [removeError, setRemoveError] = useState<Message | null>(null);
  const [confirming, setConfirming] = useState(false);
  const run = (fn: () => Promise<Message | null>) => async () => setError(await fn());
  return (
    <SettingsGroup label={t.dataGroup}>
      <SettingRow title={t.data} description={t.dataNote} error={error}>
        {exportData && (
          <Button variant="tertiary" onClick={run(exportData)}>
            {t.export}
          </Button>
        )}
        <Button variant="tertiary" onClick={run(importData)}>
          {t.import}
        </Button>
      </SettingRow>
      {removeAll && (
        <SettingRow title={t.removeAll} description={t.removeAllNote} error={removeError}>
          <Button variant="danger" onClick={() => setConfirming(true)}>
            {t.removeAllOpen}
          </Button>
        </SettingRow>
      )}
      {removeAll && confirming && (
        <ConfirmDialog
          title={t.removeAllTitle}
          body={t.removeAllBody}
          confirm={t.removeAllButton}
          cancel={text.settings.importCancel}
          onConfirm={() => {
            setConfirming(false);
            void removeAll().then(setRemoveError);
          }}
          onCancel={() => setConfirming(false)}
        />
      )}
    </SettingsGroup>
  );
}
