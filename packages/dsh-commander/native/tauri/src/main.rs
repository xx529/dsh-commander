//! DSH Commander 原生壳（Tauri 2）。
//!
//! 由 Host 插件 spawn，加载 Host 提供的 `/commander/window` 页面，提供：
//! - 透明无边框置顶的悬浮球窗口（56×56 ↔ 面板 420×660 同窗两态）
//! - 全局热键（默认 Option+Space）
//! - 位置持久化、父进程看门狗
//! - 与 Host 的 stdio NDJSON 控制帧（契约：docs/architecture/native-shell-contract.md §3）
//!
//! stdout 只走协议帧；诊断日志一律 stderr。

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::collections::HashMap;
use std::env;
use std::fs;
use std::io::{BufRead, Write};
use std::path::PathBuf;
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, OnceLock};
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

const PROTOCOL: u32 = 1;
const BALL_SIZE: f64 = 76.0;
const EDGE_MARGIN: f64 = 8.0;
const TOP_MARGIN: f64 = 28.0;
/// 常驻球窗口（与历史版本同名，位置文件/集合行为不变）。
const BALL_LABEL: &str = "main";
/// 独立面板窗口：打开面板时显示，收起时隐藏；球窗口始终保留。
const PANEL_LABEL: &str = "panel";
const PANEL_WIDTH: f64 = 420.0;
const PANEL_HEIGHT: f64 = 660.0;
/// 独立气泡窗口：click-through、不抢焦点；只在指挥官忙碌/完成时出现。
/// 高度按「最多 5 行」预留（pill 100 + 上下 12 内边距），气泡在其中顶/底对齐。
const BUBBLE_LABEL: &str = "bubble";
const BUBBLE_WIDTH: f64 = 336.0;
const BUBBLE_HEIGHT: f64 = 124.0;
/// 空态快捷气泡高度：无待处理卡且无计数时只保留输入条（由 set_bubble_height 应用）。
const BUBBLE_QUICK_MIN_HEIGHT: f64 = 76.0;
/// 展开卡态：同一 bubble 窗放大到 380×520；不是新窗口。
const BUBBLE_CARD_WIDTH: f64 = 380.0;
const BUBBLE_CARD_HEIGHT: f64 = 520.0;
/// 提问 peek 需要题干 + 选项 + 操作，124 不够；仅在 active 卡是提问时加高。
const BUBBLE_QUESTION_HEIGHT: f64 = 190.0;
/// 多卡平铺窗口的最大高度；超过后内部滚动，避免遮挡屏幕。
const BUBBLE_STACK_MAX_HEIGHT: f64 = 1200.0;
/// 气泡窗相对球窗的垂直偏移：球心在球窗内是 38（76 高、球体 60），
/// pill 1 行中心在气泡窗内是 34（12 内边距 + 44/2）→ 偏移 = 38 - 34 = 4。
/// 顶锚定：气泡窗顶 = 球窗顶 + 4；底锚定：气泡窗底 = 球窗底 - 4。
const BUBBLE_BALL_INSET: f64 = 4.0;
/// 悬停多久自动唤起快捷输入。用户预期“悬停就出来”，120ms 只用于过滤快速划过。
const QUICK_HOVER_MS: u64 = 120;
/// 球体直径 60px（76 窗口 - 8px inset ×2），命中半径 30px。
const BALL_RADIUS: f64 = BALL_SIZE / 2.0 - 8.0;

// ---------------------------------------------------------------- 环境与状态

#[derive(Clone, Debug)]
struct Config {
    window_url: String,
    parent_pid: u32,
    state_dir: PathBuf,
    hotkey: String,
    theme: String,
    locale: String,
    verbose: bool,
}

impl Config {
    fn from_env() -> Option<Self> {
        let window_url = env::var("DSH_COMMANDER_WINDOW_URL").ok()?;
        if window_url.trim().is_empty() {
            return None;
        }
        let parent_pid = env::var("DSH_COMMANDER_PARENT_PID")
            .ok()
            .and_then(|value| value.parse::<u32>().ok())
            .unwrap_or(0);
        let state_dir = env::var("DSH_COMMANDER_STATE_DIR")
            .ok()
            .filter(|value| !value.trim().is_empty())
            .map(PathBuf::from)
            .unwrap_or_else(default_state_dir);
        Some(Self {
            window_url,
            parent_pid,
            state_dir,
            hotkey: env::var("DSH_COMMANDER_HOTKEY").unwrap_or_else(|_| "Alt+Space".into()),
            theme: env::var("DSH_COMMANDER_THEME").unwrap_or_else(|_| "follow".into()),
            locale: env::var("DSH_COMMANDER_LOCALE").unwrap_or_else(|_| "zh".into()),
            verbose: env::var("DSH_COMMANDER_LOG").map(|value| value == "1").unwrap_or(false),
        })
    }
}

impl Config {
    fn log(&self, message: &str) {
        if self.verbose {
            eprintln!("[commander-shell] {message}");
        }
    }
}

fn default_state_dir() -> PathBuf {
    let home = env::var("HOME").unwrap_or_else(|_| ".".into());
    PathBuf::from(home).join(".dsh").join("commander").join("native")
}

struct AppState {
    config: Config,
    panel_open: AtomicBool,
    /// 面板窗口页面是否加载完成；未完成时 set_mode 不 show（由 on_page_load 补显示）。
    panel_ready: AtomicBool,
    /// 打开看板时面板页还没加载完的列定位，on_page_load 后补发。
    pending_board: Mutex<Option<String>>,
    /// 气泡窗口页面是否加载完成、当前是否有活动、是否正在被展示。
    bubble_ready: AtomicBool,
    bubble_active: AtomicBool,
    /// 页面未就绪时收到的悬停唤起请求，ready 后补弹。
    quick_pending: AtomicBool,
    /// 球悬停高亮 + 停留 120ms 自动唤起快捷输入。
    ball_hover: AtomicBool,
    quick_open: AtomicBool,
    /// 最近一次显式气泡模式：status | attention | card | quick。
    /// status 保持 click-through；attention/card/quick 可交互；card/quick 可聚焦。
    bubble_mode: Mutex<&'static str>,
    /// 光标离开过球之后才重新允许自动唤起，避免关掉输入后原地反复弹。
    quick_armed: AtomicBool,
    hover_since: Mutex<Option<Instant>>,
    last_save: Mutex<Instant>,
    /// 球的逻辑坐标：展开面板时记住，收起时原样恢复（否则球会漂到面板左上角）。
    ball_pos: Mutex<Option<(f64, f64)>>,
    /// 本次运行内用户调整过的面板/看板 frame（逻辑坐标），重启不持久化。
    expanded_frames: Mutex<HashMap<&'static str, (f64, f64, f64, f64)>>,
    current_mode: Mutex<&'static str>,
}

#[derive(Serialize, Deserialize, Default, Clone)]
struct SavedWindow {
    /// 逻辑坐标（已除以 scale factor）。
    x: Option<f64>,
    y: Option<f64>,
    panel_open: Option<bool>,
}

// ---------------------------------------------------------------- 协议帧

#[derive(Serialize)]
#[serde(tag = "type", rename_all = "camelCase")]
enum OutFrame {
    #[serde(rename = "hello")]
    Hello {
        protocol: u32,
        platform: String,
        arch: String,
        pid: u32,
        capabilities: Vec<String>,
        hotkey: Option<String>,
    },
    #[serde(rename = "pong")]
    Pong { at: u64 },
    #[serde(rename = "window/visibility")]
    Visibility { visible: bool, panel_open: bool, focused: bool },
    #[serde(rename = "window/bounds")]
    Bounds { x: i32, y: i32, width: u32, height: u32, scale: f64 },
    #[serde(rename = "log")]
    Log { level: String, message: String },
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
enum InFrame {
    #[serde(rename = "ready")]
    Ready {
        #[serde(default)]
        origin: Option<String>,
        #[serde(default)]
        theme: Option<String>,
        #[serde(default)]
        locale: Option<String>,
        #[serde(default)]
        entry_pos: Option<NormalizedPoint>,
        #[serde(default)]
        hotkey: Option<String>,
    },
    #[serde(rename = "ping")]
    Ping { #[serde(default)] at: u64 },
    #[serde(rename = "shutdown")]
    Shutdown,
}

#[derive(Deserialize, Clone, Copy)]
struct NormalizedPoint {
    x: f64,
    y: f64,
}

fn stdout_handle() -> &'static Mutex<std::io::Stdout> {
    static OUT: OnceLock<Mutex<std::io::Stdout>> = OnceLock::new();
    OUT.get_or_init(|| Mutex::new(std::io::stdout()))
}

fn send(frame: &OutFrame) {
    let Ok(line) = serde_json::to_string(frame) else { return };
    if let Ok(mut handle) = stdout_handle().lock() {
        let _ = writeln!(handle, "{line}");
        let _ = handle.flush();
    }
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis() as u64)
        .unwrap_or(0)
}

