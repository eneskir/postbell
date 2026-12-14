use serde::Deserialize;
use std::path::Path;

/// The language of the texts the shell writes itself: setup's window title and the message boxes shown when no window opens.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Language {
    EnUs,
    EnGb,
    Tr,
    De,
    Es,
    Fr,
    PtBr,
}

const ALL: [Language; 7] = [Language::EnUs, Language::EnGb, Language::Tr, Language::De, Language::Es, Language::Fr, Language::PtBr];

impl Language {
    /// `UiLanguage` in `src/core/language.ts`.
    pub fn tag(self) -> &'static str {
        match self {
            Language::EnUs => "en-US",
            Language::EnGb => "en-GB",
            Language::Tr => "tr",
            Language::De => "de",
            Language::Es => "es",
            Language::Fr => "fr",
            Language::PtBr => "pt-BR",
        }
    }

    fn of_tag(tag: &str) -> Option<Self> {
        ALL.into_iter().find(|l| l.tag() == tag)
    }
}

/// Must match `resolveLanguage` in `src/core/language.ts`: a chosen language holds; otherwise Windows' first language
/// decides by its base (any Portuguese reads Brazil's), British English is the UK style, and anything else US English.
pub fn resolve(setting: Option<&str>, windows: &[String]) -> Language {
    if let Some(chosen) = setting.and_then(Language::of_tag) {
        return chosen;
    }
    let first = windows.first().map(|l| l.to_lowercase()).unwrap_or_default();
    let mut parts = first.split('-');
    match (parts.next(), parts.next()) {
        (Some("tr"), _) => Language::Tr,
        (Some("de"), _) => Language::De,
        (Some("es"), _) => Language::Es,
        (Some("fr"), _) => Language::Fr,
        (Some("pt"), _) => Language::PtBr,
        (Some("en"), Some("gb")) => Language::EnGb,
        _ => Language::EnUs,
    }
}

#[derive(Deserialize)]
struct StoreHead {
    settings: Option<SettingsHead>,
}

#[derive(Deserialize)]
struct SettingsHead {
    language: Option<String>,
}

/// `settings.language` of a store file's text; an older or unreadable store has none.
fn setting_of(store: &str) -> Option<String> {
    serde_json::from_str::<StoreHead>(store).ok()?.settings?.language
}

/// The language the interface would choose: the store's setting, or Windows' language when no store is there to read.
pub fn current(store: Option<&Path>) -> Language {
    let setting = store.and_then(|s| std::fs::read_to_string(s).ok()).as_deref().and_then(setting_of);
    resolve(setting.as_deref(), &crate::setup_win::user_languages())
}

pub struct Messages {
    pub setup_title: &'static str,
    pub uninstall_title: &'static str,
    pub relaunch_failed: &'static str,
    pub webview_missing: &'static str,
    pub folders_missing: &'static str,
}

const EN: Messages = Messages {
    setup_title: "Postbell setup",
    uninstall_title: "Uninstall Postbell",
    relaunch_failed: "Postbell couldn't be uninstalled: its temporary copy didn't start.",
    webview_missing: "Postbell couldn't open its window. Microsoft Edge WebView2 Runtime may not be installed.\n\nOpen the download page?",
    folders_missing: "Windows' known folders couldn't be read",
};

const TR: Messages = Messages {
    setup_title: "Postbell kurulumu",
    uninstall_title: "Postbell'i kaldır",
    relaunch_failed: "Postbell kaldırılamadı: geçici kopya açılmadı.",
    webview_missing: "Postbell'in penceresi açılamadı. Microsoft Edge WebView2 Runtime kurulu olmayabilir.\n\nİndirme sayfası açılsın mı?",
    folders_missing: "Windows'un bilinen klasörleri okunamadı",
};

