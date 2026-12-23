use crate::mobile::config_store::{
    effective_chat_model, effective_deepseek_base_url, effective_vision_base_url,
    effective_vision_model, has_effective_key, is_allowed_http_loopback_host, is_blocked_ip,
    is_blocked_metadata_hostname, is_loopback_ip, is_same_origin, MobileSecretConfig,
    DEFAULT_DEEPSEEK_BASE_URL,
};
use crate::mobile::MobileState;
use reqwest::header::{ACCEPT, AUTHORIZATION, CONTENT_TYPE};
use reqwest::{redirect::Policy, Method};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::collections::HashMap;
use std::net::{IpAddr, SocketAddr, ToSocketAddrs};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::State;
use tokio::sync::oneshot;
use url::Url;

const PROXY_TIMEOUT: Duration = Duration::from_secs(120);
const TEST_TIMEOUT: Duration = Duration::from_secs(8);
const TEST_COOLDOWN: Duration = Duration::from_millis(1500);
const MAX_MODELS_BODY_BYTES: usize = 512 * 1024;
const MAX_ERROR_BODY_BYTES: usize = 8 * 1024;
const MAX_PROXY_BODY_BYTES: usize = 16 * 1024 * 1024;

#[derive(Default)]
struct TestGuardState {
    in_flight: bool,
    last_run_at: Option<Instant>,
}

