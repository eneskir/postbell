use crate::log::{iso, now_ms, Log};
use serde::{Deserialize, Serialize};
use std::sync::{Arc, Condvar, Mutex, MutexGuard};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};

#[derive(Debug, Clone, PartialEq, Eq, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Target {
    pub brand: String,
    pub share: String,
}

/// `at` is a Unix millisecond instant; the UI handles time zones.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Alarm {
    pub id: String,
    pub at: i64,
    pub title: String,
    pub body: String,
    pub brand: String,
    pub label: String,
    pub target: Target,
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Texts {
    pub open: String,
    pub open_home: String,
    pub many: String,
    /// The second button: shows the same toast again after `SNOOZE_MS`.
    pub snooze: String,
}

/// «Snooze» waits this long; the toast then comes back only for posts still not shared or skipped.
pub const SNOOZE_MS: i64 = 15 * 60_000;

/// A day's morning notice: no buttons, and a click opens Home.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Digest {
    pub id: String,
    pub at: i64,
    pub title: String,
    pub body: String,
}

/// A digest missed by more than this (the computer slept through the morning) is dropped, not shown late.
pub const DIGEST_STALE_MS: i64 = 2 * 60 * 60_000;

#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Plan {
    pub alarms: Vec<Alarm>,
    pub digests: Vec<Digest>,
    pub texts: Texts,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Toast {
    pub ids: Vec<String>,
    pub at: i64, // latest due time in the toast, for the log
    pub title: String,
    pub body: String,
    pub action: String,
    pub snooze: String,
    pub target: Option<Target>,
    /// False for a digest: it shows no open or snooze button.
    pub buttons: bool,
    /// Every post in the toast, so a snoozed toast can check they still wait.
    pub targets: Vec<Target>,
}

pub struct Schedule {
    plan: Option<Plan>,
    mark: i64, // alarms due up to this instant were shown or predate launch
    snoozed: Vec<(i64, Toast)>,
    /// Toasts due in the same look as one already returned, shown on the next calls.
    queued: Vec<Toast>,
}

impl Schedule {
    pub fn new(now: i64) -> Self {
        Schedule { plan: None, mark: now, snoozed: Vec::new(), queued: Vec::new() }
    }

    pub fn set(&mut self, plan: Plan) -> usize {
        let n = plan.alarms.len();
        self.plan = Some(plan);
        n
    }

    pub fn snooze(&mut self, toast: Toast, at: i64) {
        self.snoozed.push((at, toast));
    }

    /// Before the first list arrives the mark stays put, so alarms due in that gap still show.
    pub fn take(&mut self, now: i64) -> Option<Toast> {
        let plan = self.plan.as_ref()?;
        // A snoozed toast comes back for the posts that still have an alarm in the plan: one marked meanwhile has none.
        while let Some(i) = self.snoozed.iter().position(|(at, _)| *at <= now) {
            let (_, toast) = self.snoozed.remove(i);
            if toast.targets.iter().any(|t| plan.alarms.iter().any(|a| &a.target == t)) {
                return Some(Toast { at: now, ..toast });
            }
        }
        if !self.queued.is_empty() {
            return Some(self.queued.remove(0));
        }
        let from = self.mark;
        self.mark = self.mark.max(now);
        let batch: Vec<&Alarm> = plan.alarms.iter().filter(|a| a.at > from && a.at <= now).collect();
        let posts = toast_of(&batch, &plan.texts);
        // Several days missed in one look give only the latest digest.
        let digest = plan.digests.iter().filter(|d| d.at > from && d.at <= now && now - d.at <= DIGEST_STALE_MS).max_by_key(|d| d.at);
        match digest {
            Some(d) => {
                self.queued.extend(posts);
                Some(Toast {
                    ids: vec![d.id.clone()],
                    at: d.at,
                    title: d.title.clone(),
                    body: d.body.clone(),
                    action: String::new(),
                    snooze: String::new(),
                    target: None,
                    buttons: false,
                    targets: Vec::new(),
                })
            }
            None => posts,
        }
    }

