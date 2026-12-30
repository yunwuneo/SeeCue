use crate::mobile::MobileState;
use serde::{Deserialize, Serialize};
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr};
use std::path::PathBuf;
use std::sync::RwLock;
use tauri::State;
use url::Url;

pub const DEFAULT_DEEPSEEK_BASE_URL: &str = "https://api.deepseek.com";
pub const DEFAULT_CHAT_MODEL: &str = "deepseek-flash";
pub const DEFAULT_REASONER_MODEL: &str = "deepseek-flash";
pub const DEFAULT_VISION_MODEL: &str = "deepseek-flash";
pub const CURRENT_MODEL_DEFAULTS_VERSION: u32 = 2;
pub const PLACEHOLDER_DEEPSEEK_KEY: &str = "sk-your-deepseek-api-key";
pub const ALT_PLACEHOLDER_DEEPSEEK_KEY: &str = "your_deepseek_api_key_here";

fn is_legacy_deepseek_model(model: &str) -> bool {
    matches!(model.trim(), "deepseek-chat" | "deepseek-reasoner")
}

fn deserialize_some<'de, T, D>(deserializer: D) -> Result<Option<T>, D::Error>
where
    T: Deserialize<'de>,
    D: serde::Deserializer<'de>,
{
    Deserialize::deserialize(deserializer).map(Some)
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MobileSecretConfig {
    #[serde(default)]
    pub model_defaults_version: u32,
    #[serde(default)]
    pub deepseek_api_key: String,
    #[serde(default)]
    pub deepseek_base_url: String,
    #[serde(default)]
    pub deepseek_chat_model: String,
    #[serde(default)]
    pub deepseek_reasoner_model: String,
    #[serde(default)]
    pub deepseek_vision_model: String,
    #[serde(default)]
    pub vision_api_key: String,
    #[serde(default)]
    pub vision_base_url: String,
    #[serde(default)]
    pub vision_model: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiRuntimeStatus {
    pub deepseek_configured: bool,
    pub deepseek_base_url: String,
    pub chat_model: String,
    pub reasoner_model: String,
    pub vision_configured: bool,
    pub vision_base_url: String,
    pub vision_model: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SecretFieldState {
    pub configured: bool,
    pub masked_value: Option<String>,
    pub is_placeholder: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub struct PublicSecrets {
    pub deepseek_api_key: SecretFieldState,
    pub vision_api_key: SecretFieldState,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub struct PublicValues {
    pub deepseek_base_url: String,
    pub deepseek_chat_model: String,
    pub deepseek_reasoner_model: String,
    pub deepseek_vision_model: String,
    pub vision_base_url: String,
    pub vision_model: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PublicConfigResponse {
    pub secrets: PublicSecrets,
    pub values: PublicValues,
    pub ai_status: AiRuntimeStatus,
    pub config_file_exists: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "mode", rename_all = "lowercase")]
pub enum SecretUpdate {
    Keep,
    Clear,
    Set { value: String },
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub struct SecretsPatch {
    pub deepseek_api_key: Option<SecretUpdate>,
    pub vision_api_key: Option<SecretUpdate>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub struct ValuesPatch {
    #[serde(default, deserialize_with = "deserialize_some")]
    pub deepseek_base_url: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_some")]
    pub deepseek_chat_model: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_some")]
    pub deepseek_reasoner_model: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_some")]
    pub deepseek_vision_model: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_some")]
    pub vision_base_url: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_some")]
    pub vision_model: Option<Option<String>>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConfigUpdatePayload {
    pub secrets: Option<SecretsPatch>,
    pub values: Option<ValuesPatch>,
}

pub struct ConfigStore {
    config_path: PathBuf,
    inner: RwLock<MobileSecretConfig>,
}

impl ConfigStore {
    pub fn load(app_data_dir: PathBuf) -> Result<Self, String> {
        let config_path = app_data_dir.join("config.json");
        let (mut cfg, should_migrate) = if config_path.is_file() {
            let raw = std::fs::read_to_string(&config_path)
                .map_err(|e| format!("Failed to read config.json: {e}"))?;
            match serde_json::from_str::<MobileSecretConfig>(&raw) {
                Ok(parsed) => {
                    let needs = parsed.model_defaults_version < CURRENT_MODEL_DEFAULTS_VERSION;
                    (parsed, needs)
                }
                Err(_) => (MobileSecretConfig::default(), false),
            }
        } else {
            (
                MobileSecretConfig {
                    model_defaults_version: CURRENT_MODEL_DEFAULTS_VERSION,
                    ..Default::default()
                },
                false,
            )
        };

        // One-shot migration for existing valid config.json files from < v2 to deepseek-flash
        if should_migrate {
            let ds_base = effective_deepseek_base_url(&cfg);
            if is_same_origin(&ds_base, DEFAULT_DEEPSEEK_BASE_URL) {
                if is_legacy_deepseek_model(&cfg.deepseek_chat_model) {
                    cfg.deepseek_chat_model.clear();
                }
                cfg.deepseek_reasoner_model.clear();
            }
            cfg.model_defaults_version = CURRENT_MODEL_DEFAULTS_VERSION;
            let _ = write_config_atomic(&config_path, &cfg);
        }

        Ok(Self {
            config_path,
            inner: RwLock::new(cfg),
        })
    }

    pub fn clear(&self) -> Result<PublicConfigResponse, String> {
        let mut guard = self.inner.write().unwrap_or_else(|p| p.into_inner());
        let empty = MobileSecretConfig {
            model_defaults_version: CURRENT_MODEL_DEFAULTS_VERSION,
            ..Default::default()
        };
        if self.config_path.exists() {
            let meta = std::fs::symlink_metadata(&self.config_path)
                .map_err(|e| format!("Failed to stat config.json: {e}"))?;
            if meta.file_type().is_file() {
                std::fs::remove_file(&self.config_path)
                    .map_err(|e| format!("Failed to remove config.json: {e}"))?;
            }
        }
        *guard = empty.clone();
        Ok(build_public_response(&empty, false))
    }

    pub fn snapshot(&self) -> MobileSecretConfig {
        self.inner.read().unwrap_or_else(|p| p.into_inner()).clone()
    }

    pub fn get_ai_status(&self) -> AiRuntimeStatus {
        compute_ai_status(&self.snapshot())
    }

    pub fn get_public(&self) -> PublicConfigResponse {
        let cfg = self.snapshot();
        build_public_response(&cfg, self.config_path.is_file())
    }

    pub fn update(&self, patch: ConfigUpdatePayload) -> Result<PublicConfigResponse, String> {
        let mut guard = self.inner.write().unwrap_or_else(|p| p.into_inner());
        let mut next = guard.clone();

        let prev_ds_base = effective_deepseek_base_url(&next);
        let prev_ds_has_key = has_effective_key(&next.deepseek_api_key);
        let prev_vision_base = effective_vision_base_url(&next);
        let prev_vision_has_key = has_effective_key(&next.vision_api_key);

        let mut ds_secret_action = "keep";
        let mut vision_secret_action = "keep";

        if let Some(secrets) = patch.secrets {
            if let Some(ds_update) = secrets.deepseek_api_key {
                match ds_update {
                    SecretUpdate::Keep => {}
                    SecretUpdate::Clear => {
                        next.deepseek_api_key.clear();
                        ds_secret_action = "clear";
                    }
                    SecretUpdate::Set { value } => {
                        let cleaned = validate_secret_value("DEEPSEEK_API_KEY", &value)?;
                        next.deepseek_api_key = cleaned;
                        ds_secret_action = "set";
                    }
                }
            }
            if let Some(v_update) = secrets.vision_api_key {
                match v_update {
                    SecretUpdate::Keep => {}
                    SecretUpdate::Clear => {
                        next.vision_api_key.clear();
                        vision_secret_action = "clear";
                    }
                    SecretUpdate::Set { value } => {
                        let cleaned = validate_secret_value("VISION_API_KEY", &value)?;
                        next.vision_api_key = cleaned;
                        vision_secret_action = "set";
                    }
                }
            }
        }

        let mut chat_model_updated = false;
        let mut reasoner_explicitly_set = false;
        if let Some(values) = patch.values {
            if let Some(opt_url) = values.deepseek_base_url {
                let raw = opt_url.unwrap_or_default();
                let trimmed = raw.trim();
                if trimmed.is_empty() {
                    next.deepseek_base_url.clear();
                } else {
                    next.deepseek_base_url = validate_base_url("DEEPSEEK_BASE_URL", trimmed)?;
                }
            }
            if let Some(opt_url) = values.vision_base_url {
                let raw = opt_url.unwrap_or_default();
                let trimmed = raw.trim();
                if trimmed.is_empty() {
                    next.vision_base_url.clear();
                } else {
                    next.vision_base_url = validate_base_url("VISION_BASE_URL", trimmed)?;
                }
            }
            if let Some(opt_model) = values.deepseek_chat_model {
                next.deepseek_chat_model =
                    validate_model_name("DEEPSEEK_CHAT_MODEL", &opt_model.unwrap_or_default())?;
                chat_model_updated = true;
            }
            if let Some(opt_model) = values.deepseek_reasoner_model {
                let cleaned =
                    validate_model_name("DEEPSEEK_REASONER_MODEL", &opt_model.unwrap_or_default())?;
                reasoner_explicitly_set = !cleaned.is_empty();
                next.deepseek_reasoner_model = cleaned;
            }
            if let Some(opt_model) = values.deepseek_vision_model {
                next.deepseek_vision_model =
                    validate_model_name("DEEPSEEK_VISION_MODEL", &opt_model.unwrap_or_default())?;
            }
            if let Some(opt_model) = values.vision_model {
                next.vision_model =
                    validate_model_name("VISION_MODEL", &opt_model.unwrap_or_default())?;
            }
        }
        if chat_model_updated && !reasoner_explicitly_set {
            next.deepseek_reasoner_model.clear();
        }
        next.model_defaults_version = CURRENT_MODEL_DEFAULTS_VERSION;

        let next_ds_base = effective_deepseek_base_url(&next);
        if prev_ds_has_key
            && ds_secret_action == "keep"
            && !is_same_origin(&prev_ds_base, &next_ds_base)
        {
            return Err(
                "VALIDATION_ERROR:api_key_required_on_base_url_change:修改 DEEPSEEK_BASE_URL 的协议或域名时，为防止密钥泄露，请重新输入或清空 DEEPSEEK_API_KEY。"
                    .to_string(),
            );
        }

        let next_vision_base = effective_vision_base_url(&next);
        if prev_vision_has_key
            && vision_secret_action == "keep"
            && !is_same_origin(&prev_vision_base, &next_vision_base)
        {
            return Err(
                "VALIDATION_ERROR:api_key_required_on_base_url_change:修改 VISION_BASE_URL 的协议或域名时，为防止密钥泄露，请重新输入或清空 VISION_API_KEY。"
                    .to_string(),
            );
        }

        write_config_atomic(&self.config_path, &next)?;
        *guard = next.clone();
        Ok(build_public_response(&next, true))
    }
}

pub fn effective_deepseek_base_url(cfg: &MobileSecretConfig) -> String {
    let trimmed = cfg.deepseek_base_url.trim();
    if trimmed.is_empty() {
        DEFAULT_DEEPSEEK_BASE_URL.to_string()
    } else {
        trimmed.trim_end_matches('/').to_string()
    }
}

pub fn effective_vision_base_url(cfg: &MobileSecretConfig) -> String {
    let trimmed = cfg.vision_base_url.trim();
    if trimmed.is_empty() {
        effective_deepseek_base_url(cfg)
    } else {
        trimmed.trim_end_matches('/').to_string()
    }
}

pub fn effective_chat_model(cfg: &MobileSecretConfig) -> String {
    let trimmed = cfg.deepseek_chat_model.trim();
    if trimmed.is_empty() {
        DEFAULT_CHAT_MODEL.to_string()
    } else {
        trimmed.to_string()
    }
}

pub fn effective_reasoner_model(cfg: &MobileSecretConfig) -> String {
    effective_chat_model(cfg)
}

pub fn effective_vision_model(cfg: &MobileSecretConfig) -> String {
    let vision = cfg.vision_model.trim();
    if !vision.is_empty() {
        return vision.to_string();
    }
    let ds_vision = cfg.deepseek_vision_model.trim();
    if !ds_vision.is_empty() {
        return ds_vision.to_string();
    }
    let vision_base = effective_vision_base_url(cfg);
    if is_same_origin(&vision_base, DEFAULT_DEEPSEEK_BASE_URL) {
        DEFAULT_VISION_MODEL.to_string()
    } else {
        effective_chat_model(cfg)
    }
}

pub fn is_placeholder_key(raw: &str) -> bool {
    let trimmed = raw.trim();
    trimmed == PLACEHOLDER_DEEPSEEK_KEY || trimmed == ALT_PLACEHOLDER_DEEPSEEK_KEY
}

pub fn has_effective_key(raw: &str) -> bool {
    let trimmed = raw.trim();
    !trimmed.is_empty() && !is_placeholder_key(trimmed)
}

pub fn url_origin_key(raw_url: &str) -> Option<(String, String, u16)> {
    let parsed = Url::parse(raw_url.trim()).ok()?;
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return None;
    }
    let scheme = parsed.scheme().to_ascii_lowercase();
    if scheme != "http" && scheme != "https" {
        return None;
    }
    let host = parsed.host_str()?.to_ascii_lowercase();
    let port = parsed.port_or_known_default()?;
    Some((scheme, host, port))
}

pub fn canonical_origin(raw_url: &str) -> Option<String> {
    let (scheme, raw_host, port) = url_origin_key(raw_url)?;
    let host = if raw_host.contains(':') && !raw_host.starts_with('[') {
        format!("[{raw_host}]")
    } else {
        raw_host
    };
    let is_default_port = (scheme == "https" && port == 443) || (scheme == "http" && port == 80);
    if is_default_port {
        Some(format!("{scheme}://{host}"))
    } else {
        Some(format!("{scheme}://{host}:{port}"))
    }
}

pub fn is_same_origin(url_a: &str, url_b: &str) -> bool {
    match (url_origin_key(url_a), url_origin_key(url_b)) {
        (Some(a), Some(b)) => a == b,
        _ => false,
    }
}

pub fn mask_secret(raw: &str) -> SecretFieldState {
    let v = raw.trim();
    if v.is_empty() {
        return SecretFieldState {
            configured: false,
            masked_value: None,
            is_placeholder: false,
        };
    }
    if is_placeholder_key(v) {
        return SecretFieldState {
            configured: false,
            masked_value: None,
            is_placeholder: true,
        };
    }
    let chars: Vec<char> = v.chars().collect();
    let masked = if chars.len() <= 8 {
        "••••••••".to_string()
    } else if chars.len() <= 14 {
        let prefix: String = chars.iter().take(2).collect();
        let suffix: String = chars.iter().skip(chars.len() - 2).collect();
        format!("{prefix}••••{suffix}")
    } else {
        let prefix: String = chars.iter().take(3).collect();
        let suffix: String = chars.iter().skip(chars.len() - 4).collect();
        format!("{prefix}••••{suffix}")
    };
    SecretFieldState {
        configured: true,
        masked_value: Some(masked),
        is_placeholder: false,
    }
}

fn compute_ai_status(cfg: &MobileSecretConfig) -> AiRuntimeStatus {
    let ds_has_key = has_effective_key(&cfg.deepseek_api_key);
    let ds_base = effective_deepseek_base_url(cfg);
    let vision_has_custom_key = has_effective_key(&cfg.vision_api_key);
    let vision_base = effective_vision_base_url(cfg);
    let same_origin = is_same_origin(&vision_base, &ds_base);
    let vision_configured = vision_has_custom_key || (same_origin && ds_has_key);

    AiRuntimeStatus {
        deepseek_configured: ds_has_key,
        deepseek_base_url: ds_base,
        chat_model: effective_chat_model(cfg),
        reasoner_model: effective_reasoner_model(cfg),
        vision_configured,
        vision_base_url: vision_base,
        vision_model: effective_vision_model(cfg),
    }
}

fn build_public_response(
    cfg: &MobileSecretConfig,
    config_file_exists: bool,
) -> PublicConfigResponse {
    PublicConfigResponse {
        secrets: PublicSecrets {
            deepseek_api_key: mask_secret(&cfg.deepseek_api_key),
            vision_api_key: mask_secret(&cfg.vision_api_key),
        },
        values: PublicValues {
            deepseek_base_url: cfg.deepseek_base_url.clone(),
            deepseek_chat_model: cfg.deepseek_chat_model.clone(),
            deepseek_reasoner_model: cfg.deepseek_reasoner_model.clone(),
            deepseek_vision_model: cfg.deepseek_vision_model.clone(),
            vision_base_url: cfg.vision_base_url.clone(),
            vision_model: cfg.vision_model.clone(),
        },
        ai_status: compute_ai_status(cfg),
        config_file_exists,
    }
}

fn validate_secret_value(key: &str, raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(format!("VALIDATION_ERROR:invalid_secret:{key} 不能为空。"));
    }
    if trimmed.len() > 512 {
        return Err(format!(
            "VALIDATION_ERROR:invalid_secret:{key} 长度不能超过 512 个字符。"
        ));
    }
    if trimmed.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return Err(format!(
            "VALIDATION_ERROR:invalid_secret:{key} 不能包含空格或控制字符。"
        ));
    }
    if is_placeholder_key(trimmed) {
        return Err(format!(
            "VALIDATION_ERROR:invalid_secret:不能将示例占位符保存为 {key}，请填写有效的 API Key。"
        ));
    }
    Ok(trimmed.to_string())
}

fn validate_model_name(key: &str, raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Ok(String::new());
    }
    if trimmed.len() > 128 {
        return Err(format!(
            "VALIDATION_ERROR:invalid_model_name:{key} 长度不能超过 128 个字符。"
        ));
    }
    let valid = trimmed.bytes().enumerate().all(|(i, b)| {
        let base = b.is_ascii_alphanumeric();
        if i == 0 {
            base
        } else {
            base || matches!(b, b'.' | b'_' | b':' | b'/' | b'@' | b'-')
        }
    });
    if !valid {
        return Err(format!(
            "VALIDATION_ERROR:invalid_model_name:{key} 包含非法字符。"
        ));
    }
    Ok(trimmed.to_string())
}

pub fn is_blocked_ipv4(ip: Ipv4Addr) -> bool {
    let [a, b, c, d] = ip.octets();
    // 0.0.0.0/8 unspecified
    if a == 0 {
        return true;
    }
    // 169.254.0.0/16 link-local & cloud metadata
    if a == 169 && b == 254 {
        return true;
    }
    // Alibaba cloud metadata 100.100.100.200
    if a == 100 && b == 100 && c == 100 && d == 200 {
        return true;
    }
    // Multicast & reserved & broadcast
    if a >= 224 {
        return true;
    }
    false
}

pub fn is_blocked_ipv6(ip: Ipv6Addr) -> bool {
    if ip.is_unspecified() || ip.is_multicast() {
        return true;
    }
    let segs = ip.segments();
    // fe80::/10 link-local
    if (segs[0] & 0xffc0) == 0xfe80 {
        return true;
    }
    // AWS IPv6 metadata fd00:ec2::254
    if segs[0] == 0xfd00
        && segs[1] == 0x0ec2
        && segs[2..7].iter().all(|&s| s == 0)
        && segs[7] == 0x0254
    {
        return true;
    }
    // IPv4-mapped ::ffff:a.b.c.d
    if let Some(v4) = ip.to_ipv4_mapped() {
        return is_blocked_ipv4(v4);
    }
    // NAT64 64:ff9b::a.b.c.d
    if segs[0] == 0x0064 && segs[1] == 0xff9b && segs[2..6].iter().all(|&s| s == 0) {
        let v4 = Ipv4Addr::new(
            (segs[6] >> 8) as u8,
            segs[6] as u8,
            (segs[7] >> 8) as u8,
            segs[7] as u8,
        );
        return is_blocked_ipv4(v4);
    }
    false
}

pub fn is_blocked_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => is_blocked_ipv4(v4),
        IpAddr::V6(v6) => is_blocked_ipv6(v6),
    }
}

pub fn is_loopback_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => v4.is_loopback(),
        IpAddr::V6(v6) => {
            if v6.is_loopback() {
                return true;
            }
            if let Some(v4) = v6.to_ipv4_mapped() {
                return v4.is_loopback();
            }
            false
        }
    }
}

