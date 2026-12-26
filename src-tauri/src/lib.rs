use base64::Engine;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            app_info,
            pick_files,
            read_clipboard,
            copy_stickers,
            fetch_image,
            set_pinned,
        ])
        .run(tauri::generate_context!())
        .expect("error while building tauri application");
}

#[derive(Serialize)]
struct AppInfo {
    version: String,
    platform: String,
}

#[tauri::command]
fn app_info() -> AppInfo {
    AppInfo {
        version: env!("CARGO_PKG_VERSION").to_string(),
        platform: "win32".to_string(),
    }
}

#[derive(Serialize, Clone)]
struct ImportFile {
    name: String,
    size: u64,
    bytes: Vec<u8>,
    #[serde(skip_serializing_if = "Option::is_none")]
    preset_error: Option<serde_json::Value>,
}

#[derive(Serialize)]
struct PickResult {
    canceled: bool,
    files: Vec<ImportFile>,
}

fn read_import_file(path: &Path, display: Option<String>) -> Option<ImportFile> {
    if !path.is_file() {
        return None;
    }
    let name = display
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| path.file_name().unwrap_or_default().to_string_lossy().to_string());
    let meta = fs::metadata(path).ok()?;
    if meta.len() == 0 {
        return Some(ImportFile {
            name,
            size: 0,
            bytes: vec![],
            preset_error: Some(serde_json::json!({
                "code": "EMPTY_FILE",
                "title": "文件为空",
                "message": "这个文件是 0 字节，里面没有图片内容。"
            })),
        });
    }
    if meta.len() > 64 * 1024 * 1024 {
        return Some(ImportFile {
            name,
            size: meta.len(),
            bytes: vec![],
            preset_error: Some(serde_json::json!({
                "code": "FILE_TOO_LARGE",
                "title": "文件过大",
                "message": "文件超过 64 MB 上限，请先压缩或裁剪后再导入。"
            })),
        });
    }
    let bytes = fs::read(path).ok()?;
    Some(ImportFile {
        name,
        size: bytes.len() as u64,
        bytes,
        preset_error: None,
    })
}

#[tauri::command]
fn pick_files() -> PickResult {
    let picked = rfd::FileDialog::new()
        .set_title("选择要导入的图片或动图")
        .add_filter("图片与动图 (PNG / JPG / WebP / GIF / BMP)", &["png", "jpg", "jpeg", "jfif", "webp", "gif", "bmp", "apng"])
        .add_filter("所有文件", &["*"])
        .pick_files();
    match picked {
        None => PickResult { canceled: true, files: vec![] },
        Some(paths) => {
            let files = paths.iter().filter_map(|p| read_import_file(p, None)).collect();
            PickResult { canceled: false, files }
        }
    }
}

#[derive(Serialize)]
struct ClipResult {
    kind: String,
    files: Vec<ImportFile>,
}

#[tauri::command]
fn read_clipboard() -> ClipResult {
    let _clip = match clipboard_win::Clipboard::new_attempts(10) {
        Ok(c) => c,
        Err(_) => return ClipResult { kind: "empty".into(), files: vec![] },
    };
    let strings: Vec<String> = clipboard_win::get_clipboard(clipboard_win::formats::FileList)
        .unwrap_or_default();
    let files: Vec<PathBuf> = strings.iter().map(PathBuf::from).collect();
    let mut out: Vec<ImportFile> = Vec::new();
    for p in files.iter().take(40) {
        if let Some(item) = read_import_file(p, None) {
            out.push(item);
        }
    }
    if !out.is_empty() {
        return ClipResult { kind: "files".into(), files: out };
    }
    ClipResult { kind: "empty".into(), files: vec![] }
}

#[derive(Deserialize)]
struct StickerInput {
    name: String,
    bytes_b64: String,
    #[serde(default)]
    poster_b64: Option<String>,
    kind: String,
}

#[tauri::command]
fn set_pinned(window: tauri::Window, pinned: bool) -> Result<bool, String> {
    window.set_always_on_top(pinned).map_err(|e| e.to_string())?;
    Ok(pinned)
}

#[derive(Serialize)]
struct CopyError {
    message: String,
}

#[derive(Serialize)]
struct CopyResult {
    #[serde(skip_serializing_if = "Option::is_none")]
    count: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<CopyError>,
}

fn safe_name(raw: &str, fallback: &str) -> String {
    let mut s: String = raw
        .chars()
        .map(|c| if "\\/:*?\"<>|".contains(c) || (c as u32) < 32 { ' ' } else { c })
        .collect();
    s = s.split_whitespace().collect::<Vec<_>>().join(" ");
    s = s.trim_matches(|c| c == '.' || c == ' ').to_string();
    if s.is_empty() {
        s = fallback.to_string();
    }
    let chars: Vec<char> = s.chars().collect();
    if chars.len() > 48 {
        s = chars[..48].iter().collect();
    }
    s
}