    pub fn next(&self) -> Option<i64> {
        let plan = self.plan.as_ref()?;
        plan.alarms.iter().map(|a| a.at).chain(plan.digests.iter().map(|d| d.at)).filter(|&at| at > self.mark).chain(self.snoozed.iter().map(|(at, _)| *at)).min()
    }
}

/// A share's due and reminder alarms in one look count once; the later one wins.
fn toast_of(batch: &[&Alarm], texts: &Texts) -> Option<Toast> {
    let mut unique: Vec<&Alarm> = Vec::new();
    for &a in batch {
        match unique.iter().position(|u| u.target == a.target) {
            Some(i) => unique[i] = a,
            None => unique.push(a),
        }
    }
    let at = unique.iter().map(|a| a.at).max()?;
    let ids = unique.iter().map(|a| a.id.clone()).collect();
    let targets = unique.iter().map(|a| a.target.clone()).collect();
    let snooze = texts.snooze.clone();
    if let [one] = unique.as_slice() {
        return Some(Toast { ids, at, title: one.title.clone(), body: one.body.clone(), action: texts.open.clone(), snooze, target: Some(one.target.clone()), buttons: true, targets });
    }
    let mut groups: Vec<(&str, Vec<&str>)> = Vec::new();
    for a in &unique {
        match groups.iter_mut().find(|g| g.0 == a.brand) {
            Some(g) => g.1.push(&a.label),
            None => groups.push((&a.brand, vec![&a.label])),
        }
    }
    let body = groups.iter().map(|(b, labels)| format!("{b}: {}.", labels.join(", "))).collect::<Vec<_>>().join(" ");
    Some(Toast { ids, at, title: texts.many.replace("{n}", &unique.len().to_string()), body, action: texts.open_home.clone(), snooze, target: None, buttons: true, targets })
}

/// `buttons` is the open button's label and the snooze button's; a toast without them has no button.
pub fn toast_xml(title: &str, body: &str, buttons: Option<(&str, &str)>) -> String {
    let actions = buttons
        .map(|(open, snooze)| {
            format!(
                "<actions><action content=\"{}\" arguments=\"{OPEN_ARG}\" activationType=\"foreground\"/><action content=\"{}\" arguments=\"{SNOOZE_ARG}\" activationType=\"foreground\"/></actions>",
                xml(open),
                xml(snooze)
            )
        })
        .unwrap_or_default();
    format!(
        "<toast activationType=\"foreground\" launch=\"{OPEN_ARG}\"><visual><binding template=\"ToastGeneric\"><text>{}</text><text>{}</text></binding></visual>{actions}</toast>",
        clip(title, 300),
        clip(body, 1500)
    )
}

/// `s` escaped for the toast, in at most `max` bytes. Windows refuses a toast of more than 5 KB, and a refused one is a
/// lost reminder; it shows a few lines at most, so the limits leave room also when each byte takes two.
fn clip(s: &str, max: usize) -> String {
    let whole = xml(s);
    if whole.len() <= max {
        return whole;
    }
    let mut out = String::new();
    for c in s.chars() {
        let c = xml(c.encode_utf8(&mut [0; 4]));
        if out.len() + c.len() + '\u{2026}'.len_utf8() > max {
            break;
        }
        out.push_str(&c);
    }
    out.push('\u{2026}');
    out
}

const OPEN_ARG: &str = "open";
const SNOOZE_ARG: &str = "snooze";

/// Drops characters XML 1.0 forbids, because Windows rejects the whole toast if one remains.
fn xml(s: &str) -> String {
    let allowed = |c: char| matches!(c, '\t' | '\n' | '\r' | '\u{20}'..='\u{D7FF}' | '\u{E000}'..='\u{FFFD}' | '\u{10000}'..);
    s.chars()
        .filter(|&c| allowed(c))
        .collect::<String>()
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}

pub struct Service {
    schedule: Mutex<Schedule>,
    wake: Condvar,
}

impl Service {
    pub fn new(now: i64) -> Arc<Self> {
        Arc::new(Service { schedule: Mutex::new(Schedule::new(now)), wake: Condvar::new() })
    }

