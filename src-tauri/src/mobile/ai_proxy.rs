use crate::mobile::config_store::{
    canonical_origin, effective_chat_model, effective_deepseek_base_url, effective_vision_base_url,
    effective_vision_model, has_effective_key, is_allowed_http_loopback_host, is_blocked_ip,
    is_blocked_metadata_hostname, is_loopback_ip, is_same_origin, MobileSecretConfig,
};
use crate::mobile::MobileState;
use reqwest::header::{ACCEPT, AUTHORIZATION, CONTENT_TYPE};
use reqwest::{redirect::Policy, Method};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::net::{IpAddr, SocketAddr, ToSocketAddrs};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::State;
use url::Url;

const PROXY_TIMEOUT: Duration = Duration::from_secs(120);
const TEST_TIMEOUT: Duration = Duration::from_secs(8);
const TEST_COOLDOWN: Duration = Duration::from_millis(1500);
const MAX_MODELS_BODY_BYTES: usize = 512 * 1024;
const MAX_PROXY_BODY_BYTES: usize = 16 * 1024 * 1024;
const COMPLIANCE_SETTINGS_KEY: &str = "compliance_consent";
/// 与 `src/types/domain.ts` 中的 `CURRENT_PRIVACY_POLICY_VERSION` 保持一致。
const CURRENT_PRIVACY_POLICY_VERSION: i64 = 1;
/// 与 `src/types/domain.ts` 中的 `CURRENT_AI_CONSENT_VERSION` 保持一致。
const CURRENT_AI_CONSENT_VERSION: i64 = 1;

fn ensure_privacy_policy_accepted(state: &MobileState) -> Result<serde_json::Value, String> {
    let raw = state
        .sqlite
        .get_app_setting(COMPLIANCE_SETTINGS_KEY)
        .map_err(|_| {
            "COMPLIANCE_ERROR:privacy_policy_required:无法读取隐私政策同意状态，已拦截请求。"
                .to_string()
        })?;
    let Some(json_str) = raw else {
        return Err(
            "COMPLIANCE_ERROR:privacy_policy_required:请先阅读并同意隐私政策后再继续使用此功能。"
                .to_string(),
        );
    };
    let parsed: serde_json::Value = serde_json::from_str(&json_str).map_err(|_| {
        "COMPLIANCE_ERROR:privacy_policy_required:隐私政策同意记录无效，请重新确认。".to_string()
    })?;
    let accepted_at_ok = parsed
        .get("privacyPolicyAcceptedAt")
        .map(|v| v.is_number())
        .unwrap_or(false);
    let policy_version_ok = parsed
        .get("policyVersion")
        .and_then(|v| v.as_i64())
        .map(|v| v >= CURRENT_PRIVACY_POLICY_VERSION)
        .unwrap_or(false);
    if !accepted_at_ok || !policy_version_ok {
        return Err(
            "COMPLIANCE_ERROR:privacy_policy_required:请先阅读并同意隐私政策后再继续使用此功能。"
                .to_string(),
        );
    }
    Ok(parsed)
}

fn ensure_ai_consent_for_base_url(state: &MobileState, base_url: &str) -> Result<(), String> {
    let consent = ensure_privacy_policy_accepted(state)?;
    let granted_at_ok = consent
        .get("aiConsentGrantedAt")
        .map(|v| v.is_number())
        .unwrap_or(false);
    let version_ok = consent
        .get("aiConsentVersion")
        .and_then(|v| v.as_i64())
        .map(|v| v >= CURRENT_AI_CONSENT_VERSION)
        .unwrap_or(false);
    if !granted_at_ok || !version_ok {
        return Err(
            "COMPLIANCE_ERROR:ai_consent_required:使用 AI 功能前，请先确认并授权数据传输。"
                .to_string(),
        );
    }
    let target_origin = canonical_origin(base_url).ok_or_else(|| {
        "COMPLIANCE_ERROR:ai_consent_required:无法解析目标 AI 服务地址，已拦截请求。".to_string()
    })?;
    let origin_allowed = consent
        .get("aiConsentedOrigins")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|item| item.as_str())
                .filter_map(canonical_origin)
                .any(|o| o == target_origin)
        })
        .unwrap_or(false);
    if !origin_allowed {
        return Err(format!(
            "COMPLIANCE_ERROR:ai_consent_required:当前 AI 服务地址（{target_origin}）尚未获得授权，请先在应用内确认。"
        ));
    }
    Ok(())
}