// ---------------------------------------------------------------- 主入口

fn acquire_instance_lock(config: &Config) -> bool {
    let path = config.state_dir.join("shell.pid");
    if let Ok(text) = fs::read_to_string(&path) {
        if let Ok(pid) = text.trim().parse::<i32>() {
            if pid > 0 && unsafe { libc::kill(pid, 0) } == 0 {
                return false;
            }
        }
    }
    let _ = fs::create_dir_all(&config.state_dir);
    let _ = fs::write(&path, std::process::id().to_string());
    true
}

fn main() {
    let Some(config) = Config::from_env() else {
        eprintln!("[commander-shell] missing DSH_COMMANDER_WINDOW_URL; refusing to start");
        std::process::exit(2);
    };
    if !acquire_instance_lock(&config) {
        eprintln!("[commander-shell] another shell instance is already running; exiting");
        std::process::exit(0);
    }
    config.log("starting");
    let state = AppState {
        config: config.clone(),
        panel_open: AtomicBool::new(false),
        panel_ready: AtomicBool::new(false),
        pending_board: Mutex::new(None),
        bubble_ready: AtomicBool::new(false),
        bubble_active: AtomicBool::new(false),
        quick_pending: AtomicBool::new(false),
        ball_hover: AtomicBool::new(false),
        quick_open: AtomicBool::new(false),
        bubble_mode: Mutex::new("status"),
        quick_armed: AtomicBool::new(true),
        hover_since: Mutex::new(None),
        last_save: Mutex::new(Instant::now() - Duration::from_secs(5)),
        ball_pos: Mutex::new(None),
        expanded_frames: Mutex::new(HashMap::new()),
        current_mode: Mutex::new("ball"),
    };
    let setup_config = config.clone();
    let result = tauri::Builder::default()
        .manage(state)
        .plugin(build_hotkey_plugin())
        .setup(move |app| {
            #[cfg(target_os = "macos")]
            app.set_activation_policy(tauri::ActivationPolicy::Accessory);
            create_window(app, &setup_config)?;
            if let Err(error) = create_panel_window(app, &setup_config) {
                setup_config.log(&format!("panel window creation failed: {error}"));
            }
            if let Err(error) = create_bubble_window(app, &setup_config) {
                setup_config.log(&format!("bubble window creation failed: {error}"));
            }
            #[cfg(target_os = "macos")]
            spawn_hover_watcher(app.handle().clone());
            register_hotkey(app, &setup_config);
            spawn_stdin_reader(app.handle().clone());
            spawn_parent_watchdog(app.handle().clone(), setup_config.parent_pid);
            send(&OutFrame::Hello {
                protocol: PROTOCOL,
                platform: env::consts::OS.to_string(),
                arch: env::consts::ARCH.to_string(),
                pid: std::process::id(),
                capabilities: vec!["ball".into(), "panel".into(), "bubble".into(), "hotkey".into(), "panel-window".into()],
                hotkey: Some(setup_config.hotkey.clone()),
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![set_mode, set_bubble, set_bubble_mode, set_bubble_stack, set_quick_input, set_ball_unread, open_session_window, open_external, open_board, set_bubble_height, quit])
        .run(tauri::generate_context!());
    if let Err(error) = result {
        eprintln!("[commander-shell] fatal: {error}");
        std::process::exit(1);
    }
}

fn build_hotkey_plugin() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    tauri_plugin_global_shortcut::Builder::new()
        .with_handler(|app, _shortcut, event| {
            if event.state() == ShortcutState::Pressed {
                let open = app.state::<AppState>().panel_open.load(Ordering::SeqCst);
                let _ = set_window_mode(app, if open { "ball" } else { "panel" });
            }
        })
        .build()
}

fn register_hotkey(app: &tauri::App, config: &Config) {
    let shortcut = parse_hotkey(&config.hotkey).unwrap_or_else(|| Shortcut::new(Some(Modifiers::ALT), Code::Space));
    if let Err(error) = app.global_shortcut().register(shortcut) {
        config.log(&format!("hotkey {:?} failed: {error}; falling back to Ctrl+Alt+Space", config.hotkey));
        let fallback = Shortcut::new(Some(Modifiers::ALT | Modifiers::CONTROL), Code::Space);
        let _ = app.global_shortcut().register(fallback);
    }
}

fn parse_hotkey(value: &str) -> Option<Shortcut> {
    let normalized = value.trim().to_ascii_lowercase();
    match normalized.as_str() {
        "alt+space" | "option+space" => Some(Shortcut::new(Some(Modifiers::ALT), Code::Space)),
        "ctrl+alt+space" | "control+alt+space" => Some(Shortcut::new(Some(Modifiers::ALT | Modifiers::CONTROL), Code::Space)),
        _ => None,
    }
}

// ---------------------------------------------------------------- 窗口

/// 在窗口 URL 后追加查询参数（token 已在原 URL 里）。
fn with_query(base: &str, extra: &str) -> String {
    let separator = if base.contains('?') { '&' } else { '?' };
    format!("{base}{separator}{extra}")
}

/// 常驻球窗口：透明置顶 76×76（球 60，四周 8px 透明边给高光/rim/hover）；点击只控制面板窗口，自身永不隐藏。
fn create_window(app: &tauri::App, config: &Config) -> tauri::Result<()> {
    let url = with_query(&config.window_url, "role=ball")
        .parse()
        .map_err(|error| tauri::Error::InvalidUrl(error))?;
    let scale = app.primary_monitor().ok().flatten().map(|monitor| monitor.scale_factor()).unwrap_or(1.0);
    // 重启后固定回主屏右下：旧的 window.json 可能指向已断开的外接屏/屏外坐标，
    // 导致球 visible=true 但落在不可见区域。
    let (x, y) = default_ball_position(app, scale);
    let page_app = app.handle().clone();
    let load_app = page_app.clone();
    let window = WebviewWindowBuilder::new(app, BALL_LABEL, WebviewUrl::External(url))
        .title("Commander")
        .inner_size(BALL_SIZE, BALL_SIZE)
        .position(x, y)
        .decorations(false)
        .transparent(true)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .shadow(false)
        .focused(false)
        // 球窗不参与键盘焦点：球是纯指针控件（点击/拖动/悬停），不需要键盘输入。
        // 否则 show() 时 AppKit 会把球窗设为 key，WKWebView 的初始焦点落到球按钮上，
        // 页面此时还没收到过指针输入 → 浏览器按「键盘焦点」处理，画出 :focus-visible 的
        // 2px 蓝环（启动时那圈边框）；鼠标一进窗口焦点被别处拿走，环又消失。
        // tao 的 canBecomeKeyWindow 直接读这个标志，所以球窗永远不会成为 key。
        .focusable(false)
        .accept_first_mouse(true)
        .visible(false)
        .on_page_load(move |_webview, payload| {
            if matches!(payload.event(), tauri::webview::PageLoadEvent::Finished) {
                if let Some(win) = load_app.get_webview_window(BALL_LABEL) {
                    let _ = win.set_shadow(false);
                    let _ = win.show();
                }
                write_window_debug(&load_app, "page-loaded");
            }
        })
        .build()?;
    // 无边框透明窗口不要系统阴影（阴影会在桌面留下半透明色块）。
    let _ = window.set_shadow(false);
    // 跨所有 Space + 全屏应用之上（macOS collectionBehavior + status level）；失败不影响置顶。
    #[cfg(target_os = "macos")]
    keep_above_fullscreen(&window, false);
    write_window_debug(app.handle(), "created");
    if let Ok(mut slot) = app.state::<AppState>().ball_pos.lock() {
        *slot = Some((x, y));
    };
    // 页面加载失败时 on_page_load 不会触发：1.5s 后兜底显示，避免壳永远不可见。
    let fallback = page_app;
    std::thread::spawn(move || {
        for attempt in 0..6 {
            std::thread::sleep(Duration::from_millis(1_000));
            if let Some(win) = fallback.get_webview_window(BALL_LABEL) {
                if !win.is_visible().unwrap_or(false) {
                    let _ = win.show();
                }
                write_window_debug(&fallback, &format!("fallback-{attempt}"));
            }
        }
    });
    let handle = app.handle().clone();
    window.on_window_event(move |event| match event {
        WindowEvent::Moved(_) => {
            update_ball_pos(&handle);
            save_window(&handle);
            if let Some(bubble) = handle.get_webview_window(BUBBLE_LABEL) {
                if bubble.is_visible().unwrap_or(false) {
                    let _ = position_bubble(&handle);
                }
            }
        }
        WindowEvent::Resized(_) => {
            save_window(&handle);
        }
        WindowEvent::Focused(_) => {
            let _ = emit_visibility(&handle);
        }
        WindowEvent::CloseRequested { api, .. } => {
            // 关闭球窗口 = 退出壳，由 Host supervisor 决定是否重启。
            api.prevent_close();
            handle.exit(0);
        }
        _ => {}
    });
    Ok(())
}

/// 面板窗口：页面加载完成前保持隐藏（set_mode 只记录 panel_open），首次打开由 on_page_load 补 show。
fn create_panel_window(app: &tauri::App, config: &Config) -> tauri::Result<()> {
    let url = with_query(&config.window_url, "panel=1&role=panel")
        .parse()
        .map_err(|error| tauri::Error::InvalidUrl(error))?;
    let load_app = app.handle().clone();
    let window = WebviewWindowBuilder::new(app, PANEL_LABEL, WebviewUrl::External(url))
        .title("Commander")
        .inner_size(PANEL_WIDTH, PANEL_HEIGHT)
        .decorations(false)
        .transparent(true)
        .always_on_top(false)
        .skip_taskbar(true)
        .resizable(true)
        .shadow(false)
        .focused(false)
        .accept_first_mouse(true)
        .visible(false)
        .on_page_load(move |_webview, payload| {
            if matches!(payload.event(), tauri::webview::PageLoadEvent::Finished) {
                let ready = load_app.state::<AppState>();
                ready.panel_ready.store(true, Ordering::SeqCst);
                if let Some(win) = load_app.get_webview_window(PANEL_LABEL) {
                    let _ = win.set_shadow(false);
                    if ready.panel_open.load(Ordering::SeqCst) {
                        let _ = win.show();
                        let _ = win.set_focus();
                    }
                }
                // 首开：气泡在页面加载完成前请求了 board；这里补发列定位事件。
                let pending = ready.pending_board.lock().ok().and_then(|mut guard| guard.take());
                if let Some(column) = pending {
                    let _ = load_app.emit_to(PANEL_LABEL, "commander:board-open", column);
                }
                load_app.state::<AppState>().config.log("panel page loaded");
            }
        })
        .build()?;
    let _ = window.set_shadow(false);
    #[cfg(target_os = "macos")]
    enable_all_spaces(&window);
    let handle = app.handle().clone();
    window.on_window_event(move |event| match event {
        WindowEvent::Moved(_) | WindowEvent::Resized(_) => {
            record_expanded_frame(&handle);
        }
        WindowEvent::Focused(_) => {
            let _ = emit_visibility(&handle);
        }
        WindowEvent::CloseRequested { api, .. } => {
            // 关闭面板窗口 = 收起面板；球窗口继续驻留，壳不退出。
            api.prevent_close();
            let _ = set_window_mode(&handle, "ball");
        }
        _ => {}
    });
    Ok(())
}

/// 气泡窗口：独立透明窗，click-through，不抢焦点；页面加载完成前保持隐藏。
fn create_bubble_window(app: &tauri::App, config: &Config) -> tauri::Result<()> {
    let url = with_query(&config.window_url, "role=bubble")
        .parse()
        .map_err(|error| tauri::Error::InvalidUrl(error))?;
    let load_app = app.handle().clone();
    let window = WebviewWindowBuilder::new(app, BUBBLE_LABEL, WebviewUrl::External(url))
        .title("Commander")
        .inner_size(BUBBLE_WIDTH, BUBBLE_HEIGHT)
        .decorations(false)
        .transparent(true)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .shadow(false)
        .focused(false)
        // status 态 click-through 不受影响；attention/card/quick 需要首击就送达页面。
        .accept_first_mouse(true)
        .visible(false)
        .on_page_load(move |_webview, payload| {
            if matches!(payload.event(), tauri::webview::PageLoadEvent::Finished) {
                if let Some(win) = load_app.get_webview_window(BUBBLE_LABEL) {
                    let _ = win.set_shadow(false);
                    let _ = win.set_ignore_cursor_events(true);
                }
                let state = load_app.state::<AppState>();
                state.bubble_ready.store(true, Ordering::SeqCst);
                if state.quick_pending.swap(false, Ordering::SeqCst) {
                    let _ = show_quick_input(&load_app);
                } else {
                    let _ = show_bubble(&load_app);
                }
                state.config.log("bubble page loaded");
            }
        })
        .build()?;
    let _ = window.set_shadow(false);
    let _ = window.set_ignore_cursor_events(true);
    #[cfg(target_os = "macos")]
    keep_above_fullscreen(&window, true);
    let handle = app.handle().clone();
    window.on_window_event(move |event| match event {
        WindowEvent::CloseRequested { api, .. } => {
            api.prevent_close();
            if let Some(win) = handle.get_webview_window(BUBBLE_LABEL) {
                let _ = win.hide();
            }
        }
        _ => {}
    });
    Ok(())
}

/// 在球旁边定位气泡窗：左右贴边翻转；垂直方向默认顶边对齐（气泡向下长），
/// 球贴屏幕下方时翻成底边对齐（气泡向上长），页面据此改 pill 对齐与尾巴位置。
fn position_bubble(app: &AppHandle) -> Result<(), String> {
    let Some(ball) = app.get_webview_window(BALL_LABEL) else { return Ok(()) };
    let Some(bubble) = app.get_webview_window(BUBBLE_LABEL) else { return Ok(()) };
    let Ok(scale) = ball.scale_factor() else { return Ok(()) };
    let Ok(position) = ball.outer_position() else { return Ok(()) };
    let Ok(size) = ball.outer_size() else { return Ok(()) };
    let ball_pos = position.to_logical::<f64>(scale);
    let ball_size = size.to_logical::<f64>(scale);
    let (mx, my, mw, mh) = monitor_logical_rect(&ball, scale).unwrap_or((0.0, 0.0, 1280.0, 800.0));
    let margin = 8.0;
    // 尺寸可能已被 set_bubble_mode 改过（336×124 / 380×520），必须用当前窗口尺寸定位。
    let bubble_size = bubble
        .outer_size()
        .map(|value| value.to_logical::<f64>(scale))
        .unwrap_or(LogicalSize::new(BUBBLE_WIDTH, BUBBLE_HEIGHT));
    let bubble_width = bubble_size.width;
    let bubble_height = bubble_size.height;
    let left_space = ball_pos.x - mx;
    let right_space = mx + mw - (ball_pos.x + ball_size.width);
    let fits_left = left_space >= bubble_width + margin;
    let fits_right = right_space >= bubble_width + margin;
    let prefer_left = ball_pos.x + ball_size.width / 2.0 > mx + mw / 2.0;
    let on_left = if prefer_left { fits_left || !fits_right } else { !fits_right && fits_left };
    let x = if on_left { ball_pos.x - bubble_width } else { ball_pos.x + ball_size.width };
    // 垂直锚定：下方放得下就顶边对齐（向下长），放不下且上方放得下就底边对齐（向上长）；
    // 两边都放不下时仍取顶边对齐，交给 clamp 贴边。
    let below_space = my + mh - ball_pos.y;
    let above_space = ball_pos.y + ball_size.height - my;
    let anchor_top = below_space >= bubble_height + margin || above_space < bubble_height + margin;
    let y = if anchor_top {
        ball_pos.y + BUBBLE_BALL_INSET
    } else {
        ball_pos.y + ball_size.height - bubble_height - BUBBLE_BALL_INSET
    };
    let max_x = (mx + mw - bubble_width - margin).max(mx + margin);
    let max_y = (my + mh - bubble_height - margin).max(my + margin);
    let x = x.clamp(mx + margin, max_x);
    let y = y.clamp(my + margin, max_y);
    bubble
        .set_position(LogicalPosition::new(x, y))
        .map_err(|error| error.to_string())?;
    let _ = app.emit_to(BUBBLE_LABEL, "commander:bubble-side", if on_left { "left" } else { "right" });
    let _ = app.emit_to(
        BUBBLE_LABEL,
        "commander:bubble-anchor",
        if anchor_top { "top" } else { "bottom" },
    );
    Ok(())
}

/// 悬停高亮 + 停留 0.8s 自动唤起快捷输入。
///
/// 光标是否落在球圆内。坐标是 AppKit 屏幕坐标（bottom-left origin，单位 point），
/// frame 是 (x, y, width, height)；多屏/缩放由 AppKit 统一到 point，因此这里不再除 scale。
fn point_in_ball(mouse_x: f64, mouse_y: f64, frame: (f64, f64, f64, f64)) -> bool {
    let (x, y, width, height) = frame;
    let cx = x + width / 2.0;
    let cy = y + height / 2.0;
    (mouse_x - cx).powi(2) + (mouse_y - cy).powi(2) <= BALL_RADIUS * BALL_RADIUS
}

/// 球窗是 non-key 的 accessory 窗口，WKWebView 不会稳定收到 mouseMoved，CSS :hover
/// 要等第一次点击后才生效。这里用主线程轮询 NSEvent::mouseLocation 和 NSWindow.frame，
/// 自己算光标是否在球圆内，再通过 Tauri event 驱动页面样式；不依赖窗口焦点。
#[cfg(target_os = "macos")]
fn spawn_hover_watcher(app: AppHandle) {
    use objc2_app_kit::{NSEvent, NSWindow};
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_millis(80));
        let handle = app.clone();
        if app
            .run_on_main_thread(move || {
                let Some(window) = handle.get_webview_window(BALL_LABEL) else { return };
                let Ok(pointer) = window.ns_window() else { return };
                let ns = pointer as *mut NSWindow;
                let frame = unsafe { (*ns).frame() };
                let mouse = NSEvent::mouseLocation();
                let inside_ball = point_in_ball(
                    mouse.x,
                    mouse.y,
                    (frame.origin.x, frame.origin.y, frame.size.width, frame.size.height),
                );
                let state = handle.state::<AppState>();
                // 快捷输入打开后，光标移进气泡窗（点五列计数）也算「还在球附近」，
                // 否则页面会按「离开球 + 空输入」立即收起，数字点不到。
                let quick_open = state.quick_open.load(Ordering::SeqCst);
                let inside_bubble = quick_open
                    && handle
                        .get_webview_window(BUBBLE_LABEL)
                        .and_then(|win| win.ns_window().ok())
                        .map(|pointer| {
                            let frame = unsafe { (*(pointer as *mut NSWindow)).frame() };
                            mouse.x >= frame.origin.x
                                && mouse.x <= frame.origin.x + frame.size.width
                                && mouse.y >= frame.origin.y
                                && mouse.y <= frame.origin.y + frame.size.height
                        })
                        .unwrap_or(false);
                // 球圆外还有 8px 透明边：输入框打开后把这段也算「在球附近」，
                // 否则光标从球移向气泡时穿过透明边会触发「离开球」自动收起。
                let inside_ball_frame = mouse.x >= frame.origin.x
                    && mouse.x <= frame.origin.x + frame.size.width
                    && mouse.y >= frame.origin.y
                    && mouse.y <= frame.origin.y + frame.size.height;
                let inside = inside_ball || (quick_open && inside_ball_frame) || inside_bubble;
                let previous = state.ball_hover.swap(inside, Ordering::SeqCst);
                if previous != inside {
                    let _ = handle.emit_to(BALL_LABEL, "commander:ball-hover", inside);
                    // 气泡窗也要知道，用于「空输入 + 光标离开球/气泡」时自动收起。
                    let _ = handle.emit_to(BUBBLE_LABEL, "commander:ball-hover", inside);
                }
                // 自动唤起快捷输入只看球本身；停在气泡里不重复触发。
                if !inside_ball {
                    if let Ok(mut since) = state.hover_since.lock() {
                        *since = None;
                    }
                    if !inside {
                        state.quick_armed.store(true, Ordering::SeqCst);
                    }
                    return;
                }
                if !state.quick_armed.load(Ordering::SeqCst)
                    || quick_open
                    || state.panel_open.load(Ordering::SeqCst)
                {
                    return;
                }
                let due = {
                    let Ok(mut since) = state.hover_since.lock() else { return };
                    let now = Instant::now();
                    let started = since.get_or_insert(now);
                    now.duration_since(*started) >= Duration::from_millis(QUICK_HOVER_MS)
                };
                if due {
                    if let Ok(mut since) = state.hover_since.lock() {
                        *since = None;
                    }
                    state.quick_armed.store(false, Ordering::SeqCst);
                    let _ = show_quick_input(&handle);
                }
            })
            .is_err()
        {
            break;
        }
    });
}

