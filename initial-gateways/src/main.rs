// Initial Gateways v1.0 — Standalone Portable GUI Industrial PLC Runtime (.exe)
// Pure Rust, zero external crates, ZERO black CMD console window!
// Serves a gorgeous built-in Desktop Dashboard at http://127.0.0.1:18800/ + full SLMP 3E Binary PLC API.
#![windows_subsystem = "windows"]

mod softplc;
mod telemetry;

use std::collections::{HashMap, VecDeque};
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpListener, TcpStream, ToSocketAddrs};
use std::os::windows::process::CommandExt;
use std::process::Command;
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use tao::{
    dpi::{LogicalSize, PhysicalPosition},
    event::{Event, WindowEvent},
    event_loop::{ControlFlow, EventLoop},
    platform::windows::IconExtWindows,
    window::{Icon, WindowBuilder},
};
use wry::WebViewBuilder;

const CREATE_NO_WINDOW: u32 = 0x08000000;
const DASHBOARD_HTML: &str = include_str!("dashboard.html");
const LOGO_PNG: &[u8] = include_bytes!("../../web/public/logo.png");
const APP_ICON_PNG: &[u8] = include_bytes!("../assets/app_icon_256.png");

struct DeviceSpec {
    code: u8,
    is_bit: bool,
    radix: u32,
}

fn device_spec(letter: &str) -> Option<DeviceSpec> {
    match letter {
        "X" => Some(DeviceSpec { code: 0x9C, is_bit: true, radix: 8 }),
        "Y" => Some(DeviceSpec { code: 0x9D, is_bit: true, radix: 8 }),
        "M" => Some(DeviceSpec { code: 0x90, is_bit: true, radix: 10 }),
        "L" => Some(DeviceSpec { code: 0x92, is_bit: true, radix: 10 }),
        "B" => Some(DeviceSpec { code: 0xA0, is_bit: true, radix: 16 }),
        "D" => Some(DeviceSpec { code: 0xA8, is_bit: false, radix: 10 }),
        "W" => Some(DeviceSpec { code: 0xB4, is_bit: false, radix: 16 }),
        "R" => Some(DeviceSpec { code: 0xAF, is_bit: false, radix: 10 }),
        "TS" => Some(DeviceSpec { code: 0xC1, is_bit: true, radix: 10 }),
        "TC" => Some(DeviceSpec { code: 0xC0, is_bit: true, radix: 10 }),
        "TN" => Some(DeviceSpec { code: 0xC2, is_bit: false, radix: 10 }),
        "CS" => Some(DeviceSpec { code: 0xC4, is_bit: true, radix: 10 }),
        "CC" => Some(DeviceSpec { code: 0xC3, is_bit: true, radix: 10 }),
        "CN" => Some(DeviceSpec { code: 0xC5, is_bit: false, radix: 10 }),
        _ => None,
    }
}

fn parse_fx5u_addr(raw: &str) -> Option<(String, u32, DeviceSpec)> {
    let s = raw.trim().to_ascii_uppercase();
    let prefixes = ["TS", "TC", "TN", "CS", "CC", "CN", "X", "Y", "M", "L", "B", "D", "W", "R", "T", "C"];
    for p in prefixes {
        if let Some(rest) = s.strip_prefix(p) {
            if rest.is_empty() {
                return None;
            }
            let norm = match p {
                "T" => "TS",
                "C" => "CS",
                other => other,
            };
            let spec = device_spec(norm)?;
            let num = u32::from_str_radix(rest, spec.radix).ok()?;
            return Some((norm.to_string(), num, spec));
        }
    }
    None
}

fn build_slmp_read(code: u8, head: u32, count: u16, is_bit: bool) -> Vec<u8> {
    let mut b = vec![0u8; 21];
    b[0] = 0x50;
    b[1] = 0x00;
    b[2] = 0x00;
    b[3] = 0xFF;
    b[4] = 0xFF;
    b[5] = 0x03;
    b[6] = 0x00;
    b[7..9].copy_from_slice(&12u16.to_le_bytes());
    b[9..11].copy_from_slice(&0x0010u16.to_le_bytes());
    b[11..13].copy_from_slice(&0x0401u16.to_le_bytes());
    b[13..15].copy_from_slice(&(if is_bit { 1u16 } else { 0u16 }).to_le_bytes());
    b[15] = (head & 0xFF) as u8;
    b[16] = ((head >> 8) & 0xFF) as u8;
    b[17] = ((head >> 16) & 0xFF) as u8;
    b[18] = code;
    b[19..21].copy_from_slice(&count.to_le_bytes());
    b
}

fn build_slmp_write(code: u8, head: u32, val: i32, is_bit: bool) -> Vec<u8> {
    let payload: Vec<u8> = if is_bit {
        vec![if val != 0 { 0x10 } else { 0x00 }]
    } else {
        (val.clamp(-32768, 32767) as i16).to_le_bytes().to_vec()
    };
    let req_len = (12 + payload.len()) as u16;
    let mut b = vec![0u8; 9 + req_len as usize];
    b[0] = 0x50;
    b[1] = 0x00;
    b[2] = 0x00;
    b[3] = 0xFF;
    b[4] = 0xFF;
    b[5] = 0x03;
    b[6] = 0x00;
    b[7..9].copy_from_slice(&req_len.to_le_bytes());
    b[9..11].copy_from_slice(&0x0010u16.to_le_bytes());
    b[11..13].copy_from_slice(&0x1401u16.to_le_bytes());
    b[13..15].copy_from_slice(&(if is_bit { 1u16 } else { 0u16 }).to_le_bytes());
    b[15] = (head & 0xFF) as u8;
    b[16] = ((head >> 8) & 0xFF) as u8;
    b[17] = ((head >> 16) & 0xFF) as u8;
    b[18] = code;
    b[19..21].copy_from_slice(&1u16.to_le_bytes());
    b[21..].copy_from_slice(&payload);
    b
}

struct LogEntry {
    ts: String,
    ok: bool,
    msg: String,
    ms: Option<u128>,
}

struct RuntimeStats {
    started: Instant,
    total_frames: u64,
    last_latency_ms: Option<u128>,
    logs: VecDeque<LogEntry>,
    fleet_json: String,
    fleet_version: u64,
    web_origin: String,
    web_last_seen: Option<Instant>,
}

fn fleet_file_path() -> std::path::PathBuf {
    let dir = std::env::var_os("LOCALAPPDATA")
        .map(std::path::PathBuf::from)
        .unwrap_or_else(std::env::temp_dir)
        .join("InitialGateways");
    let _ = std::fs::create_dir_all(&dir);
    dir.join("fleet.json")
}

fn default_fleet_json() -> String {
    r#"[{"id":"plc_1","name":"PLC-01 · Conveyor & Magazine","vendor":"mitsubishi","model":"Mitsubishi FX5U","ip":"192.168.3.10","port":5010,"protocol":"slmp_3e_bin","scanMs":50,"enabled":true}]"#.to_string()
}