#[derive(Default)]
struct TestGuardState {
    in_flight: bool,
    last_run_at: Option<Instant>,
}

#[derive(Default)]
pub struct AiProxyState {
    test_guard: Mutex<TestGuardState>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiProxyRequest {
    pub target: String,
    pub path: String,
    pub method: String,
    pub body: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiProxyResponse {
    pub status: u16,
    pub content_type: String,
    pub body: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiTestRequest {
    pub target: String,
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
                return Err(
                    "未配置 DEEPSEEK_API_KEY。请在『环境与模型设置』中填入你的 DeepSeek API Key。"
                        .to_string(),
                );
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
                    "检测到 VISION_BASE_URL 与 DEEPSEEK_BASE_URL 不同源，为防止密钥泄露，已禁止回退使用 DEEPSEEK_API_KEY。请单独配置 VISION_API_KEY。"
                        .to_string(),
                );
            }
            if !ds_has_key {
                return Err(
                    "未配置 DEEPSEEK_API_KEY。请在『环境与模型设置』中填入你的 DeepSeek API Key（或单独配置 VISION_API_KEY）。"
                        .to_string(),
                );
            }
            Ok((vision_base, cfg.deepseek_api_key.trim().to_string()))
        }
        _ => Err(format!("Unsupported AI proxy target: {target}")),
    }
}

fn validate_proxy_path(raw_path: &str, method: &Method) -> Result<String, String> {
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
        || trimmed.contains('#')
        || trimmed.chars().any(|c| c.is_control())
    {
        return Err("AI proxy path contains forbidden characters".to_string());
    }
    let path_only = trimmed.split('?').next().unwrap_or(trimmed);
    let path_normalized = path_only.trim_end_matches('/');
    let allowed = match *method {
        Method::POST => {
            path_normalized == "/chat/completions" || path_normalized.ends_with("/chat/completions")
        }
        Method::GET => path_normalized == "/models" || path_normalized.ends_with("/models"),
        _ => false,
    };
    if !allowed {
        return Err(format!(
            "AI proxy endpoint is not allowed for method {method}: {path_normalized}"
        ));
    }
    Ok(trimmed.to_string())
}

