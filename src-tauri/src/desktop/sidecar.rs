use rand::rngs::OsRng;
use rand::RngCore;
use serde::{Deserialize, Serialize};
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, Url};

#[cfg(unix)]
use std::os::unix::fs::PermissionsExt;
#[cfg(unix)]
use std::os::unix::process::CommandExt;
#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[derive(Debug, Deserialize)]
struct SidecarReadyMessage {
    event: String,
    port: Option<u16>,
    #[allow(dead_code)]
    pid: Option<u32>,
}

#[cfg(windows)]
struct WindowsJob {
    handle: windows_sys::Win32::Foundation::HANDLE,
}

#[cfg(windows)]
unsafe impl Send for WindowsJob {}
#[cfg(windows)]
unsafe impl Sync for WindowsJob {}

#[cfg(windows)]
impl WindowsJob {
    fn create_kill_on_close() -> Result<Self, String> {
        use std::mem::{size_of, zeroed};
        use windows_sys::Win32::Foundation::CloseHandle;
        use windows_sys::Win32::System::JobObjects::{
            CreateJobObjectW, JobObjectExtendedLimitInformation, SetInformationJobObject,
            JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
        };

        unsafe {
            let handle = CreateJobObjectW(std::ptr::null(), std::ptr::null());
            if handle.is_null() {
                return Err("Failed to create Windows Job Object".to_string());
            }

            let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = zeroed();
            info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;

            let ok = SetInformationJobObject(
                handle,
                JobObjectExtendedLimitInformation,
                &info as *const _ as *const std::ffi::c_void,
                size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
            );
            if ok == 0 {
                CloseHandle(handle);
                return Err("Failed to configure JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE".to_string());
            }

            Ok(Self { handle })
        }
    }

    fn assign_pid(&self, pid: u32) -> Result<(), String> {
        use windows_sys::Win32::Foundation::CloseHandle;
        use windows_sys::Win32::System::JobObjects::AssignProcessToJobObject;
        use windows_sys::Win32::System::Threading::{
            OpenProcess, PROCESS_SET_QUOTA, PROCESS_TERMINATE,
        };

        unsafe {
            let proc_handle = OpenProcess(PROCESS_SET_QUOTA | PROCESS_TERMINATE, 0, pid);
            if proc_handle.is_null() {
                return Err(format!("Failed to open sidecar process {pid} for Job Object"));
            }
            let ok = AssignProcessToJobObject(self.handle, proc_handle);
            CloseHandle(proc_handle);
            if ok == 0 {
                return Err(format!("Failed to assign sidecar process {pid} to Job Object"));
            }
            Ok(())
        }
    }
}

#[cfg(windows)]
impl Drop for WindowsJob {
    fn drop(&mut self) {
        unsafe {
            if !self.handle.is_null() {
                windows_sys::Win32::Foundation::CloseHandle(self.handle);
                self.handle = std::ptr::null_mut();
            }
        }
    }
}

#[cfg(unix)]
struct UnixProcessGroup {
    pgid: libc::pid_t,
}

#[cfg(unix)]
impl UnixProcessGroup {
    fn terminate_and_wait(&self, child: &mut Child) {
        if let Ok(None) = child.try_wait() {
            if self.pgid > 0 {
                unsafe {
                    libc::killpg(self.pgid, libc::SIGTERM);
                }
            } else {
                let _ = child.kill();
            }

            let deadline = Instant::now() + Duration::from_millis(700);
            while Instant::now() < deadline {
                match child.try_wait() {
                    Ok(Some(_)) => return,
                    Ok(None) => std::thread::sleep(Duration::from_millis(40)),
                    Err(_) => break,
                }
            }

            if let Ok(None) = child.try_wait() {
                if self.pgid > 0 {
                    unsafe {
                        libc::killpg(self.pgid, libc::SIGKILL);
                    }
                } else {
                    let _ = child.kill();
                }
            }
            let _ = child.wait();
        }
    }
}