pub fn is_blocked_metadata_hostname(raw_host: &str) -> bool {
    let host = raw_host
        .trim()
        .trim_start_matches('[')
        .trim_end_matches(']')
        .trim_end_matches('.')
        .to_ascii_lowercase();
    if host == "metadata.google.internal"
        || host.ends_with(".metadata.google.internal")
        || host == "metadata.goog"
        || host.ends_with(".metadata.goog")
    {
        return true;
    }
    if let Ok(ip) = host.parse::<IpAddr>() {
        return is_blocked_ip(ip);
    }
    false
}

pub fn is_allowed_http_loopback_host(raw_host: &str) -> bool {
    let host = raw_host
        .trim()
        .trim_start_matches('[')
        .trim_end_matches(']')
        .to_ascii_lowercase();
    if host == "localhost" {
        return true;
    }
    if let Ok(ip) = host.parse::<IpAddr>() {
        return is_loopback_ip(ip);
    }
    false
}

pub fn validate_base_url(key: &str, raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.len() > 512 {
        return Err(format!(
            "VALIDATION_ERROR:invalid_base_url:{key} 长度不能超过 512 个字符。"
        ));
    }
    let parsed = Url::parse(trimmed)
        .map_err(|_| format!("VALIDATION_ERROR:invalid_base_url:{key} 不是合法的 URL。"))?;
    let scheme = parsed.scheme();
    if scheme != "https" && scheme != "http" {
        return Err(format!(
            "VALIDATION_ERROR:invalid_base_url:{key} 仅支持 https:// 或本地回环 http:// 地址。"
        ));
    }
    if !parsed.username().is_empty()
        || parsed.password().is_some()
        || parsed.query().is_some()
        || parsed.fragment().is_some()
    {
        return Err(format!(
            "VALIDATION_ERROR:invalid_base_url:{key} 不允许包含用户名、密码、查询参数或 hash 片段。"
        ));
    }
    let host = parsed
        .host_str()
        .ok_or_else(|| format!("VALIDATION_ERROR:invalid_base_url:{key} 缺少有效主机名。"))?;
    if is_blocked_metadata_hostname(host) {
        return Err(format!(
            "VALIDATION_ERROR:blocked_host:{key} 指向了被禁止的元数据、链路本地或未指定地址。"
        ));
    }
    if scheme == "http" && !is_allowed_http_loopback_host(host) {
        return Err(format!(
            "VALIDATION_ERROR:insecure_http_base_url:{key} 禁止向非本机地址使用明文 http://，请改用 https://。"
        ));
    }
    Ok(trimmed.trim_end_matches('/').to_string())
}