fn validate_and_resolve_host(
    base_url: &str,
) -> Result<(Url, Option<(String, SocketAddr)>), String> {
    let parsed = Url::parse(base_url.trim()).map_err(|_| "接口地址不是合法的 URL。".to_string())?;
    let scheme = parsed.scheme();
    if scheme != "https" && scheme != "http" {
        return Err("接口地址仅支持 HTTP/HTTPS 协议。".to_string());
    }
    if !parsed.username().is_empty()
        || parsed.password().is_some()
        || parsed.query().is_some()
        || parsed.fragment().is_some()
    {
        return Err("接口地址不允许包含凭据、查询参数或 hash 片段。".to_string());
    }

    let host = parsed
        .host_str()
        .ok_or_else(|| "接口地址缺少有效主机名。".to_string())?;
    let clean_host = host
        .trim_start_matches('[')
        .trim_end_matches(']')
        .to_string();

    if is_blocked_metadata_hostname(&clean_host) {
        return Err("已拦截对元数据、链路本地或未指定地址的请求。".to_string());
    }
    if scheme == "http" && !is_allowed_http_loopback_host(&clean_host) {
        return Err("非本机地址禁止使用明文 HTTP，请改用 HTTPS。".to_string());
    }

    let port = parsed
        .port_or_known_default()
        .ok_or_else(|| "无法解析目标端口。".to_string())?;

    // Check literal IP directly
    if let Ok(ip) = clean_host.parse::<IpAddr>() {
        if is_blocked_ip(ip) {
            return Err("目标地址属于被禁止的网段，已拦截。".to_string());
        }
        if scheme == "http" && !is_loopback_ip(ip) {
            return Err("明文 HTTP 仅允许本机回环地址。".to_string());
        }
        return Ok((parsed, None));
    }

    // Resolve DNS and validate every address, pinning first safe addr
    let addrs: Vec<SocketAddr> = (clean_host.as_str(), port)
        .to_socket_addrs()
        .map_err(|_| "域名解析失败，无法连接到目标服务器。".to_string())?
        .collect();
    if addrs.is_empty() {
        return Err("未能解析目标域名地址。".to_string());
    }

    for addr in &addrs {
        if is_blocked_ip(addr.ip()) {
            return Err(
                "目标域名解析到了被禁止的链路本地、元数据、未指定或多播地址，已拦截。".to_string(),
            );
        }
        if scheme == "http" && !is_loopback_ip(addr.ip()) {
            return Err(
                "明文 HTTP 目标域名解析到了非本机地址，为防止 API Key 明文泄露已拦截。".to_string(),
            );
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
        .map_err(|e| format!("Failed to build HTTP client: {e}"))
}

fn join_base_and_path(base_url: &Url, path: &str) -> String {
    let base_trimmed = base_url.as_str().trim_end_matches('/');
    format!("{base_trimmed}{path}")
}

#[tauri::command]
pub async fn mobile_ai_proxy_request(
    state: State<'_, MobileState>,
    request: AiProxyRequest,
) -> Result<AiProxyResponse, String> {
    let cfg = state.config.snapshot();
    let (base_url_str, api_key) = resolve_target_credentials(&cfg, request.target.as_str())?;
    ensure_ai_consent_for_base_url(&state, &base_url_str)?;

    let method = match request.method.trim().to_ascii_uppercase().as_str() {
        "GET" => Method::GET,
        "POST" => Method::POST,
        other => return Err(format!("Unsupported HTTP method for AI proxy: {other}")),
    };
    let safe_path = validate_proxy_path(&request.path, &method)?;

    let (parsed_base, pinned) =
        tauri::async_runtime::spawn_blocking(move || validate_and_resolve_host(&base_url_str))
            .await
            .map_err(|_| "DNS resolution task failed".to_string())??;

    let full_url = join_base_and_path(&parsed_base, &safe_path);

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
            "AI 上游请求超时（超过 120 秒）。".to_string()
        } else {
            format!("AI 网络请求失败：{e}")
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
            return Err("AI 响应体积超过 16MB 上限。".to_string());
        }
    }
    let mut bytes: Vec<u8> = Vec::new();
    while let Some(chunk) = resp
        .chunk()
        .await
        .map_err(|e| format!("读取 AI 响应失败：{e}"))?
    {
        if bytes.len().saturating_add(chunk.len()) > MAX_PROXY_BODY_BYTES {
            return Err("AI 响应体积超过 16MB 上限。".to_string());
        }
        bytes.extend_from_slice(&chunk);
    }
    let body = String::from_utf8_lossy(&bytes).into_owned();

    Ok(AiProxyResponse {
        status,
        content_type,
        body,
    })
}