fn extract_json_array(body: &str, key: &str) -> Option<String> {
    let pat = format!("\"{}\"", key);
    let idx = body.find(&pat)? + pat.len();
    let rest = &body[idx..];
    let lb = rest.find('[')?;
    let bytes = rest.as_bytes();
    let mut depth = 0i32;
    let mut in_str = false;
    let mut escape = false;
    for i in lb..bytes.len() {
        let c = bytes[i] as char;
        if in_str {
            if escape {
                escape = false;
            } else if c == '\\' {
                escape = true;
            } else if c == '"' {
                in_str = false;
            }
            continue;
        }
        match c {
            '"' => in_str = true,
            '[' => depth += 1,
            ']' => {
                depth -= 1;
                if depth == 0 {
                    return Some(rest[lb..=i].to_string());
                }
            }
            _ => {}
        }
    }
    None
}

impl RuntimeStats {
    fn new() -> Self {
        let saved = std::fs::read_to_string(fleet_file_path())
            .ok()
            .filter(|s| s.trim().starts_with('[') && s.trim().ends_with(']'))
            .unwrap_or_else(default_fleet_json);
        Self {
            started: Instant::now(),
            total_frames: 0,
            last_latency_ms: None,
            logs: VecDeque::with_capacity(44),
            fleet_json: saved,
            fleet_version: 1,
            web_origin: String::new(),
            web_last_seen: None,
        }
    }

    fn push_log(&mut self, ok: bool, msg: String, ms: Option<u128>) {
        let secs = self.started.elapsed().as_secs();
        let ts = format!("{:02}:{:02}:{:02}", secs / 3600, (secs % 3600) / 60, secs % 60);
        self.logs.push_front(LogEntry { ts, ok, msg, ms });
        while self.logs.len() > 40 {
            self.logs.pop_back();
        }
    }

    fn is_web_connected(&self) -> bool {
        self.web_last_seen
            .map(|t| t.elapsed().as_secs() <= 12)
            .unwrap_or(false)
    }
}

type Pool = Arc<Mutex<HashMap<String, TcpStream>>>;
type Stats = Arc<Mutex<RuntimeStats>>;

fn slmp_exchange(
    pool: &Pool,
    stats: &Stats,
    ip: &str,
    port: u16,
    frame: &[u8],
) -> Result<(Vec<u8>, u128), String> {
    let key = format!("{}:{}", ip.trim(), port);
    let start = Instant::now();
    let mut guard = pool.lock().map_err(|_| "Pool lock error".to_string())?;

    for attempt in 0..2 {
        if !guard.contains_key(&key) {
            let addr: SocketAddr = key
                .to_socket_addrs()
                .map_err(|e| format!("Invalid address {}: {}", key, e))?
                .next()
                .ok_or_else(|| format!("Cannot resolve {}", key))?;
            let stream = TcpStream::connect_timeout(&addr, Duration::from_millis(2000))
                .map_err(|e| format!("เชื่อมต่อ {} ไม่ได้ ({})", key, e))?;
            let _ = stream.set_nodelay(true);
            let _ = stream.set_read_timeout(Some(Duration::from_millis(1800)));
            let _ = stream.set_write_timeout(Some(Duration::from_millis(1800)));
            guard.insert(key.clone(), stream);
        }

        let stream = guard.get_mut(&key).unwrap();
        let io_res = (|| -> Result<Vec<u8>, String> {
            stream.write_all(frame).map_err(|e| format!("Write error: {}", e))?;
            let mut hdr = [0u8; 9];
            stream.read_exact(&mut hdr).map_err(|e| format!("Read header error: {}", e))?;
            let resp_len = u16::from_le_bytes([hdr[7], hdr[8]]) as usize;
            if resp_len < 2 || resp_len > 4096 {
                return Err(format!("Invalid SLMP length {}", resp_len));
            }
            let mut body = vec![0u8; resp_len];
            stream.read_exact(&mut body).map_err(|e| format!("Read body error: {}", e))?;
            let end_code = u16::from_le_bytes([body[0], body[1]]);
            if end_code != 0x0000 {
                return Err(format!("FX5U SLMP Error 0x{:04X}", end_code));
            }
            Ok(body[2..].to_vec())
        })();

        match io_res {
            Ok(data) => {
                let ms = start.elapsed().as_millis();
                if let Ok(mut st) = stats.lock() {
                    st.total_frames += 1;
                    st.last_latency_ms = Some(ms);
                }
                return Ok((data, ms));
            }
            Err(e) => {
                guard.remove(&key);
                if attempt == 1 || e.contains("FX5U SLMP Error") {
                    return Err(e);
                }
            }
        }
    }
    Err("SLMP exchange failed".to_string())
}

fn json_str(body: &str, key: &str) -> Option<String> {
    let pat = format!("\"{}\"", key);
    let idx = body.find(&pat)? + pat.len();
    let rest = body[idx..].trim_start();
    let rest = rest.strip_prefix(':')?.trim_start();
    let rest = rest.strip_prefix('"')?;
    let end = rest.find('"')?;
    Some(rest[..end].to_string())
}

fn json_i32(body: &str, key: &str) -> Option<i32> {
    let pat = format!("\"{}\"", key);
    let idx = body.find(&pat)? + pat.len();
    let rest = body[idx..].trim_start();
    let rest = rest.strip_prefix(':')?.trim_start();
    let mut end = 0;
    for (i, ch) in rest.char_indices() {
        if i == 0 && ch == '-' {
            end = i + 1;
            continue;
        }
        if ch.is_ascii_digit() {
            end = i + 1;
        } else {
            break;
        }
    }
    if end == 0 {
        return None;
    }
    rest[..end].parse::<i32>().ok()
}

fn json_str_array(body: &str, key: &str) -> Vec<String> {
    let mut out = Vec::new();
    let pat = format!("\"{}\"", key);
    let Some(idx) = body.find(&pat) else { return out };
    let rest = &body[idx + pat.len()..];
    let Some(lb) = rest.find('[') else { return out };
    let rest = &rest[lb + 1..];
    let Some(rb) = rest.find(']') else { return out };
    for part in rest[..rb].split(',') {
        let s = part.trim().trim_matches('"');
        if !s.is_empty() {
            out.push(s.to_string());
        }
    }
    out
}

fn json_writes_array(body: &str) -> Vec<(String, i32)> {
    let mut out = Vec::new();
    let pat = "\"writes\"";
    let Some(idx) = body.find(pat) else { return out };
    let rest = &body[idx + pat.len()..];
    let Some(lb) = rest.find('[') else { return out };
    let rest = &rest[lb + 1..];
    let Some(rb) = rest.find(']') else { return out };
    for obj in rest[..rb].split('}') {
        if let Some(addr) = json_str(obj, "address") {
            let val = json_i32(obj, "value").unwrap_or(0);
            out.push((addr, val));
        }
    }
    out
}

fn json_escape(s: &str) -> String {
    s.replace('\\', "\\\\").replace('"', "\\\"")
}