#[cfg(windows)]
type SidecarProcessGuard = WindowsJob;
#[cfg(unix)]
type SidecarProcessGuard = UnixProcessGroup;
#[cfg(not(any(windows, unix)))]
struct SidecarProcessGuard;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopBootStatus {
    pub starting: bool,
    pub ready: bool,
    pub last_error: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ShutdownPhase {
    Running,
    ShuttingDown,
    ReadyToExit,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ExitDecision {
    /// Transitioned from Running -> ShuttingDown; caller must prevent exit and start shutdown.
    StartShutdown,
    /// Already ShuttingDown; caller must still prevent exit without spawning a duplicate shutdown.
    WaitForShutdown,
    /// ReadyToExit; caller may let the exit proceed.
    AllowExit,
}

struct SidecarInner {
    port: Option<u16>,
    token: Option<String>,
    child: Option<Child>,
    stdin: Option<ChildStdin>,
    #[allow(dead_code)]
    job: Option<SidecarProcessGuard>,
    starting: bool,
    phase: ShutdownPhase,
    last_error: Option<String>,
}

impl Default for SidecarInner {
    fn default() -> Self {
        Self {
            port: None,
            token: None,
            child: None,
            stdin: None,
            job: None,
            starting: false,
            phase: ShutdownPhase::Running,
            last_error: None,
        }
    }
}

#[derive(Default)]
pub struct SidecarState {
    inner: Mutex<SidecarInner>,
}

impl SidecarState {
    pub fn request_exit(&self) -> ExitDecision {
        let mut inner = self.inner.lock().unwrap_or_else(|p| p.into_inner());
        match inner.phase {
            ShutdownPhase::Running => {
                inner.phase = ShutdownPhase::ShuttingDown;
                ExitDecision::StartShutdown
            }
            ShutdownPhase::ShuttingDown => ExitDecision::WaitForShutdown,
            ShutdownPhase::ReadyToExit => ExitDecision::AllowExit,
        }
    }

    pub fn mark_ready_to_exit(&self) {
        let mut inner = self.inner.lock().unwrap_or_else(|p| p.into_inner());
        inner.phase = ShutdownPhase::ReadyToExit;
    }

    pub fn is_shutting_down(&self) -> bool {
        let inner = self.inner.lock().unwrap_or_else(|p| p.into_inner());
        inner.phase != ShutdownPhase::Running
    }

    pub fn bound_port(&self) -> Option<u16> {
        let inner = self.inner.lock().unwrap_or_else(|p| p.into_inner());
        inner.port
    }

    pub fn port_and_token(&self) -> Option<(u16, String)> {
        let inner = self.inner.lock().unwrap_or_else(|p| p.into_inner());
        match (inner.port, inner.token.as_ref()) {
            (Some(port), Some(token)) if inner.phase == ShutdownPhase::Running => {
                Some((port, token.clone()))
            }
            _ => None,
        }
    }

    pub fn boot_status(&self) -> DesktopBootStatus {
        let inner = self.inner.lock().unwrap_or_else(|p| p.into_inner());
        DesktopBootStatus {
            starting: inner.starting,
            ready: inner.port.is_some() && !inner.starting,
            last_error: inner.last_error.clone(),
        }
    }

    pub fn is_busy_or_exiting(&self) -> bool {
        let inner = self.inner.lock().unwrap_or_else(|p| p.into_inner());
        inner.starting || inner.phase != ShutdownPhase::Running
    }
}

fn random_hex_256() -> String {
    let mut bytes = [0u8; 32];
    OsRng.fill_bytes(&mut bytes);
    let mut out = String::with_capacity(64);
    for b in bytes {
        use std::fmt::Write;
        let _ = write!(&mut out, "{b:02x}");
    }
    out
}

/// Strips Windows extended-length verbatim path prefixes (`\\?\X:\...` -> `X:\...`,
/// `\\?\UNC\server\share\...` -> `\\server\share\...`).
///
/// Tauri v2's `resource_dir()` on Windows returns `\\?\`-prefixed paths, which causes
/// Node.js's CJS loader (`fs.realpathSync`) to fail with `EISDIR: lstat 'C:'` when passed
/// as the entry script or working directory.
#[cfg(windows)]
fn strip_windows_verbatim_prefix(path: PathBuf) -> PathBuf {
    use std::ffi::OsString;
    use std::os::windows::ffi::{OsStrExt, OsStringExt};

    let wide: Vec<u16> = path.as_os_str().encode_wide().collect();

    // `\\?\UNC\server\share...` -> `\\server\share...`
    if wide.len() >= 8
        && wide[0] == b'\\' as u16
        && wide[1] == b'\\' as u16
        && wide[2] == b'?' as u16
        && wide[3] == b'\\' as u16
        && (wide[4] == b'U' as u16 || wide[4] == b'u' as u16)
        && (wide[5] == b'N' as u16 || wide[5] == b'n' as u16)
        && (wide[6] == b'C' as u16 || wide[6] == b'c' as u16)
        && wide[7] == b'\\' as u16
    {
        let mut out = Vec::with_capacity(wide.len() - 6);
        out.push(b'\\' as u16);
        out.push(b'\\' as u16);
        out.extend_from_slice(&wide[8..]);
        return PathBuf::from(OsString::from_wide(&out));
    }

    // `\\?\C:\...` -> `C:\...`
    if wide.len() >= 7
        && wide[0] == b'\\' as u16
        && wide[1] == b'\\' as u16
        && wide[2] == b'?' as u16
        && wide[3] == b'\\' as u16
        && wide[4] <= 127
        && (wide[4] as u8).is_ascii_alphabetic()
        && wide[5] == b':' as u16
        && wide[6] == b'\\' as u16
    {
        return PathBuf::from(OsString::from_wide(&wide[4..]));
    }

    path
}

#[cfg(not(windows))]
fn strip_windows_verbatim_prefix(path: PathBuf) -> PathBuf {
    path
}

pub fn ensure_app_data_dir(app: &AppHandle) -> Result<PathBuf, Box<dyn std::error::Error>> {
    let data_dir = strip_windows_verbatim_prefix(app.path().app_data_dir()?);
    std::fs::create_dir_all(&data_dir)?;
    Ok(data_dir)
}

pub fn is_allowed_navigation(app: &AppHandle, url: &Url) -> bool {
    if !url.username().is_empty() || url.password().is_some() {
        return false;
    }

    let scheme = url.scheme();
    let host = url.host_str().unwrap_or_default();

    if scheme == "tauri" && host.eq_ignore_ascii_case("localhost") && url.port().is_none() {
        return true;
    }
    if (scheme == "http" || scheme == "https")
        && host.eq_ignore_ascii_case("tauri.localhost")
        && url.port().is_none()
    {
        return true;
    }
    if scheme == "http" && host == "127.0.0.1" {
        let state = app.state::<SidecarState>();
        if let Some(bound_port) = state.bound_port() {
            if url.port() == Some(bound_port) {
                return true;
            }
        }
    }
    false
}

pub fn is_allowed_pet_navigation(app: &AppHandle, url: &Url) -> bool {
    if !is_allowed_navigation(app, url) {
        return false;
    }
    if url.scheme() == "http" && url.host_str() == Some("127.0.0.1") {
        let path = url.path();
        return path == "/__nm_internal/bootstrap"
            || path == "/desktop-pet"
            || path.starts_with("/desktop-pet/");
    }
    true
}

#[derive(Debug, Deserialize)]
struct IssueBootstrapResponse {
    url: String,
}

pub fn issue_bootstrap_url(app: &AppHandle, next_path: &str) -> Result<String, String> {
    let (port, token) = app
        .state::<SidecarState>()
        .port_and_token()
        .ok_or_else(|| "本地服务尚未就绪，无法打开桌宠窗口".to_string())?;

    let endpoint = format!("http://127.0.0.1:{port}/__nm_internal/issue-bootstrap");
    let body = serde_json::json!({ "next": next_path });
    let resp_json = tauri::async_runtime::block_on(async move {
        let client = build_local_http_client(Duration::from_secs(3))?;
        let resp = client
            .post(&endpoint)
            .header("X-NewMeet-Token", &token)
            .json(&body)
            .send()
            .await
            .map_err(|e| format!("请求本地启动凭证失败：{e}"))?;
        if !resp.status().is_success() {
            return Err(format!("签发启动凭证失败：HTTP {}", resp.status()));
        }
        resp.json::<IssueBootstrapResponse>()
            .await
            .map_err(|e| format!("解析启动凭证失败：{e}"))
    })?;
    Ok(resp_json.url)
}

pub fn sidecar_port_and_token(app: &AppHandle) -> Result<(u16, String), String> {
    app.state::<SidecarState>()
        .port_and_token()
        .ok_or_else(|| "本地服务尚未就绪".to_string())
}

fn current_target_triple_candidates() -> &'static [&'static str] {
    #[cfg(all(target_os = "windows", target_arch = "x86_64"))]
    return &["newmeet-node.exe", "newmeet-node-x86_64-pc-windows-msvc.exe"];
    #[cfg(all(target_os = "windows", target_arch = "aarch64"))]
    return &["newmeet-node.exe", "newmeet-node-aarch64-pc-windows-msvc.exe"];
    #[cfg(all(target_os = "linux", target_arch = "x86_64"))]
    return &["newmeet-node", "newmeet-node-x86_64-unknown-linux-gnu"];
    #[cfg(all(target_os = "linux", target_arch = "aarch64"))]
    return &["newmeet-node", "newmeet-node-aarch64-unknown-linux-gnu"];
    #[cfg(not(any(target_os = "windows", target_os = "linux")))]
    return &["newmeet-node"];
}

fn resolve_node_binary() -> Result<PathBuf, String> {
    let mut searched = Vec::new();
    let names = current_target_triple_candidates();

    if let Ok(exe) = std::env::current_exe() {
        let exe = strip_windows_verbatim_prefix(exe);
        if let Some(dir) = exe.parent() {
            for name in names {
                let candidate = strip_windows_verbatim_prefix(dir.join(name));
                searched.push(candidate.clone());
                if candidate.is_file() {
                    return Ok(candidate);
                }
            }
        }
    }

    let dev_bin_dir = strip_windows_verbatim_prefix(
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("binaries"),
    );
    for name in names {
        let candidate = strip_windows_verbatim_prefix(dev_bin_dir.join(name));
        searched.push(candidate.clone());
        if candidate.is_file() {
            return Ok(candidate);
        }
    }

    Err(format!(
        "找不到内置 Node.js 运行时（已查找：{}）",
        searched
            .iter()
            .map(|p| p.display().to_string())
            .collect::<Vec<_>>()
            .join(", ")
    ))
}

fn resolve_sidecar_entry(app: &AppHandle) -> Result<(PathBuf, PathBuf), String> {
    let mut searched = Vec::new();

    if let Ok(res_dir) = app.path().resource_dir() {
        let res_dir = strip_windows_verbatim_prefix(res_dir);
        let candidates = [
            res_dir.join("resources").join("server").join("sidecar-entry.cjs"),
            res_dir.join("server").join("sidecar-entry.cjs"),
        ];
        for entry in candidates {
            let entry = strip_windows_verbatim_prefix(entry);
            searched.push(entry.clone());
            if entry.is_file() {
                let server_dir =
                    strip_windows_verbatim_prefix(entry.parent().unwrap_or(&res_dir).to_path_buf());
                return Ok((server_dir, entry));
            }
        }
    }

    let dev_entry = strip_windows_verbatim_prefix(
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("resources")
            .join("server")
            .join("sidecar-entry.cjs"),
    );
    searched.push(dev_entry.clone());
    if dev_entry.is_file() {
        let server_dir = strip_windows_verbatim_prefix(dev_entry.parent().unwrap().to_path_buf());
        return Ok((server_dir, dev_entry));
    }

    Err(format!(
        "找不到本地服务入口文件（已查找：{}）",
        searched
            .iter()
            .map(|p| p.display().to_string())
            .collect::<Vec<_>>()
            .join(", ")
    ))
}

pub fn build_local_http_client(timeout: Duration) -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .no_proxy()
        .timeout(timeout)
        .build()
        .map_err(|e| format!("初始化本地 HTTP 客户端失败：{e}"))
}

