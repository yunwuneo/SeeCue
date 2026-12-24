use crate::models::{ResolveUrlRequest, ResolveUrlResponse};
use reqwest::header::{ACCEPT, ACCEPT_LANGUAGE, USER_AGENT};
use reqwest::redirect::Policy;
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr, ToSocketAddrs};
use std::time::Duration;
use url::Url;

const MAX_REDIRECT_HOPS: usize = 5;
const HOP_TIMEOUT: Duration = Duration::from_secs(6);
#[cfg(target_os = "ios")]
const RESOLVE_UA: &str = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
#[cfg(not(target_os = "ios"))]
const RESOLVE_UA: &str = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";

const DOUYIN_ALLOWED_HOSTS: &[&str] = &["douyin.com", "iesdouyin.com", "v.douyin.com"];
const XIAOHONGSHU_ALLOWED_HOSTS: &[&str] = &["xiaohongshu.com", "xhslink.com"];
const WEIBO_ALLOWED_HOSTS: &[&str] = &[
    "weibo.com",
    "weibo.cn",
    "m.weibo.cn",
    "passport.weibo.com",
    "login.sina.com.cn",
    "passport.sina.com.cn",
    "t.cn",
];

const DOUYIN_CDN_HOSTS: &[&str] = &[
    "douyinpic.com",
    "douyinvod.com",
    "douyincdn.com",
    "byteimg.com",
    "pstatp.com",
    "snssdk.com",
    "amemv.com",
    "toutiaoimg.com",
    "toutiaovod.com",
    "ibytedtos.com",
    "bytecdn.cn",
    "zjcdn.com",
    "bytevcloudapi.com",
    "ixigua.com",
    "volccdn.com",
];
const XIAOHONGSHU_CDN_HOSTS: &[&str] = &["xhscdn.com", "xiaohongshu.com"];
const WEIBO_CDN_HOSTS: &[&str] = &[
    "sinaimg.cn",
    "weibocdn.com",
    "weibo.cn",
    "weibo.com",
    "miaopai.com",
];

pub fn canonical_platform_hosts(platform: &str) -> Result<&'static [&'static str], String> {
    match platform.trim().to_ascii_lowercase().as_str() {
        "douyin" => Ok(DOUYIN_ALLOWED_HOSTS),
        "xiaohongshu" => Ok(XIAOHONGSHU_ALLOWED_HOSTS),
        "weibo" => Ok(WEIBO_ALLOWED_HOSTS),
        other => Err(format!("不支持的平台：{other}")),
    }
}

pub fn canonical_platform_cdn_hosts(platform: &str) -> Result<&'static [&'static str], String> {
    match platform.trim().to_ascii_lowercase().as_str() {
        "douyin" => Ok(DOUYIN_CDN_HOSTS),
        "xiaohongshu" => Ok(XIAOHONGSHU_CDN_HOSTS),
        "weibo" => Ok(WEIBO_CDN_HOSTS),
        other => Err(format!("不支持的平台：{other}")),
    }
}

pub fn normalize_host(host: &str) -> String {
    host.trim()
        .to_ascii_lowercase()
        .trim_start_matches('[')
        .trim_end_matches(']')
        .to_string()
}

pub fn host_matches_allowlist(host: &str, allowlist: &[&str]) -> bool {
    let clean = normalize_host(host);
    if clean.is_empty() || clean.ends_with('.') {
        return false;
    }
    allowlist.iter().any(|entry| {
        let base = normalize_host(entry);
        !base.is_empty() && (clean == base || clean.ends_with(&format!(".{base}")))
    })
}