fn detect_local_ips() -> String {
    let mut adapters = Vec::new();
    if let Ok(out) = Command::new("ipconfig").creation_flags(CREATE_NO_WINDOW).output() {
        let text = String::from_utf8_lossy(&out.stdout);
        let mut current_name = String::new();
        for line in text.lines() {
            let trimmed = line.trim();
            if !line.starts_with(' ') && line.contains("adapter ") && line.ends_with(':') {
                current_name = line
                    .split("adapter ")
                    .nth(1)
                    .unwrap_or("Ethernet")
                    .trim_end_matches(':')
                    .to_string();
            } else if trimmed.starts_with("IPv4 Address") || trimmed.starts_with("IP Address") {
                if let Some(ip) = trimmed.split(':').nth(1) {
                    let ip = ip.trim().trim_end_matches("(Preferred)").trim();
                    if !ip.is_empty() && !ip.starts_with("169.254.") && !ip.starts_with("127.") {
                        let is_eth = current_name.to_ascii_lowercase().contains("ethernet");
                        adapters.push(format!(
                            "{{\"name\":\"{}\",\"address\":\"{}\",\"netmask\":\"255.255.255.0\",\"mac\":\"—\",\"isEthernet\":{}}}",
                            json_escape(&current_name),
                            json_escape(ip),
                            is_eth
                        ));
                    }
                }
            }
        }
    }
    let joined = adapters.join(",");
    format!("{{\"adapters\":[{}],\"interfaces\":[{}]}}", joined, joined)
}

fn write_http(stream: &mut TcpStream, status: &str, content_type: &str, body: &[u8]) {
    let header = format!(
        "HTTP/1.1 {}\r\nContent-Type: {}\r\nContent-Length: {}\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: GET, POST, OPTIONS\r\nAccess-Control-Allow-Headers: Content-Type\r\nAccess-Control-Allow-Private-Network: true\r\nConnection: close\r\n\r\n",
        status,
        content_type,
        body.len()
    );
    let _ = stream.write_all(header.as_bytes());
    if !body.is_empty() {
        let _ = stream.write_all(body);
    }
}

const APP_VERSION: &str = env!("CARGO_PKG_VERSION");
const UPDATE_MANIFEST_URL: &str = "https://initial-wcs.vercel.app/downloads/version.json";
const DEFAULT_DOWNLOAD_URL: &str = "https://initial-wcs.vercel.app/downloads/Initial_Gateways.exe";

fn parse_semver(v: &str) -> (u32, u32, u32) {
    let clean = v.trim().trim_start_matches('v').trim_start_matches('V');
    let mut parts = clean.split('.').map(|s| s.parse::<u32>().unwrap_or(0));
    (
        parts.next().unwrap_or(0),
        parts.next().unwrap_or(0),
        parts.next().unwrap_or(0),
    )
}

fn check_for_update() -> String {
    let ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let ps = format!(
        "[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12; \
         [Console]::OutputEncoding = [System.Text.Encoding]::UTF8; \
         $r = Invoke-WebRequest -Uri '{}?t={}' -UseBasicParsing -TimeoutSec 8; \
         Write-Output $r.Content",
        UPDATE_MANIFEST_URL, ts
    );
    let out = Command::new("powershell")
        .args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", &ps])
        .creation_flags(CREATE_NO_WINDOW)
        .output();
    match out {
        Ok(o) if o.status.success() => {
            let body = String::from_utf8_lossy(&o.stdout).trim().to_string();
            let latest = json_str(&body, "version").unwrap_or_else(|| APP_VERSION.to_string());
            let dl_url = json_str(&body, "downloadUrl").unwrap_or_else(|| DEFAULT_DOWNLOAD_URL.to_string());
            let notes = json_str(&body, "notes").unwrap_or_default();
            let released = json_str(&body, "releasedAt").unwrap_or_default();
            let avail = parse_semver(&latest) > parse_semver(APP_VERSION);
            format!(
                "{{\"ok\":true,\"currentVersion\":\"{}\",\"latestVersion\":\"{}\",\"updateAvailable\":{},\"downloadUrl\":\"{}\",\"notes\":\"{}\",\"releasedAt\":\"{}\"}}",
                json_escape(APP_VERSION),
                json_escape(&latest),
                avail,
                json_escape(&dl_url),
                json_escape(&notes),
                json_escape(&released)
            )
        }
        Ok(o) => {
            let err = String::from_utf8_lossy(&o.stderr).trim().to_string();
            format!(
                "{{\"ok\":false,\"currentVersion\":\"{}\",\"msg\":\"เชื่อมต่อเซิร์ฟเวอร์อัปเดตไม่ได้ ({})\"}}",
                json_escape(APP_VERSION),
                json_escape(&err)
            )
        }
        Err(e) => format!(
            "{{\"ok\":false,\"currentVersion\":\"{}\",\"msg\":\"ตรวจสอบอัปเดตไม่สำเร็จ ({})\"}}",
            json_escape(APP_VERSION),
            json_escape(&e.to_string())
        ),
    }
}

fn install_self_update(download_url: &str, latest_version: &str) -> Result<String, String> {
    let cur_exe = std::env::current_exe().map_err(|e| format!("หาตำแหน่งไฟล์โปรแกรมไม่ได้: {}", e))?;
    let cur_dir = cur_exe
        .parent()
        .ok_or_else(|| "หาโฟลเดอร์ของไฟล์โปรแกรมไม่ได้".to_string())?;
    let cur_str = cur_exe.to_string_lossy().to_string();

    let clean_ver = latest_version
        .trim()
        .trim_start_matches('v')
        .trim_start_matches('V')
        .trim_start_matches('.');
    let target_name = if clean_ver.is_empty() {
        format!("Initial Gateways v.{}.exe", APP_VERSION)
    } else {
        format!("Initial Gateways v.{}.exe", clean_ver)
    };
    let target_exe = cur_dir.join(&target_name);
    let target_str = target_exe.to_string_lossy().to_string();
    let tmp_str = format!("{}.tmp", target_str);

    let url = if download_url.starts_with("https://") {
        download_url
    } else {
        DEFAULT_DOWNLOAD_URL
    };

    // Step 1: Fast download via .NET WebClient and validate file size (> 500 KB) & PE 'MZ' magic bytes
    let dl_ps = format!(
        "$ErrorActionPreference='Stop'; \
         $ProgressPreference='SilentlyContinue'; \
         [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12; \
         $wc = New-Object System.Net.WebClient; \
         $wc.DownloadFile('{}', '{}'); \
         $fi = Get-Item '{}'; \
         if ($fi.Length -lt 500000) {{ Remove-Item -Force '{}'; throw 'Downloaded file too small' }}; \
         $b = [System.IO.File]::ReadAllBytes('{}'); \
         if ($b[0] -ne 0x4D -or $b[1] -ne 0x5A) {{ Remove-Item -Force '{}'; throw 'Invalid EXE header' }}",
        url.replace('\'', "''"),
        tmp_str.replace('\'', "''"),
        tmp_str.replace('\'', "''"),
        tmp_str.replace('\'', "''"),
        tmp_str.replace('\'', "''"),
        tmp_str.replace('\'', "''")
    );
    let out = Command::new("powershell")
        .args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", &dl_ps])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| format!("ดาวน์โหลดอัปเดตไม่สำเร็จ: {}", e))?;
    if !out.status.success() {
        let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
        return Err(format!("ดาวน์โหลดอัปเดตล้มเหลว: {}", err));
    }

    // Step 2: Write a detached %TEMP%\igw_self_update.cmd that waits until the old .exe is deleted,
    // atomically moves .tmp -> "Initial Gateways v.<new>.exe", launches it, and cleans itself up!
    let temp_dir = std::env::temp_dir();
    let bat_path = temp_dir.join("igw_self_update.cmd");
    let bat_content = format!(
        "@echo off\r\n\
         chcp 65001 >nul\r\n\
         set \"OLD={}\"\r\n\
         set \"TMP={}\"\r\n\
         set \"NEW={}\"\r\n\
         set /a tries=0\r\n\
         :waitdel\r\n\
         timeout /t 1 /nobreak >nul\r\n\
         del /f /q \"%OLD%\" 2>nul\r\n\
         if exist \"%OLD%\" (\r\n\
           set /a tries+=1\r\n\
           if %tries% LSS 25 goto waitdel\r\n\
         )\r\n\
         if /I not \"%OLD%\"==\"%NEW%\" del /f /q \"%NEW%\" 2>nul\r\n\
         move /y \"%TMP%\" \"%NEW%\" >nul\r\n\
         start \"\" \"%NEW%\"\r\n\
         del /f /q \"%~f0\" >nul 2>&1\r\n",
        cur_str, tmp_str, target_str
    );
    std::fs::write(&bat_path, bat_content.as_bytes())
        .map_err(|e| format!("สร้างสคริปต์ติดตั้งอัปเดตไม่ได้: {}", e))?;

    // DETACHED_PROCESS (0x00000008) | CREATE_NO_WINDOW (0x08000000) so it survives our exit!
    const DETACHED_NO_WIN: u32 = 0x08000008;
    Command::new("cmd.exe")
        .args(["/C", &bat_path.to_string_lossy()])
        .creation_flags(DETACHED_NO_WIN)
        .spawn()
        .map_err(|e| format!("เริ่มตัวติดตั้งอัปเดตไม่สำเร็จ: {}", e))?;

    Ok(format!("ดาวน์โหลด {} สำเร็จ! กำลังแทนที่ไฟล์เดิมและเปิดเวอร์ชันใหม่...", target_name))
}

