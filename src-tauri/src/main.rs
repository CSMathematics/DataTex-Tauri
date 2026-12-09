// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // WebKit's DMABUF renderer costs ~40 ms of startup, ~40 % of the editor's
    // first paint and ~265 MB of RSS on this stack, with the same picture on
    // screen (PERF.md, 2026-12-09). Use the shared-memory path instead.
    // `DATATEX_WEBKIT_DMABUF=1` keeps the old path for an A/B, and an explicit
    // WEBKIT_DISABLE_DMABUF_RENDERER from the environment always wins.
    let force_dmabuf = std::env::var("DATATEX_WEBKIT_DMABUF").as_deref() == Ok("1");
    if !force_dmabuf && std::env::var_os("WEBKIT_DISABLE_DMABUF_RENDERER").is_none() {
        std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
    }
    // The native perf clock must start before any other work.
    datatex_v2_lib::perf_native::init();
    datatex_v2_lib::run()
}