pub async fn issue_bootstrap_url_async(app: &AppHandle, next_path: &str) -> Result<String, String> {
    let (port, token) = sidecar_port_and_token(app)?;
    let endpoint = format!("http://127.0.0.1:{port}/__nm_internal/issue-bootstrap");
    let body = serde_json::json!({ "next": next_path });
    let client = build_local_http_client(Duration::from_secs(3))?;
    let resp = client
        .post(&endpoint)
        .header("X-NewMeet-Token", &token)
        .json(&body)
        .send()
        .await
        .map_err(|e| format!("请求本地启动凭证失败：{e}"))?;
    if !resp.status().is_success() {
        return Err(format!("签发启动凭证失败：HTTP {}", resp.status()));
    }
    let resp_json = resp
        .json::<IssueBootstrapResponse>()
        .await
        .map_err(|e| format!("解析启动凭证失败：{e}"))?;
    Ok(resp_json.url)
}

fn probe_health(port: u16, token: &str) -> Result<(), String> {
    let url = format!("http://127.0.0.1:{port}/__nm_internal/health");
    let token_owned = token.to_string();

    let client = tauri::async_runtime::block_on(async {
        build_local_http_client(Duration::from_secs(2))
    })?;

    let deadline = Instant::now() + Duration::from_secs(15);
    let mut last_err = String::new();

    while Instant::now() < deadline {
        let client_clone = client.clone();
        let url_clone = url.clone();
        let token_clone = token_owned.clone();
        let res = tauri::async_runtime::block_on(async move {
            client_clone
                .get(&url_clone)
                .header("X-NewMeet-Token", &token_clone)
                .send()
                .await
        });
        match res {
            Ok(resp) if resp.status().is_success() => return Ok(()),
            Ok(resp) => last_err = format!("HTTP {}", resp.status()),
            Err(err) => last_err = err.to_string(),
        }
        std::thread::sleep(Duration::from_millis(120));
    }

    Err(format!("本地服务健康检查超时：{last_err}"))
}