fn temp_sticker_dir() -> PathBuf {
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis().to_string())
        .unwrap_or_else(|_| "0".to_string());
    std::env::temp_dir()
        .join("sticker-transfer")
        .join(format!("{}-{}", stamp, std::process::id()))
}

fn png_to_dibv5(png_bytes: &[u8]) -> Option<Vec<u8>> {
    let mut decoder = png::Decoder::new(std::io::Cursor::new(png_bytes));
    decoder.set_transformations(png::Transformations::normalize_to_color8());
    let mut reader = decoder.read_info().ok()?;
    let mut buf = vec![0u8; reader.output_buffer_size()?];
    let info = reader.next_frame(&mut buf).ok()?;
    let data = &buf[..info.buffer_size()];
    let w = info.width as usize;
    let h = info.height as usize;
    if w == 0 || h == 0 || info.bit_depth != png::BitDepth::Eight {
        return None;
    }
    let channels = match info.color_type {
        png::ColorType::Rgba => 4,
        png::ColorType::Rgb => 3,
        png::ColorType::GrayscaleAlpha => 2,
        png::ColorType::Grayscale => 1,
        _ => return None,
    };
    if data.len() < w * h * channels {
        return None;
    }
    let mut out = Vec::with_capacity(124 + w * h * 4);
    out.extend_from_slice(&124u32.to_le_bytes());
    out.extend_from_slice(&(w as i32).to_le_bytes());
    out.extend_from_slice(&(h as i32).to_le_bytes());
    out.extend_from_slice(&1u16.to_le_bytes());
    out.extend_from_slice(&32u16.to_le_bytes());
    out.extend_from_slice(&3u32.to_le_bytes());
    out.extend_from_slice(&((w * h * 4) as u32).to_le_bytes());
    out.extend_from_slice(&0i32.to_le_bytes());
    out.extend_from_slice(&0i32.to_le_bytes());
    out.extend_from_slice(&0u32.to_le_bytes());
    out.extend_from_slice(&0u32.to_le_bytes());
    out.extend_from_slice(&0x00FF0000u32.to_le_bytes());
    out.extend_from_slice(&0x0000FF00u32.to_le_bytes());
    out.extend_from_slice(&0x000000FFu32.to_le_bytes());
    out.extend_from_slice(&0xFF000000u32.to_le_bytes());
    out.extend_from_slice(&0x73524742u32.to_le_bytes());
    out.extend_from_slice(&[0u8; 36]);
    out.extend_from_slice(&0u32.to_le_bytes());
    out.extend_from_slice(&0u32.to_le_bytes());
    out.extend_from_slice(&0u32.to_le_bytes());
    out.extend_from_slice(&0u32.to_le_bytes());
    out.extend_from_slice(&0u32.to_le_bytes());
    out.extend_from_slice(&0u32.to_le_bytes());
    out.extend_from_slice(&0u32.to_le_bytes());
    for y in (0..h).rev() {
        let row = &data[y * w * channels..(y + 1) * w * channels];
        for x in 0..w {
            let px = &row[x * channels..x * channels + channels];
            let (r, g, b, a) = match channels {
                4 => (px[0], px[1], px[2], px[3]),
                3 => (px[0], px[1], px[2], 255),
                2 => (px[0], px[0], px[0], px[1]),
                _ => (px[0], px[0], px[0], 255),
            };
            out.extend_from_slice(&[b, g, r, a]);
        }
    }
    Some(out)
}

fn set_clipboard_stickers(paths: &[PathBuf], png: Option<&[u8]>) -> Result<(), String> {
    let _clip = clipboard_win::Clipboard::new_attempts(10)
        .map_err(|_| "无法打开剪贴板，可能被其他程序占用".to_string())?;
    clipboard_win::raw::empty().map_err(|_| "无法清空剪贴板".to_string())?;
    if let Some(png) = png {
        if let Some(dib) = png_to_dibv5(png) {
            if let Some(fmt) = clipboard_win::raw::register_format("PNG") {
                let _ = clipboard_win::raw::set_without_clear(fmt.get(), png);
            }
            let _ = clipboard_win::raw::set_without_clear(clipboard_win::formats::CF_DIBV5, &dib);
        }
    }
    let strings: Vec<String> = paths
        .iter()
        .map(|p| p.to_string_lossy().to_string())
        .collect();
    clipboard_win::raw::set_file_list_with(&strings, clipboard_win::options::NoClear)
        .map_err(|_| "写入剪贴板失败".to_string())?;
    Ok(())
}

