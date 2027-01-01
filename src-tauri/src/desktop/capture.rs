use base64::engine::general_purpose::STANDARD as BASE64_STANDARD;
use base64::Engine;
use image::codecs::jpeg::JpegEncoder;
use image::imageops::FilterType;
use image::{ColorType, RgbImage};
use serde::Serialize;
use std::time::{SystemTime, UNIX_EPOCH};

use crate::desktop::win32_window::PhysicalRect;

const MAX_WIDE_RATIO: f64 = 2.2;
const MAX_LONG_EDGE_WIDE: u32 = 2560;
const MAX_LONG_EDGE_STD: u32 = 2240;
const FALLBACK_LONG_EDGE: u32 = 1920;
const MAX_JPEG_BYTES: usize = 3_500_000;
const MAX_IMAGE_DIM: u32 = 16384;
const MAX_CLIPBOARD_FILE_BYTES: u64 = 20 * 1024 * 1024;

pub fn zeroize_bytes(buf: &mut [u8]) {
    for b in buf.iter_mut() {
        unsafe {
            std::ptr::write_volatile(b, 0);
        }
    }
    std::sync::atomic::compiler_fence(std::sync::atomic::Ordering::SeqCst);
}

fn zeroize_rgb_image(img: RgbImage) {
    let mut raw = img.into_raw();
    zeroize_bytes(&mut raw);
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum CapturedImageSource {
    Screen,
    Clipboard,
}

impl CapturedImageSource {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Screen => "screen",
            Self::Clipboard => "clipboard",
        }
    }
}

pub struct CapturedImageSlot {
    pub capture_id: String,
    pub source: CapturedImageSource,
    pub frontmost_app: Option<String>,
    pub jpeg_bytes: Vec<u8>,
    pub width: u32,
    pub height: u32,
    pub captured_at: u64,
}

impl CapturedImageSlot {
    pub fn to_data_url(&self) -> String {
        let mut out = String::with_capacity(23 + self.jpeg_bytes.len() * 4 / 3 + 4);
        out.push_str("data:image/jpeg;base64,");
        BASE64_STANDARD.encode_string(&self.jpeg_bytes, &mut out);
        out
    }

    pub fn zeroize(&mut self) {
        zeroize_bytes(&mut self.jpeg_bytes);
        self.jpeg_bytes.clear();
    }
}

impl Drop for CapturedImageSlot {
    fn drop(&mut self) {
        self.zeroize();
    }
}

pub fn clear_capture_slot(slot: &mut Option<CapturedImageSlot>) {
    if let Some(mut s) = slot.take() {
        s.zeroize();
    }
}

fn now_epoch_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn new_capture_id() -> String {
    use rand::RngCore;
    let mut buf = [0u8; 12];
    rand::rngs::OsRng.fill_bytes(&mut buf);
    let mut hex = String::with_capacity(24);
    for b in buf {
        use std::fmt::Write;
        let _ = write!(&mut hex, "{b:02x}");
    }
    hex
}

fn resize_if_needed(img: &RgbImage, max_long_edge: u32) -> RgbImage {
    let (w, h) = img.dimensions();
    let long_edge = w.max(h);
    if long_edge <= max_long_edge || long_edge == 0 {
        return img.clone();
    }
    let scale = max_long_edge as f64 / long_edge as f64;
    let nw = ((w as f64 * scale).round() as u32).max(1);
    let nh = ((h as f64 * scale).round() as u32).max(1);
    image::imageops::resize(img, nw, nh, FilterType::CatmullRom)
}

fn encode_jpeg(img: &RgbImage, quality: u8) -> Result<Vec<u8>, String> {
    let cap = (img.width() as usize)
        .checked_mul(img.height() as usize)
        .map(|px| px / 4)
        .unwrap_or(0);
    let mut buf = Vec::with_capacity(cap);
    let mut enc = JpegEncoder::new_with_quality(&mut buf, quality);
    enc.encode(img.as_raw(), img.width(), img.height(), ColorType::Rgb8.into())
        .map_err(|e| format!("JPEG 编码失败：{e}"))?;
    Ok(buf)
}