/// 快捷输入复用气泡窗：同一个 336×76 透明窗，切到可交互/可聚焦状态。
fn show_quick_input(app: &AppHandle) -> Result<(), String> {
    let state = app.state::<AppState>();
    if state.panel_open.load(Ordering::SeqCst) || state.quick_open.load(Ordering::SeqCst) {
        return Ok(());
    }
    // 有卡（stack/card）时也允许悬停输入：输入框是同一气泡窗的 dock，尺寸由页面随后调整。
    // 旧实现把 card 态直接挡住，导致“有卡时悬停不出输入框”。
    if !state.bubble_ready.load(Ordering::SeqCst) {
        // 壳刚启动、气泡页还没加载完：记下意图，ready 后补弹，不要静默丢掉这次悬停。
        state.quick_pending.store(true, Ordering::SeqCst);
        write_bubble_state(app, "quick:pending");
        return Ok(());
    }
    let Some(window) = app.get_webview_window(BUBBLE_LABEL) else { return Ok(()) };
    state.quick_open.store(true, Ordering::SeqCst);
    // 页面也可能通过 set_quick_input 直接打开；统一在这里收紧自动唤起闸门。
    state.quick_armed.store(false, Ordering::SeqCst);
    write_bubble_state(app, "quick:show");
    if let Err(error) = position_bubble(app) {
        state.quick_open.store(false, Ordering::SeqCst);
        return Err(error);
    }
    let _ = window.set_ignore_cursor_events(false);
    window.show().map_err(|error| error.to_string())?;
    let _ = window.set_focus();
    let _ = app.emit_to(BUBBLE_LABEL, "commander:quick-input", true);
    Ok(())
}