fn emit_sidecar_error(app: &AppHandle, message: String) {
    eprintln!("[newmeet-sidecar] {message}");
    {
        let state = app.state::<SidecarState>();
        let mut inner = state.inner.lock().unwrap_or_else(|p| p.into_inner());
        inner.last_error = Some(message.clone());
    }
    let _ = app.emit("sidecar-error", message);
}

pub fn start_sidecar_async(app: AppHandle) {
    std::thread::spawn(move || {
        // Brief pause so boot splash event listener can attach immediately
        std::thread::sleep(Duration::from_millis(60));
        start_sidecar_blocking(&app);
    });
}

fn spawn_and_boot(app: &AppHandle) -> Result<(u16, String), String> {
    let data_dir = strip_windows_verbatim_prefix(
        ensure_app_data_dir(app).map_err(|e| format!("无法创建数据目录：{e}"))?,
    );
    let env_file = strip_windows_verbatim_prefix(data_dir.join("config.env"));
    let node_bin = strip_windows_verbatim_prefix(resolve_node_binary()?);

    #[cfg(unix)]
    if let Ok(meta) = std::fs::metadata(&node_bin) {
        let mode = meta.permissions().mode();
        if mode & 0o111 == 0 {
            let mut perms = meta.permissions();
            perms.set_mode(0o755);
            if let Err(err) = std::fs::set_permissions(&node_bin, perms) {
                eprintln!("[newmeet-sidecar] Failed to chmod +x on {}: {err}", node_bin.display());
            }
        }
    }

    let (server_dir, entry_script) = resolve_sidecar_entry(app)?;
    let server_dir = strip_windows_verbatim_prefix(server_dir);
    let entry_script = strip_windows_verbatim_prefix(entry_script);

    let token = random_hex_256();
    let nonce = random_hex_256();

    let mut cmd = Command::new(&node_bin);
    cmd.arg(&entry_script)
        .current_dir(&server_dir)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        // Explicitly strip inherited override env vars so desktop stays isolated in app_data_dir
        .env_remove("DATABASE_PATH")
        .env_remove("UPLOAD_DIR")
        .env_remove("SOCIAL_BROWSER_DATA_DIR")
        .env_remove("SOCIAL_BROWSER_EXECUTABLE_PATH")
        .env_remove("NEWMEET_WEB_ENV_EDIT")
        .env_remove("PORT")
        .env_remove("HOSTNAME")
        .env("NODE_ENV", "production")
        .env("NEWMEET_DATA_DIR", &data_dir)
        .env("NEWMEET_ENV_FILE", &env_file)
        .env("NEWMEET_DESKTOP_MODE", "1")
        .env("NEWMEET_DESKTOP_TOKEN", &token)
        .env("NEWMEET_BOOTSTRAP_NONCE", &nonce);

    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);
    #[cfg(unix)]
    cmd.process_group(0);

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("启动内置 Node 服务失败：{e}"))?;

    #[cfg(windows)]
    let job: Option<SidecarProcessGuard> = {
        let j = WindowsJob::create_kill_on_close()?;
        if let Err(err) = j.assign_pid(child.id()) {
            let _ = child.kill();
            let _ = child.wait();
            return Err(err);
        }
        Some(j)
    };
    #[cfg(unix)]
    let job: Option<SidecarProcessGuard> = Some(UnixProcessGroup {
        pgid: child.id() as libc::pid_t,
    });
    #[cfg(not(any(windows, unix)))]
    let job: Option<SidecarProcessGuard> = None;

    let stdin = child.stdin.take();
    let stdout = match child.stdout.take() {
        Some(s) => s,
        None => {
            drop(stdin);
            terminate_child_with_guard(&mut child, job.as_ref());
            drop(job);
            return Err("无法读取本地服务输出".to_string());
        }
    };
    let stderr = child.stderr.take();

    // Register spawned child & process guard immediately so shutdown can terminate
    // the entire process group even if the window closes during startup.
    let aborted_on_spawn = {
        let state = app.state::<SidecarState>();
        let mut inner = state.inner.lock().unwrap_or_else(|p| p.into_inner());
        if inner.phase != ShutdownPhase::Running {
            Some((child, stdin, job))
        } else {
            inner.child = Some(child);
            inner.stdin = stdin;
            inner.job = job;
            None
        }
    };

    if let Some((mut child, stdin, job)) = aborted_on_spawn {
        drop(stdin);
        terminate_child_with_guard(&mut child, job.as_ref());
        drop(job);
        return Err("应用正在退出，已取消启动本地服务".to_string());
    }

    // Forward stderr lines to debug log so pipe buffer never blocks
    let stderr_tail = std::sync::Arc::new(Mutex::new(Vec::<String>::new()));
    if let Some(err_stream) = stderr {
        let tail_clone = stderr_tail.clone();
        std::thread::spawn(move || {
            let reader = BufReader::new(err_stream);
            for line in reader.lines().map_while(Result::ok) {
                if !line.trim().is_empty() {
                    eprintln!("[sidecar:stderr] {line}");
                    let mut buf = tail_clone.lock().unwrap_or_else(|p| p.into_inner());
                    buf.push(line);
                    if buf.len() > 20 {
                        buf.remove(0);
                    }
                }
            }
        });
    }

    // Read stdout lines waiting for {"event":"ready","port":<N>}
    let (tx, rx) = std::sync::mpsc::channel::<Result<u16, String>>();
    std::thread::spawn(move || {
        let reader = BufReader::new(stdout);
        let mut sent_ready = false;
        for line in reader.lines().map_while(Result::ok) {
            if !sent_ready {
                if let Ok(msg) = serde_json::from_str::<SidecarReadyMessage>(line.trim()) {
                    if msg.event == "ready" {
                        if let Some(port) = msg.port {
                            let _ = tx.send(Ok(port));
                            sent_ready = true;
                            continue;
                        }
                    }
                }
            }
            if !line.trim().is_empty() {
                eprintln!("[sidecar:stdout] {line}");
            }
        }
        if !sent_ready {
            let _ = tx.send(Err("本地服务未就绪即退出".to_string()));
        }
    });

    let port_res = rx.recv_timeout(Duration::from_secs(30));
    let port = match port_res {
        Ok(Ok(p)) => p,
        Ok(Err(err)) => {
            take_and_terminate_registered_sidecar(app);
            let detail = stderr_tail
                .lock()
                .unwrap_or_else(|p| p.into_inner())
                .join(" | ");
            return Err(if detail.is_empty() {
                err
            } else {
                format!("{err}：{detail}")
            });
        }
        Err(_) => {
            take_and_terminate_registered_sidecar(app);
            return Err("启动本地服务超时（30s）".to_string());
        }
    };

    if app.state::<SidecarState>().is_shutting_down() {
        take_and_terminate_registered_sidecar(app);
        return Err("应用正在退出，已取消启动本地服务".to_string());
    }

    if let Err(err) = probe_health(port, &token) {
        take_and_terminate_registered_sidecar(app);
        return Err(err);
    }

    let should_abort = {
        let state = app.state::<SidecarState>();
        let mut inner = state.inner.lock().unwrap_or_else(|p| p.into_inner());
        if inner.phase != ShutdownPhase::Running {
            true
        } else {
            inner.port = Some(port);
            inner.token = Some(token);
            false
        }
    };

    if should_abort {
        take_and_terminate_registered_sidecar(app);
        return Err("应用正在退出，已取消启动本地服务".to_string());
    }

    Ok((port, nonce))
}