fn json_bool(body: &str, key: &str) -> Option<bool> {
    let pat = format!("\"{}\"", key);
    let idx = body.find(&pat)? + pat.len();
    let rest = body[idx..].trim_start().strip_prefix(':')?.trim_start();
    if rest.starts_with("true") {
        Some(true)
    } else if rest.starts_with("false") {
        Some(false)
    } else {
        None
    }
}

fn handle_client(
    mut stream: TcpStream,
    pool: Pool,
    stats: Stats,
    splc: Arc<softplc::SoftPlcRuntime>,
    machine: Arc<Mutex<telemetry::MachineInfo>>,
) {
    let _ = stream.set_read_timeout(Some(Duration::from_millis(3000)));
    let mut raw: Vec<u8> = Vec::with_capacity(8192);
    let mut chunk = [0u8; 4096];
    let mut header_end: Option<usize> = None;
    let mut content_length: usize = 0;

    loop {
        match stream.read(&mut chunk) {
            Ok(0) => break,
            Ok(n) => {
                raw.extend_from_slice(&chunk[..n]);
                if header_end.is_none() {
                    if let Some(pos) = raw.windows(4).position(|w| w == b"\r\n\r\n") {
                        let hend = pos + 4;
                        header_end = Some(hend);
                        let hdr_str = String::from_utf8_lossy(&raw[..hend]);
                        for hline in hdr_str.lines() {
                            if let Some(v) = hline.strip_prefix("Content-Length:").or_else(|| hline.strip_prefix("content-length:")) {
                                content_length = v.trim().parse::<usize>().unwrap_or(0);
                            }
                        }
                    }
                }
                if let Some(hend) = header_end {
                    if raw.len() >= hend + content_length {
                        break;
                    }
                }
                if raw.len() >= 131072 {
                    break;
                }
            }
            Err(_) => break,
        }
    }

    if raw.is_empty() {
        return;
    }

    let req = String::from_utf8_lossy(&raw);
    let mut lines = req.lines();
    let first = lines.next().unwrap_or("");
    let mut parts = first.split_whitespace();
    let method = parts.next().unwrap_or("GET");
    let path = parts.next().unwrap_or("/").split('?').next().unwrap_or("/");
    let (hdr_part, body) = match req.find("\r\n\r\n") {
        Some(pos) => (&req[..pos], &req[pos + 4..]),
        None => (req.as_ref(), ""),
    };

    // Track external Web App Origin automatically on any request (including preflight & API calls)
    for hline in hdr_part.lines() {
        if let Some(val) = hline.strip_prefix("Origin:").or_else(|| hline.strip_prefix("origin:")) {
            let orig = val.trim();
            if !orig.is_empty() && !orig.contains("127.0.0.1:18800") && !orig.contains("localhost:18800") {
                if let Ok(mut st) = stats.lock() {
                    let was = st.is_web_connected();
                    st.web_origin = orig.to_string();
                    st.web_last_seen = Some(Instant::now());
                    if !was {
                        st.push_log(true, format!("เชื่อมต่อเว็บ {} สำเร็จ", orig), None);
                    }
                }
            }
        }
    }

    if method == "OPTIONS" {
        write_http(&mut stream, "204 No Content", "text/plain", b"");
        return;
    }

    // Serve built-in Desktop Dashboard UI & embedded logo.png
    if path == "/" || path == "/index.html" {
        write_http(&mut stream, "200 OK", "text/html; charset=utf-8", DASHBOARD_HTML.as_bytes());
        return;
    }
    if path == "/logo.png" {
        write_http(&mut stream, "200 OK", "image/png", LOGO_PNG);
        return;
    }
    if path == "/app-icon.png" || path == "/favicon.ico" {
        write_http(&mut stream, "200 OK", "image/png", APP_ICON_PNG);
        return;
    }

    let resp_json = if path == "/api/health" {
        format!(
            "{{\"ok\":true,\"name\":\"Initial Gateways\",\"version\":\"{}\"}}",
            json_escape(APP_VERSION)
        )
    } else if path == "/api/machine-info" {
        let m = machine.lock().unwrap().clone();
        format!(
            "{{\"ok\":true,\"machineId\":\"{}\",\"hostname\":\"{}\",\"osUser\":\"{}\",\"ip\":\"{}\",\"mac\":\"{}\",\"adapter\":\"{}\",\"appVersion\":\"{}\"}}",
            json_escape(&m.machine_id),
            json_escape(&m.hostname),
            json_escape(&m.os_user),
            json_escape(&m.ip),
            json_escape(&m.mac),
            json_escape(&m.adapter),
            json_escape(&m.app_version)
        )
    } else if path == "/api/shutdown" {
        write_http(&mut stream, "200 OK", "application/json; charset=utf-8", b"{\"ok\":true}");
        let m_off = machine.lock().unwrap().clone();
        thread::spawn(move || {
            telemetry::push_heartbeat(&m_off, false, false, 0, 0);
            std::process::exit(0);
        });
        return;
    } else if path == "/api/status" {
        let active_conns = pool.lock().map(|g| g.len()).unwrap_or(0);
        let st = stats.lock().unwrap();
        let uptime = st.started.elapsed().as_secs();
        let last_ms = st
            .last_latency_ms
            .map(|m| m.to_string())
            .unwrap_or_else(|| "null".to_string());
        let logs_json: Vec<String> = st
            .logs
            .iter()
            .map(|l| {
                let ms_s = l.ms.map(|m| m.to_string()).unwrap_or_else(|| "null".to_string());
                format!(
                    "{{\"ts\":\"{}\",\"ok\":{},\"msg\":\"{}\",\"ms\":{}}}",
                    json_escape(&l.ts),
                    l.ok,
                    json_escape(&l.msg),
                    ms_s
                )
            })
            .collect();
        let web_connected = st.is_web_connected();
        let web_origin = st.web_origin.clone();
        let fleet_version = st.fleet_version;
        format!(
            "{{\"ok\":true,\"uptimeSec\":{},\"activeConnections\":{},\"totalFrames\":{},\"lastLatencyMs\":{},\"webConnected\":{},\"webOrigin\":\"{}\",\"fleetVersion\":{},\"logs\":[{}]}}",
            uptime, active_conns, st.total_frames, last_ms, web_connected, json_escape(&web_origin), fleet_version, logs_json.join(",")
        )
    } else if path == "/api/fleet" {
        if method == "POST" {
            let origin = json_str(body, "origin").unwrap_or_default();
            let source = json_str(body, "source").unwrap_or_default();
            let mut st = stats.lock().unwrap();
            if !origin.is_empty() && !origin.contains("127.0.0.1:18800") {
                let was_connected = st.is_web_connected();
                st.web_origin = origin.clone();
                st.web_last_seen = Some(Instant::now());
                if !was_connected {
                    st.push_log(true, format!("เชื่อมต่อเว็บ {} สำเร็จ (ซิงก์อัตโนมัติ)", origin), None);
                }
            }
            if let Some(plcs_arr) = extract_json_array(body, "plcs") {
                if plcs_arr != st.fleet_json {
                    st.fleet_json = plcs_arr.clone();
                    st.fleet_version += 1;
                    let _ = std::fs::write(fleet_file_path(), &st.fleet_json);
                    let src_label = if !origin.is_empty() && source != "desktop" {
                        format!("ซิงก์รายการ PLC จากเว็บ {}", origin)
                    } else {
                        "บันทึกการแก้ไขรายการ PLC บนแอป Gateway".to_string()
                    };
                    st.push_log(true, src_label, None);
                }
            }
            format!(
                "{{\"ok\":true,\"version\":{},\"webConnected\":{},\"webOrigin\":\"{}\",\"plcs\":{}}}",
                st.fleet_version,
                st.is_web_connected(),
                json_escape(&st.web_origin),
                st.fleet_json
            )
        } else {
            let st = stats.lock().unwrap();
            format!(
                "{{\"ok\":true,\"version\":{},\"webConnected\":{},\"webOrigin\":\"{}\",\"plcs\":{}}}",
                st.fleet_version,
                st.is_web_connected(),
                json_escape(&st.web_origin),
                st.fleet_json
            )
        }
    } else if path == "/api/web-ping" {
        let origin = json_str(body, "origin").unwrap_or_default();
        let mut st = stats.lock().unwrap();
        if !origin.is_empty() {
            let was_connected = st.is_web_connected();
            st.web_origin = origin.clone();
            st.web_last_seen = Some(Instant::now());
            if !was_connected {
                st.push_log(true, format!("เชื่อมต่อเว็บ {} สำเร็จ", origin), None);
            }
        }
        format!(
            "{{\"ok\":true,\"version\":{},\"webConnected\":true,\"plcs\":{}}}",
            st.fleet_version, st.fleet_json
        )
    } else if path == "/api/network-interfaces" {
        detect_local_ips()
    } else if path == "/api/plc/test" {
        let ip = json_str(body, "ip").unwrap_or_else(|| "192.168.3.10".to_string());
        let port = json_i32(body, "port").unwrap_or(5010) as u16;
        let proto = json_str(body, "protocol").unwrap_or_else(|| {
            if port == 5010 { "slmp".to_string() } else { "tcp".to_string() }
        }).to_ascii_lowercase();

        if proto == "slmp" || port == 5010 {
            let frame = build_slmp_read(0xA8, 0, 1, false);
            match slmp_exchange(&pool, &stats, &ip, port, &frame) {
                Ok((data, ms)) => {
                    let d0 = if data.len() >= 2 { i16::from_le_bytes([data[0], data[1]]) } else { 0 };
                    let msg = format!("เชื่อมต่อ {}:{} สำเร็จ · SLMP 3E OK (D0={})", ip, port, d0);
                    if let Ok(mut st) = stats.lock() {
                        st.push_log(true, msg.clone(), Some(ms));
                    }
                    format!(
                        "{{\"ok\":true,\"status\":\"ready\",\"latencyMs\":{},\"msg\":\"{}\"}}",
                        ms, json_escape(&msg)
                    )
                }
                Err(e) => {
                    if let Ok(mut st) = stats.lock() {
                        st.push_log(false, e.clone(), None);
                    }
                    format!("{{\"ok\":false,\"status\":\"offline\",\"msg\":\"{}\"}}", json_escape(&e))
                }
            }
        } else {
            let start = Instant::now();
            let addr_str = format!("{}:{}", ip, port);
            let sock = addr_str
                .to_socket_addrs()
                .ok()
                .and_then(|mut it| it.next());
            match sock {
                Some(sa) => match TcpStream::connect_timeout(&sa, Duration::from_millis(1200)) {
                    Ok(s) => {
                        let _ = s.shutdown(std::net::Shutdown::Both);
                        let ms = start.elapsed().as_millis();
                        let label = match proto.as_str() {
                            "s7" => "S7comm (ISO-on-TCP)",
                            "eip" => "EtherNet/IP (CIP)",
                            "fins" => "OMRON FINS/TCP",
                            "opcua" => "OPC UA (CODESYS)",
                            _ => "TCP/IP",
                        };
                        let msg = format!("เชื่อมต่อ {}:{} สำเร็จ · {} ({} ms)", ip, port, label, ms);
                        if let Ok(mut st) = stats.lock() {
                            st.total_frames += 1;
                            st.last_latency_ms = Some(ms);
                            st.push_log(true, msg.clone(), Some(ms));
                        }
                        format!(
                            "{{\"ok\":true,\"status\":\"ready\",\"latencyMs\":{},\"msg\":\"{}\"}}",
                            ms, json_escape(&msg)
                        )
                    }
                    Err(e) => {
                        let msg = format!("เชื่อมต่อ {}:{} ไม่สำเร็จ ({})", ip, port, e);
                        if let Ok(mut st) = stats.lock() {
                            st.push_log(false, msg.clone(), None);
                        }
                        format!("{{\"ok\":false,\"status\":\"offline\",\"msg\":\"{}\"}}", json_escape(&msg))
                    }
                },
                None => format!("{{\"ok\":false,\"status\":\"offline\",\"msg\":\"Invalid IP: {}\"}}", json_escape(&ip)),
            }
        }
    } else if path == "/api/plc/read" {
        let ip = json_str(body, "ip").unwrap_or_else(|| "192.168.3.10".to_string());
        let port = json_i32(body, "port").unwrap_or(5010) as u16;
        let dev = json_str(body, "device").unwrap_or_else(|| "M".to_string()).to_ascii_uppercase();
        let head = json_i32(body, "head").unwrap_or(0).max(0) as u32;
        let count = json_i32(body, "count").unwrap_or(16).clamp(1, 256) as u16;
        if let Some(spec) = device_spec(&dev) {
            let frame = build_slmp_read(spec.code, head, count, spec.is_bit);
            match slmp_exchange(&pool, &stats, &ip, port, &frame) {
                Ok((data, ms)) => {
                    let mut vals = Vec::with_capacity(count as usize);
                    if spec.is_bit {
                        for i in 0..count as usize {
                            let byte = *data.get(i >> 1).unwrap_or(&0);
                            let bit = if i % 2 == 0 { (byte >> 4) & 1 } else { byte & 1 };
                            vals.push(bit.to_string());
                        }
                    } else {
                        for i in 0..count as usize {
                            let v = if i * 2 + 1 < data.len() {
                                i16::from_le_bytes([data[i * 2], data[i * 2 + 1]])
                            } else {
                                0
                            };
                            vals.push(v.to_string());
                        }
                    }
                    format!("{{\"ok\":true,\"values\":[{}],\"latencyMs\":{}}}", vals.join(","), ms)
                }
                Err(e) => format!("{{\"ok\":false,\"msg\":\"{}\"}}", json_escape(&e)),
            }
        } else {
            "{\"ok\":false,\"msg\":\"Unknown device\"}".to_string()
        }
    } else if path == "/api/plc/read-batch" {
        let ip = json_str(body, "ip").unwrap_or_else(|| "192.168.3.10".to_string());
        let port = json_i32(body, "port").unwrap_or(5010) as u16;
        let addrs = json_str_array(body, "addresses");
        let start = Instant::now();
        let mut pairs = Vec::new();
        let mut err_msg = String::new();
        for addr in addrs {
            if let Some((_, num, spec)) = parse_fx5u_addr(&addr) {
                let frame = build_slmp_read(spec.code, num, 1, spec.is_bit);
                match slmp_exchange(&pool, &stats, &ip, port, &frame) {
                    Ok((data, _)) => {
                        let v: i32 = if spec.is_bit {
                            ((*data.first().unwrap_or(&0) >> 4) & 1) as i32
                        } else if data.len() >= 2 {
                            i16::from_le_bytes([data[0], data[1]]) as i32
                        } else {
                            0
                        };
                        pairs.push(format!("\"{}\":{}", json_escape(&addr), v));
                    }
                    Err(e) => {
                        err_msg = e;
                        break;
                    }
                }
            }
        }
        if err_msg.is_empty() {
            format!("{{\"ok\":true,\"values\":{{{}}},\"latencyMs\":{}}}", pairs.join(","), start.elapsed().as_millis())
        } else {
            format!("{{\"ok\":false,\"msg\":\"{}\"}}", json_escape(&err_msg))
        }
    } else if path == "/api/plc/write" {
        let ip = json_str(body, "ip").unwrap_or_else(|| "192.168.3.10".to_string());
        let port = json_i32(body, "port").unwrap_or(5010) as u16;
        let addr = json_str(body, "address").unwrap_or_default();
        let val = json_i32(body, "value").unwrap_or(0);
        if let Some((_, num, spec)) = parse_fx5u_addr(&addr) {
            let frame = build_slmp_write(spec.code, num, val, spec.is_bit);
            match slmp_exchange(&pool, &stats, &ip, port, &frame) {
                Ok((_, ms)) => {
                    let msg = format!("Force {} = {} ({}:{})", addr, val, ip, port);
                    if let Ok(mut st) = stats.lock() {
                        st.push_log(true, msg.clone(), Some(ms));
                    }
                    format!(
                        "{{\"ok\":true,\"latencyMs\":{},\"msg\":\"{} สำเร็จ ({} ms)\"}}",
                        ms, json_escape(&msg), ms
                    )
                }
                Err(e) => {
                    if let Ok(mut st) = stats.lock() {
                        st.push_log(false, e.clone(), None);
                    }
                    format!("{{\"ok\":false,\"msg\":\"{}\"}}", json_escape(&e))
                }
            }
        } else {
            format!("{{\"ok\":false,\"msg\":\"Invalid address: {}\"}}", json_escape(&addr))
        }
    } else if path == "/api/plc/sync-mirror" || path == "/api/plc/sync-exchange" {
        let ip = json_str(body, "ip").unwrap_or_else(|| "192.168.3.10".to_string());
        let port = json_i32(body, "port").unwrap_or(5010) as u16;
        let writes = json_writes_array(body);
        let reads = if path == "/api/plc/sync-exchange" {
            json_str_array(body, "reads")
        } else {
            Vec::new()
        };
        let start = Instant::now();
        let mut written = 0usize;
        let mut pairs = Vec::new();
        let mut err_msg = String::new();
        for (addr, val) in writes {
            if let Some((_, num, spec)) = parse_fx5u_addr(&addr) {
                let frame = build_slmp_write(spec.code, num, val, spec.is_bit);
                match slmp_exchange(&pool, &stats, &ip, port, &frame) {
                    Ok(_) => written += 1,
                    Err(e) => {
                        err_msg = e;
                        break;
                    }
                }
            }
        }
        if err_msg.is_empty() {
            for addr in reads {
                if let Some((_, num, spec)) = parse_fx5u_addr(&addr) {
                    let frame = build_slmp_read(spec.code, num, 1, spec.is_bit);
                    match slmp_exchange(&pool, &stats, &ip, port, &frame) {
                        Ok((data, _)) => {
                            let v: i32 = if spec.is_bit {
                                ((*data.first().unwrap_or(&0) >> 4) & 1) as i32
                            } else if data.len() >= 2 {
                                i16::from_le_bytes([data[0], data[1]]) as i32
                            } else {
                                0
                            };
                            pairs.push(format!("\"{}\":{}", json_escape(&addr), v));
                        }
                        Err(e) => {
                            err_msg = e;
                            break;
                        }
                    }
                }
            }
        }
        if err_msg.is_empty() {
            format!(
                "{{\"ok\":true,\"written\":{},\"values\":{{{}}},\"latencyMs\":{}}}",
                written, pairs.join(","), start.elapsed().as_millis()
            )
        } else {
            format!("{{\"ok\":false,\"msg\":\"{}\"}}", json_escape(&err_msg))
        }
    } else if path == "/api/softplc/state" {
        let s = splc.state.lock().unwrap();
        let env = splc.env.lock().unwrap().clone();
        let x_bits: Vec<String> = (0..16).map(|i| if s.get_bit(0x9C, i) { "1" } else { "0" }.to_string()).collect();
        let y_bits: Vec<String> = (0..16).map(|i| if s.get_bit(0x9D, i) { "1" } else { "0" }.to_string()).collect();
        format!(
            "{{\"ok\":true,\"cpuRun\":{},\"cpuModel\":\"{}\",\"autoDemoProg\":{},\"bindIp\":\"{}\",\"bindPort\":{},\"slmpRunning\":{},\"modbusRunning\":{},\"activeClients\":{},\"totalPackets\":{},\"scanCount\":{},\"x\":[{}],\"y\":[{}],\"d\":{{\"D0\":{},\"D100\":{},\"D200\":{}}},\"mx\":{{\"active\":{},\"connected\":{},\"station\":{},\"syncCount\":{},\"msg\":\"{}\"}},\"env\":{{\"gxWorks3\":{},\"gxSim3Running\":{},\"mxComponent\":{},\"mxProgId\":\"{}\"}}}}",
            s.cpu_run,
            json_escape(&s.cpu_model),
            s.auto_demo_prog,
            json_escape(&s.bind_ip),
            s.bind_port,
            s.slmp_running,
            s.modbus_running,
            s.active_clients,
            s.total_packets,
            s.scan_count,
            x_bits.join(","),
            y_bits.join(","),
            s.get_word(0xA8, 0),
            s.get_word(0xA8, 100),
            s.get_word(0xA8, 200),
            s.mx_bridge_active,
            s.mx_connected,
            s.mx_station,
            s.mx_sync_count,
            json_escape(&s.mx_last_msg),
            env.gx_works3,
            env.gx_sim3_running,
            env.mx_component,
            json_escape(&env.mx_prog_id)
        )
    } else if path == "/api/softplc/start" {
        let ip = json_str(body, "ip").unwrap_or_else(|| "127.0.0.10".to_string());
        let port = json_i32(body, "port").unwrap_or(5010) as u16;
        match splc.start_server(ip, port) {
            Ok(msg) => {
                if let Ok(mut st) = stats.lock() {
                    st.push_log(true, format!("[SoftPLC] {}", msg), None);
                }
                format!("{{\"ok\":true,\"msg\":\"{}\"}}", json_escape(&msg))
            }
            Err(e) => {
                if let Ok(mut st) = stats.lock() {
                    st.push_log(false, format!("[SoftPLC] {}", e), None);
                }
                format!("{{\"ok\":false,\"msg\":\"{}\"}}", json_escape(&e))
            }
        }
    } else if path == "/api/softplc/stop" {
        splc.stop_server();
        if let Ok(mut st) = stats.lock() {
            st.push_log(true, "[SoftPLC] หยุด Virtual FX5U SLMP Server แล้ว".to_string(), None);
        }
        "{\"ok\":true,\"msg\":\"หยุด SoftPLC Server แล้ว\"}".to_string()
    } else if path == "/api/softplc/cpu" {
        let mut msg = String::from("อัปเดตสถานะ SoftPLC แล้ว");
        let mut need_start: Option<(String, u16)> = None;
        {
            let mut s = splc.state.lock().unwrap();
            if let Some(r) = json_bool(body, "cpuRun") {
                s.cpu_run = r;
                if r && !s.slmp_running {
                    need_start = Some((s.bind_ip.clone(), s.bind_port));
                }
                msg = if r {
                    "เปลี่ยนสถานะ SoftPLC CPU เป็น RUN แล้ว ✅".to_string()
                } else {
                    "หยุดการทำงาน SoftPLC CPU (STOP) แล้ว".to_string()
                };
                if let Ok(mut st) = stats.lock() {
                    st.push_log(true, format!("[SoftPLC] CPU → {}", if r { "RUN" } else { "STOP" }), None);
                }
            }
            if let Some(m) = json_str(body, "cpuModel") {
                if !m.trim().is_empty() {
                    s.cpu_model = m.trim().to_string();
                    msg = format!("เปลี่ยนรุ่น SoftPLC เป็น {} แล้ว ✅", s.cpu_model);
                    if let Ok(mut st) = stats.lock() {
                        st.push_log(true, format!("[SoftPLC] เปลี่ยนรุ่น CPU → {}", s.cpu_model), None);
                    }
                }
            }
            if let Some(d) = json_bool(body, "autoDemoProg") {
                s.auto_demo_prog = d;
                msg = format!("โปรแกรม Conveyor อัตโนมัติในตัว: {}", if d { "เปิด (ON)" } else { "ปิด (OFF)" });
                if let Ok(mut st) = stats.lock() {
                    st.push_log(true, format!("[SoftPLC] โปรแกรม Conveyor อัตโนมัติ: {}", if d { "ON" } else { "OFF" }), None);
                }
            }
        }
        if let Some((ip, port)) = need_start {
            let _ = splc.start_server(ip, port);
        }
        format!("{{\"ok\":true,\"msg\":\"{}\"}}", json_escape(&msg))
    } else if path == "/api/softplc/write" {
        let addr = json_str(body, "address").unwrap_or_default();
        let val = json_i32(body, "value").unwrap_or(0);
        if let Some((_, num, spec)) = parse_fx5u_addr(&addr) {
            let mut s = splc.state.lock().unwrap();
            if spec.is_bit {
                s.set_bit(spec.code, num, val != 0);
            } else {
                s.set_word(spec.code, num, val as i16);
            }
            s.queue_mx_write(addr.to_ascii_uppercase(), val);
            "{\"ok\":true}".to_string()
        } else {
            format!("{{\"ok\":false,\"msg\":\"Invalid address: {}\"}}", json_escape(&addr))
        }
    } else if path == "/api/softplc/mx" {
        let enable = json_bool(body, "enable").unwrap_or(true);
        let station = json_i32(body, "station").unwrap_or(1);
        if enable {
            match splc.start_mx_bridge(station) {
                Ok(msg) => {
                    if let Ok(mut st) = stats.lock() {
                        st.push_log(true, format!("[MX Bridge] {}", msg), None);
                    }
                    format!("{{\"ok\":true,\"msg\":\"{}\"}}", json_escape(&msg))
                }
                Err(e) => {
                    if let Ok(mut st) = stats.lock() {
                        st.push_log(false, format!("[MX Bridge] {}", e), None);
                    }
                    format!("{{\"ok\":false,\"msg\":\"{}\"}}", json_escape(&e))
                }
            }
        } else {
            splc.stop_mx_bridge();
            if let Ok(mut st) = stats.lock() {
                st.push_log(true, "[MX Bridge] ตัดการเชื่อมต่อ GX Simulator3 แล้ว".to_string(), None);
            }
            "{\"ok\":true,\"msg\":\"ตัดการเชื่อมต่อ MX Component แล้ว\"}".to_string()
        }
    } else if path == "/api/softplc/rescan" {
        let env = splc.rescan_env();
        format!(
            "{{\"ok\":true,\"gxWorks3\":{},\"gxSim3Running\":{},\"mxComponent\":{},\"mxProgId\":\"{}\"}}",
            env.gx_works3, env.gx_sim3_running, env.mx_component, json_escape(&env.mx_prog_id)
        )
    } else if path == "/api/softplc/add-ip" {
        let adapter = json_str(body, "adapter").unwrap_or_else(|| "Ethernet".to_string());
        let ip = json_str(body, "ip").unwrap_or_else(|| "192.168.3.10".to_string());
        let mask = json_str(body, "mask").unwrap_or_else(|| "255.255.255.0".to_string());
        match softplc::add_virtual_lan_ip(&adapter, &ip, &mask) {
            Ok(msg) => {
                if let Ok(mut st) = stats.lock() {
                    st.push_log(true, format!("[SoftPLC] {}", msg), None);
                }
                format!("{{\"ok\":true,\"msg\":\"{}\"}}", json_escape(&msg))
            }
            Err(e) => {
                if let Ok(mut st) = stats.lock() {
                    st.push_log(false, format!("[SoftPLC] {}", e), None);
                }
                format!("{{\"ok\":false,\"msg\":\"{}\"}}", json_escape(&e))
            }
        }
    } else if path == "/api/open-url" {
        let url = json_str(body, "url").unwrap_or_default();
        if url.starts_with("https://keexlab-th.github.io") || url.starts_with("https://initial-wcs.vercel.app") {
            let _ = Command::new("cmd")
                .args(["/C", "start", "", &url])
                .creation_flags(CREATE_NO_WINDOW)
                .spawn();
            "{\"ok\":true}".to_string()
        } else {
            "{\"ok\":false,\"msg\":\"URL not allowed\"}".to_string()
        }
    } else if path == "/api/update/check" {
        check_for_update()
    } else if path == "/api/update/install" {
        let dl_url = json_str(body, "downloadUrl").unwrap_or_else(|| DEFAULT_DOWNLOAD_URL.to_string());
        let latest_ver = json_str(body, "latestVersion").unwrap_or_else(|| APP_VERSION.to_string());
        match install_self_update(&dl_url, &latest_ver) {
            Ok(msg) => {
                if let Ok(mut st) = stats.lock() {
                    st.push_log(true, format!("[Updater] {}", msg), None);
                }
                let ok_json = format!("{{\"ok\":true,\"msg\":\"{}\"}}", json_escape(&msg));
                write_http(&mut stream, "200 OK", "application/json; charset=utf-8", ok_json.as_bytes());
                let _ = stream.flush();
                let _ = stream.shutdown(std::net::Shutdown::Both);
                thread::spawn(|| {
                    thread::sleep(Duration::from_millis(900));
                    std::process::exit(0);
                });
                return;
            }
            Err(e) => {
                if let Ok(mut st) = stats.lock() {
                    st.push_log(false, format!("[Updater] {}", e), None);
                }
                format!("{{\"ok\":false,\"msg\":\"{}\"}}", json_escape(&e))
            }
        }
    } else {
        "{\"ok\":false,\"msg\":\"Not Found\"}".to_string()
    };

    write_http(&mut stream, "200 OK", "application/json; charset=utf-8", resp_json.as_bytes());
}