fn close_quick_input(app: &AppHandle) -> Result<(), String> {
    let state = app.state::<AppState>();
    let was_open = state.quick_open.swap(false, Ordering::SeqCst);
    write_bubble_state(app, "quick:close");
    let active = state.bubble_active.load(Ordering::SeqCst);
    if let Some(window) = app.get_webview_window(BUBBLE_LABEL) {
        let _ = window.set_ignore_cursor_events(true);
        if !active {
            let _ = window.hide();
        }
    }
    if was_open {
        let _ = app.emit_to(BUBBLE_LABEL, "commander:quick-input", false);
    }
    // 输入框收起后把状态气泡补回来：页面切换是异步的，壳这边兜一下，
    // 避免「quick_open 关掉但气泡窗没人再 show」导致气泡消失。
    let _ = show_bubble(app);
    Ok(())
}

/// 排障：把气泡窗状态落到 state_dir/bubble-state.json（低频写入，用于定位「气泡不显示」）。
fn write_bubble_state(app: &AppHandle, note: &str) {
    let state = app.state::<AppState>();
    let visible = app
        .get_webview_window(BUBBLE_LABEL)
        .and_then(|window| window.is_visible().ok())
        .unwrap_or(false);
    let at = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|value| value.as_millis())
        .unwrap_or(0);
    let payload = format!(
        "{{\"note\":\"{}\",\"active\":{},\"ready\":{},\"panel\":{},\"quick\":{},\"hover\":{},\"visible\":{},\"at\":{}}}",
        note,
        state.bubble_active.load(Ordering::SeqCst),
        state.bubble_ready.load(Ordering::SeqCst),
        state.panel_open.load(Ordering::SeqCst),
        state.quick_open.load(Ordering::SeqCst),
        state.ball_hover.load(Ordering::SeqCst),
        visible,
        at,
    );
    let _ = fs::create_dir_all(&state.config.state_dir);
    let _ = fs::write(state.config.state_dir.join("bubble-state.json"), payload);
}