pub fn is_ip_or_local_host(host: &str) -> bool {
    let clean = normalize_host(host);
    if clean.is_empty() {
        return true;
    }
    if clean == "localhost"
        || clean.ends_with(".localhost")
        || clean.ends_with(".local")
        || clean.ends_with(".internal")
        || clean.ends_with(".home.arpa")
    {
        return true;
    }
    if clean.contains(':') {
        return true;
    }
    if clean.parse::<IpAddr>().is_ok() {
        return true;
    }
    // Reject obfuscated integer/hex/octal IPv4 literals
    if clean.chars().all(|c| c.is_ascii_digit()) {
        return true;
    }
    if let Some(hex) = clean.strip_prefix("0x") {
        if !hex.is_empty() && hex.chars().all(|c| c.is_ascii_hexdigit()) {
            return true;
        }
    }
    false
}

fn is_allowed_ipv4(ip: Ipv4Addr) -> bool {
    let [a, b, c, _] = ip.octets();
    // Allow RFC 2544 (198.18.0.0/15) Fake-IP DNS pool used by TUN proxies
    if a == 198 && (b == 18 || b == 19) {
        return true;
    }
    if a == 0 {
        return false; // 0.0.0.0/8
    }
    if a == 10 {
        return false; // 10.0.0.0/8 private
    }
    if a == 100 && (64..=127).contains(&b) {
        return false; // CGNAT / Tailscale
    }
    if a == 127 {
        return false; // loopback
    }
    if a == 169 && b == 254 {
        return false; // link-local / cloud metadata
    }
    if a == 172 && (16..=31).contains(&b) {
        return false; // private
    }
    if a == 192 && b == 0 && (c == 0 || c == 2) {
        return false;
    }
    if a == 192 && b == 168 {
        return false; // private
    }
    if a == 198 && b == 51 && c == 100 {
        return false;
    }
    if a == 203 && b == 0 && c == 113 {
        return false;
    }
    if a >= 224 {
        return false; // multicast / reserved / broadcast
    }
    true
}

fn is_allowed_ipv6(ip: Ipv6Addr) -> bool {
    if let Some(mapped) = ip.to_ipv4_mapped() {
        return is_allowed_ipv4(mapped);
    }
    let segs = ip.segments();
    let g0 = segs[0];
    let g1 = segs[1];
    // Allow fc00::/18 TUN Fake-IPv6 pool (disjoint from fd00::/8)
    if g0 == 0xfc00 && (g1 & 0xc000) == 0 {
        return true;
    }
    // Only allow global unicast 2000::/3
    if !(0x2000..=0x3fff).contains(&g0) {
        return false;
    }
    // Reject 6to4, documentation, Teredo
    if g0 == 0x2002 {
        return false;
    }
    if g0 == 0x2001 && (g1 == 0x0db8 || g1 == 0x0000) {
        return false;
    }
    true
}

pub fn is_allowed_resolved_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => is_allowed_ipv4(v4),
        IpAddr::V6(v6) => is_allowed_ipv6(v6),
    }
}

pub fn validate_url_against_hosts(
    raw_url: &str,
    platform: &str,
    allowed_hosts: &[&str],
) -> Result<Url, String> {
    let trimmed = raw_url.trim();
    if trimmed.contains('\\') {
        return Err("链接包含非法反斜杠字符".to_string());
    }
    let url = Url::parse(trimmed).map_err(|_| "链接格式无效".to_string())?;
    let scheme = url.scheme();
    let allow_http = platform == "weibo";
    if scheme != "https" && !(allow_http && scheme == "http") {
        return Err(format!("不允许的协议：{scheme}"));
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err("不允许包含账号密码信息的链接".to_string());
    }
    if url.port().is_some() {
        return Err("仅允许标准 80/443 端口的公开链接".to_string());
    }
    let host = url
        .host_str()
        .ok_or_else(|| "链接缺少有效域名".to_string())?;
    if host.ends_with('.') {
        return Err(format!("出于安全考虑，已拦截带尾随点的域名：{host}"));
    }
    if is_ip_or_local_host(host) {
        return Err(format!("出于安全考虑，已拦截本地或 IP 地址：{host}"));
    }
    if !host_matches_allowlist(host, allowed_hosts) {
        return Err(format!("域名不在白名单内：{host}"));
    }
    Ok(url)
}

