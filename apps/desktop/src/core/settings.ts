import type { LanguageSetting } from "./language.ts";
import type { BrandId } from "./shares.ts";
import { parseTime, type TimeOfDay } from "./time.ts";

export type ReminderInterval = 15 | 30 | 60 | 120;
export const REMINDER_INTERVALS: readonly ReminderInterval[] = [15, 30, 60, 120];

export type StartScreen = "home" | "last";
export const START_SCREENS: readonly StartScreen[] = ["home", "last"];

// The Ayarlar values; each one applies as soon as it changes.
export type Settings = {
  // Off: no alarm is set, reminders and the morning notice included.
  readonly notifyOnTime: boolean;
  // Minutes after its time a share counts as late and is notified again.
  readonly reminderInterval: ReminderInterval;
  // One notice of the day's posts at `morningTime`, on a day that has any left.
  readonly morningNotice: boolean;
  readonly morningTime: TimeOfDay;
  readonly startScreen: StartScreen;
  readonly launchAtLogin: boolean;
  // On: closing the window leaves the app running in the tray, so notifications keep coming.
  readonly closeToTray: boolean;
  readonly language: LanguageSetting;
  // On: an AI app may copy files from anywhere on this computer and make brand folders there, not only in the user's
  // own folders (`postbell --mcp`). Only the window changes it.
  readonly aiFilesAnywhere: boolean;
  // On: an AI app that says the designer agreed in its chat may change a brand's rules at once (`mcp_rules.rs`). Postbell
  // cannot see that chat. Only the window changes it.
  readonly aiRulesFromChat: boolean;
};

export const DEFAULT_SETTINGS: Settings = { notifyOnTime: true, reminderInterval: 30, morningNotice: true, morningTime: parseTime("09:00") as TimeOfDay, startScreen: "home", launchAtLogin: false, closeToTray: true, language: "system", aiFilesAnywhere: false, aiRulesFromChat: false };

export type BrandPage = "today" | "contents" | "calendar" | "approval" | "accounts";
export const BRAND_PAGES: readonly BrandPage[] = ["today", "contents", "calendar", "approval", "accounts"];

// A page the app can open on. The brand form is not one: it is left for the page it was opened from.
export type Place =
  | { readonly kind: "home" }
  | { readonly kind: "history" }
  | { readonly kind: "settings" }
  | { readonly kind: "brand"; readonly brand: BrandId; readonly page: BrandPage }
  | { readonly kind: "brand-settings"; readonly brand: BrandId };

export const HOME: Place = { kind: "home" };