fn encode_adaptive_jpeg(raw: RgbImage) -> Result<(Vec<u8>, u32, u32), String> {
    let (rw, rh) = raw.dimensions();
    if rw == 0 || rh == 0 {
        zeroize_rgb_image(raw);
        return Err("图像尺寸无效".to_string());
    }
    let ratio = rw as f64 / rh as f64;
    let max_edge = if ratio > MAX_WIDE_RATIO {
        MAX_LONG_EDGE_WIDE
    } else {
        MAX_LONG_EDGE_STD
    };

    let primary = resize_if_needed(&raw, max_edge);
    zeroize_rgb_image(raw);
    let (mut final_w, mut final_h) = primary.dimensions();

    let mut bytes = match encode_jpeg(&primary, 85) {
        Ok(b) => b,
        Err(e) => {
            zeroize_rgb_image(primary);
            return Err(e);
        }
    };
    if bytes.len() > MAX_JPEG_BYTES {
        zeroize_bytes(&mut bytes);
        bytes = match encode_jpeg(&primary, 75) {
            Ok(b) => b,
            Err(e) => {
                zeroize_rgb_image(primary);
                return Err(e);
            }
        };
    }
    if bytes.len() > MAX_JPEG_BYTES {
        zeroize_bytes(&mut bytes);
        bytes = match encode_jpeg(&primary, 65) {
            Ok(b) => b,
            Err(e) => {
                zeroize_rgb_image(primary);
                return Err(e);
            }
        };
    }
    if bytes.len() > MAX_JPEG_BYTES {
        let smaller = resize_if_needed(&primary, FALLBACK_LONG_EDGE);
        final_w = smaller.width();
        final_h = smaller.height();
        zeroize_bytes(&mut bytes);
        bytes = match encode_jpeg(&smaller, 75) {
            Ok(b) => b,
            Err(e) => {
                zeroize_rgb_image(smaller);
                zeroize_rgb_image(primary);
                return Err(e);
            }
        };
        if bytes.len() > MAX_JPEG_BYTES {
            zeroize_bytes(&mut bytes);
            bytes = match encode_jpeg(&smaller, 65) {
                Ok(b) => b,
                Err(e) => {
                    zeroize_rgb_image(smaller);
                    zeroize_rgb_image(primary);
                    return Err(e);
                }
            };
        }
        zeroize_rgb_image(smaller);
    }

    zeroize_rgb_image(primary);
    Ok((bytes, final_w, final_h))
}

fn map_social_app_exe(exe_name_lower: &str) -> Option<&'static str> {
    match exe_name_lower {
        "wechat.exe" | "weixin.exe" => Some("微信"),
        "wxwork.exe" | "wecom.exe" => Some("企业微信"),
        "qq.exe" | "tim.exe" | "qqsclauncher.exe" => Some("QQ"),
        "telegram.exe" | "unigram.exe" => Some("Telegram"),
        "feishu.exe" | "lark.exe" => Some("飞书"),
        "dingtalk.exe" => Some("钉钉"),
        "whatsapp.exe" | "whatsapp.root.exe" => Some("WhatsApp"),
        "discord.exe" | "discordptb.exe" | "discordcanary.exe" => Some("Discord"),
        "slack.exe" => Some("Slack"),
        "line.exe" => Some("LINE"),
        _ => None,
    }
}

