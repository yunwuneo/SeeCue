use crate::models::{FetchMediaImageRequest, FetchMediaImageResponse};
use crate::url_resolver::{
    build_pinned_client, canonical_platform_cdn_hosts, resolve_and_check_public_dns,
    validate_url_against_hosts,
};
use base64::engine::general_purpose::STANDARD as BASE64_STD;
use base64::Engine;
use reqwest::header::{COOKIE, REFERER, USER_AGENT};
use std::time::Duration;

const MAX_REDIRECT_HOPS: usize = 3;
const MAX_IMAGE_BYTES: usize = 8 * 1024 * 1024;
const FETCH_TIMEOUT: Duration = Duration::from_secs(15);
#[cfg(target_os = "ios")]
const FETCH_UA: &str = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15";
#[cfg(not(target_os = "ios"))]
const FETCH_UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

fn platform_referer(platform: &str) -> &'static str {
    match platform.trim().to_ascii_lowercase().as_str() {
        "douyin" => "https://www.douyin.com/",
        "xiaohongshu" => "https://www.xiaohongshu.com/",
        "weibo" => "https://weibo.com/",
        _ => "",
    }
}

fn detect_image_magic(buf: &[u8]) -> Option<(&'static str, &'static str)> {
    if buf.len() < 4 {
        return None;
    }
    // JPEG: FF D8 FF
    if buf[0] == 0xff && buf[1] == 0xd8 && buf[2] == 0xff {
        return Some(("image/jpeg", "jpg"));
    }
    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if buf.len() >= 8 && buf[0..8] == [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] {
        return Some(("image/png", "png"));
    }
    // GIF: GIF87a / GIF89a
    if buf.len() >= 6 && (&buf[0..6] == b"GIF87a" || &buf[0..6] == b"GIF89a") {
        return Some(("image/gif", "gif"));
    }
    // WebP: RIFF....WEBP
    if buf.len() >= 12 && &buf[0..4] == b"RIFF" && &buf[8..12] == b"WEBP" {
        return Some(("image/webp", "webp"));
    }
    None
}

fn is_forbidden_content_type(ct: &str) -> bool {
    let mime = ct.split(';').next().unwrap_or("").trim().to_ascii_lowercase();
    mime.contains("svg") || mime.contains("html") || mime.contains("javascript") || mime.contains("xml")
}

fn url_origin_key(url: &url::Url) -> Option<(String, String, u16)> {
    let scheme = url.scheme().to_ascii_lowercase();
    let host = url.host_str()?.to_ascii_lowercase();
    let port = url.port_or_known_default()?;
    Some((scheme, host, port))
}

pub async fn fetch_media_image_impl(
    req: FetchMediaImageRequest,
) -> Result<FetchMediaImageResponse, String> {
    let allowed_cdn_hosts = canonical_platform_cdn_hosts(&req.platform)?;
    let mut current_url =
        validate_url_against_hosts(&req.url, &req.platform, allowed_cdn_hosts)?;
    let initial_origin = url_origin_key(&current_url);
    let mut allow_cookies = current_url.scheme() == "https";

    let referer = platform_referer(&req.platform);
    let mut resp_opt = None;

    for _hop in 0..=MAX_REDIRECT_HOPS {
        let url_clone = current_url.clone();
        let (host, addr) =
            tauri::async_runtime::spawn_blocking(move || resolve_and_check_public_dns(&url_clone))
                .await
                .map_err(|_| "DNS 解析任务异常中断".to_string())??;

        let client = build_pinned_client(FETCH_TIMEOUT, &host, addr)?;
        let mut builder = client
            .get(current_url.as_str())
            .header(USER_AGENT, FETCH_UA);
        if !referer.is_empty() {
            builder = builder.header(REFERER, referer);
        }
        if allow_cookies && current_url.scheme() == "https" {
            if let Some(cookies) = req.cookies.as_deref() {
                let trimmed = cookies.trim();
                if !trimmed.is_empty() && !trimmed.contains('\r') && !trimmed.contains('\n') {
                    builder = builder.header(COOKIE, trimmed);
                }
            }
        }

        let resp = builder
            .send()
            .await
            .map_err(|e| format!("下载图片失败：{e}"))?;

        let status = resp.status().as_u16();
        if (300..400).contains(&status) {
            let loc = resp
                .headers()
                .get(reqwest::header::LOCATION)
                .and_then(|v| v.to_str().ok())
                .ok_or_else(|| "图片重定向缺少 Location 头".to_string())?;
            let next_url = current_url
                .join(loc.trim())
                .map_err(|_| "图片重定向地址无效".to_string())?;
            current_url = validate_url_against_hosts(
                next_url.as_str(),
                &req.platform,
                allowed_cdn_hosts,
            )?;
            if url_origin_key(&current_url) != initial_origin || current_url.scheme() != "https" {
                allow_cookies = false;
            }
            continue;
        }

        if !resp.status().is_success() {
            return Err(format!("图片服务器返回 HTTP {status}"));
        }

        resp_opt = Some(resp);
        break;
    }

    let mut resp = resp_opt.ok_or_else(|| "图片重定向次数过多，已拦截".to_string())?;

    if let Some(ct) = resp
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
    {
        if is_forbidden_content_type(ct) {
            return Err(format!("已拦截不安全的响应类型：{ct}"));
        }
    }

    if let Some(cl) = resp.content_length() {
        if cl as usize > MAX_IMAGE_BYTES {
            return Err(format!("图片体积超过 8MB 上限（{} 字节）", cl));
        }
    }

    let mut bytes: Vec<u8> = Vec::new();
    while let Some(chunk) = resp
        .chunk()
        .await
        .map_err(|e| format!("读取图片数据失败：{e}"))?
    {
        if bytes.len() + chunk.len() > MAX_IMAGE_BYTES {
            return Err("图片体积超过 8MB 上限".to_string());
        }
        bytes.extend_from_slice(&chunk);
    }

    if bytes.is_empty() {
        return Err("图片响应为空".to_string());
    }

    let (mime_type, ext) = detect_image_magic(&bytes)
        .ok_or_else(|| "图片格式校验失败（仅允许 JPEG/PNG/WebP/GIF，已拦截 SVG/HTML）".to_string())?;

    let byte_size = bytes.len();
    let data_base64 = BASE64_STD.encode(&bytes);

    Ok(FetchMediaImageResponse {
        mime_type: mime_type.to_string(),
        ext: ext.to_string(),
        data_base64,
        byte_size,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fetch_ua_is_desktop_only() {
        assert!(!FETCH_UA.contains("Mobile"));
        assert!(!FETCH_UA.contains("iPhone"));
        assert!(!FETCH_UA.contains("Android"));
    }

    #[test]
    fn platform_referer_maps_desktop_origins() {
        assert_eq!(platform_referer("douyin"), "https://www.douyin.com/");
        assert_eq!(platform_referer("xiaohongshu"), "https://www.xiaohongshu.com/");
        assert_eq!(platform_referer("weibo"), "https://weibo.com/");
        assert_eq!(platform_referer("other"), "");
    }

    #[test]
    fn image_magic_and_forbidden_mime_checks() {
        assert_eq!(detect_image_magic(&[0xff, 0xd8, 0xff, 0xe0]), Some(("image/jpeg", "jpg")));
        assert_eq!(
            detect_image_magic(&[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
            Some(("image/png", "png"))
        );
        assert!(is_forbidden_content_type("image/svg+xml"));
        assert!(is_forbidden_content_type("text/html; charset=utf-8"));
        assert!(!is_forbidden_content_type("image/jpeg"));
    }
}
