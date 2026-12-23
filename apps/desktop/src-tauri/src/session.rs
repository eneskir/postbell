//! The weekly session: the main window turned into a small one that stays above the browser, and back.

use std::sync::Mutex;

use tauri::{AppHandle, LogicalSize, Manager, PhysicalPosition, PhysicalSize, State, WebviewWindow};

use crate::store::PortErr;

const SIZE: LogicalSize<f64> = LogicalSize::new(400.0, 720.0);
const MIN: LogicalSize<f64> = LogicalSize::new(400.0, 560.0);
const MARGIN: f64 = 16.0;

/// Where the window was before the session; none while there is no session.
#[derive(Default)]
pub struct Session(Mutex<Option<Before>>);

#[derive(Clone, Copy)]
struct Before {
    maximized: bool,
    size: PhysicalSize<u32>,
    position: PhysicalPosition<i32>,
}

fn failed(e: tauri::Error) -> PortErr {
    PortErr::new("SESSION_WINDOW", e)
}

/// Starting twice keeps the first place, and ending without a session changes nothing, so a page loaded again can always
/// ask for the window it needs.
#[tauri::command]
pub fn session_window(app: AppHandle, on: bool, session: State<Session>) -> Result<(), PortErr> {
    let w = app.get_webview_window("main").ok_or_else(|| PortErr::new("SESSION_WINDOW", "WINDOW_MISSING"))?;
    let mut before = session.0.lock().map_err(|_| PortErr::new("SESSION_WINDOW", "locked"))?;
    match (on, *before) {
        (true, None) => {
            let maximized = w.is_maximized().map_err(failed)?;
            if maximized {
                w.unmaximize().map_err(failed)?;
            }
            *before = Some(Before { maximized, size: w.inner_size().map_err(failed)?, position: w.outer_position().map_err(failed)? });
            shrink(&w).map_err(failed)
        }
        (false, Some(b)) => {
            *before = None;
            grow(&app, &w, b).map_err(failed)
        }
        _ => Ok(()),
    }
}

/// To the right edge of the screen the window is on, clear of the page the browser shows.
fn shrink(w: &WebviewWindow) -> tauri::Result<()> {
    w.set_min_size(Some(MIN))?;
    w.set_size(SIZE)?;
    if let Some(m) = w.current_monitor()? {
        let (area, scale) = (m.work_area(), m.scale_factor());
        let size: PhysicalSize<i32> = SIZE.to_physical(scale);
        let margin = (MARGIN * scale) as i32;
        let x = area.position.x + area.size.width as i32 - size.width - margin;
        let y = area.position.y + (area.size.height as i32 - size.height).max(0) / 2;
        w.set_position(PhysicalPosition::new(x.max(area.position.x), y))?;
    }
    w.set_always_on_top(true)
}

fn grow(app: &AppHandle, w: &WebviewWindow, b: Before) -> tauri::Result<()> {
    w.set_always_on_top(false)?;
    let min = app.config().app.windows.first().and_then(|c| Some(LogicalSize::new(c.min_width?, c.min_height?)));
    w.set_min_size(min)?;
    w.set_size(b.size)?;
    w.set_position(b.position)?;
    if b.maximized {
        w.maximize()?;
    }
    Ok(())
}