#[derive(Default)]
pub struct AiProxyState {
    test_guard: Mutex<TestGuardState>,
    in_flight: Mutex<HashMap<String, oneshot::Sender<()>>>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiProxyRequest {
    pub target: String,
    pub path: String,
    pub method: String,
    pub body: Option<String>,
    #[serde(default)]
    pub request_id: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiProxyResponse {
    pub status: u16,
    pub content_type: String,
    pub body: String,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiTestTargetOverride {
    pub api_key: Option<String>,
    pub base_url: Option<String>,
    pub model: Option<String>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiTestOverrides {
    pub deepseek: Option<AiTestTargetOverride>,
    pub vision: Option<AiTestTargetOverride>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiTestRequest {
    pub target: String,
    #[serde(default)]
    pub verify_quota: Option<bool>,
    #[serde(default)]
    pub overrides: Option<AiTestOverrides>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EnvConnectionTestTargetResult {
    pub configured: bool,
    pub ok: bool,
    pub base_url: String,
    pub model: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub method: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub latency_ms: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub model_found_in_list: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error_code: Option<String>,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reused_deepseek: Option<bool>,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EnvConnectionTestResponse {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub deepseek: Option<EnvConnectionTestTargetResult>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub vision: Option<EnvConnectionTestTargetResult>,
}

fn resolve_target_credentials(
    cfg: &MobileSecretConfig,
    target: &str,
) -> Result<(String, String), String> {
    let ds_base = effective_deepseek_base_url(cfg);
    let ds_has_key = has_effective_key(&cfg.deepseek_api_key);

    match target {
        "deepseek" => {
            if !ds_has_key {
                return Err("还没填写 AI 钥匙，填好后即可继续使用。".to_string());
            }
            Ok((ds_base, cfg.deepseek_api_key.trim().to_string()))
        }
        "vision" => {
            let vision_base = effective_vision_base_url(cfg);
            let custom_vision_key = has_effective_key(&cfg.vision_api_key);
            if custom_vision_key {
                return Ok((vision_base, cfg.vision_api_key.trim().to_string()));
            }
            if !is_same_origin(&vision_base, &ds_base) {
                return Err(
                    "单独设置了看图服务地址，请同时填写对应的看图钥匙。".to_string(),
                );
            }
            if !ds_has_key {
                return Err("还没填写 AI 钥匙，填好后即可识别截图。".to_string());
            }
            Ok((vision_base, cfg.deepseek_api_key.trim().to_string()))
        }
        _ => Err(format!("Unsupported AI proxy target: {target}")),
    }
}

fn validate_proxy_path(raw_path: &str) -> Result<String, String> {
    let trimmed = raw_path.trim();
    if !trimmed.starts_with('/') {
        return Err("AI proxy path must start with '/'".to_string());
    }
    if trimmed.starts_with("//") {
        return Err("AI proxy path cannot be scheme-relative".to_string());
    }
    if trimmed.contains("..")
        || trimmed.contains('@')
        || trimmed.contains('\\')
        || trimmed.chars().any(|c| c.is_control())
    {
        return Err("AI proxy path contains forbidden characters".to_string());
    }
    Ok(trimmed.to_string())
}

fn validate_and_resolve_host(
    base_url: &str,
) -> Result<(Url, Option<(String, SocketAddr)>), String> {
    let parsed =
        Url::parse(base_url.trim()).map_err(|_| "服务地址格式不正确，请检查是否完整。".to_string())?;
    let scheme = parsed.scheme();
    if scheme != "https" && scheme != "http" {
        return Err("服务地址仅支持 https:// 或本地 http://。".to_string());
    }
    if !parsed.username().is_empty()
        || parsed.password().is_some()
        || parsed.query().is_some()
        || parsed.fragment().is_some()
    {
        return Err("服务地址不能包含账号密码或多余参数。".to_string());
    }

    let host = parsed
        .host_str()
        .ok_or_else(|| "服务地址缺少有效地址。".to_string())?;
    let clean_host = host
        .trim_start_matches('[')
        .trim_end_matches(']')
        .to_string();

    if is_blocked_metadata_hostname(&clean_host) {
        return Err("这个服务地址不可用，请换成安全的 HTTPS 地址。".to_string());
    }
    if scheme == "http" && !is_allowed_http_loopback_host(&clean_host) {
        return Err("公网服务地址必须使用加密的 https:// 连接。".to_string());
    }

    let port = parsed
        .port_or_known_default()
        .ok_or_else(|| "无法解析服务端口。".to_string())?;

    if let Ok(ip) = clean_host.parse::<IpAddr>() {
        if is_blocked_ip(ip) {
            return Err("这个服务地址不可用，请换成安全的 HTTPS 地址。".to_string());
        }
        if scheme == "http" && !is_loopback_ip(ip) {
            return Err("公网服务地址必须使用加密的 https:// 连接。".to_string());
        }
        return Ok((parsed, None));
    }

    let addrs: Vec<SocketAddr> = (clean_host.as_str(), port)
        .to_socket_addrs()
        .map_err(|_| "无法解析这个服务地址，请检查网络或地址拼写。".to_string())?
        .collect();
    if addrs.is_empty() {
        return Err("无法解析这个服务地址，请检查地址拼写。".to_string());
    }

    for addr in &addrs {
        if is_blocked_ip(addr.ip()) {
            return Err("这个服务地址不可用，请换成安全的 HTTPS 地址。".to_string());
        }
        if scheme == "http" && !is_loopback_ip(addr.ip()) {
            return Err("公网服务地址必须使用加密的 https:// 连接。".to_string());
        }
    }

    Ok((parsed, Some((clean_host, addrs[0]))))
}

fn build_pinned_client(
    timeout: Duration,
    pinned: Option<&(String, SocketAddr)>,
) -> Result<reqwest::Client, String> {
    let mut builder = reqwest::Client::builder()
        .redirect(Policy::none())
        .timeout(timeout);
    if let Some((host, addr)) = pinned {
        builder = builder.resolve(host, *addr);
    }
    builder
        .build()
        .map_err(|_| "连不上服务，请检查网络后再试。".to_string())
}

fn join_base_and_path(base_url: &Url, path: &str) -> String {
    let base_trimmed = base_url.as_str().trim_end_matches('/');
    format!("{base_trimmed}{path}")
}

fn is_balance_error_text(text: &str) -> bool {
    let lower = text.to_ascii_lowercase();
    lower.contains("insufficient_balance")
        || lower.contains("insufficient_quota")
        || lower.contains("balance")
}

async fn read_error_details(mut resp: reqwest::Response) -> String {
    let mut bytes: Vec<u8> = Vec::new();
    while let Ok(Some(chunk)) = resp.chunk().await {
        let remaining = MAX_ERROR_BODY_BYTES.saturating_sub(bytes.len());
        if remaining == 0 {
            break;
        }
        if chunk.len() > remaining {
            bytes.extend_from_slice(&chunk[..remaining]);
            break;
        }
        bytes.extend_from_slice(&chunk);
    }
    if bytes.is_empty() {
        return String::new();
    }
    let raw = String::from_utf8_lossy(&bytes).into_owned();
    if let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw) {
        let mut parts: Vec<String> = Vec::new();
        if let Some(err) = val.get("error") {
            if let Some(s) = err.as_str() {
                parts.push(s.to_string());
            } else if err.is_object() {
                for key in ["code", "type", "message"] {
                    if let Some(s) = err.get(key).and_then(|v| v.as_str()) {
                        parts.push(s.to_string());
                    }
                }
            }
        }
        for key in ["code", "type", "message"] {
            if let Some(s) = val.get(key).and_then(|v| v.as_str()) {
                parts.push(s.to_string());
            }
        }
        if !parts.is_empty() {
            return parts.join(" ");
        }
    }
    raw
}

fn classify_http_error(
    status: u16,
    error_details: &str,
    is_chat_completion: bool,
) -> (&'static str, &'static str) {
    let has_balance = is_balance_error_text(error_details);
    if status == 402 || ((status == 400 || status == 403 || status == 429) && has_balance) {
        return ("insufficient_balance", "账户余额不足，请到服务商处充值后再试");
    }
    if status == 401 || status == 403 {
        return ("auth_failed", "钥匙不对，请检查是否复制完整");
    }
    if status == 429 {
        return ("rate_limited", "服务请求太频繁，稍后再试");
    }
    if is_chat_completion && status == 404 {
        return ("model_not_found", "没找到对应的模型名称，请检查模型设置");
    }
    ("upstream_error", "服务暂时没回应，稍后再试")
}

struct InFlightCancelGuard<'a> {
    map: &'a Mutex<HashMap<String, oneshot::Sender<()>>>,
    request_id: String,
}

impl Drop for InFlightCancelGuard<'_> {
    fn drop(&mut self) {
        let mut guard = self.map.lock().unwrap_or_else(|p| p.into_inner());
        guard.remove(&self.request_id);
    }
}

#[tauri::command]
pub fn mobile_ai_proxy_cancel(
    state: State<'_, MobileState>,
    request_id: String,
) -> Result<bool, String> {
    let key = request_id.trim();
    if key.is_empty() {
        return Ok(false);
    }
    let tx = {
        let mut guard = state
            .ai_proxy
            .in_flight
            .lock()
            .unwrap_or_else(|p| p.into_inner());
        guard.remove(key)
    };
    if let Some(sender) = tx {
        let _ = sender.send(());
        return Ok(true);
    }
    Ok(false)
}

#[tauri::command]
pub async fn mobile_ai_proxy_request(
    state: State<'_, MobileState>,
    request: AiProxyRequest,
) -> Result<AiProxyResponse, String> {
    let cancel_pair = request
        .request_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|raw_id| {
            let id = raw_id.to_string();
            let (tx, rx) = oneshot::channel::<()>();
            {
                let mut guard = state
                    .ai_proxy
                    .in_flight
                    .lock()
                    .unwrap_or_else(|p| p.into_inner());
                guard.insert(id.clone(), tx);
            }
            let guard = InFlightCancelGuard {
                map: &state.ai_proxy.in_flight,
                request_id: id,
            };
            (guard, rx)
        });
    let (_cancel_guard, cancel_rx) = match cancel_pair {
        Some((g, rx)) => (Some(g), Some(rx)),
        None => (None, None),
    };

    let cfg = state.config.snapshot();
    let work = async move {
        let (base_url_str, api_key) = resolve_target_credentials(&cfg, request.target.as_str())?;
        let safe_path = validate_proxy_path(&request.path)?;

        let (parsed_base, pinned) = tauri::async_runtime::spawn_blocking(move || {
            validate_and_resolve_host(&base_url_str)
        })
        .await
        .map_err(|_| "网络解析任务异常中断。".to_string())??;

        let full_url = join_base_and_path(&parsed_base, &safe_path);
        let method = match request.method.trim().to_ascii_uppercase().as_str() {
            "GET" => Method::GET,
            "POST" => Method::POST,
            "PUT" => Method::PUT,
            "DELETE" => Method::DELETE,
            other => return Err(format!("Unsupported HTTP method for AI proxy: {other}")),
        };

        let client = build_pinned_client(PROXY_TIMEOUT, pinned.as_ref())?;
        let mut req = client
            .request(method, &full_url)
            .header(AUTHORIZATION, format!("Bearer {api_key}"))
            .header(ACCEPT, "application/json");

        if let Some(body) = request.body {
            req = req.header(CONTENT_TYPE, "application/json").body(body);
        }

        let mut resp = req.send().await.map_err(|e| {
            if e.is_timeout() {
                "请求超时，请检查网络后再试。".to_string()
            } else {
                "连不上服务，请检查网络后再试。".to_string()
            }
        })?;

        let status = resp.status().as_u16();
        let content_type = resp
            .headers()
            .get(CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("application/json")
            .to_string();
        if let Some(cl) = resp.content_length() {
            if cl as usize > MAX_PROXY_BODY_BYTES {
                return Err("AI 返回内容过大，无法读取。".to_string());
            }
        }
        let mut bytes: Vec<u8> = Vec::new();
        while let Some(chunk) = resp
            .chunk()
            .await
            .map_err(|_| "读取 AI 回复失败，请稍后再试。".to_string())?
        {
            if bytes.len().saturating_add(chunk.len()) > MAX_PROXY_BODY_BYTES {
                return Err("AI 返回内容过大，无法读取。".to_string());
            }
            bytes.extend_from_slice(&chunk);
        }
        let body = String::from_utf8_lossy(&bytes).into_owned();

        Ok(AiProxyResponse {
            status,
            content_type,
            body,
        })
    };

    if let Some(rx) = cancel_rx {
        tokio::select! {
            biased;
            _ = rx => Err("ABORTED:请求已取消".to_string()),
            res = work => res,
        }
    } else {
        work.await
    }
}

async fn read_bounded_bytes(mut resp: reqwest::Response, max_bytes: usize) -> Option<Vec<u8>> {
    if let Some(cl) = resp.content_length() {
        if cl as usize > max_bytes {
            return None;
        }
    }
    let mut bytes = Vec::new();
    loop {
        match resp.chunk().await {
            Ok(Some(chunk)) => {
                if bytes.len().saturating_add(chunk.len()) > max_bytes {
                    return None;
                }
                bytes.extend_from_slice(&chunk);
            }
            Ok(None) => return Some(bytes),
            Err(_) => return None,
        }
    }
}

async fn probe_endpoint(
    base_url: String,
    api_key: String,
    model: String,
    verify_quota: bool,
    skip_quota_probe: bool,
    reused_deepseek: Option<bool>,
) -> EnvConnectionTestTargetResult {
    let base_for_check = base_url.clone();
    let resolved = tauri::async_runtime::spawn_blocking(move || {
        validate_and_resolve_host(&base_for_check)
    })
    .await;

    let (parsed_base, pinned) = match resolved {
        Ok(Ok(pair)) => pair,
        Ok(Err(msg)) => {
            return EnvConnectionTestTargetResult {
                configured: true,
                ok: false,
                base_url,
                model,
                method: None,
                latency_ms: None,
                model_found_in_list: None,
                error_code: Some("blocked_host".to_string()),
                message: msg,
                reused_deepseek,
            };
        }
        Err(_) => {
            return EnvConnectionTestTargetResult {
                configured: true,
                ok: false,
                base_url,
                model,
                method: None,
                latency_ms: None,
                model_found_in_list: None,
                error_code: Some("network_error".to_string()),
                message: "连不上服务，请检查网络后再试".to_string(),
                reused_deepseek,
            };
        }
    };

    let client = match build_pinned_client(TEST_TIMEOUT, pinned.as_ref()) {
        Ok(c) => c,
        Err(msg) => {
            return EnvConnectionTestTargetResult {
                configured: true,
                ok: false,
                base_url,
                model,
                method: None,
                latency_ms: None,
                model_found_in_list: None,
                error_code: Some("network_error".to_string()),
                message: msg,
                reused_deepseek,
            };
        }
    };

    let should_verify_quota = verify_quota && !skip_quota_probe;
    let is_official_deepseek = is_same_origin(&base_url, DEFAULT_DEEPSEEK_BASE_URL);
    let mut quota_verified = skip_quota_probe;

    // Step 0: Official DeepSeek zero-token GET /user/balance probe
    if should_verify_quota && is_official_deepseek {
        let bal_started = Instant::now();
        let bal_url = join_base_and_path(&parsed_base, "/user/balance");
        let bal_resp = match client
            .get(&bal_url)
            .header(AUTHORIZATION, format!("Bearer {api_key}"))
            .header(ACCEPT, "application/json")
            .send()
            .await
        {
            Ok(r) => r,
            Err(e) => {
                let (code, msg) = if e.is_timeout() {
                    ("timeout", "连接超时，请检查网络后再试")
                } else {
                    ("network_error", "连不上服务，请检查网络后再试")
                };
                return EnvConnectionTestTargetResult {
                    configured: true,
                    ok: false,
                    base_url,
                    model,
                    method: Some("models".to_string()),
                    latency_ms: Some(bal_started.elapsed().as_millis() as u64),
                    model_found_in_list: None,
                    error_code: Some(code.to_string()),
                    message: msg.to_string(),
                    reused_deepseek,
                };
            }
        };

        let bal_status = bal_resp.status().as_u16();
        if (300..400).contains(&bal_status) {
            return EnvConnectionTestTargetResult {
                configured: true,
                ok: false,
                base_url,
                model,
                method: Some("models".to_string()),
                latency_ms: Some(bal_started.elapsed().as_millis() as u64),
                model_found_in_list: None,
                error_code: Some("redirect_blocked".to_string()),
                message: "连不上服务，请检查网络后再试".to_string(),
                reused_deepseek,
            };
        }
        if bal_resp.status().is_success() {
            let mut is_available: Option<bool> = None;
            if let Some(bytes) = read_bounded_bytes(bal_resp, MAX_MODELS_BODY_BYTES).await {
                if let Ok(json_val) = serde_json::from_slice::<serde_json::Value>(&bytes) {
                    is_available = json_val.get("is_available").and_then(|v| v.as_bool());
                }
            }
            if is_available == Some(false) {
                return EnvConnectionTestTargetResult {
                    configured: true,
                    ok: false,
                    base_url,
                    model,
                    method: Some("models".to_string()),
                    latency_ms: Some(bal_started.elapsed().as_millis() as u64),
                    model_found_in_list: None,
                    error_code: Some("insufficient_balance".to_string()),
                    message: "账户余额不足，请到服务商处充值后再试".to_string(),
                    reused_deepseek,
                };
            }
            quota_verified = true;
        } else if bal_status != 404 && bal_status != 405 {
            let details = read_error_details(bal_resp).await;
            let (code, msg) = classify_http_error(bal_status, &details, false);
            return EnvConnectionTestTargetResult {
                configured: true,
                ok: false,
                base_url,
                model,
                method: Some("models".to_string()),
                latency_ms: Some(bal_started.elapsed().as_millis() as u64),
                model_found_in_list: None,
                error_code: Some(code.to_string()),
                message: msg.to_string(),
                reused_deepseek,
            };
        }
    }

    // Step 1: zero-token GET /models probe
    let started = Instant::now();
    let models_url = join_base_and_path(&parsed_base, "/models");
    let models_resp = match client
        .get(&models_url)
        .header(AUTHORIZATION, format!("Bearer {api_key}"))
        .header(ACCEPT, "application/json")
        .send()
        .await
    {
        Ok(r) => r,
        Err(e) => {
            let (code, msg) = if e.is_timeout() {
                ("timeout", "连接超时，请检查网络后再试")
            } else {
                ("network_error", "连不上服务，请检查网络后再试")
            };
            return EnvConnectionTestTargetResult {
                configured: true,
                ok: false,
                base_url,
                model,
                method: Some("models".to_string()),
                latency_ms: Some(started.elapsed().as_millis() as u64),
                model_found_in_list: None,
                error_code: Some(code.to_string()),
                message: msg.to_string(),
                reused_deepseek,
            };
        }
    };

    let status_code = models_resp.status().as_u16();
    if (300..400).contains(&status_code) {
        return EnvConnectionTestTargetResult {
            configured: true,
            ok: false,
            base_url,
            model,
            method: Some("models".to_string()),
            latency_ms: Some(started.elapsed().as_millis() as u64),
            model_found_in_list: None,
            error_code: Some("redirect_blocked".to_string()),
            message: "连不上服务，请检查网络后再试".to_string(),
            reused_deepseek,
        };
    }

    let mut model_found: Option<bool> = None;
    let mut models_ok = false;
    let mut models_latency = 0u64;

    if models_resp.status().is_success() {
        models_ok = true;
        let is_json = models_resp
            .headers()
            .get(CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .map(|ct| ct.to_ascii_lowercase().contains("json"))
            .unwrap_or(false);
        if is_json {
            if let Some(bytes) = read_bounded_bytes(models_resp, MAX_MODELS_BODY_BYTES).await {
                if let Ok(json_val) = serde_json::from_slice::<serde_json::Value>(&bytes) {
                    if let Some(arr) = json_val.get("data").and_then(|v| v.as_array()) {
                        if !arr.is_empty() {
                            model_found = Some(arr.iter().any(|item| {
                                item.get("id").and_then(|v| v.as_str()) == Some(model.as_str())
                            }));
                        }
                    }
                }
            }
        }
        models_latency = started.elapsed().as_millis() as u64;
        if !should_verify_quota || quota_verified {
            let message = match model_found {
                Some(false) => format!("连接成功，但模型列表里没看到 {model}。"),
                _ => "连接成功".to_string(),
            };
            return EnvConnectionTestTargetResult {
                configured: true,
                ok: true,
                base_url,
                model,
                method: Some("models".to_string()),
                latency_ms: Some(models_latency),
                model_found_in_list: model_found,
                error_code: None,
                message,
                reused_deepseek,
            };
        }
    } else if status_code != 404 && status_code != 405 && status_code != 501 {
        let details = read_error_details(models_resp).await;
        let (code, msg) = classify_http_error(status_code, &details, false);
        return EnvConnectionTestTargetResult {
            configured: true,
            ok: false,
            base_url,
            model,
            method: Some("models".to_string()),
            latency_ms: Some(started.elapsed().as_millis() as u64),
            model_found_in_list: None,
            error_code: Some(code.to_string()),
            message: msg.to_string(),
            reused_deepseek,
        };
    } else if quota_verified {
        return EnvConnectionTestTargetResult {
            configured: true,
            ok: true,
            base_url,
            model,
            method: Some("models".to_string()),
            latency_ms: Some(started.elapsed().as_millis() as u64),
            model_found_in_list: None,
            error_code: None,
            message: "连接成功".to_string(),
            reused_deepseek,
        };
    }

    // Step 2: minimal POST /chat/completions probe
    let chat_started = Instant::now();
    let chat_url = join_base_and_path(&parsed_base, "/chat/completions");
    let chat_payload = json!({
        "model": model,
        "messages": [{ "role": "user", "content": "hi" }],
        "max_tokens": 16
    });

    let chat_resp = match client
        .post(&chat_url)
        .header(AUTHORIZATION, format!("Bearer {api_key}"))
        .header(CONTENT_TYPE, "application/json")
        .header(ACCEPT, "application/json")
        .body(chat_payload.to_string())
        .send()
        .await
    {
        Ok(r) => r,
        Err(e) => {
            let (code, msg) = if e.is_timeout() {
                ("timeout", "连接超时，请检查网络后再试")
            } else {
                ("network_error", "连不上服务，请检查网络后再试")
            };
            return EnvConnectionTestTargetResult {
                configured: true,
                ok: false,
                base_url,
                model,
                method: Some("chat_completion".to_string()),
                latency_ms: Some(chat_started.elapsed().as_millis() as u64),
                model_found_in_list: None,
                error_code: Some(code.to_string()),
                message: msg.to_string(),
                reused_deepseek,
            };
        }
    };

    let chat_latency = chat_started.elapsed().as_millis() as u64;
    let chat_status = chat_resp.status().as_u16();
    if (300..400).contains(&chat_status) {
        return EnvConnectionTestTargetResult {
            configured: true,
            ok: false,
            base_url,
            model,
            method: Some("chat_completion".to_string()),
            latency_ms: Some(chat_latency),
            model_found_in_list: None,
            error_code: Some("redirect_blocked".to_string()),
            message: "连不上服务，请检查网络后再试".to_string(),
            reused_deepseek,
        };
    }
    if !chat_resp.status().is_success() {
        let details = read_error_details(chat_resp).await;
        let (code, msg) = classify_http_error(chat_status, &details, true);
        return EnvConnectionTestTargetResult {
            configured: true,
            ok: false,
            base_url,
            model,
            method: Some("chat_completion".to_string()),
            latency_ms: Some(chat_latency),
            model_found_in_list: None,
            error_code: Some(code.to_string()),
            message: msg.to_string(),
            reused_deepseek,
        };
    }

    EnvConnectionTestTargetResult {
        configured: true,
        ok: true,
        base_url,
        model,
        method: Some("chat_completion".to_string()),
        latency_ms: Some(if models_ok {
            models_latency + chat_latency
        } else {
            chat_latency
        }),
        model_found_in_list: model_found,
        error_code: None,
        message: "连接成功".to_string(),
        reused_deepseek,
    }
}

struct TestGuardRelease<'a>(&'a Mutex<TestGuardState>);
impl Drop for TestGuardRelease<'_> {
    fn drop(&mut self) {
        let mut g = self.0.lock().unwrap_or_else(|p| p.into_inner());
        g.in_flight = false;
    }
}

#[tauri::command]
pub async fn mobile_ai_test_connection(
    state: State<'_, MobileState>,
    request: AiTestRequest,
) -> Result<EnvConnectionTestResponse, String> {
    {
        let mut guard = state
            .ai_proxy
            .test_guard
            .lock()
            .unwrap_or_else(|p| p.into_inner());
        let cooling_down = guard
            .last_run_at
            .map(|t| t.elapsed() < TEST_COOLDOWN)
            .unwrap_or(false);
        if guard.in_flight || cooling_down {
            let retry_ms = guard
                .last_run_at
                .map(|t| TEST_COOLDOWN.saturating_sub(t.elapsed()).as_millis() as u64)
                .unwrap_or(TEST_COOLDOWN.as_millis() as u64)
                .max(100);
            return Err(format!("RATE_LIMITED:{retry_ms}:点得太快了，请稍后再试。"));
        }
        guard.in_flight = true;
        guard.last_run_at = Some(Instant::now());
    }
    let _release = TestGuardRelease(&state.ai_proxy.test_guard);

    let target = request.target.trim();
    if target != "deepseek" && target != "vision" && target != "all" {
        return Err(format!("Unsupported connection test target: {target}"));
    }

    let verify_quota = request.verify_quota.unwrap_or(false);
    let ds_override = request.overrides.as_ref().and_then(|o| o.deepseek.as_ref());
    let vision_override = request.overrides.as_ref().and_then(|o| o.vision.as_ref());

    let cfg = state.config.snapshot();
    let saved_ds_base = effective_deepseek_base_url(&cfg);
    let saved_ds_key = if has_effective_key(&cfg.deepseek_api_key) {
        Some(cfg.deepseek_api_key.trim().to_string())
    } else {
        None
    };
    let saved_chat_model = effective_chat_model(&cfg);
    let saved_vision_base = effective_vision_base_url(&cfg);
    let saved_vision_model = effective_vision_model(&cfg);
    let saved_vision_key = if has_effective_key(&cfg.vision_api_key) {
        Some(cfg.vision_api_key.trim().to_string())
    } else {
        None
    };
    let has_saved_vision_base = !cfg.vision_base_url.trim().is_empty();

    let ds_override_base = ds_override
        .and_then(|o| o.base_url.as_deref())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToOwned::to_owned);
    let ds_override_key = ds_override
        .and_then(|o| o.api_key.as_deref())
        .filter(|s| has_effective_key(s))
        .map(|s| s.trim().to_string());
    let ds_override_model = ds_override
        .and_then(|o| o.model.as_deref())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToOwned::to_owned);

    let effective_ds_base = ds_override_base
        .clone()
        .unwrap_or_else(|| saved_ds_base.clone());
    let effective_chat_model = ds_override_model.unwrap_or(saved_chat_model);
    let ds_origin_changed = ds_override_base.is_some()
        && !is_same_origin(&effective_ds_base, &saved_ds_base);
    let effective_ds_key = if let Some(k) = ds_override_key {
        Some(k)
    } else if ds_origin_changed {
        None
    } else {
        saved_ds_key
    };

    let mut out = EnvConnectionTestResponse::default();

    if target == "deepseek" || target == "all" {
        match effective_ds_key.as_ref() {
            None => {
                out.deepseek = Some(EnvConnectionTestTargetResult {
                    configured: false,
                    ok: false,
                    base_url: effective_ds_base.clone(),
                    model: effective_chat_model,
                    method: None,
                    latency_ms: None,
                    model_found_in_list: None,
                    error_code: Some("not_configured".to_string()),
                    message: if ds_origin_changed {
                        "更换服务地址后请填写对应的 AI 钥匙".to_string()
                    } else {
                        "还没填写 AI 钥匙".to_string()
                    },
                    reused_deepseek: None,
                });
            }
            Some(key) => {
                out.deepseek = Some(
                    probe_endpoint(
                        effective_ds_base.clone(),
                        key.clone(),
                        effective_chat_model,
                        verify_quota,
                        false,
                        None,
                    )
                    .await,
                );
            }
        }
    }

    if target == "vision" || target == "all" {
        let vision_override_base = vision_override
            .and_then(|o| o.base_url.as_deref())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToOwned::to_owned);
        let vision_override_key = vision_override
            .and_then(|o| o.api_key.as_deref())
            .filter(|s| has_effective_key(s))
            .map(|s| s.trim().to_string());
        let vision_override_model = vision_override
            .and_then(|o| o.model.as_deref())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToOwned::to_owned);