fn show_bubble(app: &AppHandle) -> Result<(), String> {
    let state = app.state::<AppState>();
    if !state.bubble_active.load(Ordering::SeqCst) {
        write_bubble_state(app, "show:inactive");
        return Ok(());
    }
    if !state.bubble_ready.load(Ordering::SeqCst) {
        write_bubble_state(app, "show:not-ready");
        return Ok(());
    }
    if state.panel_open.load(Ordering::SeqCst) {
        write_bubble_state(app, "show:panel");
        return Ok(());
    }
    let Some(window) = app.get_webview_window(BUBBLE_LABEL) else { return Ok(()) };
    // Tauri 的 always_on_top 只有 NSFloatingWindowLevel(3)；每次 show 前重新钉住
    // 高于全屏 Space 的 status level，避免切到全屏 DSH 后浮窗被 Space 遮掉。
    #[cfg(target_os = "macos")]
    keep_above_fullscreen(&window, true);
    position_bubble(app)?;
    window.show().map_err(|error| error.to_string())?;
    let mode = if state.quick_open.load(Ordering::SeqCst) {
        "quick"
    } else {
        *state.bubble_mode.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    };
    let _ = window.set_ignore_cursor_events(mode == "status");
    write_bubble_state(app, "show:ok");
    Ok(())
}

#[cfg(target_os = "macos")]
fn enable_all_spaces(window: &WebviewWindow) {
    use objc2_app_kit::{NSWindow, NSWindowCollectionBehavior};
    let Ok(pointer) = window.ns_window() else {
        return;
    };
    let ns_window = pointer as *mut NSWindow;
    unsafe {
        let current = (*ns_window).collectionBehavior();
        (*ns_window).setCollectionBehavior(
            current
                | NSWindowCollectionBehavior::CanJoinAllSpaces
                | NSWindowCollectionBehavior::Stationary
                | NSWindowCollectionBehavior::FullScreenAuxiliary,
        );
    }
}

/// 可成为 key 的无边框 NSPanel（只用于快捷输入所在的气泡窗）。
///
/// 无边框 NSPanel 默认 `canBecomeKeyWindow == false`；而 `keep_above_fullscreen`
/// 用 `object_setClass` 把窗口从 tao 的 NSWindow 子类（自己覆写了
/// `canBecomeKeyWindow -> focusable`）换成 NSPanel 后，这个覆写也就丢了，
/// 于是 quick 输入框即使 focus() 了也进不了键盘输入。这里显式恢复为 true。
/// 球窗继续用原始 NSPanel（cannot become key），不会抢键盘焦点。
#[cfg(target_os = "macos")]
mod commander_panel {
    use objc2::runtime::NSObject;
    use objc2::{define_class, MainThreadOnly};
    use objc2_app_kit::{NSPanel, NSResponder, NSWindow};

    define_class!(
        #[unsafe(super(NSPanel, NSWindow, NSResponder, NSObject))]
        #[thread_kind = MainThreadOnly]
        #[name = "DSHCommanderKeyPanel"]
        pub(super) struct CommanderKeyPanel;

        impl CommanderKeyPanel {
            #[unsafe(method(canBecomeKeyWindow))]
            fn can_become_key_window(&self) -> bool {
                true
            }

            #[unsafe(method(canBecomeMainWindow))]
            fn can_become_main_window(&self) -> bool {
                false
            }
        }
    );
}

/// 给 `keep_above_fullscreen` 选目标类：需要键盘的窗用可成为 key 的 NSPanel 子类。
#[cfg(target_os = "macos")]
fn overlay_panel_class(key_focus: bool) -> &'static objc2::runtime::AnyClass {
    use objc2::ClassType;
    if key_focus {
        commander_panel::CommanderKeyPanel::class()
    } else {
        objc2_app_kit::NSPanel::class()
    }
}

/// 悬浮球/气泡需要真正高于全屏应用所在的 Space。
/// Tauri 的 `always_on_top(true)` 在 macOS 只设置 NSFloatingWindowLevel(3)；
/// 全屏应用的 Space 层级更高，浮窗会在切到该 Space 时不可见。这里提高到
/// NSStatusWindowLevel(25)，并强制保留跨 Space / 全屏辅助窗口行为。
#[cfg(target_os = "macos")]
fn keep_above_fullscreen(window: &WebviewWindow, key_focus: bool) {
    use objc2::runtime::AnyObject;
    use objc2_app_kit::{NSPanel, NSWindowStyleMask};
    let Ok(pointer) = window.ns_window() else {
        return;
    };
    unsafe {
        // Tauri/tao creates a plain NSWindow. On macOS full-screen apps live in
        // their own Space, where a plain NSWindow cannot reliably stay visible.
        // Reclass the existing window in place to a non-activating NSPanel (the
        // delegate still owns it) and re-apply the floating configuration on
        // every show, because tao's set_always_on_top resets the level.
        let ns_window = pointer as *mut AnyObject;
        objc2::ffi::object_setClass(ns_window, overlay_panel_class(key_focus));
        let panel: &NSPanel = &*(ns_window as *const NSPanel);
        let style = panel.styleMask() | NSWindowStyleMask::NonactivatingPanel;
        panel.setStyleMask(style);
        panel.setCollectionBehavior(floating_collection_behavior(panel.collectionBehavior()));
        panel.setFloatingPanel(true);
        panel.setHidesOnDeactivate(false);
        panel.setBecomesKeyOnlyIfNeeded(!key_focus);
        panel.setWorksWhenModal(true);
        panel.setLevel(floating_overlay_level());
        panel.orderFrontRegardless();
    }
}

#[cfg(target_os = "macos")]
fn floating_overlay_level() -> objc2_app_kit::NSWindowLevel {
    objc2_app_kit::NSStatusWindowLevel
}

#[cfg(target_os = "macos")]
fn floating_collection_behavior(
    current: objc2_app_kit::NSWindowCollectionBehavior,
) -> objc2_app_kit::NSWindowCollectionBehavior {
    use objc2_app_kit::NSWindowCollectionBehavior;
    (current
        | NSWindowCollectionBehavior::CanJoinAllSpaces
        | NSWindowCollectionBehavior::Transient
        | NSWindowCollectionBehavior::FullScreenAuxiliary
        | NSWindowCollectionBehavior::IgnoresCycle)
        & !NSWindowCollectionBehavior::FullScreenPrimary
        & !NSWindowCollectionBehavior::FullScreenNone
        & !NSWindowCollectionBehavior::MoveToActiveSpace
        & !NSWindowCollectionBehavior::Stationary
}

fn write_window_debug(app: &AppHandle, stage: &str) {
    let Some(window) = app.get_webview_window(BALL_LABEL) else { return };
    let position = window.outer_position().ok();
    let size = window.outer_size().ok();
    let visible = window.is_visible().unwrap_or(false);
    let scale = window.scale_factor().unwrap_or(0.0);
    let state_dir = app.state::<AppState>().config.state_dir.clone();
    let _ = fs::create_dir_all(&state_dir);
    let payload = format!(
        "{{\"stage\":\"{}\",\"visible\":{},\"pos\":[{},{}],\"size\":[{},{}],\"scale\":{}}}",
        stage,
        visible,
        position.map(|value| value.x).unwrap_or(-1),
        position.map(|value| value.y).unwrap_or(-1),
        size.map(|value| value.width).unwrap_or(0),
        size.map(|value| value.height).unwrap_or(0),
        scale
    );
    let _ = fs::write(state_dir.join("startup.json"), payload);
}

fn default_ball_position(app: &tauri::App, scale: f64) -> (f64, f64) {
    if let Ok(Some(monitor)) = app.primary_monitor() {
        let position = monitor.position();
        let size = monitor.size();
        let margin = 24.0;
        return (
            (position.x as f64 + size.width as f64) / scale - BALL_SIZE - margin,
            (position.y as f64 + size.height as f64) / scale - BALL_SIZE - margin * 3.0,
        );
    }
    (120.0, 120.0)
}

fn ball_window(app: &AppHandle) -> Result<WebviewWindow, String> {
    app.get_webview_window(BALL_LABEL).ok_or_else(|| "main window is not created".to_string())
}

fn panel_window(app: &AppHandle) -> Result<WebviewWindow, String> {
    app.get_webview_window(PANEL_LABEL).ok_or_else(|| "panel window is not created".to_string())
}

