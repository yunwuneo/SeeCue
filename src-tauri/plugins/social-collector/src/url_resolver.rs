use crate::models::{ResolveUrlRequest, ResolveUrlResponse};
use reqwest::header::{ACCEPT, ACCEPT_LANGUAGE, USER_AGENT};
use reqwest::redirect::Policy;
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr, ToSocketAddrs};
use std::time::Duration;
use url::Url;

const MAX_REDIRECT_HOPS: usize = 5;
const HOP_TIMEOUT: Duration = Duration::from_secs(6);
const RESOLVE_UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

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
    _platform: &str,
    allowed_hosts: &[&str],
) -> Result<Url, String> {
    let trimmed = raw_url.trim();
    if trimmed.contains('\\') {
        return Err("链接包含非法反斜杠字符".to_string());
    }
    let url = Url::parse(trimmed).map_err(|_| "链接格式无效".to_string())?;
    let scheme = url.scheme();
    if scheme != "https" && scheme != "http" {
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

pub fn is_auth_or_challenge_url(url: &Url, _platform: &str) -> bool {
    let host = url.host_str().map(normalize_host).unwrap_or_default();
    if host.starts_with("passport.")
        || host.starts_with("login.")
        || host.starts_with("sso.")
        || host == "sec.douyin.com"
        || host.ends_with(".sec.douyin.com")
        || host.starts_with("verify.")
    {
        return true;
    }
    url.path().split('/').any(|raw| {
        let seg = raw.to_ascii_lowercase();
        matches!(
            seg.as_str(),
            "visitor"
                | "login"
                | "newlogin"
                | "passport"
                | "captcha"
                | "verifycenter"
                | "website-login"
        )
    })
}

fn is_short_link_host(host: &str, platform: &str) -> bool {
    let clean = normalize_host(host);
    let shorts: &[&str] = match platform.trim().to_ascii_lowercase().as_str() {
        "douyin" => &["v.douyin.com"],
        "xiaohongshu" => &["xhslink.com"],
        "weibo" => &["t.cn"],
        _ => return false,
    };
    host_matches_allowlist(&clean, shorts)
}

fn upgrade_http_to_https(url: &Url) -> Url {
    if url.scheme() == "http" {
        let mut cloned = url.clone();
        if cloned.set_scheme("https").is_ok() {
            return cloned;
        }
    }
    url.clone()
}

fn is_safe_id(s: &str) -> bool {
    !s.is_empty()
        && !s.eq_ignore_ascii_case("self")
        && s.chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
}

fn is_digits_only(s: &str) -> bool {
    !s.is_empty() && s.chars().all(|c| c.is_ascii_digit())
}

fn is_digits_min(s: &str, min_len: usize) -> bool {
    s.len() >= min_len && s.chars().all(|c| c.is_ascii_digit())
}

fn is_hex_non_empty(s: &str) -> bool {
    !s.is_empty() && s.chars().all(|c| c.is_ascii_hexdigit())
}

fn extract_weibo_container_uid(containerid: &str) -> Option<&str> {
    let rest = containerid
        .strip_prefix("100505")
        .or_else(|| containerid.strip_prefix("107603"))?;
    let digit_len = rest.bytes().take_while(|b| b.is_ascii_digit()).count();
    if digit_len < 5 {
        return None;
    }
    let tail = &rest[digit_len..];
    if !tail.is_empty() && !tail.starts_with('_') && !tail.starts_with('-') {
        return None;
    }
    Some(&rest[..digit_len])
}

fn is_weibo_single_post_path(path: &str) -> bool {
    let lower = path.to_ascii_lowercase();
    if lower.contains("/detail/") || lower.contains("/status/") {
        return true;
    }
    let segs: Vec<&str> = path.split('/').filter(|s| !s.is_empty()).collect();
    if segs.len() >= 2
        && !segs[0].is_empty()
        && segs[0].chars().all(|c| c.is_ascii_digit())
        && !segs[1].is_empty()
        && segs[1].chars().all(|c| c.is_ascii_alphanumeric())
    {
        let sub = segs[1].to_ascii_lowercase();
        if !matches!(sub.as_str(), "profile" | "fans" | "follow" | "home" | "info") {
            return true;
        }
    }
    false
}

fn extract_xhs_profile_hex_id(path: &str) -> Option<&str> {
    let rest = path
        .strip_prefix("/h5/user/profile/")
        .or_else(|| path.strip_prefix("/user/profile/"))?;
    let id = rest.trim_end_matches('/');
    if !id.contains('/') && is_hex_non_empty(id) {
        Some(id)
    } else {
        None
    }
}

pub fn normalize_desktop_profile_url(url: &Url, platform: &str) -> Url {
    if is_auth_or_challenge_url(url, platform) {
        return url.clone();
    }
    let plat = platform.trim().to_ascii_lowercase();
    let host = match url.host_str() {
        Some(h) => normalize_host(h),
        None => return url.clone(),
    };
    let path = url.path();
    let path_lower = path.to_ascii_lowercase();

    match plat.as_str() {
        "douyin" => {
            if !host_matches_allowlist(&host, DOUYIN_ALLOWED_HOSTS) {
                return url.clone();
            }
            let upgraded = upgrade_http_to_https(url);

            if host_matches_allowlist(&host, &["iesdouyin.com"]) {
                let segs: Vec<&str> = path.split('/').filter(|s| !s.is_empty()).collect();
                if segs.len() == 3
                    && segs[0].eq_ignore_ascii_case("share")
                    && !segs[2].is_empty()
                    && segs[2].chars().all(|c| c.is_ascii_digit())
                {
                    let kind = segs[1].to_ascii_lowercase();
                    if kind == "video" {
                        if let Ok(u) =
                            Url::parse(&format!("https://www.douyin.com/video/{}", segs[2]))
                        {
                            return u;
                        }
                    } else if kind == "note" || kind == "slides" {
                        if let Ok(u) =
                            Url::parse(&format!("https://www.douyin.com/note/{}", segs[2]))
                        {
                            return u;
                        }
                    }
                }
            }

            let has_modal_id = upgraded.query_pairs().any(|(k, _)| k == "modal_id");
            if has_modal_id
                || path_lower.contains("/video/")
                || path_lower.contains("/note/")
                || path_lower.contains("/slides/")
                || path_lower.contains("/share/video/")
                || path_lower.contains("/share/note/")
                || path_lower.contains("/aweme/")
                || path_lower.contains("/api/")
            {
                return upgraded;
            }

            if host_matches_allowlist(&host, &["douyin.com", "iesdouyin.com"]) {
                let segs: Vec<&str> = path.split('/').filter(|s| !s.is_empty()).collect();
                if let Some(pos) = segs
                    .windows(2)
                    .position(|w| w[0].eq_ignore_ascii_case("share") && w[1].eq_ignore_ascii_case("user"))
                {
                    if let Some(id) = segs.get(pos + 2) {
                        if is_digits_only(id) {
                            let query_sec_uid = upgraded
                                .query_pairs()
                                .find(|(k, v)| k == "sec_uid" && !v.trim().is_empty())
                                .or_else(|| {
                                    upgraded
                                        .query_pairs()
                                        .find(|(k, v)| k == "sec_user_id" && !v.trim().is_empty())
                                })
                                .map(|(_, v)| v.trim().to_string());
                            if let Some(ref q) = query_sec_uid {
                                if is_safe_id(q) && !is_digits_only(q) {
                                    if let Ok(u) =
                                        Url::parse(&format!("https://www.douyin.com/user/{q}"))
                                    {
                                        return u;
                                    }
                                }
                            }
                        }
                        if is_safe_id(id) {
                            if let Ok(u) = Url::parse(&format!("https://www.douyin.com/user/{id}")) {
                                return u;
                            }
                        }
                    }
                }
            }

            if host_matches_allowlist(&host, &["iesdouyin.com"])
                || host == "m.douyin.com"
                || path_lower.starts_with("/share/user")
                || path_lower.starts_with("/share/profile")
            {
                for (k, v) in upgraded.query_pairs() {
                    if (k == "sec_uid" || k == "sec_user_id") && is_safe_id(&v) {
                        if let Ok(u) = Url::parse(&format!("https://www.douyin.com/user/{v}")) {
                            return u;
                        }
                    }
                }
            }

            upgraded
        }
        "weibo" => {
            if !host_matches_allowlist(&host, WEIBO_ALLOWED_HOSTS) {
                return url.clone();
            }
            if is_weibo_single_post_path(path) {
                return if host_matches_allowlist(&host, &["weibo.com"]) {
                    upgrade_http_to_https(url)
                } else {
                    url.clone()
                };
            }

            if host_matches_allowlist(&host, &["m.weibo.cn", "weibo.cn"])
                && !host_matches_allowlist(&host, &["passport.weibo.cn"])
            {
                let segs: Vec<&str> = path.split('/').filter(|s| !s.is_empty()).collect();

                // /u/<digits> or /profile/<digits>
                if segs.len() == 2
                    && (segs[0].eq_ignore_ascii_case("u")
                        || segs[0].eq_ignore_ascii_case("profile"))
                    && is_digits_min(segs[1], 5)
                {
                    if let Ok(u) = Url::parse(&format!("https://weibo.com/u/{}", segs[1])) {
                        return u;
                    }
                }

                // /p/100505<digits>[/home|/weibo|/album|/info]
                if (segs.len() == 2 || segs.len() == 3) && segs[0].eq_ignore_ascii_case("p") {
                    let sub_ok = segs.len() == 2
                        || matches!(
                            segs[2].to_ascii_lowercase().as_str(),
                            "home" | "weibo" | "album" | "info"
                        );
                    if sub_ok {
                        let pid = segs[1];
                        let uid_opt = pid
                            .strip_prefix("100505")
                            .or_else(|| pid.strip_prefix("107603"))
                            .filter(|u| is_digits_min(u, 5));
                        if let Some(uid) = uid_opt {
                            if let Ok(u) = Url::parse(&format!("https://weibo.com/u/{uid}")) {
                                return u;
                            }
                        }
                    }
                }

                // /p/index?containerid=100505<digits> or 107603<digits>
                if segs.len() == 2
                    && segs[0].eq_ignore_ascii_case("p")
                    && segs[1].eq_ignore_ascii_case("index")
                {
                    for (k, v) in url.query_pairs() {
                        if k.eq_ignore_ascii_case("containerid") {
                            if let Some(uid) = extract_weibo_container_uid(&v) {
                                if let Ok(u) = Url::parse(&format!("https://weibo.com/u/{uid}")) {
                                    return u;
                                }
                            }
                        }
                    }
                }

                // weibo.cn/<digits>
                if host == "weibo.cn" && segs.len() == 1 && is_digits_min(segs[0], 5) {
                    if let Ok(u) = Url::parse(&format!("https://weibo.com/u/{}", segs[0])) {
                        return u;
                    }
                }

                // /n/<segment>
                if segs.len() == 2 && segs[0].eq_ignore_ascii_case("n") {
                    let seg = segs[1];
                    let lower_seg = seg.to_ascii_lowercase();
                    if !seg.is_empty()
                        && !seg.contains('/')
                        && !seg.contains('\\')
                        && !seg.contains('@')
                        && !seg.contains('?')
                        && !seg.contains('#')
                        && !seg.contains("..")
                        && !lower_seg.contains("%2e")
                        && !lower_seg.contains("%40")
                        && !lower_seg.contains("%2f")
                        && !lower_seg.contains("%5c")
                    {
                        if let Ok(u) = Url::parse(&format!("https://weibo.com/n/{seg}")) {
                            if u.path().starts_with("/n/") && u.path().len() > 3 {
                                return u;
                            }
                        }
                    }
                }
            }

            if host_matches_allowlist(&host, &["weibo.com"]) {
                upgrade_http_to_https(url)
            } else {
                url.clone()
            }
        }
        "xiaohongshu" => {
            if !host_matches_allowlist(&host, XIAOHONGSHU_ALLOWED_HOSTS) {
                return url.clone();
            }
            let upgraded = upgrade_http_to_https(url);
            if path_lower.contains("/explore/")
                || path_lower.contains("/discovery/item/")
                || path_lower.contains("/search_result/")
            {
                return upgraded;
            }

            let is_mobile_or_bare = host == "m.xiaohongshu.com" || host == "xiaohongshu.com";
            let is_xhs = host_matches_allowlist(&host, &["xiaohongshu.com"]);
            let is_h5_path = path.starts_with("/h5/user/profile/");
            if let Some(hex_id) = extract_xhs_profile_hex_id(path) {
                if is_mobile_or_bare || (is_xhs && is_h5_path) {
                    let mut rewritten = upgraded.clone();
                    let _ = rewritten.set_scheme("https");
                    let _ = rewritten.set_host(Some("www.xiaohongshu.com"));
                    rewritten.set_path(&format!("/user/profile/{hex_id}"));
                    rewritten.set_fragment(None);
                    let kept_query = upgraded.query().map(|q| {
                        q.split('&')
                            .filter(|pair| {
                                if pair.is_empty() {
                                    return false;
                                }
                                let raw_key = pair.split('=').next().unwrap_or("");
                                let decoded_key = url::form_urlencoded::parse(raw_key.as_bytes())
                                    .next()
                                    .map(|(k, _)| k.into_owned())
                                    .unwrap_or_else(|| raw_key.to_string());
                                let lower = decoded_key.to_ascii_lowercase();
                                !lower.starts_with("utm_") && lower != "xhsshare"
                            })
                            .collect::<Vec<_>>()
                            .join("&")
                    });
                    match kept_query {
                        Some(q) if !q.is_empty() => rewritten.set_query(Some(&q)),
                        _ => rewritten.set_query(None),
                    }
                    return rewritten;
                }
            }

            upgraded
        }
        _ => url.clone(),
    }
}

fn is_canonical_desktop_profile_url(url: &Url, platform: &str) -> bool {
    if url.scheme() != "https" || is_auth_or_challenge_url(url, platform) {
        return false;
    }
    let host = match url.host_str() {
        Some(h) => normalize_host(h),
        None => return false,
    };
    let path = url.path();
    match platform.trim().to_ascii_lowercase().as_str() {
        "douyin" => {
            host == "www.douyin.com"
                && path.strip_prefix("/user/").is_some_and(|rest| {
                    let seg = rest.trim_end_matches('/');
                    !seg.contains('/') && is_safe_id(seg)
                })
        }
        "weibo" => {
            host == "weibo.com"
                && (path.strip_prefix("/u/").is_some_and(|rest| {
                    let seg = rest.trim_end_matches('/');
                    !seg.contains('/') && is_digits_min(seg, 5)
                }) || path.strip_prefix("/n/").is_some_and(|rest| {
                    let seg = rest.trim_end_matches('/');
                    let lower_seg = seg.to_ascii_lowercase();
                    !seg.is_empty()
                        && !seg.contains('/')
                        && !seg.contains('\\')
                        && !seg.contains('@')
                        && !seg.contains("..")
                        && !lower_seg.contains("%2e")
                        && !lower_seg.contains("%40")
                        && !lower_seg.contains("%2f")
                        && !lower_seg.contains("%5c")
                }))
        }
        "xiaohongshu" => {
            host == "www.xiaohongshu.com"
                && path.strip_prefix("/user/profile/").is_some_and(|rest| {
                    let seg = rest.trim_end_matches('/');
                    !seg.contains('/') && is_hex_non_empty(seg)
                })
        }
        _ => false,
    }
}

pub async fn resolve_url_impl(req: ResolveUrlRequest) -> Result<ResolveUrlResponse, String> {
    let allowed_hosts = canonical_platform_hosts(&req.platform)?;
    let parsed = validate_url_against_hosts(&req.url, &req.platform, allowed_hosts)?;
    let normalized = normalize_desktop_profile_url(&parsed, &req.platform);
    let mut current_url =
        validate_url_against_hosts(normalized.as_str(), &req.platform, allowed_hosts)?;

    let initial_host = normalize_host(
        current_url
            .host_str()
            .ok_or_else(|| "链接缺少有效域名".to_string())?,
    );

    if !is_short_link_host(&initial_host, &req.platform) {
        let url_clone = current_url.clone();
        tauri::async_runtime::spawn_blocking(move || resolve_and_check_public_dns(&url_clone))
            .await
            .map_err(|_| "DNS 解析任务异常中断".to_string())??;

        return Ok(ResolveUrlResponse {
            resolved_url: current_url.to_string(),
            final_host: initial_host,
        });
    }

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
                if !req.platform.trim().eq_ignore_ascii_case("weibo") {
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
                let joined = current_url
                    .join(loc.trim())
                    .map_err(|_| "短链接返回了无效的重定向地址".to_string())?;
                let validated_next =
                    validate_url_against_hosts(joined.as_str(), &req.platform, allowed_hosts)?;
                if is_auth_or_challenge_url(&validated_next, &req.platform) {
                    final_resolved = true;
                    break;
                }
                let normalized_next =
                    normalize_desktop_profile_url(&validated_next, &req.platform);
                current_url = validate_url_against_hosts(
                    normalized_next.as_str(),
                    &req.platform,
                    allowed_hosts,
                )?;
                if is_canonical_desktop_profile_url(&current_url, &req.platform) {
                    final_resolved = true;
                    break;
                }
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
    if req.platform.trim().eq_ignore_ascii_case("weibo")
        && is_short_link_host(&final_host, &req.platform)
    {
        return Err(
            "短链接未跳转到有效的微博正式域名，已拦截，请粘贴微博主页完整链接".to_string(),
        );
    }

    let final_url_clone = current_url.clone();
    tauri::async_runtime::spawn_blocking(move || resolve_and_check_public_dns(&final_url_clone))
        .await
        .map_err(|_| "DNS 解析任务异常中断".to_string())??;

    Ok(ResolveUrlResponse {
        resolved_url: current_url.to_string(),
        final_host,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolve_ua_is_desktop_only() {
        assert!(!RESOLVE_UA.contains("Mobile"));
        assert!(!RESOLVE_UA.contains("iPhone"));
        assert!(!RESOLVE_UA.contains("Android"));
    }

    #[test]
    fn validate_allows_http_share_links_and_blocks_evil_hosts() {
        let xhs_http =
            validate_url_against_hosts("http://xhslink.com/a/b123", "xiaohongshu", XIAOHONGSHU_ALLOWED_HOSTS);
        assert!(xhs_http.is_ok());

        let dy_http =
            validate_url_against_hosts("http://v.douyin.com/iAbCd/", "douyin", DOUYIN_ALLOWED_HOSTS);
        assert!(dy_http.is_ok());

        let evil =
            validate_url_against_hosts("https://evil-douyin.com/user/123", "douyin", DOUYIN_ALLOWED_HOSTS);
        assert!(evil.is_err());

        let evil_xhs = validate_url_against_hosts(
            "https://xiaohongshu.com.evil.com/user/profile/abc",
            "xiaohongshu",
            XIAOHONGSHU_ALLOWED_HOSTS,
        );
        assert!(evil_xhs.is_err());

        let ftp = validate_url_against_hosts(
            "ftp://www.douyin.com/user/123",
            "douyin",
            DOUYIN_ALLOWED_HOSTS,
        );
        assert!(ftp.is_err());
    }

    #[test]
    fn douyin_normalization_variants_and_idempotency() {
        let cases = [
            (
                "http://v.douyin.com/iAbCd/",
                "https://v.douyin.com/iAbCd/",
            ),
            (
                "https://www.iesdouyin.com/share/user/MS4wLjABAAAA_test-123?from=app",
                "https://www.douyin.com/user/MS4wLjABAAAA_test-123",
            ),
            (
                "https://www.iesdouyin.com/share/user/self?sec_uid=MS4wLjAB_abc",
                "https://www.douyin.com/user/MS4wLjAB_abc",
            ),
            (
                "https://www.iesdouyin.com/share/user/104839201938?sec_uid=MS4wLjAB_target&from=app",
                "https://www.douyin.com/user/MS4wLjAB_target",
            ),
            (
                "https://www.iesdouyin.com/share/user/MS4wLjAB_path?sec_uid=MS4wLjAB_other",
                "https://www.douyin.com/user/MS4wLjAB_path",
            ),
            (
                "https://www.iesdouyin.com/share/user/104839201938?from=app",
                "https://www.douyin.com/user/104839201938",
            ),
            (
                "https://m.douyin.com/share/profile?sec_user_id=MS4w_xyz9",
                "https://www.douyin.com/user/MS4w_xyz9",
            ),
            (
                "https://www.iesdouyin.com/share/video/740000123456/",
                "https://www.douyin.com/video/740000123456",
            ),
            (
                "https://www.iesdouyin.com/share/note/740000999888/",
                "https://www.douyin.com/note/740000999888",
            ),
            (
                "https://www.iesdouyin.com/share/slides/740000777666",
                "https://www.douyin.com/note/740000777666",
            ),
        ];

        for (input, expected) in cases {
            let parsed = Url::parse(input).unwrap();
            let once = normalize_desktop_profile_url(&parsed, "douyin");
            assert_eq!(once.as_str(), expected, "input={input}");
            let twice = normalize_desktop_profile_url(&once, "douyin");
            assert_eq!(twice.as_str(), once.as_str(), "not idempotent: {input}");
        }

        // Single post / api / auth pages are not rewritten to /user/
        let preserved = [
            "https://www.douyin.com/video/740000123456",
            "https://www.douyin.com/user/MS4w?modal_id=740000123456",
            "https://www.douyin.com/aweme/v1/web/user/profile/?sec_uid=MS4w",
            "https://sec.douyin.com/verifycenter/captcha?sec_uid=MS4w",
            "https://passport.douyin.com/login?sec_uid=MS4w",
        ];
        for input in preserved {
            let parsed = Url::parse(input).unwrap();
            let out = normalize_desktop_profile_url(&parsed, "douyin");
            assert_eq!(out.as_str(), input);
        }
    }

    #[test]
    fn weibo_normalization_variants_and_exclusions() {
        let cases = [
            ("https://m.weibo.cn/u/1234567890", "https://weibo.com/u/1234567890"),
            (
                "https://m.weibo.cn/profile/1234567890",
                "https://weibo.com/u/1234567890",
            ),
            (
                "https://m.weibo.cn/p/1005051234567890/home",
                "https://weibo.com/u/1234567890",
            ),
            (
                "https://m.weibo.cn/p/1076039876543210",
                "https://weibo.com/u/9876543210",
            ),
            (
                "https://m.weibo.cn/p/index?containerid=1005051234567890_-_WEIBO_SECOND_PROFILE_WEIBO",
                "https://weibo.com/u/1234567890",
            ),
            ("https://weibo.cn/1234567890", "https://weibo.com/u/1234567890"),
            ("https://m.weibo.cn/n/TestUser", "https://weibo.com/n/TestUser"),
            ("http://weibo.com/u/1234567890", "https://weibo.com/u/1234567890"),
        ];

        for (input, expected) in cases {
            let parsed = Url::parse(input).unwrap();
            let once = normalize_desktop_profile_url(&parsed, "weibo");
            assert_eq!(once.as_str(), expected, "input={input}");
            let twice = normalize_desktop_profile_url(&once, "weibo");
            assert_eq!(twice.as_str(), once.as_str(), "not idempotent: {input}");
        }

        // Single posts, visitor wall, login pages, and unsafe /n/ must not be rewritten
        let preserved = [
            "https://m.weibo.cn/detail/4999999999999999",
            "https://m.weibo.cn/status/4999999999999999",
            "https://weibo.com/1234567890/AbCdEf123",
            "https://passport.weibo.com/visitor/visitor?entry=miniblog",
            "https://passport.weibo.cn/signin/login",
            "https://m.weibo.cn/1234567890",
            "https://m.weibo.cn/n/foo@bar",
            "https://m.weibo.cn/n/foo%2e%2ebar",
            "https://m.weibo.cn/n/foo%40bar",
        ];
        for input in preserved {
            let parsed = Url::parse(input).unwrap();
            let out = normalize_desktop_profile_url(&parsed, "weibo");
            assert_eq!(out.as_str(), input, "should preserve {input}");
        }
        // RFC 3986 dot-segment normalization inside Url::parse collapses /n/%2e%2e to /
        let dotdot = Url::parse("https://m.weibo.cn/n/%2e%2e").unwrap();
        assert_eq!(
            normalize_desktop_profile_url(&dotdot, "weibo").as_str(),
            dotdot.as_str()
        );
        assert!(!is_canonical_desktop_profile_url(
            &Url::parse("https://weibo.com/n/%2e%2e").unwrap(),
            "weibo"
        ));
        assert!(!is_canonical_desktop_profile_url(
            &Url::parse("https://weibo.com/n/foo%2e%2ebar").unwrap(),
            "weibo"
        ));

        // Nicknames / short paths containing "login" as a substring are NOT auth pages
        let login_king = Url::parse("https://m.weibo.cn/n/login_king").unwrap();
        assert!(!is_auth_or_challenge_url(&login_king, "weibo"));
        assert_eq!(
            normalize_desktop_profile_url(&login_king, "weibo").as_str(),
            "https://weibo.com/n/login_king"
        );
        assert!(!is_auth_or_challenge_url(
            &Url::parse("https://t.cn/loginAbc").unwrap(),
            "weibo"
        ));
        assert!(is_auth_or_challenge_url(
            &Url::parse("https://passport.weibo.cn/signin/login").unwrap(),
            "weibo"
        ));
    }

    #[test]
    fn xiaohongshu_normalization_preserves_xsec_token_and_upgrades_http() {
        let short = Url::parse("http://xhslink.com/a/abc123").unwrap();
        assert_eq!(
            normalize_desktop_profile_url(&short, "xiaohongshu").as_str(),
            "https://xhslink.com/a/abc123"
        );

        let mobile = Url::parse(
            "http://m.xiaohongshu.com/user/profile/5f1234567890abcdef123456?xsec_token=AB+CD%2BEF==&xsec_source=pc_share&utm_source=copy&xhsshare=CopyLink#frag",
        )
        .unwrap();
        let norm = normalize_desktop_profile_url(&mobile, "xiaohongshu");
        assert_eq!(norm.scheme(), "https");
        assert_eq!(norm.host_str(), Some("www.xiaohongshu.com"));
        assert_eq!(norm.path(), "/user/profile/5f1234567890abcdef123456");
        assert_eq!(norm.fragment(), None);
        assert_eq!(
            norm.query(),
            Some("xsec_token=AB+CD%2BEF==&xsec_source=pc_share")
        );
        // Idempotent
        assert_eq!(
            normalize_desktop_profile_url(&norm, "xiaohongshu").as_str(),
            norm.as_str()
        );

        // /h5/user/profile/ on www
        let h5 = Url::parse(
            "https://www.xiaohongshu.com/h5/user/profile/5f1234567890abcdef123456?xsec_token=T2",
        )
        .unwrap();
        assert_eq!(
            normalize_desktop_profile_url(&h5, "xiaohongshu").as_str(),
            "https://www.xiaohongshu.com/user/profile/5f1234567890abcdef123456?xsec_token=T2"
        );

        // Single note / explore / search preserved
        let preserved = [
            "https://www.xiaohongshu.com/explore/65a1b2c3d4e5f6",
            "https://www.xiaohongshu.com/discovery/item/65a1b2c3d4e5f6",
            "https://www.xiaohongshu.com/search_result/?keyword=test",
            "https://www.xiaohongshu.com/website-login/captcha",
        ];
        for input in preserved {
            let parsed = Url::parse(input).unwrap();
            assert_eq!(
                normalize_desktop_profile_url(&parsed, "xiaohongshu").as_str(),
                input
            );
        }
    }
}