fn write_config_atomic(path: &PathBuf, cfg: &MobileSecretConfig) -> Result<(), String> {
    use rand::rngs::OsRng;
    use rand::RngCore;
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create config directory: {e}"))?;
    }
    let json = serde_json::to_string_pretty(cfg)
        .map_err(|e| format!("Failed to serialize config.json: {e}"))?;
    let mut rand_bytes = [0u8; 8];
    OsRng.fill_bytes(&mut rand_bytes);
    let tmp_name = format!(".config.json.{}.tmp", hex::encode(rand_bytes));
    let tmp_path = path
        .parent()
        .map(|p| p.join(&tmp_name))
        .unwrap_or_else(|| path.with_extension(format!("json.{}.tmp", hex::encode(rand_bytes))));
    let write_res = (|| -> Result<(), String> {
        use std::io::Write;
        let mut file = std::fs::File::create(&tmp_path)
            .map_err(|e| format!("Failed to create temp config file: {e}"))?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = file.set_permissions(std::fs::Permissions::from_mode(0o600));
        }
        file.write_all(json.as_bytes())
            .map_err(|e| format!("Failed to write temp config file: {e}"))?;
        file.sync_all()
            .map_err(|e| format!("Failed to sync temp config file: {e}"))?;
        Ok(())
    })();
    if let Err(err) = write_res {
        let _ = std::fs::remove_file(&tmp_path);
        return Err(err);
    }
    if let Err(err) = std::fs::rename(&tmp_path, path) {
        let _ = std::fs::remove_file(&tmp_path);
        return Err(format!("Failed to commit config.json: {err}"));
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600));
    }
    Ok(())
}

#[tauri::command]
pub async fn mobile_config_get_public(
    state: State<'_, MobileState>,
) -> Result<PublicConfigResponse, String> {
    Ok(state.config.get_public())
}

#[tauri::command]
pub async fn mobile_config_update(
    state: State<'_, MobileState>,
    payload: ConfigUpdatePayload,
) -> Result<PublicConfigResponse, String> {
    state.config.update(payload)
}

#[tauri::command]
pub async fn mobile_config_get_ai_status(
    state: State<'_, MobileState>,
) -> Result<AiRuntimeStatus, String> {
    Ok(state.config.get_ai_status())
}

#[tauri::command]
pub async fn mobile_config_clear(
    state: State<'_, MobileState>,
) -> Result<PublicConfigResponse, String> {
    state.config.clear()
}