pub fn start_sidecar_blocking(app: &AppHandle) {
    {
        let state = app.state::<SidecarState>();
        let mut inner = state.inner.lock().unwrap_or_else(|p| p.into_inner());
        if inner.starting || inner.phase != ShutdownPhase::Running {
            return;
        }
        inner.starting = true;
        inner.last_error = None;
    }

    let result = spawn_and_boot(app);

    let is_shutting_down = {
        let state = app.state::<SidecarState>();
        let mut inner = state.inner.lock().unwrap_or_else(|p| p.into_inner());
        inner.starting = false;
        inner.phase != ShutdownPhase::Running
    };

    if is_shutting_down {
        return;
    }

    match result {
        Ok((port, nonce)) => {
            let bootstrap_url = format!("http://127.0.0.1:{port}/__nm_internal/bootstrap?nonce={nonce}");
            match Url::parse(&bootstrap_url) {
                Ok(parsed) => {
                    if let Some(window) = app.get_webview_window("main") {
                        if let Err(err) = window.navigate(parsed) {
                            emit_sidecar_error(app, format!("无法打开应用页面：{err}"));
                        }
                    }
                    crate::desktop::pet::on_sidecar_ready(app);
                }
                Err(err) => {
                    emit_sidecar_error(app, format!("生成本地地址失败：{err}"));
                }
            }
        }
        Err(err) => {
            emit_sidecar_error(app, err);
        }
    }
}

