//! Startup marks for `pnpm run perf:tauri` (plan Phase Δ).
//!
//! The webview can only time what happens after its own navigation. Everything
//! before that — process start, Tauri context build, `setup()`, the vector
//! store load, the GTK/webview creation — needs a native clock. This module
//! prints one line per mark to stderr:
//!
//! ```text
//! [perf-native] {"name":"native:run-enter","ms":12.345,"epoch":1765000000123.456}
//! ```
//!
//! `epoch` is wall-clock milliseconds since the Unix epoch, so the harness can
//! line the native marks up with the process spawn time it recorded and with
//! `performance.timeOrigin` of the webview. `ms` is the same instant relative
//! to `init()`, for reading the log by hand.
//!
//! Output is off unless `DATATEX_PERF_NATIVE=1`: a normal release run prints
//! nothing and does no clock work beyond one `Instant` at startup.

use std::sync::OnceLock;
use std::time::{Instant, SystemTime, UNIX_EPOCH};

static ENABLED: OnceLock<bool> = OnceLock::new();
static START: OnceLock<Instant> = OnceLock::new();
static BASE_EPOCH_MS: OnceLock<f64> = OnceLock::new();

pub fn enabled() -> bool {
    *ENABLED.get_or_init(|| std::env::var("DATATEX_PERF_NATIVE").as_deref() == Ok("1"))
}

fn epoch_ms() -> f64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|elapsed| elapsed.as_secs_f64() * 1000.0)
        .unwrap_or(0.0)
}

/// Fixes the native clock. Call it as the first statement of `main()`.
pub fn init() {
    let now = Instant::now();
    let _ = START.set(now);
    let start_epoch = epoch_ms();
    let _ = BASE_EPOCH_MS.set(start_epoch);
    if enabled() {
        eprintln!(
            "[perf-native] {{\"name\":\"native:process-init\",\"ms\":0.000,\"epoch\":{:.3}}}",
            start_epoch
        );
    }
}

/// Emits one mark. No output, and almost no work, unless enabled.
pub fn mark(name: &str) {
    if !enabled() {
        return;
    }
    let start = *START.get_or_init(Instant::now);
    let base = *BASE_EPOCH_MS.get_or_init(epoch_ms);
    let ms = start.elapsed().as_secs_f64() * 1000.0;
    eprintln!(
        "[perf-native] {{\"name\":\"{}\",\"ms\":{:.3},\"epoch\":{:.3}}}",
        name,
        ms,
        base + ms
    );
}