    pub fn set(&self, plan: Plan) -> usize {
        let n = lock(&self.schedule).set(plan);
        self.wake.notify_one();
        n
    }

    pub fn snooze(&self, toast: Toast) {
        lock(&self.schedule).snooze(toast, now_ms() + SNOOZE_MS);
        self.wake.notify_one();
    }
}

fn lock(m: &Mutex<Schedule>) -> MutexGuard<'_, Schedule> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

/// Longest wait: the wall clock jumps after sleep but a timed wait does not, so missed alarms show within this.
const CHECK_MS: i64 = 5_000;

pub fn spawn(app: AppHandle, service: Arc<Service>, log: Arc<Log>) {
    let thread_log = log.clone();
    let started = std::thread::Builder::new().name("alarms".into()).spawn(move || {
        let log = thread_log;
        init_thread();
        let mut guard = lock(&service.schedule);
        loop {
            let now = now_ms();
            if let Some(t) = guard.take(now) {
                drop(guard);
                show(&app, &log, &t);
                guard = lock(&service.schedule);
                continue;
            }
            let wait = guard.next().map_or(CHECK_MS, |at| at - now).clamp(1, CHECK_MS);
            guard = match service.wake.wait_timeout(guard, Duration::from_millis(wait as u64)) {
                Ok((g, _)) => g,
                Err(e) => e.into_inner().0,
            };
        }
    });
    if let Err(e) = started {
        log.line(&format!("ALARMS_THREAD: {e}"));
    }
}

fn show(app: &AppHandle, log: &Log, t: &Toast) {
    let ids = t.ids.join(",");
    match platform_show(app, t) {
        Ok(()) => log.line(&format!("toast: {ids} due={} shown={}", iso(t.at), iso(now_ms()))),
        Err(e) => log.line(&format!("TOAST_FAILED: {ids} {e}")),
    }
}

pub fn open(app: &AppHandle, target: Option<Target>) {
    crate::show_main(app);
    if let (Err(e), Some(log)) = (app.emit_to("main", "alarm-open", target), app.try_state::<Arc<Log>>()) {
        log.line(&format!("ALARM_OPEN: {e}"));
    }
}

/// Call once at the start of any thread that shows toasts.
pub fn init_thread() {
    #[cfg(windows)]
    winrt::init_thread();
}

/// A toast without a button; the calling thread must have run `init_thread`.
#[cfg(windows)]
pub fn notice(app: &AppHandle, title: &str, body: &str) -> Result<(), String> {
    winrt::notice(app, title, body).map_err(|e| format!("{:#010x} {}", e.code().0, e.message()))
}

#[cfg(not(windows))]
pub fn notice(_app: &AppHandle, _title: &str, _body: &str) -> Result<(), String> {
    Err("TOAST_UNSUPPORTED".into())
}

#[cfg(windows)]
fn platform_show(app: &AppHandle, t: &Toast) -> Result<(), String> {
    winrt::show(app, t).map_err(|e| format!("{:#010x} {}", e.code().0, e.message()))
}

#[cfg(not(windows))]
fn platform_show(_app: &AppHandle, _t: &Toast) -> Result<(), String> {
    Err("TOAST_UNSUPPORTED".into())
}

#[cfg(windows)]
mod winrt {
    use super::{open, toast_xml, Service, Toast, SNOOZE_ARG};
    use std::sync::Arc;
    use tauri::Manager;
    use std::collections::VecDeque;
    use std::sync::Mutex;
    use tauri::AppHandle;
    use windows::core::{IInspectable, HSTRING};
    use windows::Data::Xml::Dom::XmlDocument;
    use windows::Foundation::TypedEventHandler;
    use windows::core::Interface;
    use windows::UI::Notifications::{ToastActivatedEventArgs, ToastNotification, ToastNotificationManager};
    use windows::Win32::System::Com::{CoInitializeEx, COINIT_MULTITHREADED};

    // The click event fires only while the toast object lives, so recent toasts are kept.
    static LIVE: Mutex<VecDeque<ToastNotification>> = Mutex::new(VecDeque::new());
    const KEEP: usize = 20;