async fn probe_endpoint(
    base_url: String,
    api_key: String,
    model: String,
    reused_deepseek: Option<bool>,
) -> EnvConnectionTestTargetResult {
    let base_for_check = base_url.clone();
    let resolved =
        tauri::async_runtime::spawn_blocking(move || validate_and_resolve_host(&base_for_check))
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
                message: "域名解析任务异常中断。".to_string(),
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

    // Step 1: zero-token GET /models probe
    let started = Instant::now();
    let models_url = join_base_and_path(&parsed_base, "/models");
    let models_resp = client
        .get(&models_url)
        .header(AUTHORIZATION, format!("Bearer {api_key}"))
        .header(ACCEPT, "application/json")
        .send()
        .await;

    let models_resp = match models_resp {
        Ok(r) => r,
        Err(e) => {
            let (code, msg) = if e.is_timeout() {
                ("timeout", "连接测试超时（超过 8 秒）。")
            } else {
                (
                    "network_error",
                    "网络请求失败，请检查网络连通性或接口地址。",
                )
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
            message: "接口返回了重定向响应，出于安全考虑已拦截跟随。".to_string(),
            reused_deepseek,
        };
    }

    if status_code == 401 || status_code == 403 {
        return EnvConnectionTestTargetResult {
            configured: true,
            ok: false,
            base_url,
            model,
            method: Some("models".to_string()),
            latency_ms: Some(started.elapsed().as_millis() as u64),
            model_found_in_list: None,
            error_code: Some("auth_failed".to_string()),
            message: format!("鉴权失败（HTTP {status_code}），请检查 API Key 是否正确且有效。"),
            reused_deepseek,
        };
    }

    if models_resp.status().is_success() {
        let mut model_found: Option<bool> = None;
        let is_json = models_resp
            .headers()
            .get(CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .map(|ct| ct.to_ascii_lowercase().contains("json"))
            .unwrap_or(false);
        if is_json {
            if let Ok(bytes) = models_resp.bytes().await {
                if bytes.len() <= MAX_MODELS_BODY_BYTES {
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
        }
        let latency = started.elapsed().as_millis() as u64;
        let message = match model_found {
            Some(false) => format!(
                "接口连接与鉴权成功，但模型列表未显式包含 {model}（部分兼容代理或视觉模型可能不列在 /models 中）。"
            ),
            Some(true) => format!("连接成功，鉴权通过且已找到模型 {model}（零 Token 探测）。"),
            None => "连接与鉴权成功（零 Token 探测，未返回可核对的模型列表）。".to_string(),
        };
        return EnvConnectionTestTargetResult {
            configured: true,
            ok: true,
            base_url,
            model,
            method: Some("models".to_string()),
            latency_ms: Some(latency),
            model_found_in_list: model_found,
            error_code: None,
            message,
            reused_deepseek,
        };
    }

    if status_code != 404 && status_code != 405 && status_code != 501 {
        return EnvConnectionTestTargetResult {
            configured: true,
            ok: false,
            base_url,
            model,
            method: Some("models".to_string()),
            latency_ms: Some(started.elapsed().as_millis() as u64),
            model_found_in_list: None,
            error_code: Some("upstream_error".to_string()),
            message: format!("上游接口返回异常状态（HTTP {status_code}）。"),
            reused_deepseek,
        };
    }

    // Step 2: Fallback to minimal POST /chat/completions probe
    let chat_started = Instant::now();
    let chat_url = join_base_and_path(&parsed_base, "/chat/completions");
    let chat_payload = json!({
        "model": model,
        "messages": [{ "role": "user", "content": "hi" }],
        "max_tokens": 64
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
                ("timeout", "连接测试超时（超过 8 秒）。")
            } else {
                (
                    "network_error",
                    "网络请求失败，请检查网络连通性或接口地址。",
                )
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
            message: "接口返回了重定向响应，出于安全考虑已拦截跟随。".to_string(),
            reused_deepseek,
        };
    }
    if chat_status == 401 || chat_status == 403 {
        return EnvConnectionTestTargetResult {
            configured: true,
            ok: false,
            base_url,
            model,
            method: Some("chat_completion".to_string()),
            latency_ms: Some(chat_latency),
            model_found_in_list: None,
            error_code: Some("auth_failed".to_string()),
            message: format!("鉴权失败（HTTP {chat_status}），请检查 API Key 是否正确且有效。"),
            reused_deepseek,
        };
    }
    if chat_status == 404 {
        return EnvConnectionTestTargetResult {
            configured: true,
            ok: false,
            base_url,
            model: model.clone(),
            method: Some("chat_completion".to_string()),
            latency_ms: Some(chat_latency),
            model_found_in_list: None,
            error_code: Some("model_not_found".to_string()),
            message: format!("模型或接口路径不存在（HTTP 404）：{model}。"),
            reused_deepseek,
        };
    }
    if !chat_resp.status().is_success() {
        return EnvConnectionTestTargetResult {
            configured: true,
            ok: false,
            base_url,
            model,
            method: Some("chat_completion".to_string()),
            latency_ms: Some(chat_latency),
            model_found_in_list: None,
            error_code: Some("upstream_error".to_string()),
            message: format!("上游接口返回异常状态（HTTP {chat_status}）。"),
            reused_deepseek,
        };
    }

    EnvConnectionTestTargetResult {
        configured: true,
        ok: true,
        base_url,
        model: model.clone(),
        method: Some("chat_completion".to_string()),
        latency_ms: Some(chat_latency),
        model_found_in_list: None,
        error_code: None,
        message: format!("连接成功，已通过最小化对话探测验证模型 {model}。"),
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
    ensure_privacy_policy_accepted(&state)?;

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
            return Err(format!(
                "RATE_LIMITED:{retry_ms}:连接测试请求过于频繁，请稍候再试。"
            ));
        }
        guard.in_flight = true;
        guard.last_run_at = Some(Instant::now());
    }
    let _release = TestGuardRelease(&state.ai_proxy.test_guard);

    let target = request.target.trim();
    if target != "deepseek" && target != "vision" && target != "all" {
        return Err(format!("Unsupported connection test target: {target}"));
    }

    let cfg = state.config.snapshot();
    let ds_base = effective_deepseek_base_url(&cfg);
    let ds_has_key = has_effective_key(&cfg.deepseek_api_key);
    let chat_model = effective_chat_model(&cfg);
    let vision_base = effective_vision_base_url(&cfg);
    let vision_model = effective_vision_model(&cfg);
    let custom_vision_key = has_effective_key(&cfg.vision_api_key);

    let mut out = EnvConnectionTestResponse::default();

    if target == "deepseek" || target == "all" {
        if !ds_has_key {
            out.deepseek = Some(EnvConnectionTestTargetResult {
                configured: false,
                ok: false,
                base_url: ds_base.clone(),
                model: chat_model,
                method: None,
                latency_ms: None,
                model_found_in_list: None,
                error_code: Some("not_configured".to_string()),
                message: "未配置有效的 DEEPSEEK_API_KEY。".to_string(),
                reused_deepseek: None,
            });
        } else {
            out.deepseek = Some(
                probe_endpoint(
                    ds_base.clone(),
                    cfg.deepseek_api_key.trim().to_string(),
                    chat_model,
                    None,
                )
                .await,
            );
        }
    }

    if target == "vision" || target == "all" {
        let same_origin = is_same_origin(&vision_base, &ds_base);
        let reused_ds = !custom_vision_key && same_origin && ds_has_key;
        let vision_key = if custom_vision_key {
            Some(cfg.vision_api_key.trim().to_string())
        } else if reused_ds {
            Some(cfg.deepseek_api_key.trim().to_string())
        } else {
            None
        };

        match vision_key {
            None => {
                out.vision = Some(EnvConnectionTestTargetResult {
                    configured: false,
                    ok: false,
                    base_url: vision_base,
                    model: vision_model,
                    method: None,
                    latency_ms: None,
                    model_found_in_list: None,
                    error_code: Some("not_configured".to_string()),
                    message: if !same_origin && ds_has_key {
                        "VISION_BASE_URL 与 DEEPSEEK_BASE_URL 不同源，已禁止复用 DEEPSEEK_API_KEY，请单独配置 VISION_API_KEY。"
                            .to_string()
                    } else {
                        "未配置视觉模型所需的 API Key。".to_string()
                    },
                    reused_deepseek: Some(false),
                });
            }
            Some(key) => {
                out.vision =
                    Some(probe_endpoint(vision_base, key, vision_model, Some(reused_ds)).await);
            }
        }
    }

    Ok(out)
}