const DE: Messages = Messages {
    setup_title: "Postbell einrichten",
    uninstall_title: "Postbell deinstallieren",
    relaunch_failed: "Postbell konnte nicht deinstalliert werden: Die temporäre Kopie ist nicht gestartet.",
    webview_missing: "Postbell konnte sein Fenster nicht öffnen. Die Microsoft Edge WebView2 Runtime ist möglicherweise nicht installiert.\n\nDownloadseite öffnen?",
    folders_missing: "Die bekannten Ordner von Windows konnten nicht gelesen werden",
};

const ES: Messages = Messages {
    setup_title: "Instalación de Postbell",
    uninstall_title: "Desinstalar Postbell",
    relaunch_failed: "No se pudo desinstalar Postbell: su copia temporal no se inició.",
    webview_missing: "Postbell no pudo abrir su ventana. Puede que Microsoft Edge WebView2 Runtime no esté instalado.\n\n¿Abrir la página de descarga?",
    folders_missing: "No se pudieron leer las carpetas conocidas de Windows",
};

const FR: Messages = Messages {
    setup_title: "Installation de Postbell",
    uninstall_title: "Désinstaller Postbell",
    relaunch_failed: "Impossible de désinstaller Postbell : sa copie temporaire n'a pas démarré.",
    webview_missing: "Postbell n'a pas pu ouvrir sa fenêtre. Microsoft Edge WebView2 Runtime n'est peut-être pas installé.\n\nOuvrir la page de téléchargement ?",
    folders_missing: "Impossible de lire les dossiers connus de Windows",
};

const PT_BR: Messages = Messages {
    setup_title: "Instalação do Postbell",
    uninstall_title: "Desinstalar o Postbell",
    relaunch_failed: "Não foi possível desinstalar o Postbell: a cópia temporária não iniciou.",
    webview_missing: "O Postbell não conseguiu abrir a janela. Talvez o Microsoft Edge WebView2 Runtime não esteja instalado.\n\nAbrir a página de download?",
    folders_missing: "Não foi possível ler as pastas conhecidas do Windows",
};

/// No date or time is written here, so both Englishes share one text.
pub fn messages(language: Language) -> &'static Messages {
    match language {
        Language::Tr => &TR,
        Language::De => &DE,
        Language::Es => &ES,
        Language::Fr => &FR,
        Language::PtBr => &PT_BR,
        Language::EnUs | Language::EnGb => &EN,
    }
}