#[cfg(target_os = "windows")]
mod imp {
    use super::*;
    use crate::desktop::win32_window;
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Foundation::{CloseHandle, BOOL, HWND, LPARAM};
    use windows_sys::Win32::Graphics::Dwm::DwmFlush;
    use windows_sys::Win32::Graphics::Gdi::{
        BitBlt, CreateCompatibleBitmap, CreateCompatibleDC, DeleteDC, DeleteObject, GetDC,
        GetDIBits, ReleaseDC, SelectObject, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS,
        HBITMAP, HDC, HGDIOBJ, SRCCOPY,
    };
    use windows_sys::Win32::System::DataExchange::{
        CloseClipboard, GetClipboardData, IsClipboardFormatAvailable, OpenClipboard,
        RegisterClipboardFormatW,
    };
    use windows_sys::Win32::System::Memory::{GlobalLock, GlobalSize, GlobalUnlock};
    use windows_sys::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_QUERY_LIMITED_INFORMATION,
    };
    use windows_sys::Win32::UI::Shell::{DragQueryFileW, HDROP};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        EnumChildWindows, GetClassNameW, GetForegroundWindow, GetWindowThreadProcessId,
        IsWindowVisible,
    };

    const CF_DIB: u32 = 8;
    const CF_HDROP: u32 = 15;
    const CF_DIBV5: u32 = 17;
    const BI_BITFIELDS: u32 = 3;

    fn query_process_exe_name_lower(pid: u32) -> Option<String> {
        if pid == 0 {
            return None;
        }
        unsafe {
            let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            if handle.is_null() {
                return None;
            }
            let mut buf = vec![0u16; 1024];
            let mut len = buf.len() as u32;
            let ok = QueryFullProcessImageNameW(handle, 0, buf.as_mut_ptr(), &mut len);
            CloseHandle(handle);
            if ok == 0 || len == 0 {
                return None;
            }
            let full = String::from_utf16_lossy(&buf[..len as usize]);
            let base = full
                .rsplit(['\\', '/'])
                .next()
                .unwrap_or(&full)
                .to_ascii_lowercase();
            Some(base)
        }
    }

    struct UwpChildSearch {
        host_pid: u32,
        core_window_pid: Option<u32>,
        fallback_pid: Option<u32>,
    }

    unsafe extern "system" fn enum_uwp_child_proc(hwnd: HWND, lparam: LPARAM) -> BOOL {
        let search = &mut *(lparam as *mut UwpChildSearch);
        let mut child_pid = 0u32;
        GetWindowThreadProcessId(hwnd, &mut child_pid);
        if child_pid == 0 || child_pid == search.host_pid {
            return 1;
        }
        let mut cls = [0u16; 128];
        let cls_len = GetClassNameW(hwnd, cls.as_mut_ptr(), cls.len() as i32);
        if cls_len > 0 {
            let cls_name = String::from_utf16_lossy(&cls[..cls_len as usize]);
            if cls_name == "Windows.UI.Core.CoreWindow" {
                search.core_window_pid = Some(child_pid);
                return 0;
            }
        }
        if search.fallback_pid.is_none() {
            search.fallback_pid = Some(child_pid);
        }
        1
    }

    pub fn detect_frontmost_social_app(own_pid: u32) -> Option<String> {
        unsafe {
            let fg = GetForegroundWindow();
            if fg.is_null() {
                return None;
            }
            let mut pid = 0u32;
            GetWindowThreadProcessId(fg, &mut pid);
            if pid == 0 || pid == own_pid {
                return None;
            }
            let exe = query_process_exe_name_lower(pid)?;
            let effective_exe = if exe == "applicationframehost.exe" {
                let mut search = UwpChildSearch {
                    host_pid: pid,
                    core_window_pid: None,
                    fallback_pid: None,
                };
                EnumChildWindows(
                    fg,
                    Some(enum_uwp_child_proc),
                    &mut search as *mut _ as LPARAM,
                );
                let real_pid = search.core_window_pid.or(search.fallback_pid)?;
                if real_pid == own_pid {
                    return None;
                }
                query_process_exe_name_lower(real_pid)?
            } else {
                exe
            };
            map_social_app_exe(&effective_exe).map(|s| s.to_string())
        }
    }

    struct CaptureExclusionGuard {
        temp_affinity_hwnds: Vec<isize>,
        hidden_hwnds: Vec<isize>,
    }

    impl CaptureExclusionGuard {
        fn enter(
            target_rect: PhysicalRect,
            main_hwnd: Option<isize>,
            aux_hwnds: &[isize],
        ) -> Self {
            let mut temp_affinity_hwnds = Vec::new();
            let mut hidden_hwnds = Vec::new();

            unsafe {
                // Temporarily hide visible transparent pet/consent windows instead of setting
                // WDA_EXCLUDEFROMCAPTURE so DirectComposition alpha stays intact during normal use.
                for &hwnd in aux_hwnds {
                    if hwnd == 0 || IsWindowVisible(hwnd as HWND) == 0 {
                        continue;
                    }
                    let should_hide = win32_window::get_window_rect(hwnd)
                        .map(|wr| wr.intersects(target_rect))
                        .unwrap_or(true);
                    if should_hide {
                        win32_window::hide_window_native(hwnd);
                        hidden_hwnds.push(hwnd);
                    }
                }

                // Main window is only excluded during capture so normal user screenshots still work
                if let Some(hwnd) = main_hwnd {
                    if hwnd != 0 && IsWindowVisible(hwnd as HWND) != 0 {
                        if win32_window::set_exclude_from_capture(hwnd, true) {
                            temp_affinity_hwnds.push(hwnd);
                        } else if let Some(wr) = win32_window::get_window_rect(hwnd) {
                            if wr.intersects(target_rect) {
                                win32_window::hide_window_native(hwnd);
                                hidden_hwnds.push(hwnd);
                            }
                        }
                    }
                }

                let _ = DwmFlush();
                if !hidden_hwnds.is_empty() {
                    std::thread::sleep(std::time::Duration::from_millis(35));
                }
            }

            Self {
                temp_affinity_hwnds,
                hidden_hwnds,
            }
        }
    }

    impl Drop for CaptureExclusionGuard {
        fn drop(&mut self) {
            for &hwnd in &self.temp_affinity_hwnds {
                let _ = win32_window::set_exclude_from_capture(hwnd, false);
            }
            for &hwnd in &self.hidden_hwnds {
                win32_window::show_window_no_activate_only(hwnd);
            }
        }
    }

    struct ScreenDcGuard(HDC);
    impl Drop for ScreenDcGuard {
        fn drop(&mut self) {
            if !self.0.is_null() {
                unsafe {
                    ReleaseDC(std::ptr::null_mut(), self.0);
                }
            }
        }
    }

    struct MemDcGuard(HDC);
    impl Drop for MemDcGuard {
        fn drop(&mut self) {
            if !self.0.is_null() {
                unsafe {
                    DeleteDC(self.0);
                }
            }
        }
    }

    struct BitmapGuard(HBITMAP);
    impl Drop for BitmapGuard {
        fn drop(&mut self) {
            if !self.0.is_null() {
                unsafe {
                    DeleteObject(self.0 as _);
                }
            }
        }
    }

    struct SelectObjGuard {
        dc: HDC,
        old: HGDIOBJ,
    }
    impl Drop for SelectObjGuard {
        fn drop(&mut self) {
            if !self.dc.is_null() && !self.old.is_null() {
                unsafe {
                    SelectObject(self.dc, self.old);
                }
            }
        }
    }

    pub fn capture_monitor_to_slot(
        target_rect: PhysicalRect,
        frontmost_app: Option<String>,
        main_hwnd: Option<isize>,
        aux_hwnds: &[isize],
    ) -> Result<CapturedImageSlot, String> {
        let w = target_rect.width();
        let h = target_rect.height();
        if w <= 0 || h <= 0 || w > MAX_IMAGE_DIM as i32 || h > MAX_IMAGE_DIM as i32 {
            return Err("目标显示器尺寸无效或超出支持上限".to_string());
        }
        let pixel_count = (w as usize)
            .checked_mul(h as usize)
            .ok_or_else(|| "截屏尺寸溢出".to_string())?;
        let byte_len = pixel_count
            .checked_mul(4)
            .ok_or_else(|| "截屏尺寸溢出".to_string())?;
        let rgb_len = pixel_count
            .checked_mul(3)
            .ok_or_else(|| "截屏尺寸溢出".to_string())?;

        let _guard = CaptureExclusionGuard::enter(target_rect, main_hwnd, aux_hwnds);

        let mut bgra_bytes = unsafe {
            let screen_dc = ScreenDcGuard(GetDC(std::ptr::null_mut()));
            if screen_dc.0.is_null() {
                return Err("无法获取屏幕绘制上下文".to_string());
            }
            let mem_dc = MemDcGuard(CreateCompatibleDC(screen_dc.0));
            if mem_dc.0.is_null() {
                return Err("无法创建内存绘制上下文".to_string());
            }
            let bmp = BitmapGuard(CreateCompatibleBitmap(screen_dc.0, w, h));
            if bmp.0.is_null() {
                return Err("无法创建截屏位图".to_string());
            }

            {
                let _sel = SelectObjGuard {
                    dc: mem_dc.0,
                    old: SelectObject(mem_dc.0, bmp.0 as _),
                };
                let blt_ok = BitBlt(
                    mem_dc.0,
                    0,
                    0,
                    w,
                    h,
                    screen_dc.0,
                    target_rect.left,
                    target_rect.top,
                    SRCCOPY,
                );
                if blt_ok == 0 {
                    return Err("屏幕抓取失败（BitBlt 返回错误）".to_string());
                }
            }

            let mut bmi: BITMAPINFO = std::mem::zeroed();
            bmi.bmiHeader.biSize = std::mem::size_of::<BITMAPINFOHEADER>() as u32;
            bmi.bmiHeader.biWidth = w;
            bmi.bmiHeader.biHeight = -h; // Top-down DIB
            bmi.bmiHeader.biPlanes = 1;
            bmi.bmiHeader.biBitCount = 32;
            bmi.bmiHeader.biCompression = BI_RGB;

            let mut pixels = vec![0u8; byte_len];

            let rows = GetDIBits(
                mem_dc.0,
                bmp.0,
                0,
                h as u32,
                pixels.as_mut_ptr() as *mut _,
                &mut bmi,
                DIB_RGB_COLORS,
            );

            if rows == 0 {
                zeroize_bytes(&mut pixels);
                return Err("读取截屏像素失败（GetDIBits）".to_string());
            }
            pixels
        };

        // Guard drops here before encoding so windows are restored immediately!
        drop(_guard);

        let mut rgb = Vec::with_capacity(rgb_len);
        for chunk in bgra_bytes.chunks_exact(4) {
            rgb.push(chunk[2]); // R
            rgb.push(chunk[1]); // G
            rgb.push(chunk[0]); // B
        }
        zeroize_bytes(&mut bgra_bytes);
        drop(bgra_bytes);

        let rgb_image = match RgbImage::from_raw(w as u32, h as u32, rgb) {
            Some(img) => img,
            None => return Err("构建截屏图像失败".to_string()),
        };
        let (jpeg_bytes, width, height) = encode_adaptive_jpeg(rgb_image)?;

        Ok(CapturedImageSlot {
            capture_id: new_capture_id(),
            source: CapturedImageSource::Screen,
            frontmost_app,
            jpeg_bytes,
            width,
            height,
            captured_at: now_epoch_ms(),
        })
    }

    struct ClipboardGuard;

    impl ClipboardGuard {
        fn open() -> Result<Self, String> {
            unsafe {
                for _ in 0..8 {
                    if OpenClipboard(std::ptr::null_mut()) != 0 {
                        return Ok(Self);
                    }
                    std::thread::sleep(std::time::Duration::from_millis(15));
                }
            }
            Err("剪贴板正被其他程序占用，请稍后重试".to_string())
        }
    }

    impl Drop for ClipboardGuard {
        fn drop(&mut self) {
            unsafe {
                let _ = CloseClipboard();
            }
        }
    }

    unsafe fn copy_clipboard_global_bytes(format: u32) -> Option<Vec<u8>> {
        let handle = GetClipboardData(format);
        if handle.is_null() {
            return None;
        }
        let size = GlobalSize(handle);
        if size == 0 || size > 64 * 1024 * 1024 {
            return None;
        }
        let ptr = GlobalLock(handle) as *const u8;
        if ptr.is_null() {
            return None;
        }
        let bytes = std::slice::from_raw_parts(ptr, size).to_vec();
        GlobalUnlock(handle);
        Some(bytes)
    }

    fn read_u32_le(data: &[u8], off: usize) -> Option<u32> {
        let slice = data.get(off..off + 4)?;
        Some(u32::from_le_bytes([slice[0], slice[1], slice[2], slice[3]]))
    }

    fn read_i32_le(data: &[u8], off: usize) -> Option<i32> {
        let slice = data.get(off..off + 4)?;
        Some(i32::from_le_bytes([slice[0], slice[1], slice[2], slice[3]]))
    }

    fn read_u16_le(data: &[u8], off: usize) -> Option<u16> {
        let slice = data.get(off..off + 2)?;
        Some(u16::from_le_bytes([slice[0], slice[1]]))
    }

    fn dynamic_image_to_rgb_on_white(dyn_img: image::DynamicImage) -> Result<RgbImage, String> {
        let (dw, dh) = (dyn_img.width(), dyn_img.height());
        if dw == 0 || dh == 0 || dw > MAX_IMAGE_DIM || dh > MAX_IMAGE_DIM {
            return Err("剪贴板图片尺寸无效或过大".to_string());
        }
        let rgba = dyn_img.to_rgba8();
        let (w, h) = rgba.dimensions();
        let rgb_len = (w as usize)
            .checked_mul(h as usize)
            .and_then(|px| px.checked_mul(3))
            .ok_or_else(|| "剪贴板图片尺寸溢出".to_string())?;
        let mut rgb = Vec::with_capacity(rgb_len);
        for p in rgba.pixels() {
            let a = p[3] as u32;
            let inv = 255 - a;
            rgb.push(((p[0] as u32 * a + 255 * inv) / 255) as u8);
            rgb.push(((p[1] as u32 * a + 255 * inv) / 255) as u8);
            rgb.push(((p[2] as u32 * a + 255 * inv) / 255) as u8);
        }
        let mut raw_rgba = rgba.into_raw();
        zeroize_bytes(&mut raw_rgba);
        RgbImage::from_raw(w, h, rgb).ok_or_else(|| "转换剪贴板图像失败".to_string())
    }

    fn decode_dib_bytes_to_rgb(data: &[u8]) -> Result<RgbImage, String> {
        if data.len() < 40 {
            return Err("剪贴板位图数据不完整".to_string());
        }
        let header_size = read_u32_le(data, 0).ok_or("无效的位图头")? as usize;
        if header_size < 40 || header_size > data.len() {
            return Err("剪贴板位图头尺寸无效".to_string());
        }
        let width_i32 = read_i32_le(data, 4).ok_or("无效的位图宽度")?;
        let height_i32 = read_i32_le(data, 8).ok_or("无效的位图高度")?;
        let bit_count = read_u16_le(data, 14).ok_or("无效的位图位深")?;
        let compression = read_u32_le(data, 16).ok_or("无效的位图压缩类型")?;
        let clr_used = read_u32_le(data, 32).unwrap_or(0) as usize;

        if width_i32 <= 0 || height_i32 == 0 {
            return Err("剪贴板位图尺寸无效".to_string());
        }
        let w = width_i32 as usize;
        let top_down = height_i32 < 0;
        let h = height_i32.unsigned_abs() as usize;
        if w > 16384 || h > 16384 {
            return Err("剪贴板位图尺寸过大".to_string());
        }

        let mut pixel_offset = header_size;
        if compression == BI_BITFIELDS && header_size == 40 {
            pixel_offset = pixel_offset.saturating_add(12);
        }
        if bit_count <= 8 {
            let palette_entries = if clr_used > 0 { clr_used } else { 1usize << bit_count };
            pixel_offset = pixel_offset.saturating_add(palette_entries * 4);
        }

        if bit_count == 32 && (compression == BI_RGB || compression == BI_BITFIELDS) {
            let (r_mask, g_mask, b_mask, a_mask) = if compression == BI_BITFIELDS && header_size >= 56 {
                (
                    read_u32_le(data, 40).unwrap_or(0x00FF_0000),
                    read_u32_le(data, 44).unwrap_or(0x0000_FF00),
                    read_u32_le(data, 48).unwrap_or(0x0000_00FF),
                    read_u32_le(data, 52).unwrap_or(0),
                )
            } else if compression == BI_BITFIELDS && data.len() >= header_size + 12 {
                (
                    read_u32_le(data, header_size).unwrap_or(0x00FF_0000),
                    read_u32_le(data, header_size + 4).unwrap_or(0x0000_FF00),
                    read_u32_le(data, header_size + 8).unwrap_or(0x0000_00FF),
                    0,
                )
            } else {
                (0x00FF_0000, 0x0000_FF00, 0x0000_00FF, 0)
            };

            let extract = |val: u32, mask: u32| -> u8 {
                if mask == 0 {
                    return 0;
                }
                let shift = mask.trailing_zeros();
                let max_val = mask >> shift;
                if max_val == 0 {
                    return 0;
                }
                let v = ((val & mask) >> shift) as u64;
                ((v * 255) / (max_val as u64)).min(255) as u8
            };

            let stride = w.checked_mul(4).ok_or("剪贴板位图宽度溢出")?;
            let needed = stride
                .checked_mul(h)
                .and_then(|n| pixel_offset.checked_add(n))
                .ok_or("剪贴板位图长度溢出")?;
            if data.len() < needed {
                return Err("剪贴板位图像素长度不足".to_string());
            }

            let has_non_zero_alpha = a_mask != 0
                && (0..h).step_by((h / 32).max(1)).any(|y| {
                    let row = &data[pixel_offset + y * stride..pixel_offset + (y + 1) * stride];
                    (0..w).step_by((w / 32).max(1)).any(|x| {
                        let px = u32::from_le_bytes([
                            row[x * 4],
                            row[x * 4 + 1],
                            row[x * 4 + 2],
                            row[x * 4 + 3],
                        ]);
                        (px & a_mask) != 0
                    })
                });

            let rgb_len = w
                .checked_mul(h)
                .and_then(|px| px.checked_mul(3))
                .ok_or("剪贴板位图尺寸溢出")?;
            let mut rgb = vec![0u8; rgb_len];
            for y in 0..h {
                let src_y = if top_down { y } else { h - 1 - y };
                let row = &data[pixel_offset + src_y * stride..pixel_offset + (src_y + 1) * stride];
                let dst_row = &mut rgb[y * w * 3..(y + 1) * w * 3];
                for x in 0..w {
                    let px = u32::from_le_bytes([
                        row[x * 4],
                        row[x * 4 + 1],
                        row[x * 4 + 2],
                        row[x * 4 + 3],
                    ]);
                    let r = extract(px, r_mask);
                    let g = extract(px, g_mask);
                    let b = extract(px, b_mask);
                    if has_non_zero_alpha {
                        let a = extract(px, a_mask) as u32;
                        let inv = 255 - a;
                        dst_row[x * 3] = ((r as u32 * a + 255 * inv) / 255) as u8;
                        dst_row[x * 3 + 1] = ((g as u32 * a + 255 * inv) / 255) as u8;
                        dst_row[x * 3 + 2] = ((b as u32 * a + 255 * inv) / 255) as u8;
                    } else {
                        dst_row[x * 3] = r;
                        dst_row[x * 3 + 1] = g;
                        dst_row[x * 3 + 2] = b;
                    }
                }
            }
            return RgbImage::from_raw(w as u32, h as u32, rgb)
                .ok_or_else(|| "转换剪贴板 32 位位图失败".to_string());
        }

        // Manually decode 24-bit BI_RGB without requiring bmp feature in `image`
        if bit_count == 24 && compression == BI_RGB {
            let row_bytes = w.checked_mul(3).ok_or("剪贴板位图宽度溢出")?;
            let stride = row_bytes
                .checked_add(3)
                .map(|n| n & !3)
                .ok_or("剪贴板位图步长溢出")?;
            let needed = stride
                .checked_mul(h)
                .and_then(|n| pixel_offset.checked_add(n))
                .ok_or("剪贴板位图长度溢出")?;
            if data.len() < needed {
                return Err("剪贴板 24 位位图像素长度不足".to_string());
            }
            let rgb_len = w
                .checked_mul(h)
                .and_then(|px| px.checked_mul(3))
                .ok_or("剪贴板位图尺寸溢出")?;
            let mut rgb = vec![0u8; rgb_len];
            for y in 0..h {
                let src_y = if top_down { y } else { h - 1 - y };
                let row = &data[pixel_offset + src_y * stride..pixel_offset + src_y * stride + w * 3];
                let dst_row = &mut rgb[y * w * 3..(y + 1) * w * 3];
                for x in 0..w {
                    dst_row[x * 3] = row[x * 3 + 2];
                    dst_row[x * 3 + 1] = row[x * 3 + 1];
                    dst_row[x * 3 + 2] = row[x * 3];
                }
            }
            return RgbImage::from_raw(w as u32, h as u32, rgb)
                .ok_or_else(|| "转换剪贴板 24 位位图失败".to_string());
        }

        Err(format!("暂不支持此剪贴板位图格式（{bit_count} 位，压缩类型 {compression}）"))
    }

    fn is_supported_raster_magic(bytes: &[u8]) -> bool {
        if bytes.len() >= 8 && bytes[..8] == [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A] {
            return true;
        }
        if bytes.len() >= 3 && bytes[..3] == [0xFF, 0xD8, 0xFF] {
            return true;
        }
        false
    }

    enum ClipboardPayload {
        Png(Vec<u8>),
        Dib(Vec<u8>),
        DropPath(String),
    }

    pub fn read_clipboard_image_to_slot() -> Result<CapturedImageSlot, String> {
        // Hold global clipboard lock ONLY while copying raw bytes or extracting file path
        let payload = {
            let _clip = ClipboardGuard::open()?;
            unsafe {
                let png_name: Vec<u16> = OsStr::new("PNG")
                    .encode_wide()
                    .chain(std::iter::once(0))
                    .collect();
                let png_fmt = RegisterClipboardFormatW(png_name.as_ptr());

                if png_fmt != 0 && IsClipboardFormatAvailable(png_fmt) != 0 {
                    copy_clipboard_global_bytes(png_fmt).map(ClipboardPayload::Png)
                } else {
                    None
                }
                .or_else(|| {
                    if IsClipboardFormatAvailable(CF_DIBV5) != 0 {
                        copy_clipboard_global_bytes(CF_DIBV5).map(ClipboardPayload::Dib)
                    } else {
                        None
                    }
                })
                .or_else(|| {
                    if IsClipboardFormatAvailable(CF_DIB) != 0 {
                        copy_clipboard_global_bytes(CF_DIB).map(ClipboardPayload::Dib)
                    } else {
                        None
                    }
                })
                .or_else(|| {
                    if IsClipboardFormatAvailable(CF_HDROP) == 0 {
                        return None;
                    }
                    let handle = GetClipboardData(CF_HDROP) as HDROP;
                    if handle.is_null() {
                        return None;
                    }
                    let count = DragQueryFileW(handle, u32::MAX, std::ptr::null_mut(), 0);
                    if count != 1 {
                        return None;
                    }
                    let len = DragQueryFileW(handle, 0, std::ptr::null_mut(), 0);
                    if len == 0 || len > 4096 {
                        return None;
                    }
                    let mut path_buf = vec![0u16; len as usize + 1];
                    let copied = DragQueryFileW(handle, 0, path_buf.as_mut_ptr(), path_buf.len() as u32);
                    if copied == 0 {
                        return None;
                    }
                    Some(ClipboardPayload::DropPath(String::from_utf16_lossy(
                        &path_buf[..copied as usize],
                    )))
                })
            }
        }
        .ok_or_else(|| "剪贴板里没有可用的图片（支持截图、PNG 或单张 JPG/PNG 文件）".to_string())?;

        let rgb_img = match payload {
            ClipboardPayload::Png(mut bytes) => {
                let res = image::load_from_memory_with_format(&bytes, image::ImageFormat::Png)
                    .map_err(|_| "剪贴板 PNG 解码失败".to_string())
                    .and_then(dynamic_image_to_rgb_on_white);
                zeroize_bytes(&mut bytes);
                res
            }
            ClipboardPayload::Dib(mut bytes) => {
                let res = decode_dib_bytes_to_rgb(&bytes);
                zeroize_bytes(&mut bytes);
                res
            }
            ClipboardPayload::DropPath(path_str) => {
                let meta = std::fs::metadata(&path_str)
                    .map_err(|_| "剪贴板里没有可用的图片（支持截图、PNG 或单张 JPG/PNG 文件）".to_string())?;
                if !meta.is_file() || meta.len() == 0 || meta.len() > MAX_CLIPBOARD_FILE_BYTES {
                    return Err("剪贴板图片文件无效或超出 20MB 上限".to_string());
                }
                let mut bytes = std::fs::read(&path_str)
                    .map_err(|_| "无法读取剪贴板中的图片文件".to_string())?;
                if !is_supported_raster_magic(&bytes) {
                    zeroize_bytes(&mut bytes);
                    return Err("仅支持 JPG/PNG 格式的图片文件".to_string());
                }
                let res = image::load_from_memory(&bytes)
                    .map_err(|_| "剪贴板图片文件解码失败".to_string())
                    .and_then(dynamic_image_to_rgb_on_white);
                zeroize_bytes(&mut bytes);
                res
            }
        }?;

        let (jpeg_bytes, width, height) = encode_adaptive_jpeg(rgb_img)?;

        Ok(CapturedImageSlot {
            capture_id: new_capture_id(),
            source: CapturedImageSource::Clipboard,
            frontmost_app: None,
            jpeg_bytes,
            width,
            height,
            captured_at: now_epoch_ms(),
        })
    }
}

#[cfg(not(target_os = "windows"))]
mod imp {
    use super::*;

    pub fn detect_frontmost_social_app(_own_pid: u32) -> Option<String> {
        None
    }

    pub fn capture_monitor_to_slot(
        _target_rect: PhysicalRect,
        _frontmost_app: Option<String>,
        _main_hwnd: Option<isize>,
        _aux_hwnds: &[isize],
    ) -> Result<CapturedImageSlot, String> {
        Err("当前平台暂不支持桌面端截屏".to_string())
    }

    pub fn read_clipboard_image_to_slot() -> Result<CapturedImageSlot, String> {
        Err("当前平台暂不支持桌面剪贴板读图".to_string())
    }
}

pub use imp::*;
