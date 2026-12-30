use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResolveUrlRequest {
    pub platform: String,
    pub url: String,
    #[allow(dead_code)]
    #[serde(default)]
    pub allowed_hosts: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ResolveUrlResponse {
    pub resolved_url: String,
    pub final_host: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FetchMediaImageRequest {
    pub platform: String,
    pub url: String,
    #[serde(default)]
    pub cookies: Option<String>,
    #[allow(dead_code)]
    #[serde(default)]
    pub allowed_cdn_hosts: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FetchMediaImageResponse {
    pub mime_type: String,
    pub ext: String,
    pub data_base64: String,
    pub byte_size: usize,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CollectorStatusResponse {
    pub available: bool,
    #[serde(default)]
    pub webview_version: Option<String>,
    #[serde(default)]
    pub browser_running: bool,
    #[serde(default)]
    pub window_visible: bool,
    #[serde(default)]
    pub active_login_platform: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenLoginRequest {
    pub platform: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LoginStatusResponse {
    #[serde(default)]
    pub douyin: bool,
    #[serde(default)]
    pub xiaohongshu: bool,
    #[serde(default)]
    pub weibo: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StartSessionRequest {
    pub job_id: String,
    pub platform: String,
    pub url: String,
    #[allow(dead_code)]
    #[serde(default)]
    pub allowed_hosts: Vec<String>,
    #[serde(default)]
    pub debug_visible: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenVisibleRequest {
    pub job_id: String,
    #[serde(default)]
    pub title: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JobIdRequest {
    pub job_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GetCookiesRequest {
    pub url: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GetCookiesResponse {
    #[serde(default)]
    pub cookies: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClearSessionRequest {
    #[serde(default)]
    pub platform: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OkResponse {
    pub ok: bool,
    #[serde(default)]
    pub message: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveBackupFileRequest {
    pub filename: String,
    pub data_base64: String,
    #[serde(default)]
    pub mime_type: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveBackupFileResponse {
    pub saved: bool,
    pub cancelled: bool,
}