fn take_and_terminate_registered_sidecar(app: &AppHandle) {
    let (child, stdin, job) = {
        let state = app.state::<SidecarState>();
        let mut inner = state.inner.lock().unwrap_or_else(|p| p.into_inner());
        inner.port = None;
        inner.token = None;
        (inner.child.take(), inner.stdin.take(), inner.job.take())
    };
    drop(stdin);
    if let Some(mut proc_child) = child {
        terminate_child_with_guard(&mut proc_child, job.as_ref());
    }
    drop(job);
}

fn terminate_child_with_guard(child: &mut Child, guard: Option<&SidecarProcessGuard>) {
    #[cfg(unix)]
    {
        if let Some(pg) = guard {
            pg.terminate_and_wait(child);
            return;
        }
        if let Ok(None) = child.try_wait() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
    #[cfg(not(unix))]
    {
        let _ = guard;
        if let Ok(None) = child.try_wait() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

pub fn shutdown_sidecar_blocking(app: &AppHandle) {
    let (port, token, mut child, stdin, job) = {
        let state = app.state::<SidecarState>();
        let mut inner = state.inner.lock().unwrap_or_else(|p| p.into_inner());
        (
            inner.port.take(),
            inner.token.take(),
            inner.child.take(),
            inner.stdin.take(),
            inner.job.take(),
        )
    };

    if let (Some(port), Some(token)) = (port, token) {
        let url = format!("http://127.0.0.1:{port}/__nm_internal/shutdown");
        let _ = tauri::async_runtime::block_on(async move {
            if let Ok(client) = build_local_http_client(Duration::from_secs(2)) {
                let _ = client
                    .post(&url)
                    .header("X-NewMeet-Token", token)
                    .send()
                    .await;
            }
        });
    }

    // Closing stdin also signals the sidecar to shut down cleanly if HTTP failed
    drop(stdin);

    if let Some(ref mut proc_child) = child {
        let deadline = Instant::now() + Duration::from_millis(2500);
        while Instant::now() < deadline {
            match proc_child.try_wait() {
                Ok(Some(_)) => break,
                Ok(None) => std::thread::sleep(Duration::from_millis(60)),
                Err(_) => break,
            }
        }
        if let Ok(None) = proc_child.try_wait() {
            // Signal the process group BEFORE child.wait() to prevent PGID reuse races on Unix.
            terminate_child_with_guard(proc_child, job.as_ref());
        }
    }

    // Dropping the Windows Job Object terminates any remaining child processes (e.g. Chromium)
    drop(job);
}

#[allow(dead_code)]
fn _path_exists(p: &Path) -> bool {
    p.exists()
}

#[cfg(all(test, windows))]
mod tests {
    use super::strip_windows_verbatim_prefix;
    use std::path::PathBuf;

    #[test]
    fn strips_verbatim_drive_prefix() {
        let input = PathBuf::from(
            r"\\?\C:\Users\alice\AppData\Local\NewMeet\resources\server\sidecar-entry.cjs",
        );
        assert_eq!(
            strip_windows_verbatim_prefix(input),
            PathBuf::from(
                r"C:\Users\alice\AppData\Local\NewMeet\resources\server\sidecar-entry.cjs"
            )
        );
    }

    #[test]
    fn strips_verbatim_unicode_drive_prefix() {
        let input = PathBuf::from(r"\\?\D:\中文目录\NewMeet\sidecar-entry.cjs");
        assert_eq!(
            strip_windows_verbatim_prefix(input),
            PathBuf::from(r"D:\中文目录\NewMeet\sidecar-entry.cjs")
        );
    }

    #[test]
    fn strips_verbatim_unc_prefix() {
        let input = PathBuf::from(r"\\?\UNC\fileserver\share\NewMeet\sidecar-entry.cjs");
        assert_eq!(
            strip_windows_verbatim_prefix(input),
            PathBuf::from(r"\\fileserver\share\NewMeet\sidecar-entry.cjs")
        );
    }

    #[test]
    fn preserves_regular_windows_path() {
        let input = PathBuf::from(r"C:\Normal\Path\sidecar-entry.cjs");
        assert_eq!(strip_windows_verbatim_prefix(input.clone()), input);
    }
}