pub fn resolve_and_check_public_dns(url: &Url) -> Result<(String, SocketAddr), String> {
    let raw_host = url
        .host_str()
        .ok_or_else(|| "链接缺少有效域名".to_string())?;
    let host = normalize_host(raw_host);
    if host.ends_with('.') {
        return Err(format!("出于安全考虑，已拦截带尾随点的域名：{raw_host}"));
    }
    let port = url
        .port_or_known_default()
        .ok_or_else(|| "无法确定目标端口".to_string())?;
    let addrs: Vec<SocketAddr> = (host.as_str(), port)
        .to_socket_addrs()
        .map_err(|_| format!("域名解析失败，已拦截访问：{host}"))?
        .collect();
    if addrs.is_empty() {
        return Err(format!("未能解析到公网地址：{host}"));
    }
    for addr in &addrs {
        if !is_allowed_resolved_ip(addr.ip()) {
            return Err(format!(
                "检测到域名 {host} 解析到了非公网地址（{}），已拦截",
                addr.ip()
            ));
        }
    }
    Ok((raw_host.to_string(), addrs[0]))
}

pub fn build_pinned_client(
    timeout: Duration,
    host: &str,
    addr: SocketAddr,
) -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .redirect(Policy::none())
        .timeout(timeout)
        .resolve(host, addr)
        .build()
        .map_err(|e| format!("无法创建网络客户端：{e}"))
}

pub async fn resolve_url_impl(req: ResolveUrlRequest) -> Result<ResolveUrlResponse, String> {
    let allowed_hosts = canonical_platform_hosts(&req.platform)?;
    let mut current_url =
        validate_url_against_hosts(&req.url, &req.platform, allowed_hosts)?;

    let mut final_resolved = false;
    for _hop in 0..MAX_REDIRECT_HOPS {
        let url_clone = current_url.clone();
        let (host, addr) =
            tauri::async_runtime::spawn_blocking(move || resolve_and_check_public_dns(&url_clone))
                .await
                .map_err(|_| "DNS 解析任务异常中断".to_string())??;

        let client = build_pinned_client(HOP_TIMEOUT, &host, addr)?;
        let resp = match client
            .get(current_url.as_str())
            .header(USER_AGENT, RESOLVE_UA)
            .header(
                ACCEPT,
                "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            )
            .header(ACCEPT_LANGUAGE, "zh-CN,zh;q=0.9")
            .send()
            .await
        {
            Ok(r) => r,
            Err(e) => {
                // On network timeout for non-weibo short links, let WebView try directly
                if req.platform != "weibo" {
                    final_resolved = true;
                    break;
                }
                return Err(format!("短链预解析失败：{e}"));
            }
        };

        let status = resp.status().as_u16();
        let location = resp
            .headers()
            .get(reqwest::header::LOCATION)
            .and_then(|v| v.to_str().ok())
            .map(|s| s.to_string());

        if (300..400).contains(&status) {
            if let Some(loc) = location {
                let next_url = current_url
                    .join(loc.trim())
                    .map_err(|_| "短链接返回了无效的重定向地址".to_string())?;
                current_url = validate_url_against_hosts(
                    next_url.as_str(),
                    &req.platform,
                    allowed_hosts,
                )?;
                continue;
            }
        }

        final_resolved = true;
        break;
    }

    if !final_resolved {
        return Err("短链接跳转次数过多，已拦截".to_string());
    }

    let final_host = normalize_host(
        current_url
            .host_str()
            .ok_or_else(|| "最终链接缺少域名".to_string())?,
    );
    if !host_matches_allowlist(&final_host, allowed_hosts) {
        return Err(format!("最终跳转域名不在白名单内：{final_host}"));
    }

    Ok(ResolveUrlResponse {
        resolved_url: current_url.to_string(),
        final_host,
    })
}
