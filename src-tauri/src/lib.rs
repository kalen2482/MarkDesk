use base64::Engine;
use notify::{Event, RecommendedWatcher, RecursiveMode, Watcher};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::{
    AppHandle, Emitter, Manager, PhysicalPosition, State, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder, WindowEvent,
};
use tauri_plugin_dialog::{DialogExt, FilePath};
use tauri_plugin_notification::NotificationExt;

const ALLOWED_EXTS: &[&str] = &["md", "markdown", "mdx", "txt"];
const WORKSPACE_SKIP_DIRS: &[&str] = &[
    "node_modules",
    ".git",
    "dist",
    "build",
    "target",
    ".next",
    ".nuxt",
    ".workbuddy",
];

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FilePayload {
    pub path: String,
    pub content: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BackupFilePayload {
    pub path: Option<String>,
    pub content: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SaveResult {
    pub success: bool,
    pub path: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PathOrError {
    pub path: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageOpenResult {
    pub path: String,
    pub markdown_path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StartupFlags {
    pub has_pending_file: bool,
    pub has_detached_tab: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WorkspaceNode {
    pub name: String,
    pub path: String,
    pub kind: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub children: Option<Vec<WorkspaceNode>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenFolderResult {
    pub root_path: String,
    pub name: String,
    pub tree: Vec<WorkspaceNode>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CreateFileResult {
    pub path: Option<String>,
    pub name: Option<String>,
    pub content: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ScreenPoint {
    pub x: f64,
    pub y: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateStatus {
    pub state: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub version: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub percent: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bytes_per_second: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub transferred: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub total: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub message: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub download_url: Option<String>,
}

#[derive(Debug, Clone, Default)]
struct CloseState {
    allow: bool,
    pending: bool,
}

pub struct AppState {
    pending_file: Mutex<Option<FilePayload>>,
    ready_windows: Mutex<HashSet<String>>,
    close_states: Mutex<HashMap<String, CloseState>>,
    initial_tabs: Mutex<HashMap<String, serde_json::Value>>,
    recent_self_saves: Arc<Mutex<HashMap<String, Instant>>>,
    watchers: Mutex<HashMap<String, RecommendedWatcher>>,
    detached_counter: AtomicU64,
    language: Mutex<String>,
    downloaded_installer: Mutex<Option<PathBuf>>,
}

impl Default for AppState {
    fn default() -> Self {
        Self {
            pending_file: Mutex::new(None),
            ready_windows: Mutex::new(HashSet::new()),
            close_states: Mutex::new(HashMap::new()),
            initial_tabs: Mutex::new(HashMap::new()),
            recent_self_saves: Arc::new(Mutex::new(HashMap::new())),
            watchers: Mutex::new(HashMap::new()),
            detached_counter: AtomicU64::new(1),
            language: Mutex::new("zh-CN".to_string()),
            downloaded_installer: Mutex::new(None),
        }
    }
}

fn has_allowed_doc_ext(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .map(|ext| {
            let lower = ext.to_ascii_lowercase();
            ALLOWED_EXTS.iter().any(|allowed| *allowed == lower)
        })
        .unwrap_or(false)
}

fn file_from_argv(args: &[String]) -> Option<FilePayload> {
    for arg in args.iter().skip(1) {
        if arg.starts_with('-') {
            continue;
        }
        let cleaned = arg.trim_matches('"');
        let p = PathBuf::from(cleaned);
        if has_allowed_doc_ext(&p) && p.is_file() {
            if let Ok(canonical) = std::fs::canonicalize(&p) {
                let path_str = strip_win_unc(&canonical);
                if let Ok(content) = std::fs::read_to_string(&canonical) {
                    return Some(FilePayload {
                        path: path_str,
                        content,
                    });
                }
            }
        }
    }
    None
}

fn strip_win_unc(path: &Path) -> String {
    let s = path.to_string_lossy().to_string();
    s.strip_prefix(r"\\?\").unwrap_or(&s).to_string()
}

fn file_path_to_pathbuf(fp: FilePath) -> Option<PathBuf> {
    fp.into_path().ok()
}

fn mark_self_save(saves: &Mutex<HashMap<String, Instant>>, path: &str) {
    if let Ok(mut map) = saves.lock() {
        map.insert(path.to_lowercase(), Instant::now());
    }
}

fn is_recent_self_save(saves: &Mutex<HashMap<String, Instant>>, path: &str) -> bool {
    if let Ok(map) = saves.lock() {
        if let Some(ts) = map.get(&path.to_lowercase()) {
            return ts.elapsed() < Duration::from_millis(1500);
        }
    }
    false
}

fn scan_workspace_tree(dir: &Path, depth: usize) -> Vec<WorkspaceNode> {
    if depth > 5 {
        return Vec::new();
    }
    let Ok(read_dir) = std::fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut dirs = Vec::new();
    let mut files = Vec::new();
    for entry in read_dir.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if name.starts_with('.')
            || WORKSPACE_SKIP_DIRS.iter().any(|s| *s == name)
            || name.to_ascii_lowercase().starts_with("release")
        {
            continue;
        }
        let full_path = entry.path();
        if let Ok(ft) = entry.file_type() {
            if ft.is_dir() {
                let children = scan_workspace_tree(&full_path, depth + 1);
                dirs.push(WorkspaceNode {
                    name,
                    path: full_path.to_string_lossy().to_string(),
                    kind: "directory".to_string(),
                    children: Some(children),
                });
            } else if ft.is_file() && has_allowed_doc_ext(&full_path) {
                files.push(WorkspaceNode {
                    name,
                    path: full_path.to_string_lossy().to_string(),
                    kind: "file".to_string(),
                    children: None,
                });
            }
        }
    }
    dirs.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    files.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    dirs.extend(files);
    dirs
}

fn find_headless_browser() -> Option<PathBuf> {
    #[cfg(target_os = "windows")]
    let candidates = [
        r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
    ];
    #[cfg(target_os = "linux")]
    let candidates = [
        "/usr/bin/chromium",
        "/usr/bin/chromium-browser",
        "/usr/bin/google-chrome",
        "/usr/bin/microsoft-edge",
    ];
    #[cfg(target_os = "macos")]
    let candidates = [
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    ];
    for c in candidates {
        let p = PathBuf::from(c);
        if p.is_file() {
            return Some(p);
        }
    }
    None
}

fn recovery_path(app: &AppHandle) -> Option<PathBuf> {
    let dir = app.path().app_data_dir().ok()?;
    let _ = std::fs::create_dir_all(&dir);
    Some(dir.join("recovery.json"))
}

// ── Tauri Commands ──

#[tauri::command]
fn app_get_startup_flags(window: WebviewWindow, state: State<'_, AppState>) -> StartupFlags {
    let has_pending_file = state
        .pending_file
        .lock()
        .map(|g| g.is_some())
        .unwrap_or(false);
    let has_detached_tab = state
        .initial_tabs
        .lock()
        .map(|g| g.contains_key(window.label()))
        .unwrap_or(false);
    StartupFlags {
        has_pending_file,
        has_detached_tab,
    }
}

#[tauri::command]
fn app_ready(window: WebviewWindow, state: State<'_, AppState>) {
    let label = window.label().to_string();
    if let Ok(mut ready) = state.ready_windows.lock() {
        ready.insert(label.clone());
    }
    if let Ok(mut tabs) = state.initial_tabs.lock() {
        if let Some(tab) = tabs.remove(&label) {
            let _ = window.emit("tab:detached", tab);
        }
    }
    if let Ok(mut pending) = state.pending_file.lock() {
        if let Some(file) = pending.take() {
            let _ = window.emit("file:opened", file);
        }
    }
}

#[tauri::command]
fn window_minimize(window: WebviewWindow) {
    let _ = window.minimize();
}

#[tauri::command]
fn window_toggle_maximize(window: WebviewWindow) {
    if window.is_maximized().unwrap_or(false) {
        let _ = window.unmaximize();
    } else {
        let _ = window.maximize();
    }
}

#[tauri::command]
fn window_close(window: WebviewWindow) {
    let _ = window.close();
}

#[tauri::command]
fn app_cancel_close(window: WebviewWindow, state: State<'_, AppState>) {
    if let Ok(mut map) = state.close_states.lock() {
        if let Some(entry) = map.get_mut(window.label()) {
            entry.pending = false;
        }
    }
}

#[tauri::command]
fn app_confirm_close(window: WebviewWindow, state: State<'_, AppState>) {
    if let Ok(mut map) = state.close_states.lock() {
        map.insert(
            window.label().to_string(),
            CloseState {
                allow: true,
                pending: false,
            },
        );
    }
    let _ = window.close();
}

#[tauri::command]
fn tab_detach(
    app: AppHandle,
    window: WebviewWindow,
    tab: serde_json::Value,
    screen_point: Option<ScreenPoint>,
    state: State<'_, AppState>,
) -> bool {
    let pos = window.outer_position().ok();
    let size = window.outer_size().ok();
    let outside = match (pos, size, &screen_point) {
        (Some(p), Some(s), Some(pt)) => {
            pt.x < p.x as f64
                || pt.x > (p.x + s.width as i32) as f64
                || pt.y < p.y as f64
                || pt.y > (p.y + s.height as i32) as f64
        }
        _ => true,
    };
    if !outside {
        return false;
    }

    let id = state.detached_counter.fetch_add(1, Ordering::Relaxed);
    let label = format!("detached-{}", id);
    if let Ok(mut tabs) = state.initial_tabs.lock() {
        tabs.insert(label.clone(), tab);
    }
    if let Ok(mut states) = state.close_states.lock() {
        states.insert(label.clone(), CloseState::default());
    }

    let builder = WebviewWindowBuilder::new(&app, &label, WebviewUrl::App("index.html".into()))
        .title("MarkDesk")
        .inner_size(1200.0, 800.0)
        .min_inner_size(800.0, 600.0)
        .decorations(false);

    match builder.build() {
        Ok(new_win) => {
            if let Some(pt) = screen_point {
                let x = (pt.x - 300.0).max(0.0).round() as i32;
                let y = (pt.y - 30.0).max(0.0).round() as i32;
                let _ = new_win.set_position(PhysicalPosition::new(x, y));
            }
            let _ = new_win.set_focus();
            true
        }
        Err(_) => false,
    }
}

#[tauri::command]
async fn dialog_open_file(app: AppHandle) -> Option<FilePayload> {
    let picked = app
        .dialog()
        .file()
        .add_filter("Markdown", &["md", "markdown", "mdx", "txt"])
        .blocking_pick_file()?;
    let path = file_path_to_pathbuf(picked)?;
    let content = tokio::fs::read_to_string(&path).await.ok()?;
    Some(FilePayload {
        path: path.to_string_lossy().to_string(),
        content,
    })
}

#[tauri::command]
async fn dialog_open_backup(app: AppHandle) -> Option<BackupFilePayload> {
    let picked = app
        .dialog()
        .file()
        .add_filter("MarkDesk backup", &["json"])
        .blocking_pick_file()?;
    let path = file_path_to_pathbuf(picked)?;
    match tokio::fs::read_to_string(&path).await {
        Ok(content) => Some(BackupFilePayload {
            path: Some(path.to_string_lossy().to_string()),
            content: Some(content),
            error: None,
        }),
        Err(err) => Some(BackupFilePayload {
            path: None,
            content: None,
            error: Some(err.to_string()),
        }),
    }
}

#[tauri::command]
async fn file_open_recent(file_path: String) -> Option<FilePayload> {
    let path = PathBuf::from(&file_path);
    if !has_allowed_doc_ext(&path) {
        return None;
    }
    let content = tokio::fs::read_to_string(&path).await.ok()?;
    Some(FilePayload {
        path: file_path,
        content,
    })
}

#[tauri::command]
async fn file_save(
    file_path: String,
    content: String,
    state: State<'_, AppState>,
) -> Result<SaveResult, ()> {
    let path = PathBuf::from(&file_path);
    if !path.is_absolute() || !has_allowed_doc_ext(&path) {
        return Ok(SaveResult {
            success: false,
            path: None,
            error: Some("Invalid file path or extension".to_string()),
        });
    }
    mark_self_save(&state.recent_self_saves, &file_path);
    match tokio::fs::write(&path, content.as_bytes()).await {
        Ok(_) => Ok(SaveResult {
            success: true,
            path: Some(file_path),
            error: None,
        }),
        Err(err) => Ok(SaveResult {
            success: false,
            path: None,
            error: Some(err.to_string()),
        }),
    }
}

#[tauri::command]
async fn dialog_save_as(
    app: AppHandle,
    default_name: String,
    content: String,
    state: State<'_, AppState>,
) -> Result<Option<PathOrError>, ()> {
    let file_name = if default_name.trim().is_empty() {
        "untitled.md".to_string()
    } else {
        default_name
    };
    let Some(picked) = app
        .dialog()
        .file()
        .set_file_name(&file_name)
        .add_filter("Markdown", &["md"])
        .blocking_save_file()
    else {
        return Ok(None);
    };
    let Some(path) = file_path_to_pathbuf(picked) else {
        return Ok(None);
    };
    let path_str = path.to_string_lossy().to_string();
    mark_self_save(&state.recent_self_saves, &path_str);
    match tokio::fs::write(&path, content.as_bytes()).await {
        Ok(_) => Ok(Some(PathOrError {
            path: Some(path_str),
            error: None,
        })),
        Err(err) => Ok(Some(PathOrError {
            path: None,
            error: Some(err.to_string()),
        })),
    }
}

#[tauri::command]
async fn dialog_open_image(
    app: AppHandle,
    markdown_file_path: Option<String>,
) -> Option<ImageOpenResult> {
    let picked = app
        .dialog()
        .file()
        .add_filter("Images", &["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp"])
        .blocking_pick_file()?;
    let image_path = file_path_to_pathbuf(picked)?;

    // Saved document: copy image to sibling assets/ folder with portable relative path.
    if let Some(md_str) = markdown_file_path {
        let md_path = PathBuf::from(&md_str);
        if md_path.is_absolute() {
            if let Some(doc_dir) = md_path.parent() {
                let assets_dir = doc_dir.join("assets");
                if tokio::fs::create_dir_all(&assets_dir).await.is_ok() {
                    let ext = image_path
                        .extension()
                        .and_then(|e| e.to_str())
                        .map(|e| format!(".{}", e.to_ascii_lowercase()))
                        .unwrap_or_default();
                    let raw_stem = image_path
                        .file_stem()
                        .and_then(|s| s.to_str())
                        .unwrap_or("image");
                    let safe_stem: String = raw_stem
                        .chars()
                        .map(|c| {
                            if c.is_alphanumeric() || c == '-' || c == '_' || c == '.' {
                                c
                            } else {
                                '-'
                            }
                        })
                        .collect();
                    let base = safe_stem.trim_matches('-');
                    let base = if base.is_empty() { "image" } else { base };

                    let mut candidate = format!("{}{}", base, ext);
                    let mut counter = 1u32;
                    while assets_dir.join(&candidate).exists() {
                        candidate = format!("{}-{}{}", base, counter, ext);
                        counter += 1;
                    }
                    let target = assets_dir.join(&candidate);
                    if tokio::fs::copy(&image_path, &target).await.is_ok() {
                        return Some(ImageOpenResult {
                            path: target.to_string_lossy().to_string(),
                            markdown_path: format!("./assets/{}", candidate),
                        });
                    }
                }
            }
        }
    }

    // Unsaved draft fallback: Base64 data URL.
    let bytes = tokio::fs::read(&image_path).await.ok()?;
    let ext = image_path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    let mime = match ext.as_str() {
        "jpg" | "jpeg" => "image/jpeg",
        "png" => "image/png",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "svg" => "image/svg+xml",
        "bmp" => "image/bmp",
        _ => "application/octet-stream",
    };
    let encoded = base64::engine::general_purpose::STANDARD.encode(bytes);
    Some(ImageOpenResult {
        path: image_path.to_string_lossy().to_string(),
        markdown_path: format!("data:{};base64,{}", mime, encoded),
    })
}

#[tauri::command]
async fn dialog_open_folder(app: AppHandle) -> Option<OpenFolderResult> {
    let picked = app.dialog().file().blocking_pick_folder()?;
    let root = file_path_to_pathbuf(picked)?;
    let name = root
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| root.to_string_lossy().to_string());
    let root_clone = root.clone();
    let tree = tokio::task::spawn_blocking(move || scan_workspace_tree(&root_clone, 0))
        .await
        .unwrap_or_default();
    Some(OpenFolderResult {
        root_path: root.to_string_lossy().to_string(),
        name,
        tree,
    })
}

#[tauri::command]
async fn workspace_read_tree(root_path: String) -> Vec<WorkspaceNode> {
    let root = PathBuf::from(&root_path);
    if !root.is_absolute() || !root.is_dir() {
        return Vec::new();
    }
    tokio::task::spawn_blocking(move || scan_workspace_tree(&root, 0))
        .await
        .unwrap_or_default()
}

#[tauri::command]
async fn workspace_create_file(
    dir_path: String,
    raw_name: String,
    state: State<'_, AppState>,
) -> Result<CreateFileResult, ()> {
    let dir = PathBuf::from(&dir_path);
    if !dir.is_absolute() || !dir.is_dir() {
        return Ok(CreateFileResult {
            path: None,
            name: None,
            content: None,
            error: Some("Invalid directory".to_string()),
        });
    }
    let clean: String = raw_name
        .trim()
        .chars()
        .filter(|c| !matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*'))
        .collect();
    if clean.is_empty() {
        return Ok(CreateFileResult {
            path: None,
            name: None,
            content: None,
            error: Some("Invalid file name".to_string()),
        });
    }
    let p_check = PathBuf::from(&clean);
    let final_name = if has_allowed_doc_ext(&p_check) {
        clean
    } else {
        format!("{}.md", clean)
    };
    let target = dir.join(&final_name);
    let target_str = target.to_string_lossy().to_string();
    mark_self_save(&state.recent_self_saves, &target_str);
    match tokio::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&target)
        .await
    {
        Ok(_) => Ok(CreateFileResult {
            path: Some(target_str),
            name: Some(final_name),
            content: Some(String::new()),
            error: None,
        }),
        Err(err) => Ok(CreateFileResult {
            path: None,
            name: None,
            content: None,
            error: Some(err.to_string()),
        }),
    }
}

#[tauri::command]
async fn workspace_delete_file(
    target_path: String,
    state: State<'_, AppState>,
) -> Result<SaveResult, ()> {
    let path = PathBuf::from(&target_path);
    if !path.is_absolute() || !has_allowed_doc_ext(&path) {
        return Ok(SaveResult {
            success: false,
            path: None,
            error: Some("Invalid file path".to_string()),
        });
    }
    if let Ok(mut watchers) = state.watchers.lock() {
        watchers.remove(&target_path.to_lowercase());
    }
    match trash::delete(&path) {
        Ok(_) => Ok(SaveResult {
            success: true,
            path: Some(target_path),
            error: None,
        }),
        Err(err) => Ok(SaveResult {
            success: false,
            path: None,
            error: Some(err.to_string()),
        }),
    }
}

#[tauri::command]
fn file_watch(app: AppHandle, file_path: String, state: State<'_, AppState>) {
    let path = PathBuf::from(&file_path);
    if !path.is_absolute() || !has_allowed_doc_ext(&path) || !path.is_file() {
        return;
    }
    let key = file_path.to_lowercase();
    let Ok(mut watchers) = state.watchers.lock() else {
        return;
    };
    if watchers.contains_key(&key) {
        return;
    }

    let saves = Arc::clone(&state.recent_self_saves);
    let watched_path = file_path.clone();
    let app_clone = app.clone();
    let last_emit = Arc::new(Mutex::new(Instant::now() - Duration::from_secs(5)));

    let watcher = notify::recommended_watcher(move |res: notify::Result<Event>| {
        if res.is_err() {
            return;
        }
        if is_recent_self_save(&saves, &watched_path) {
            return;
        }
        if let Ok(mut last) = last_emit.lock() {
            if last.elapsed() < Duration::from_millis(350) {
                return;
            }
            *last = Instant::now();
        }
        if let Ok(content) = std::fs::read_to_string(&watched_path) {
            let payload = FilePayload {
                path: watched_path.clone(),
                content,
            };
            let _ = app_clone.emit("file:external-changed", payload);
        }
    });

    if let Ok(mut w) = watcher {
        if w.watch(&path, RecursiveMode::NonRecursive).is_ok() {
            watchers.insert(key, w);
        }
    }
}

#[tauri::command]
fn file_unwatch(file_path: String, state: State<'_, AppState>) {
    if let Ok(mut watchers) = state.watchers.lock() {
        watchers.remove(&file_path.to_lowercase());
    }
}

#[tauri::command]
async fn dialog_export_pdf(
    app: AppHandle,
    default_name: String,
    html: String,
) -> Option<PathOrError> {
    let picked = app
        .dialog()
        .file()
        .set_file_name(if default_name.is_empty() {
            "untitled.pdf"
        } else {
            &default_name
        })
        .add_filter("PDF document", &["pdf"])
        .blocking_save_file()?;
    let out_path = file_path_to_pathbuf(picked)?;

    let Some(browser) = find_headless_browser() else {
        return Some(PathOrError {
            path: None,
            error: Some("未检测到 Edge/Chrome 渲染引擎，请使用系统打印保存 PDF。".to_string()),
        });
    };

    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let temp_html = std::env::temp_dir().join(format!("markdesk-pdf-{}.html", ts));
    if let Err(err) = tokio::fs::write(&temp_html, html.as_bytes()).await {
        return Some(PathOrError {
            path: None,
            error: Some(err.to_string()),
        });
    }

    let file_url = format!(
        "file:///{}",
        temp_html.to_string_lossy().replace('\\', "/")
    );
    let out_arg = format!("--print-to-pdf={}", out_path.to_string_lossy());
    let output = tokio::task::spawn_blocking(move || {
        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x08000000;
            Command::new(&browser)
                .creation_flags(CREATE_NO_WINDOW)
                .args([
                    "--headless=new",
                    "--disable-gpu",
                    "--no-pdf-header-footer",
                    &out_arg,
                    &file_url,
                ])
                .output()
        }
        #[cfg(not(target_os = "windows"))]
        {
            Command::new(&browser)
                .args([
                    "--headless=new",
                    "--disable-gpu",
                    "--no-pdf-header-footer",
                    &out_arg,
                    &file_url,
                ])
                .output()
        }
    })
    .await;

    let _ = tokio::fs::remove_file(&temp_html).await;

    match output {
        Ok(Ok(res)) if res.status.success() && out_path.is_file() => Some(PathOrError {
            path: Some(out_path.to_string_lossy().to_string()),
            error: None,
        }),
        Ok(Ok(res)) => Some(PathOrError {
            path: None,
            error: Some(String::from_utf8_lossy(&res.stderr).to_string()),
        }),
        Ok(Err(err)) => Some(PathOrError {
            path: None,
            error: Some(err.to_string()),
        }),
        Err(err) => Some(PathOrError {
            path: None,
            error: Some(err.to_string()),
        }),
    }
}

#[tauri::command]
async fn dialog_export_png(
    app: AppHandle,
    default_name: String,
    png_base64: String,
) -> Option<PathOrError> {
    let picked = app
        .dialog()
        .file()
        .set_file_name(if default_name.is_empty() {
            "untitled.png"
        } else {
            &default_name
        })
        .add_filter("PNG Image", &["png"])
        .blocking_save_file()?;
    let out_path = file_path_to_pathbuf(picked)?;
    let raw_b64 = png_base64
        .split_once(',')
        .map(|(_, b)| b)
        .unwrap_or(&png_base64);
    let bytes = match base64::engine::general_purpose::STANDARD.decode(raw_b64) {
        Ok(b) => b,
        Err(err) => {
            return Some(PathOrError {
                path: None,
                error: Some(err.to_string()),
            })
        }
    };
    match tokio::fs::write(&out_path, bytes).await {
        Ok(_) => Some(PathOrError {
            path: Some(out_path.to_string_lossy().to_string()),
            error: None,
        }),
        Err(err) => Some(PathOrError {
            path: None,
            error: Some(err.to_string()),
        }),
    }
}

#[tauri::command]
async fn recovery_save(
    app: AppHandle,
    drafts: Vec<serde_json::Value>,
) -> Result<SaveResult, ()> {
    let Some(path) = recovery_path(&app) else {
        return Ok(SaveResult {
            success: false,
            path: None,
            error: None,
        });
    };
    if drafts.is_empty() {
        let _ = tokio::fs::remove_file(&path).await;
        return Ok(SaveResult {
            success: true,
            path: None,
            error: None,
        });
    }
    let body = serde_json::json!({ "version": 1, "drafts": drafts });
    match tokio::fs::write(&path, body.to_string().as_bytes()).await {
        Ok(_) => Ok(SaveResult {
            success: true,
            path: None,
            error: None,
        }),
        Err(err) => Ok(SaveResult {
            success: false,
            path: None,
            error: Some(err.to_string()),
        }),
    }
}

#[tauri::command]
async fn recovery_load(app: AppHandle) -> Vec<serde_json::Value> {
    let Some(path) = recovery_path(&app) else {
        return Vec::new();
    };
    let Ok(raw) = tokio::fs::read_to_string(&path).await else {
        return Vec::new();
    };
    let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw) else {
        return Vec::new();
    };
    val.get("drafts")
        .and_then(|d| d.as_array())
        .cloned()
        .unwrap_or_default()
}

#[tauri::command]
async fn recovery_clear(app: AppHandle) -> Result<SaveResult, ()> {
    if let Some(path) = recovery_path(&app) {
        let _ = tokio::fs::remove_file(&path).await;
    }
    Ok(SaveResult {
        success: true,
        path: None,
        error: None,
    })
}

fn parse_semver(v: &str) -> (u64, u64, u64) {
    let clean = v.trim().trim_start_matches('v');
    let mut parts = clean.split('.').map(|s| s.parse::<u64>().unwrap_or(0));
    (
        parts.next().unwrap_or(0),
        parts.next().unwrap_or(0),
        parts.next().unwrap_or(0),
    )
}

#[tauri::command]
fn updates_configure(language: Option<String>, state: State<'_, AppState>) {
    if let Some(lang) = language {
        if let Ok(mut g) = state.language.lock() {
            *g = lang;
        }
    }
}

#[tauri::command]
async fn updates_check(
    app: AppHandle,
    language: Option<String>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    if let Some(lang) = language {
        if let Ok(mut g) = state.language.lock() {
            *g = lang;
        }
    }
    let _ = app.emit(
        "updates:status",
        UpdateStatus {
            state: "checking".to_string(),
            version: None,
            percent: None,
            bytes_per_second: None,
            transferred: None,
            total: None,
            message: None,
            download_url: None,
        },
    );

    let client = reqwest::Client::builder()
        .user_agent("MarkDesk-Updater/0.5.0")
        .timeout(Duration::from_secs(12))
        .build()
        .map_err(|e| e.to_string())?;

    let resp = client
        .get("https://api.github.com/repos/kalen2482/MarkDesk/releases/latest")
        .send()
        .await;

    let Ok(res) = resp else {
        let _ = app.emit(
            "updates:status",
            UpdateStatus {
                state: "error".to_string(),
                version: None,
                percent: None,
                bytes_per_second: None,
                transferred: None,
                total: None,
                message: Some("暂时无法检查更新，请稍后重试。".to_string()),
                download_url: None,
            },
        );
        return Ok(());
    };

    let Ok(json) = res.json::<serde_json::Value>().await else {
        let _ = app.emit(
            "updates:status",
            UpdateStatus {
                state: "idle".to_string(),
                version: None,
                percent: None,
                bytes_per_second: None,
                transferred: None,
                total: None,
                message: None,
                download_url: None,
            },
        );
        return Ok(());
    };

    let latest_tag = json
        .get("tag_name")
        .and_then(|v| v.as_str())
        .unwrap_or("0.5.0");
    let latest_ver = latest_tag.trim_start_matches('v').to_string();
    let current_ver = env!("CARGO_PKG_VERSION");

    if parse_semver(&latest_ver) > parse_semver(current_ver) {
        let download_url = json
            .get("assets")
            .and_then(|a| a.as_array())
            .and_then(|assets| {
                assets.iter().find_map(|item| {
                    let name = item.get("name")?.as_str()?;
                    if name.ends_with(".exe") {
                        item.get("browser_download_url")?.as_str().map(String::from)
                    } else {
                        None
                    }
                })
            });
        let _ = app
            .notification()
            .builder()
            .title("发现新版本")
            .body(format!("发现 MarkDesk v{}", latest_ver))
            .show();
        let _ = app.emit(
            "updates:status",
            UpdateStatus {
                state: "available".to_string(),
                version: Some(latest_ver),
                percent: None,
                bytes_per_second: None,
                transferred: None,
                total: None,
                message: None,
                download_url,
            },
        );
    } else {
        let _ = app.emit(
            "updates:status",
            UpdateStatus {
                state: "idle".to_string(),
                version: None,
                percent: None,
                bytes_per_second: None,
                transferred: None,
                total: None,
                message: None,
                download_url: None,
            },
        );
    }
    Ok(())
}

#[tauri::command]
fn updates_install(state: State<'_, AppState>) {
    if let Ok(guard) = state.downloaded_installer.lock() {
        if let Some(installer) = guard.as_ref() {
            let _ = Command::new(installer).spawn();
        }
    }
}

pub fn run() {
    let initial_file = file_from_argv(&std::env::args().collect::<Vec<_>>());
    let app_state = AppState::default();
    if let Some(file) = initial_file {
        if let Ok(mut pending) = app_state.pending_file.lock() {
            *pending = Some(file);
        }
    }
    if let Ok(mut states) = app_state.close_states.lock() {
        states.insert("main".to_string(), CloseState::default());
    }

    tauri::Builder::default()
        .manage(app_state)
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.unminimize();
                let _ = win.set_focus();
                if let Some(file) = file_from_argv(&argv) {
                    let _ = win.emit("file:opened", file);
                }
            }
        }))
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let state = window.state::<AppState>();
                let label = window.label().to_string();
                let mut should_emit = false;
                let mut allow_close = false;
                if let Ok(mut map) = state.close_states.lock() {
                    let entry = map.entry(label).or_default();
                    if entry.allow {
                        allow_close = true;
                    } else if !entry.pending {
                        entry.pending = true;
                        should_emit = true;
                    }
                }
                if !allow_close {
                    api.prevent_close();
                    if should_emit {
                        let _ = window.emit("app:close-requested", ());
                    }
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            app_get_startup_flags,
            app_ready,
            window_minimize,
            window_toggle_maximize,
            window_close,
            app_cancel_close,
            app_confirm_close,
            tab_detach,
            dialog_open_file,
            dialog_open_backup,
            file_open_recent,
            file_save,
            dialog_save_as,
            dialog_open_image,
            dialog_open_folder,
            workspace_read_tree,
            workspace_create_file,
            workspace_delete_file,
            file_watch,
            file_unwatch,
            dialog_export_pdf,
            dialog_export_png,
            recovery_save,
            recovery_load,
            recovery_clear,
            updates_configure,
            updates_check,
            updates_install,
        ])
        .run(tauri::generate_context!())
        .expect("error while running MarkDesk Tauri application");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn allowed_doc_extensions_are_case_insensitive() {
        assert!(has_allowed_doc_ext(Path::new("notes.md")));
        assert!(has_allowed_doc_ext(Path::new("README.MARKDOWN")));
        assert!(has_allowed_doc_ext(Path::new("doc.mdx")));
        assert!(has_allowed_doc_ext(Path::new("plain.TXT")));
        assert!(!has_allowed_doc_ext(Path::new("script.exe")));
        assert!(!has_allowed_doc_ext(Path::new("archive.zip")));
        assert!(!has_allowed_doc_ext(Path::new("no_extension")));
    }

    #[test]
    fn parse_semver_compares_versions_correctly() {
        assert!(parse_semver("0.5.0") > parse_semver("0.4.0"));
        assert!(parse_semver("v1.0.0") > parse_semver("0.9.9"));
        assert_eq!(parse_semver("v0.5.0"), parse_semver("0.5.0"));
        assert!(parse_semver("0.5.1") > parse_semver("0.5.0"));
    }

    #[test]
    fn strip_win_unc_removes_extended_prefix() {
        assert_eq!(
            strip_win_unc(Path::new(r"\\?\D:\markdesk\README.md")),
            r"D:\markdesk\README.md"
        );
        assert_eq!(
            strip_win_unc(Path::new(r"D:\markdesk\README.md")),
            r"D:\markdesk\README.md"
        );
    }

    #[test]
    fn scan_workspace_tree_filters_hidden_and_skips_non_docs() {
        let ts = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let root = std::env::temp_dir().join(format!("markdesk-tree-test-{}", ts));
        let sub = root.join("docs");
        let ignored = root.join("node_modules");
        std::fs::create_dir_all(&sub).unwrap();
        std::fs::create_dir_all(&ignored).unwrap();
        std::fs::write(root.join("a.md"), "# A").unwrap();
        std::fs::write(root.join("ignore.png"), "bin").unwrap();
        std::fs::write(sub.join("guide.mdx"), "# Guide").unwrap();
        std::fs::write(ignored.join("pkg.md"), "# Ignored").unwrap();

        let tree = scan_workspace_tree(&root, 0);
        assert_eq!(tree.len(), 2);
        assert_eq!(tree[0].name, "docs");
        assert_eq!(tree[0].kind, "directory");
        assert_eq!(tree[0].children.as_ref().unwrap().len(), 1);
        assert_eq!(tree[0].children.as_ref().unwrap()[0].name, "guide.mdx");
        assert_eq!(tree[1].name, "a.md");
        assert_eq!(tree[1].kind, "file");

        let _ = std::fs::remove_dir_all(&root);
    }
}