        let effective_vision_base = if let Some(b) = vision_override_base.clone() {
            b
        } else if ds_override_base.is_some() && !has_saved_vision_base {
            effective_ds_base.clone()
        } else {
            saved_vision_base.clone()
        };
        let effective_vision_model = vision_override_model.unwrap_or(saved_vision_model);

        let vision_origin_changed =
            !is_same_origin(&effective_vision_base, &saved_vision_base);
        let same_origin_with_ds = is_same_origin(&effective_vision_base, &effective_ds_base);

        let (vision_key, reused_ds) = if let Some(k) = vision_override_key {
            (Some(k), false)
        } else if !vision_origin_changed {
            if let Some(k) = saved_vision_key {
                (Some(k), false)
            } else if same_origin_with_ds && effective_ds_key.is_some() {
                (effective_ds_key.clone(), true)
            } else {
                (None, false)
            }
        } else if same_origin_with_ds && effective_ds_key.is_some() {
            (effective_ds_key.clone(), true)
        } else {
            (None, false)
        };

        match vision_key {
            None => {
                out.vision = Some(EnvConnectionTestTargetResult {
                    configured: false,
                    ok: false,
                    base_url: effective_vision_base,
                    model: effective_vision_model,
                    method: None,
                    latency_ms: None,
                    model_found_in_list: None,
                    error_code: Some("not_configured".to_string()),
                    message: if vision_origin_changed
                        || (!same_origin_with_ds && effective_ds_key.is_some())
                    {
                        "更换服务地址后请填写对应的 AI 钥匙".to_string()
                    } else {
                        "还没填写看图服务所需的 AI 钥匙".to_string()
                    },
                    reused_deepseek: Some(false),
                });
            }
            Some(key) => {
                let ds_res = out.deepseek.as_ref();
                let should_reuse_failure = reused_ds
                    && matches!(
                        ds_res.and_then(|r| if !r.ok { r.error_code.as_deref() } else { None }),
                        Some("auth_failed" | "insufficient_balance" | "rate_limited")
                    );
                if should_reuse_failure {
                    if let Some(failed) = ds_res {
                        out.vision = Some(EnvConnectionTestTargetResult {
                            base_url: effective_vision_base,
                            model: effective_vision_model,
                            reused_deepseek: Some(true),
                            ..failed.clone()
                        });
                    }
                } else {
                    let skip_quota =
                        verify_quota && reused_ds && ds_res.map(|r| r.ok).unwrap_or(false);
                    out.vision = Some(
                        probe_endpoint(
                            effective_vision_base,
                            key,
                            effective_vision_model,
                            verify_quota,
                            skip_quota,
                            Some(reused_ds),
                        )
                        .await,
                    );
                }
            }
        }
    }

    Ok(out)
}