fn update_ball_pos(app: &AppHandle) {
    let state = app.state::<AppState>();
    let Ok(window) = ball_window(app) else { return };
    let Ok(scale) = window.scale_factor() else { return };
    let Ok(position) = window.outer_position() else { return };
    let logical = position.to_logical::<f64>(scale);
    if let Ok(mut slot) = state.ball_pos.lock() {
        *slot = Some((logical.x, logical.y));
    };
}

fn monitor_logical_rect(window: &WebviewWindow, scale: f64) -> Option<(f64, f64, f64, f64)> {
    let monitor = window.current_monitor().ok().flatten()?;
    let position = monitor.position();
    let size = monitor.size();
    Some((
        position.x as f64 / scale,
        position.y as f64 / scale,
        size.width as f64 / scale,
        size.height as f64 / scale,
    ))
}

fn default_expanded_frame(anchor: &WebviewWindow, scale: f64, mode: &str) -> (f64, f64, f64, f64) {
    // 以球所在显示器为锚（多显示器时面板跟着球走，而不是跟着面板窗自己的旧位置）。
    let (mx, my, mw, mh) = monitor_logical_rect(anchor, scale).unwrap_or((0.0, 0.0, 1280.0, 800.0));
    let (width_ratio, height_ratio) = if mode == "board" {
        (0.90, 0.82)
    } else {
        (0.46, 0.86)
    };
    let width = (mw * width_ratio).clamp(420.0, (mw - 24.0).max(420.0));
    let height = (mh * height_ratio).clamp(480.0, (mh - 48.0).max(480.0));
    let x = mx + (mw - width) / 2.0;
    let y = my + (mh - height) / 2.0;
    (x, y, width, height)
}

fn record_expanded_frame(app: &AppHandle) {
    let state = app.state::<AppState>();
    if !state.panel_open.load(Ordering::SeqCst) {
        return;
    }
    let mode = state.current_mode.lock().ok().map(|guard| *guard).unwrap_or("ball");
    if mode == "ball" {
        return;
    }
    let Ok(window) = panel_window(app) else { return };
    let Ok(scale) = window.scale_factor() else { return };
    let Ok(position) = window.outer_position() else { return };
    let Ok(size) = window.outer_size() else { return };
    let logical_position = position.to_logical::<f64>(scale);
    let logical_size = size.to_logical::<f64>(scale);
    if let Ok(mut frames) = state.expanded_frames.lock() {
        frames.insert(
            mode,
            (logical_position.x, logical_position.y, logical_size.width, logical_size.height),
        );
    };
}

fn set_window_mode(app: &AppHandle, mode: &str) -> Result<(), String> {
    let mode_key: &'static str = match mode {
        "panel" => "panel",
        "board" => "board",
        "ball" => "ball",
        other => return Err(format!("unknown mode: {other}")),
    };
    let expanded = mode_key != "ball";
    let state = app.state::<AppState>();
    if !expanded {
        // 收起面板：丢弃还没补发的列定位，避免下次 on_page_load 又打开看板。
        if let Ok(mut pending) = state.pending_board.lock() { *pending = None; }
    }
    if expanded {
        let _ = close_quick_input(app);
        if let Some(bubble) = app.get_webview_window(BUBBLE_LABEL) {
            let _ = bubble.hide();
        }
        let window = panel_window(app)?;
        let scale = window.scale_factor().map_err(|error| error.to_string())?;
        let anchor = ball_window(app).unwrap_or_else(|_| window.clone());
        // 面板位置与球无关：默认屏幕居中；用户本次运行内调整过则沿用内存中的 frame。
        let saved = state
            .expanded_frames
            .lock()
            .ok()
            .and_then(|frames| frames.get(mode_key).copied());
        let (x, y, width, height) = match saved {
            Some((fx, fy, fw, fh)) => (fx, fy, fw, fh),
            None => default_expanded_frame(&anchor, scale, mode_key),
        };
        let _ = window.set_resizable(true);
        window
            .set_size(LogicalSize::new(width, height))
            .map_err(|error| error.to_string())?;
        window
            .set_position(LogicalPosition::new(x, y))
            .map_err(|error| error.to_string())?;
        let _ = window.set_always_on_top(false);
        // 球窗口永远置顶常驻：面板打开不隐藏、不移动球（用户反馈：点开后球不能消失）。
        if let Ok(ball) = ball_window(app) {
            let _ = ball.set_always_on_top(true);
            #[cfg(target_os = "macos")]
            keep_above_fullscreen(&ball, false);
        }
        // 页面未就绪时不 show（避免空白窗），由 on_page_load 看到 panel_open=true 后补显示。
        if state.panel_ready.load(Ordering::SeqCst) {
            window.show().map_err(|error| error.to_string())?;
        }
        let _ = window.set_focus();
        // 尺寸/位置变更后系统可能把窗口重新排后；延迟再聚焦一次，确保键盘事件进入 WebView（ESC 可用）。
        let focus_handle = app.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(150));
            if let Some(win) = focus_handle.get_webview_window(PANEL_LABEL) {
                let _ = win.set_focus();
            }
        });
        if let Ok(after) = window.outer_position() {
            let after_logical = after.to_logical::<f64>(scale);
            let state_dir = state.config.state_dir.clone();
            let _ = fs::create_dir_all(&state_dir);
            let payload = format!(
                "{{\"mode\":\"{}\",\"target\":[{},{}],\"after\":[{},{}],\"size\":[{},{}],\"scale\":{}}}",
                mode, x, y, after_logical.x, after_logical.y, width, height, scale
            );
            let _ = fs::write(state_dir.join("last-mode.json"), payload);
        }
    } else if let Some(window) = app.get_webview_window(PANEL_LABEL) {
        let _ = window.hide();
    }
    state.panel_open.store(expanded, Ordering::SeqCst);
    write_bubble_state(app, if expanded { "mode:panel" } else { "mode:ball" });
    if let Ok(mut current_mode) = state.current_mode.lock() {
        *current_mode = mode_key;
    };
    let _ = app.emit("commander:mode", expanded);
    emit_visibility(app)?;
    if !expanded {
        save_window(app);
        let _ = show_bubble(app);
    }
    Ok(())
}

fn emit_visibility(app: &AppHandle) -> Result<(), String> {
    let window = ball_window(app)?;
    let panel_open = app.state::<AppState>().panel_open.load(Ordering::SeqCst);
    let panel_focused = app
        .get_webview_window(PANEL_LABEL)
        .map(|win| win.is_focused().unwrap_or(false))
        .unwrap_or(false);
    send(&OutFrame::Visibility {
        visible: window.is_visible().unwrap_or(false),
        panel_open,
        focused: window.is_focused().unwrap_or(false) || panel_focused,
    });
    if let Ok(position) = window.outer_position() {
        if let Ok(size) = window.outer_size() {
            send(&OutFrame::Bounds {
                x: position.x,
                y: position.y,
                width: size.width,
                height: size.height,
                scale: window.scale_factor().unwrap_or(1.0),
            });
        }
    }
    Ok(())
}

fn save_window(app: &AppHandle) {
    // window.json 只存球的位置；面板/看板 frame 只在内存里记住，重启恢复默认居中。
    let Ok(window) = ball_window(app) else { return };
    let Ok(scale) = window.scale_factor() else { return };
    let now = Instant::now();
    {
        let state = app.state::<AppState>();
        let mut last = match state.last_save.lock() {
            Ok(guard) => guard,
            Err(_) => return,
        };
        if now.duration_since(*last) < Duration::from_millis(300) {
            return;
        }
        *last = now;
    }
    let Ok(position) = window.outer_position() else { return };
    let saved = SavedWindow {
        x: Some(position.x as f64 / scale),
        y: Some(position.y as f64 / scale),
        panel_open: Some(app.state::<AppState>().panel_open.load(Ordering::SeqCst)),
    };
    let state_dir = app.state::<AppState>().config.state_dir.clone();
    let _ = fs::create_dir_all(&state_dir);
    if let Ok(text) = serde_json::to_string_pretty(&saved) {
        let _ = fs::write(state_dir.join("window.json"), text);
    }
}

fn load_window(config: &Config) -> Option<SavedWindow> {
    let text = fs::read_to_string(config.state_dir.join("window.json")).ok()?;
    serde_json::from_str(&text).ok()
}