    pub fn init_thread() {
        // SAFETY: called once per thread; "already initialized" is fine too.
        let _ = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) };
    }

    pub fn show(app: &AppHandle, t: &Toast) -> windows::core::Result<()> {
        let (handle, toast) = (app.clone(), t.clone());
        let buttons = t.buttons.then_some((t.action.as_str(), t.snooze.as_str()));
        show_xml(app, &toast_xml(&t.title, &t.body, buttons), move |args| match (args == SNOOZE_ARG, handle.try_state::<Arc<Service>>()) {
            (true, Some(service)) => service.snooze(toast.clone()),
            _ => open(&handle, toast.target.clone()),
        })
    }

    pub fn notice(app: &AppHandle, title: &str, body: &str) -> windows::core::Result<()> {
        let handle = app.clone();
        show_xml(app, &toast_xml(title, body, None), move |_| crate::show_main(&handle))
    }

    /// Unpackaged, Windows shows toasts only for an app id carried by a Start menu shortcut and may accept others silently;
    /// packaged, only the package's own app id works.
    /// `activated` gets the pressed button's arguments, or the toast's own when its body is clicked.
    fn show_xml(app: &AppHandle, xml: &str, activated: impl Fn(&str) + Send + 'static) -> windows::core::Result<()> {
        let doc = XmlDocument::new()?;
        doc.LoadXml(&HSTRING::from(xml))?;
        let toast = ToastNotification::CreateToastNotification(&doc)?;
        toast.Activated(&TypedEventHandler::<ToastNotification, IInspectable>::new(move |_, args| {
            let pressed = args.as_ref().and_then(|a| a.cast::<ToastActivatedEventArgs>().ok()).and_then(|a| a.Arguments().ok()).map(|s| s.to_string()).unwrap_or_default();
            activated(&pressed);
            Ok(())
        }))?;
        let id = crate::packaging::package_app_id().unwrap_or_else(|| app.config().identifier.clone());
        let notifier = ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from(id))?;
        notifier.Show(&toast)?;
        let mut live = LIVE.lock().unwrap_or_else(|e| e.into_inner());
        live.push_back(toast);
        while live.len() > KEEP {
            live.pop_front();
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const MIN: i64 = 60_000;
    const T0: i64 = 1_794_482_400_000; // 2026-11-12 11:20 UTC

    fn alarm(id: &str, at: i64, brand: &str, label: &str, share: &str) -> Alarm {
        Alarm {
            id: id.into(),
            at,
            title: format!("title {id}"),
            body: format!("body {id}"),
            brand: brand.into(),
            label: label.into(),
            target: Target { brand: brand.to_lowercase(), share: share.into() },
        }
    }

    fn texts() -> Texts {
        Texts { open: "Aç".into(), open_home: "Ana sayfayı aç".into(), many: "{n} paylaşımın saati geldi".into(), snooze: "15 dk ertele".into() }
    }

    fn plan(alarms: Vec<Alarm>) -> Plan {
        Plan { alarms, digests: Vec::new(), texts: texts() }
    }

    fn digest(day: &str, at: i64) -> Digest {
        Digest { id: format!("digest:{day}"), at, title: "Bugün 2 paylaşım".into(), body: "Initech: X 09:00, TikTok 18:30.".into() }
    }

    #[test]
    fn digest_opens_home_without_buttons() {
        // Must match `src/ui/notify.test.ts`.
        let raw = serde_json::json!({
            "alarms": [],
            "digests": [{ "id": "digest:2026-11-12", "at": T0, "title": "Bugün 2 paylaşım", "body": "Initech: X 09:00, TikTok 18:30." }],
            "texts": { "open": "", "openHome": "", "many": "", "snooze": "" }
        });
        let p: Plan = serde_json::from_value(raw).unwrap();
        let mut s = Schedule::new(T0 - 1);
        s.set(p);
        let t = s.take(T0).unwrap();
        assert_eq!((t.title.as_str(), t.buttons, t.target), ("Bugün 2 paylaşım", false, None));
        assert!(s.take(T0).is_none());
    }

    #[test]
    fn digest_and_post_due_together_both_show_digest_first() {
        let mut s = Schedule::new(T0 - 1);
        s.set(Plan { digests: vec![digest("d", T0)], ..plan(vec![alarm("a#due", T0, "Initech", "X", "a")]) });
        assert_eq!(s.take(T0).unwrap().ids, vec!["digest:d".to_string()]);
        assert_eq!(s.take(T0).unwrap().ids, vec!["a#due".to_string()]);
        assert!(s.take(T0).is_none());
    }

    #[test]
    fn digest_missed_by_hours_is_dropped_and_only_the_latest_day_shows() {
        let mut s = Schedule::new(T0 - 1);
        s.set(Plan { digests: vec![digest("old", T0)], ..plan(Vec::new()) });
        assert!(s.take(T0 + DIGEST_STALE_MS + 1).is_none());
        let mut s = Schedule::new(T0 - 1);
        s.set(Plan { digests: vec![digest("a", T0), digest("b", T0 + 60_000)], ..plan(Vec::new()) });
        assert_eq!(s.take(T0 + 120_000).unwrap().ids, vec!["digest:b".to_string()]);
    }

    #[test]
    fn plan_parses_the_ui_contract() {
        // Must match `src/ui/notify.test.ts`.
        let raw = serde_json::json!({
            "alarms": [{ "id": "initech/a/x#due", "at": T0, "title": "Saati geldi: @initech · X", "body": "Body",
                         "brand": "Initech", "label": "X", "target": { "brand": "initech", "share": "initech/a/x" } }],
            "digests": [],
            "texts": { "open": "Aç", "openHome": "Ana sayfayı aç", "many": "{n} paylaşımın saati geldi", "snooze": "15 dk ertele" }
        });
        let p: Plan = serde_json::from_value(raw).unwrap();
        assert_eq!(p.alarms[0].target, Target { brand: "initech".into(), share: "initech/a/x".into() });
        assert_eq!(p.texts.open_home, "Ana sayfayı aç");
        let extra = serde_json::json!({ "alarms": [], "digests": [], "texts": { "open": "", "openHome": "", "many": "", "snooze": "", "extra": 1 } });
        assert!(serde_json::from_value::<Plan>(extra).is_err());
    }

    #[test]
    fn lone_surrogate_breaks_the_whole_plan() {
        // serde rejects an unpaired surrogate and drops the whole plan, which is why `src/core/manifest.ts` refuses such text.
        let bad = r#"{"alarms":[],"digests":[],"texts":{"open":"\ud83d","openHome":"","many":"","snooze":""}}"#;
        assert!(serde_json::from_str::<Plan>(bad).is_err());
        let paired = r#"{"alarms":[],"digests":[],"texts":{"open":"🐶","openHome":"","many":"","snooze":""}}"#;
        assert_eq!(crate::parse_json::<Plan>(paired).unwrap().texts.open, "🐶");
    }

    #[test]
    fn rejected_plan_names_kind_and_place_but_no_content() {
        let bad = r#"{"alarms":[],"digests":[],"texts":{"open":"\ud83d secret","openHome":"","many":"","snooze":""}}"#;
        let e = crate::parse_json::<Plan>(bad).unwrap_err();
        assert!(e.starts_with("Syntax, line 1, column "), "{e}");
        assert!(!e.contains("secret"), "{e}");
        let wrong = r#"{"alarms":[{"id":"a","at":"secret title","title":"","body":"","brand":"","label":"","target":{"brand":"","share":""}}],"digests":[],"texts":{"open":"","openHome":"","many":"","snooze":""}}"#;
        let e = crate::parse_json::<Plan>(wrong).unwrap_err();
        assert!(e.starts_with("Data, line 1"), "{e}");
        assert!(!e.contains("secret"), "{e}");
        assert!(serde_json::from_str::<Plan>(wrong).unwrap_err().to_string().contains("secret"), "serde's own message quotes the value");
    }

    #[test]
    fn same_list_twice_shows_once() {
        let mut s = Schedule::new(T0);
        let list = vec![alarm("a#due", T0 + 2 * MIN, "Initech", "X", "a")];
        s.set(plan(list.clone()));
        assert_eq!(s.next(), Some(T0 + 2 * MIN));
        assert_eq!(s.take(T0 + MIN), None);
        let t = s.take(T0 + 2 * MIN + 300).unwrap();
        assert_eq!((t.title.as_str(), t.action.as_str(), t.target.clone()), ("title a#due", "Aç", Some(Target { brand: "initech".into(), share: "a".into() })));
        s.set(plan(list));
        assert_eq!(s.take(T0 + 3 * MIN), None);
        assert_eq!(s.next(), None);
    }

    #[test]
    fn alarms_before_launch_are_not_shown() {
        let mut s = Schedule::new(T0);
        s.set(plan(vec![alarm("a#due", T0 - 30 * MIN, "Initech", "X", "a"), alarm("a#reminder", T0, "Initech", "X", "a")]));
        assert_eq!(s.take(T0 + MIN), None);
    }

    #[test]
    fn alarm_due_before_the_first_list_still_shows() {
        let mut s = Schedule::new(T0);
        assert_eq!(s.take(T0 + 2 * MIN), None);
        s.set(plan(vec![alarm("a#due", T0 + MIN, "Initech", "X", "a")]));
        assert_eq!(s.take(T0 + 2 * MIN).map(|t| t.ids), Some(vec!["a#due".to_string()]));
    }

    #[test]
    fn same_minute_is_one_toast_grouped_by_brand() {
        let mut s = Schedule::new(T0);
        s.set(plan(vec![
            alarm("p1#due", T0 + MIN, "Initech", "X", "p1"),
            alarm("p2#due", T0 + MIN, "Initech", "Instagram Reels", "p2"),
            alarm("g1#due", T0 + MIN, "Gece Dosyası", "TikTok", "g1"),
        ]));
        let t = s.take(T0 + MIN).unwrap();
        assert_eq!(t.title, "3 paylaşımın saati geldi");
        assert_eq!(t.body, "Initech: X, Instagram Reels. Gece Dosyası: TikTok.");
        assert_eq!((t.action.as_str(), t.target), ("Ana sayfayı aç", None));
    }

    #[test]
    fn missed_while_asleep_is_one_toast_and_a_share_counts_once() {
        let mut s = Schedule::new(T0);
        s.set(plan(vec![
            alarm("a#due", T0 + MIN, "Initech", "X", "a"),
            alarm("b#due", T0 + 10 * MIN, "Initech", "TikTok", "b"),
            alarm("a#reminder", T0 + 31 * MIN, "Initech", "X", "a"),
            alarm("c#due", T0 + 90 * MIN, "Initech", "Pinterest", "c"),
        ]));
        let t = s.take(T0 + 40 * MIN).unwrap();
        assert_eq!(t.ids, vec!["a#reminder".to_string(), "b#due".to_string()]);
        assert_eq!((t.title.as_str(), t.body.as_str()), ("2 paylaşımın saati geldi", "Initech: X, TikTok."));
        assert_eq!(t.at, T0 + 31 * MIN);
        assert_eq!(s.next(), Some(T0 + 90 * MIN));
    }

    #[test]
    fn one_share_due_and_reminded_in_one_look_is_a_single_toast() {
        let mut s = Schedule::new(T0);
        s.set(plan(vec![alarm("a#due", T0 + MIN, "Initech", "X", "a"), alarm("a#reminder", T0 + 31 * MIN, "Initech", "X", "a")]));
        let t = s.take(T0 + 40 * MIN).unwrap();
        assert_eq!((t.ids, t.title, t.action), (vec!["a#reminder".to_string()], "title a#reminder".to_string(), "Aç".to_string()));
    }

    #[test]
    fn a_new_list_replaces_the_old_one() {
        let mut s = Schedule::new(T0);
        s.set(plan(vec![alarm("a#due", T0 + MIN, "Initech", "X", "a")]));
        s.set(plan(vec![])); // share marked done or notifications turned off
        assert_eq!(s.take(T0 + 2 * MIN), None);
        assert_eq!(s.next(), None);
    }

    #[test]
    fn clock_going_back_does_not_repeat() {
        let mut s = Schedule::new(T0);
        s.set(plan(vec![alarm("a#due", T0 + MIN, "Initech", "X", "a")]));
        assert!(s.take(T0 + MIN).is_some());
        assert_eq!(s.take(T0 - 10 * MIN), None);
        assert_eq!(s.take(T0 + 2 * MIN), None);
    }

    #[test]
    fn xml_escapes_text() {
        for c in ["\u{1F514}", "a", "\"", "&"] {
            let long = toast_xml(&c.repeat(5000), &c.repeat(5000), Some(("Open Postbell", "Remind me in 15 minutes")));
            assert!(long.encode_utf16().count() * 2 < 5 * 1024 && long.contains("\u{2026}</text>"), "{c}: {} bytes", long.encode_utf16().count() * 2);
            assert!(!long.contains("&am\u{2026}") && !long.contains("&quo\u{2026}"), "never cut inside an escape");
        }
        let x = toast_xml("Saati geldi: @a · X", "Tom & Jerry <\"'>", Some(("Aç", "Ertele")));
        assert!(x.contains("<text>Saati geldi: @a · X</text><text>Tom &amp; Jerry &lt;&quot;&apos;&gt;</text>"));
        assert!(x.contains("content=\"Aç\""));
    }

    #[test]
    fn xml_drops_characters_xml_forbids() {
        // An invisible control character must not drop the toast; tab, newlines and other planes stay.
        let x = toast_xml("a\u{0}b\u{1}c\u{8}d\u{B}e\u{C}f\u{1F}g\u{FFFE}h\u{FFFF}i", "1\t2\n3\r4 \u{D7FF}\u{E000}\u{FFFD}🐶", Some(("Aç\u{7}", "Ertele")));
        assert!(x.contains("<text>abcdefghi</text><text>1\t2\n3\r4 \u{D7FF}\u{E000}\u{FFFD}🐶</text>"), "{x}");
        assert!(x.contains("content=\"Aç\""));
    }

    #[test]
    fn notice_has_no_button() {
        let x = toast_xml("Postbell arka planda çalışıyor", "Kapatmak için simgedeki menüden Çık'ı seç.", None);
        assert!(x.contains("<text>Postbell arka planda çalışıyor</text><text>Kapatmak için simgedeki menüden Çık&apos;ı seç.</text>"), "{x}");
        assert!(!x.contains("<actions>"));
    }

    #[test]
    fn a_snoozed_toast_comes_back_only_for_posts_still_waiting() {
        let mut s = Schedule::new(T0);
        s.set(plan(vec![alarm("a#due", T0 + MIN, "Initech", "X", "a"), alarm("b#due", T0 + MIN, "Initech", "TikTok", "b")]));
        let t = s.take(T0 + MIN).unwrap();
        assert_eq!(t.snooze, "15 dk ertele");
        s.snooze(t.clone(), T0 + 16 * MIN);
        assert_eq!(s.next(), Some(T0 + 16 * MIN));
        assert_eq!(s.take(T0 + 10 * MIN), None);
        // «b» was marked meanwhile; «a» still waits, so the toast comes back once.
        s.set(plan(vec![alarm("a#due", T0 + MIN, "Initech", "X", "a")]));
        let again = s.take(T0 + 16 * MIN).unwrap();
        assert_eq!((again.title.as_str(), again.at), (t.title.as_str(), T0 + 16 * MIN));
        assert_eq!(s.take(T0 + 17 * MIN), None);
        // Both marked: a snoozed toast stays quiet.
        s.snooze(again, T0 + 30 * MIN);
        s.set(plan(vec![]));
        assert_eq!(s.take(T0 + 31 * MIN), None);
    }

    #[test]
    fn the_snooze_button_carries_its_own_argument() {
        let x = toast_xml("t", "b", Some(("Aç", "15 dk ertele")));
        assert!(x.contains("content=\"Aç\" arguments=\"open\""), "{x}");
        assert!(x.contains("content=\"15 dk ertele\" arguments=\"snooze\""), "{x}");
    }
}