#[tauri::command]
fn copy_stickers(files: Vec<StickerInput>) -> CopyResult {
    let dir = temp_sticker_dir();
    if fs::create_dir_all(&dir).is_err() {
        return CopyResult { count: None, error: Some(CopyError { message: "无法创建临时目录".into() }) };
    }
    let mut written: Vec<PathBuf> = Vec::new();
    let mut thumb: Option<Vec<u8>> = None;
    for (i, file) in files.iter().take(100).enumerate() {
        let bytes = match base64::engine::general_purpose::STANDARD.decode(&file.bytes_b64) {
            Ok(b) => b,
            Err(_) => continue,
        };
        if bytes.is_empty() {
            continue;
        }
        let ext = if file.kind == "animated" { "gif" } else { "png" };
        let name = format!("{:02}_{}.{}", i + 1, safe_name(&file.name, "表情"), ext);
        let path = dir.join(name);
        if fs::write(&path, &bytes).is_ok() {
            if thumb.is_none() {
                let decoded_poster = file
                    .poster_b64
                    .as_ref()
                    .and_then(|s| base64::engine::general_purpose::STANDARD.decode(s).ok())
                    .filter(|b| !b.is_empty());
                thumb = decoded_poster.or_else(|| if ext == "png" { Some(bytes.clone()) } else { None });
            }
            written.push(path);
        }
    }
    if written.is_empty() {
        return CopyResult { count: None, error: Some(CopyError { message: "没有可复制的成品".into() }) };
    }
    if let Err(e) = set_clipboard_stickers(&written, thumb.as_deref()) {
        return CopyResult { count: None, error: Some(CopyError { message: e }) };
    }
    CopyResult { count: Some(written.len()), error: None }
}

#[derive(Serialize)]
struct FetchResult {
    #[serde(skip_serializing_if = "Option::is_none")]
    name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    bytes: Option<Vec<u8>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<CopyError>,
}

#[tauri::command]
fn fetch_image(url: String) -> FetchResult {
    let wechat = url.contains("qpic.cn") || url.contains("weixin.qq.com") || url.contains("wechat.com");
    let referer = if wechat {
        "https://mp.weixin.qq.com/".to_string()
    } else {
        url.rsplit_once("://")
            .map(|(scheme, rest)| format!("{}://{}/", scheme, rest.split('/').next().unwrap_or("")))
            .unwrap_or_default()
    };
    let client = match reqwest::blocking::Client::builder()
        .timeout(std::time::Duration::from_secs(20))
        .build()
    {
        Ok(c) => c,
        Err(e) => return FetchResult { name: None, bytes: None, error: Some(CopyError { message: e.to_string() }) },
    };
    let resp = match client
        .get(&url)
        .header("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36")
        .header("Referer", referer)
        .header("Accept", "image/avif,image/webp,image/apng,image/png,image/jpeg,image/*;q=0.8")
        .send()
    {
        Ok(r) => r,
        Err(e) => return FetchResult { name: None, bytes: None, error: Some(CopyError { message: format!("下载失败：{}", e) }) },
    };
    if !resp.status().is_success() {
        return FetchResult {
            name: None,
            bytes: None,
            error: Some(CopyError { message: format!("图片服务器返回 {}", resp.status().as_u16()) }),
        };
    }
    let bytes = match resp.bytes() {
        Ok(b) => b.to_vec(),
        Err(e) => return FetchResult { name: None, bytes: None, error: Some(CopyError { message: e.to_string() }) },
    };
    if bytes.is_empty() || bytes.len() > 64 * 1024 * 1024 {
        return FetchResult {
            name: None,
            bytes: None,
            error: Some(CopyError { message: "图片为空或超过 64 MB".into() }),
        };
    }
    let looks_image = (bytes.len() >= 8 && bytes[0] == 0x89 && bytes[1] == 0x50)
        || (bytes.len() >= 3 && &bytes[..3] == b"GIF")
        || (bytes.len() >= 2 && bytes[0] == 0xff && bytes[1] == 0xd8)
        || (bytes.len() >= 12 && &bytes[..4] == b"RIFF" && &bytes[8..12] == b"WEBP")
        || (bytes.len() >= 12 && &bytes[4..8] == b"ftyp");
    if !looks_image {
        return FetchResult {
            name: None,
            bytes: None,
            error: Some(CopyError { message: "这个地址返回的不是图片，可能是登录或验证页面。".into() }),
        };
    }
    let name = url.split('?').next().unwrap_or("").rsplit('/').next().unwrap_or("").to_string();
    FetchResult { name: Some(name), bytes: Some(bytes), error: None }
}