#[repr(C)]
struct WinRect {
    left: i32,
    top: i32,
    right: i32,
    bottom: i32,
}

extern "system" {
    fn SystemParametersInfoW(ui_action: u32, ui_param: u32, pv_param: *mut WinRect, f_win_ini: u32) -> i32;
}

fn center_window_on_work_area(window: &tao::window::Window) {
    let win_size = window.outer_size();
    let mut rect = WinRect { left: 0, top: 0, right: 0, bottom: 0 };
    let ok = unsafe { SystemParametersInfoW(0x0030, 0, &mut rect, 0) } != 0;
    if ok && rect.right > rect.left && rect.bottom > rect.top {
        let work_w = rect.right - rect.left;
        let work_h = rect.bottom - rect.top;
        let x = rect.left + (work_w - win_size.width as i32) / 2;
        let y = rect.top + (work_h - win_size.height as i32) / 2;
        window.set_outer_position(PhysicalPosition::new(x.max(rect.left), y.max(rect.top)));
    } else if let Some(mon) = window.current_monitor().or_else(|| window.primary_monitor()) {
        let mon_pos = mon.position();
        let mon_size = mon.size();
        let x = mon_pos.x + (mon_size.width as i32 - win_size.width as i32) / 2;
        let y = mon_pos.y + (mon_size.height as i32 - win_size.height as i32) / 2;
        window.set_outer_position(PhysicalPosition::new(x.max(mon_pos.x), y.max(mon_pos.y)));
    }
}