fn apply_entry_pos(app: &AppHandle, point: NormalizedPoint) -> Result<(), String> {
    let window = ball_window(app)?;
    let scale = window.scale_factor().map_err(|error| error.to_string())?;
    let Ok(Some(monitor)) = window.current_monitor() else {
        return Ok(());
    };
    let monitor_position = monitor.position();
    let monitor_size = monitor.size();
    let mx = monitor_position.x as f64 / scale;
    let my = monitor_position.y as f64 / scale;
    let mw = monitor_size.width as f64 / scale;
    let mh = monitor_size.height as f64 / scale;
    let x = (mx + mw * point.x - BALL_SIZE / 2.0).clamp(mx + EDGE_MARGIN, mx + mw - BALL_SIZE - EDGE_MARGIN);
    let y = (my + mh * point.y - BALL_SIZE / 2.0).clamp(my + TOP_MARGIN, my + mh - BALL_SIZE - EDGE_MARGIN);
    window
        .set_position(LogicalPosition::new(x, y))
        .map_err(|error| error.to_string())
}

// ---------------------------------------------------------------- stdio 控制面

fn spawn_stdin_reader(app: AppHandle) {
    thread::spawn(move || {
        let stdin = std::io::stdin();
        for line in stdin.lock().lines() {
            let Ok(line) = line else { break };
            let trimmed = line.trim();
            if trimmed.is_empty() {
                continue;
            }
            match serde_json::from_str::<InFrame>(trimmed) {
                Ok(InFrame::Ping { .. }) => send(&OutFrame::Pong { at: now_ms() }),
                Ok(InFrame::Shutdown) => {
                    app.exit(0);
                    break;
                }
                Ok(InFrame::Ready { theme, locale, entry_pos, hotkey, .. }) => {
                    if let Some(theme) = theme {
                        let _ = app.state::<AppState>().config.theme.clone();
                        let _ = theme;
                    }
                    if let Some(locale) = locale {
                        let _ = locale;
                    }
                    if let Some(hotkey) = hotkey {
                        app.state::<AppState>().config.log(&format!("host hotkey hint: {hotkey}"));
                    }
                    if let Some(point) = entry_pos {
                        let _ = apply_entry_pos(&app, point);
                    }
                    let _ = emit_visibility(&app);
                }
                Err(error) => send(&OutFrame::Log {
                    level: "warn".into(),
                    message: format!("bad frame: {error}"),
                }),
            }
        }
        app.exit(0);
    });
}

// Windows 的父进程检测留 P2（当前返回 true，不做误杀）；macOS/Linux 用 kill(pid, 0)。
fn parent_alive(parent_pid: u32) -> bool {
    #[cfg(unix)]
    {
        unsafe { libc::kill(parent_pid as i32, 0) == 0 }
    }
    #[cfg(windows)]
    {
        let _ = parent_pid;
        true
    }
}

fn spawn_parent_watchdog(app: AppHandle, parent_pid: u32) {
    if parent_pid == 0 {
        return;
    }
    thread::spawn(move || loop {
        thread::sleep(Duration::from_secs(2));
        if !parent_alive(parent_pid) {
            app.exit(0);
            return;
        }
    });
}

// ---------------------------------------------------------------- 前端命令

#[tauri::command]
fn set_bubble(app: AppHandle, visible: bool) -> Result<(), String> {
    let state = app.state::<AppState>();
    write_bubble_state(&app, if visible { "set_bubble:true" } else { "set_bubble:false" });
    // 快捷输入打开时由它独占气泡窗；状态气泡的显隐等关闭后再由页面重新驱动。
    // 光标已经离开球却还标着 quick_open，说明是残留状态（页面没接住/没关）：
    // 先关掉再显示气泡，避免气泡被永久挡住。
    if state.quick_open.load(Ordering::SeqCst) {
        if state.ball_hover.load(Ordering::SeqCst) {
            // 输入框占着窗口（比如刚提交完消息）：只记住意图，等 quick 关闭时再显示，
            // 否则「working 已经开始、输入框随后关闭」会让气泡永远没人再 show。
            state.bubble_active.store(visible, Ordering::SeqCst);
            write_bubble_state(&app, "set_bubble:quick-defer");
            return Ok(());
        }
        write_bubble_state(&app, "set_bubble:quick-stale-close");
        let _ = close_quick_input(&app);
    }
    state.bubble_active.store(visible, Ordering::SeqCst);
    if visible {
        return show_bubble(&app);
    }
    if let Some(window) = app.get_webview_window(BUBBLE_LABEL) {
        window.hide().map_err(|error| error.to_string())?;
    }
    Ok(())
}

/// 切换气泡窗的显式模式。status = 336×124 click-through；attention = 336×124
/// 可点击但不主动聚焦；question = 336×220 可点击（题干+选项+操作）；card = 380×520
/// 可交互/聚焦；quick 由 set_quick_input 复用。
///
/// 这是“同一个 bubble 窗”的展开态，不创建新窗口；`.resizable(false)` 下
/// 程序化 set_size 的行为需要真机验证（见设计文档 §9 风险与验证步骤）。
#[tauri::command]
fn set_bubble_stack(app: AppHandle, height: f64) -> Result<(), String> {
    let normalized_height = height.clamp(BUBBLE_HEIGHT, BUBBLE_STACK_MAX_HEIGHT);
    let state = app.state::<AppState>();
    *state.bubble_mode.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) = "stack";
    let Some(window) = app.get_webview_window(BUBBLE_LABEL) else { return Ok(()) };
    window
        .set_size(LogicalSize::new(BUBBLE_WIDTH, normalized_height))
        .map_err(|error| error.to_string())?;
    let _ = window.set_ignore_cursor_events(false);
    state.bubble_active.store(true, Ordering::SeqCst);
    show_bubble(&app)?;
    write_bubble_state(&app, "set_bubble_stack");
    Ok(())
}

#[tauri::command]
fn set_bubble_mode(app: AppHandle, mode: String) -> Result<(), String> {
    let normalized: &'static str = match mode.as_str() {
        "status" => "status",
        "attention" => "attention",
        "question" => "question",
        "card" => "card",
        "quick" => "quick",
        other => return Err(format!("unknown bubble mode: {other}")),
    };
    let state = app.state::<AppState>();
    *state.bubble_mode.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) = normalized;
    let Some(window) = app.get_webview_window(BUBBLE_LABEL) else { return Ok(()) };
    let size = if normalized == "card" {
        LogicalSize::new(BUBBLE_CARD_WIDTH, BUBBLE_CARD_HEIGHT)
    } else if normalized == "question" {
        LogicalSize::new(BUBBLE_WIDTH, BUBBLE_QUESTION_HEIGHT)
    } else {
        LogicalSize::new(BUBBLE_WIDTH, BUBBLE_HEIGHT)
    };
    window.set_size(size).map_err(|error| error.to_string())?;
    let interactive = normalized != "status";
    let _ = window.set_ignore_cursor_events(!interactive);
    if normalized == "attention" || normalized == "question" || normalized == "card" {
        state.bubble_active.store(true, Ordering::SeqCst);
        show_bubble(&app)?;
    }
    if normalized == "card" || normalized == "quick" {
        let _ = window.set_focus();
    }
    let _ = app.emit_to(BUBBLE_LABEL, "commander:bubble-mode", normalized);
    write_bubble_state(&app, "set_bubble_mode");
    Ok(())
}

#[tauri::command]
fn set_ball_unread(app: AppHandle, unread: bool) -> Result<(), String> {
    let _ = app.emit_to(BALL_LABEL, "commander:ball-unread", unread);
    Ok(())
}

#[tauri::command]
fn set_quick_input(app: AppHandle, open: bool) -> Result<(), String> {
    if open {
        show_quick_input(&app)
    } else {
        close_quick_input(&app)
    }
}

#[tauri::command]
fn set_mode(app: AppHandle, mode: String) -> Result<(), String> {
    set_window_mode(&app, mode.as_str())
}

fn url_encode(value: &str) -> String {
    value
        .bytes()
        .map(|byte| match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => (byte as char).to_string(),
            _ => format!("%{byte:02X}"),
        })
        .collect()
}