/// A message box's text: what happened, then the error code and its detail for a bug report.
pub fn boxed(text: &str, code: &str, detail: &str) -> String {
    format!("{text}\n\n{code}: {detail}")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn list(tags: &[&str]) -> Vec<String> {
        tags.iter().map(|t| t.to_string()).collect()
    }

    #[test]
    fn windows_first_language_decides_as_in_the_interface() {
        // The cases of `src/core/language.test.ts`.
        assert_eq!(resolve(None, &list(&["tr", "en", "en-GB", "en-US"])), Language::Tr);
        assert_eq!(resolve(None, &list(&["TR-tr"])), Language::Tr);
        assert_eq!(resolve(None, &list(&["en-GB", "tr"])), Language::EnGb);
        assert_eq!(resolve(None, &list(&["en-gb"])), Language::EnGb);
        assert_eq!(resolve(None, &list(&["en-US"])), Language::EnUs);
        assert_eq!(resolve(None, &list(&["en"])), Language::EnUs);
        assert_eq!(resolve(None, &list(&["de-DE", "tr"])), Language::De);
        assert_eq!(resolve(None, &list(&["es-MX"])), Language::Es);
        assert_eq!(resolve(None, &list(&["fr-CA"])), Language::Fr);
        assert_eq!(resolve(None, &list(&["pt-PT"])), Language::PtBr);
        assert_eq!(resolve(None, &list(&["it-IT", "de"])), Language::EnUs);
        assert_eq!(resolve(None, &[]), Language::EnUs);
        assert_eq!(resolve(Some("system"), &list(&["tr"])), Language::Tr);
        assert_eq!(resolve(Some("it"), &list(&["tr"])), Language::Tr);
    }

    #[test]
    fn a_chosen_language_holds_whatever_windows_says() {
        for l in ALL {
            assert_eq!(resolve(Some(l.tag()), &list(&["tr"])), l);
            assert_eq!(resolve(Some(l.tag()), &list(&["en-GB"])), l);
        }
    }

    #[test]
    fn the_setting_is_read_from_a_store_and_missing_in_an_old_or_broken_one() {
        assert_eq!(setting_of(r#"{"version":6,"brands":[],"settings":{"language":"en-GB","closeToTray":true}}"#).as_deref(), Some("en-GB"));
        assert_eq!(setting_of(r#"{"version":6,"settings":{"language":"system"}}"#).as_deref(), Some("system"));
        assert_eq!(setting_of(r#"{"version":4,"settings":{}}"#), None);
        assert_eq!(setting_of(r#"{"version":1}"#), None);
        assert_eq!(setting_of(r#"{"settings":{"language":7}}"#), None);
        assert_eq!(setting_of("{"), None);
        assert_eq!(setting_of(""), None);
    }

    #[test]
    fn a_store_decides_the_language_of_the_shell_texts() {
        let dir = crate::test_dir::TestDir::new("language");
        let store = dir.join("store.json");
        std::fs::write(&store, r#"{"version":6,"settings":{"language":"en-GB"}}"#).unwrap();
        assert_eq!(current(Some(&store)), Language::EnGb);
        std::fs::write(&store, r#"{"version":6,"settings":{"language":"tr"}}"#).unwrap();
        assert_eq!(current(Some(&store)), Language::Tr);
        assert_eq!(messages(current(Some(&store))).setup_title, "Postbell kurulumu");
    }

    #[test]
    fn a_box_names_what_happened_and_the_code_in_both_languages() {
        assert_eq!(
            boxed(messages(Language::Tr).webview_missing, "WINDOW_CREATE_FAILED", "no runtime"),
            "Postbell'in penceresi açılamadı. Microsoft Edge WebView2 Runtime kurulu olmayabilir.\n\nİndirme sayfası açılsın mı?\n\nWINDOW_CREATE_FAILED: no runtime"
        );
        assert_eq!(
            boxed(messages(Language::EnGb).webview_missing, "WINDOW_CREATE_FAILED", "no runtime"),
            "Postbell couldn't open its window. Microsoft Edge WebView2 Runtime may not be installed.\n\nOpen the download page?\n\nWINDOW_CREATE_FAILED: no runtime"
        );
        assert_eq!(
            boxed(messages(Language::Tr).relaunch_failed, "UNINSTALL_RELAUNCH_FAILED", "denied"),
            "Postbell kaldırılamadı: geçici kopya açılmadı.\n\nUNINSTALL_RELAUNCH_FAILED: denied"
        );
        assert_eq!(
            boxed(messages(Language::EnUs).relaunch_failed, "UNINSTALL_RELAUNCH_FAILED", "denied"),
            "Postbell couldn't be uninstalled: its temporary copy didn't start.\n\nUNINSTALL_RELAUNCH_FAILED: denied"
        );
    }

    #[test]
    fn both_englishes_share_the_text_and_every_message_is_written() {
        assert_eq!(messages(Language::EnUs).setup_title, "Postbell setup");
        assert_eq!(messages(Language::EnGb).uninstall_title, "Uninstall Postbell");
        assert_eq!(messages(Language::Tr).uninstall_title, "Postbell'i kaldır");
        for m in [&EN, &TR] {
            for text in [m.setup_title, m.uninstall_title, m.relaunch_failed, m.webview_missing, m.folders_missing] {
                assert!(!text.trim().is_empty());
            }
        }
        assert!(EN.webview_missing.ends_with('?') && TR.webview_missing.ends_with('?'), "the box asks yes or no");
    }
}