fn run_native_window(machine: Arc<Mutex<telemetry::MachineInfo>>) {
    let event_loop = EventLoop::new();

    let mut wb = WindowBuilder::new()
        .with_title(format!("Initial Gateways v.{} — Industrial PLC Runtime", APP_VERSION))
        .with_inner_size(LogicalSize::new(1120.0, 690.0))
        .with_min_inner_size(LogicalSize::new(940.0, 620.0))
        .with_visible(false)
        .with_resizable(true);

    if let Ok(icon) = Icon::from_resource(1, None) {
        wb = wb.with_window_icon(Some(icon));
    }

    let window = wb.build(&event_loop).expect("Failed to create native window");

    // Center strictly inside Windows Work Area (excluding Taskbar) before & after showing!
    center_window_on_work_area(&window);
    window.set_visible(true);
    center_window_on_work_area(&window);

    // Store WebView2 profile in LocalAppData\InitialGateways so it works cleanly even when running as Administrator
    let mut web_ctx = wry::WebContext::new(
        std::env::var_os("LOCALAPPDATA")
            .map(|p| std::path::PathBuf::from(p).join("InitialGateways").join("WebView2")),
    );

    let _webview = WebViewBuilder::with_web_context(&mut web_ctx)
        .with_url("http://127.0.0.1:18800/")
        .with_devtools(false)
        .with_hotkeys_zoom(false)
        .build(&window)
        .expect("Failed to initialize native WebView2");

    event_loop.run(move |event, _, control_flow| {
        *control_flow = ControlFlow::Wait;
        if let Event::WindowEvent {
            event: WindowEvent::CloseRequested,
            ..
        } = event
        {
            if let Ok(m) = machine.lock() {
                telemetry::push_heartbeat(&m, false, false, 0, 0);
            }
            *control_flow = ControlFlow::Exit;
            std::process::exit(0);
        }
    });
}