/// 打开一个只读会话窗口（同一个壳进程内，不是跳转 DSH）。
#[tauri::command]
fn open_session_window(app: AppHandle, session_id: String, workspace_id: Option<String>) -> Result<(), String> {
    let trimmed = session_id.trim();
    if trimmed.is_empty() {
        return Err("sessionId is required".into());
    }
    let safe: String = trimmed
        .chars()
        .map(|ch| if ch.is_ascii_alphanumeric() || ch == '-' || ch == '_' { ch } else { '_' })
        .collect();
    let label = format!("session-{safe}");
    if let Some(existing) = app.get_webview_window(&label) {
        let _ = existing.set_focus();
        return Ok(());
    }
    let base = app.state::<AppState>().config.window_url.clone();
    let separator = if base.contains('?') { '&' } else { '?' };
    let workspace = workspace_id.unwrap_or_default();
    let mut url = format!("{base}{separator}session={}", url_encode(trimmed));
    if !workspace.trim().is_empty() {
        url.push_str(&format!("&workspace={}", url_encode(workspace.trim())));
    }
    let parsed = url.parse().map_err(|error| format!("invalid session window url: {error}"))?;
    let window = WebviewWindowBuilder::new(&app, label, WebviewUrl::External(parsed))
        .title(format!("会话 {trimmed}"))
        .inner_size(560.0, 760.0)
        .min_inner_size(360.0, 400.0)
        .resizable(true)
        .build()
        .map_err(|error| error.to_string())?;
    let _ = window.set_focus();
    Ok(())
}

#[tauri::command]
fn open_external(url: String) -> Result<(), String> {
    let allowed = url.starts_with("http://127.0.0.1:") || url.starts_with("http://localhost:");
    if !allowed {
        return Err("only loopback http URLs are allowed".into());
    }
    #[cfg(target_os = "macos")]
    let status = Command::new("open").arg(&url).status();
    #[cfg(target_os = "windows")]
    let status = Command::new("cmd").args(["/C", "start", "", &url]).status();
    #[cfg(all(not(target_os = "macos"), not(target_os = "windows")))]
    let status = Command::new("xdg-open").arg(&url).status();
    status.map_err(|error| error.to_string()).map(|_| ())
}

/// 五列任务 id（与 Host/client 的 board columns 对齐）。
/// queued 已并入 running：它不是可定位列，旧客户端传 "queued" 会被拒绝。
const BOARD_COLUMNS: [&str; 5] = ["proposed", "running", "blocked", "review", "done"];

fn is_board_column(column: &str) -> bool {
    BOARD_COLUMNS.contains(&column)
}

fn emit_board_open(app: &AppHandle, column: &str) {
    let _ = app.emit_to(PANEL_LABEL, "commander:board-open", column);
}

/// 气泡计数 → 壳内任务面板：切 board、显示/聚焦面板，并把列定位发给面板页。
///
/// 不触碰 DSH：不激活 DSH 窗口、不走 DSH 的 selectPanel/SSE。面板页可能尚未加载完，
/// 先把列存到 pending_board，由 panel 的 on_page_load 补发；之后再延迟补发一次，覆盖
/// 「页面监听刚挂载」的时序（重复事件对 React 端是幂等的）。
#[tauri::command]
fn open_board(app: AppHandle, column: String) -> Result<(), String> {
    if !is_board_column(&column) {
        return Err(format!("unknown board column: {column}"));
    }
    let state = app.state::<AppState>();
    if let Ok(mut pending) = state.pending_board.lock() {
        *pending = Some(column.clone());
    }
    set_window_mode(&app, "board")?;
    if state.panel_ready.load(Ordering::SeqCst) {
        emit_board_open(&app, &column);
        if let Ok(mut pending) = state.pending_board.lock() {
            *pending = None;
        }
    }
    let delayed_app = app.clone();
    let delayed_column = column.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(450));
        if delayed_app.state::<AppState>().panel_open.load(Ordering::SeqCst) {
            emit_board_open(&delayed_app, &delayed_column);
        }
    });
    Ok(())
}

/// 快捷输入气泡高度：76（空态）/124（常规）/150（五列 3 位数两行）。
/// 只调整窗口尺寸并贴球重定位；不改 click-through/焦点语义（quick 仍是可交互态）。
#[tauri::command]
fn set_bubble_height(app: AppHandle, height: f64) -> Result<(), String> {
    let normalized = height.clamp(BUBBLE_QUICK_MIN_HEIGHT, BUBBLE_STACK_MAX_HEIGHT);
    let Some(window) = app.get_webview_window(BUBBLE_LABEL) else { return Ok(()) };
    window
        .set_size(LogicalSize::new(BUBBLE_WIDTH, normalized))
        .map_err(|error| error.to_string())?;
    let state = app.state::<AppState>();
    state.bubble_active.store(true, Ordering::SeqCst);
    position_bubble(&app)?;
    let _ = window.set_ignore_cursor_events(false);
    window.show().map_err(|error| error.to_string())?;
    write_bubble_state(&app, "set_bubble_height");
    Ok(())
}

#[tauri::command]
fn quit(app: AppHandle) {
    app.exit(0);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(target_os = "macos")]
    #[test]
    fn keyboard_panel_restores_can_become_key_window() {
        use objc2::ClassType;
        assert_eq!(overlay_panel_class(false), objc2_app_kit::NSPanel::class());
        let key = overlay_panel_class(true);
        assert_eq!(key.name(), c"DSHCommanderKeyPanel");
        assert_eq!(key.superclass().map(|parent| parent.name()), Some(c"NSPanel"));
        let selector = objc2::sel!(canBecomeKeyWindow);
        // instance_methods() 只列本类自己定义的方法：必须有自己的覆写，
        // 否则会继承 NSPanel 对无边框面板的 canBecomeKeyWindow == false。
        assert!(
            key.instance_methods().iter().any(|method| method.name() == selector),
            "keyboard panel must override canBecomeKeyWindow",
        );
        assert!(key.instance_method(selector).is_some());
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn floating_overlay_stays_above_fullscreen_spaces() {
        use objc2_app_kit::{NSFloatingWindowLevel, NSWindowCollectionBehavior};
        assert!(
            floating_overlay_level() > NSFloatingWindowLevel,
            "always_on_top's floating level is not enough above a fullscreen Space",
        );
        let current = NSWindowCollectionBehavior::FullScreenPrimary
            | NSWindowCollectionBehavior::MoveToActiveSpace
            | NSWindowCollectionBehavior::ParticipatesInCycle;
        let behavior = floating_collection_behavior(current);
        assert!(behavior.contains(NSWindowCollectionBehavior::CanJoinAllSpaces));
        assert!(behavior.contains(NSWindowCollectionBehavior::Transient));
        assert!(behavior.contains(NSWindowCollectionBehavior::FullScreenAuxiliary));
        assert!(behavior.contains(NSWindowCollectionBehavior::IgnoresCycle));
        assert!(!behavior.contains(NSWindowCollectionBehavior::FullScreenPrimary));
        assert!(!behavior.contains(NSWindowCollectionBehavior::MoveToActiveSpace));
        assert!(!behavior.contains(NSWindowCollectionBehavior::Stationary));
    }

    #[test]
    fn point_in_ball_hits_center_and_rejects_window_corners() {
        // 76×76 窗口，球心 (38,38)，半径 30；8px 透明边不算命中。
        let frame = (0.0, 0.0, BALL_SIZE, BALL_SIZE);
        assert!(point_in_ball(38.0, 38.0, frame));
        assert!(point_in_ball(38.0, 8.5, frame));
        assert!(!point_in_ball(3.0, 3.0, frame));
        assert!(!point_in_ball(38.0, 4.0, frame));
    }

    #[test]
    fn point_in_ball_uses_negative_multi_monitor_coordinates() {
        // 左侧副屏 x 为负：AppKit 屏幕坐标可直接比较，不能假设从 0 开始。
        let frame = (-1920.0, 72.0, BALL_SIZE, BALL_SIZE);
        assert!(point_in_ball(-1882.0, 110.0, frame));
        assert!(!point_in_ball(38.0, 38.0, frame));
    }

    #[test]
    fn quick_hover_delay_is_short_enough_to_feel_immediate() {
        assert!(QUICK_HOVER_MS <= 200, "hover should feel immediate");
    }

    #[test]
    fn board_columns_are_five_and_queued_is_not_locatable() {
        assert_eq!(BOARD_COLUMNS.len(), 5);
        assert_eq!(BOARD_COLUMNS, ["proposed", "running", "blocked", "review", "done"]);
        assert!(is_board_column("running"));
        assert!(!is_board_column("queued"));
        assert!(!is_board_column("weird"));
    }
}