fn main() {
    // Instant 0ms startup: NO blocking PowerShell before window appears!
    let machine = Arc::new(Mutex::new(telemetry::quick_machine_info(APP_VERSION)));

    if let Ok(listener) = TcpListener::bind("127.0.0.1:18800") {
        let pool: Pool = Arc::new(Mutex::new(HashMap::new()));
        let stats: Stats = Arc::new(Mutex::new(RuntimeStats::new()));
        let splc = softplc::SoftPlcRuntime::new();
        let _ = splc.start_server("127.0.0.10".to_string(), 5010);

        if let Ok(mut st) = stats.lock() {
            st.push_log(
                true,
                format!("Initial Gateways v.{} เริ่มทำงาน (Port 18800 · SoftPLC 127.0.0.10:5010)", APP_VERSION),
                None,
            );
        }

        // Collect real IP/MAC + start 25s Firestore heartbeat completely in the background!
        let m_bg = Arc::clone(&machine);
        let st_hb = Arc::clone(&stats);
        let sp_hb = Arc::clone(&splc);
        thread::spawn(move || {
            let full = telemetry::collect_machine_info(APP_VERSION);
            if let Ok(mut g) = m_bg.lock() {
                *g = full.clone();
            }
            if let Ok(mut st) = st_hb.lock() {
                st.push_log(
                    true,
                    format!("ระบุตัวตนเครื่องแล้ว: {} · {} · MAC {}", full.hostname, full.ip, full.mac),
                    None,
                );
            }
            let info_arc = Arc::new(full);
            telemetry::spawn_heartbeat_thread(info_arc, move || {
                let sp_on = sp_hb.state.lock().map(|s| s.slmp_running).unwrap_or(false);
                let (plc_cnt, up) = st_hb
                    .lock()
                    .map(|st| (st.fleet_json.matches("\"ip\"").count().max(1), st.started.elapsed().as_secs()))
                    .unwrap_or((1, 0));
                (sp_on, plc_cnt, up)
            });
        });

        let m_srv = Arc::clone(&machine);
        thread::spawn(move || {
            for incoming in listener.incoming().flatten() {
                let p = Arc::clone(&pool);
                let s = Arc::clone(&stats);
                let sp = Arc::clone(&splc);
                let m = Arc::clone(&m_srv);
                thread::spawn(move || handle_client(incoming, p, s, sp, m));
            }
        });
    }

    // Open native Windows Desktop Application window IMMEDIATELY (<150ms)!
    run_native_window(machine);
}
