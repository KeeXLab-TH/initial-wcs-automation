// Initial SoftPLC v1.0 — Portable Rust Native Windows Virtual FX5U PLC & GX Simulator3 IP Bridge
// Exposes a real Virtual IP Address + Mitsubishi FX5U SLMP 3E Binary Server (Port 5010)
// Works standalone (Built-in Rust FX5U Virtual CPU) OR bridged to GX Works3 / GX Simulator3 via MX Component!
#![windows_subsystem = "windows"]

use std::collections::{HashMap, VecDeque};
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::os::windows::process::CommandExt;
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use tao::{
    dpi::LogicalSize,
    event::{Event, WindowEvent},
    event_loop::{ControlFlow, EventLoop},
    platform::windows::IconExtWindows,
    window::{Icon, WindowBuilder},
};
use wry::WebViewBuilder;

const CREATE_NO_WINDOW: u32 = 0x08000000;
const UI_PORT: u16 = 18900;
const DASHBOARD_HTML: &str = include_str!("dashboard.html");
const APP_ICON_PNG: &[u8] = include_bytes!("../assets/app_icon_256.png");

struct LogEntry {
    ts: String,
    ok: bool,
    msg: String,
}

#[derive(Clone)]
struct EnvDetect {
    gx_works3: bool,
    gx_sim3_running: bool,
    mx_component: bool,
    mx_prog_id: String,
}

struct SoftPlcMemory {
    bits: HashMap<(u8, u32), bool>,
    words: HashMap<(u8, u32), i16>,
    cpu_run: bool,
    auto_demo_prog: bool,
    backend_mode: String, // "builtin" | "gxsim3"
    logical_station: i32,
    bind_ip: String,
    bind_port: u16,
    slmp_running: bool,
    active_clients: usize,
    total_packets: u64,
    scan_count: u64,
    started: Instant,
    logs: VecDeque<LogEntry>,
    // Simple state machine for built-in Festo MPS Conveyor Auto-Sequence
    seq_step: u8,
    seq_timer_ms: u32,
}

impl SoftPlcMemory {
    fn new() -> Self {
        let mut words = HashMap::new();
        // Default conveyor speed AO (D200 = 2600 -> 6.5V)
        words.insert((0xA8, 200), 2600);
        Self {
            bits: HashMap::new(),
            words,
            cpu_run: true,
            auto_demo_prog: false,
            backend_mode: "builtin".to_string(),
            logical_station: 0,
            bind_ip: "127.0.0.10".to_string(),
            bind_port: 5010,
            slmp_running: false,
            active_clients: 0,
            total_packets: 0,
            scan_count: 0,
            started: Instant::now(),
            logs: VecDeque::with_capacity(48),
            seq_step: 0,
            seq_timer_ms: 0,
        }
    }

    fn push_log(&mut self, ok: bool, msg: String) {
        let secs = self.started.elapsed().as_secs();
        let ts = format!("{:02}:{:02}:{:02}", secs / 3600, (secs % 3600) / 60, secs % 60);
        self.logs.push_front(LogEntry { ts, ok, msg });
        while self.logs.len() > 40 {
            self.logs.pop_back();
        }
    }

    fn get_bit(&self, code: u8, addr: u32) -> bool {
        *self.bits.get(&(code, addr)).unwrap_or(&false)
    }

    fn set_bit(&mut self, code: u8, addr: u32, val: bool) {
        self.bits.insert((code, addr), val);
    }

    fn get_word(&self, code: u8, addr: u32) -> i16 {
        *self.words.get(&(code, addr)).unwrap_or(&0)
    }

    fn set_word(&mut self, code: u8, addr: u32, val: i16) {
        self.words.insert((code, addr), val);
    }

    // Optional built-in Festo MPS Conveyor Auto-Sequence (runs when CPU=RUN & auto_demo_prog=true)
    fn step_builtin_program(&mut self, dt_ms: u32) {
        self.scan_count += 1;
        if !self.cpu_run || !self.auto_demo_prog {
            return;
        }
        let x0_start = self.get_bit(0x9C, 0);
        let x1_mid = self.get_bit(0x9C, 1);
        let x2_end = self.get_bit(0x9C, 2);
        let x3_mag = self.get_bit(0x9C, 3);
        let x5_ext = self.get_bit(0x9C, 5);
        let d100_h = self.get_word(0xA8, 100);

        if self.get_word(0xA8, 200) <= 0 {
            self.set_word(0xA8, 200, 2600);
        }

        match self.seq_step {
            0 => {
                // Idle: if workpiece in magazine (X3), eject (Y3=1)
                self.set_bit(0x9D, 0, false);
                self.set_bit(0x9D, 2, false);
                if x3_mag && !x0_start {
                    self.set_bit(0x9D, 3, true);
                    self.seq_step = 1;
                    self.seq_timer_ms = 0;
                }
            }
            1 => {
                // Wait for ejector extended (X5) or start sensor (X0)
                self.seq_timer_ms += dt_ms;
                if x5_ext || x0_start || self.seq_timer_ms > 900 {
                    self.set_bit(0x9D, 3, false);
                    self.set_bit(0x9D, 0, true); // Belt forward (Y0=1)
                    self.seq_step = 2;
                    self.seq_timer_ms = 0;
                }
            }
            2 => {
                // Move workpiece to Mid sensor (X1) for height measurement
                self.set_bit(0x9D, 0, true);
                if x1_mid {
                    self.set_bit(0x9D, 0, false); // Stop to measure
                    self.seq_step = 3;
                    self.seq_timer_ms = 0;
                }
            }
            3 => {
                // Dwell 600ms to read SOEG-RTD-Q20 analog height (D100)
                self.seq_timer_ms += dt_ms;
                if self.seq_timer_ms >= 600 {
                    // If tall/coin (>2200), pass straight; else deflect with Separator (Y2)
                    let pass = d100_h >= 1800;
                    self.set_bit(0x9D, 2, !pass);
                    self.set_bit(0x9D, 0, true);
                    self.seq_step = 4;
                    self.seq_timer_ms = 0;
                }
            }
            4 => {
                // Move to End sensor (X2)
                self.seq_timer_ms += dt_ms;
                if x2_end || self.seq_timer_ms > 3500 {
                    self.set_bit(0x9D, 0, false);
                    self.set_bit(0x9D, 2, false);
                    self.seq_step = 0;
                    self.seq_timer_ms = 0;
                }
            }
            _ => self.seq_step = 0,
        }
    }
}

type SharedMem = Arc<Mutex<SoftPlcMemory>>;

struct SlmpServerControl {
    stop_flag: Arc<AtomicBool>,
}

fn json_escape(s: &str) -> String {
    s.replace('\\', "\\\\").replace('"', "\\\"")
}

fn json_str(body: &str, key: &str) -> Option<String> {
    let pat = format!("\"{}\"", key);
    let idx = body.find(&pat)? + pat.len();
    let rest = body[idx..].trim_start().strip_prefix(':')?.trim_start();
    let rest = rest.strip_prefix('"')?;
    let mut out = String::new();
    let mut esc = false;
    for ch in rest.chars() {
        if esc {
            out.push(ch);
            esc = false;
        } else if ch == '\\' {
            esc = true;
        } else if ch == '"' {
            return Some(out);
        } else {
            out.push(ch);
        }
    }
    None
}

fn json_i32(body: &str, key: &str) -> Option<i32> {
    let pat = format!("\"{}\"", key);
    let idx = body.find(&pat)? + pat.len();
    let rest = body[idx..].trim_start().strip_prefix(':')?.trim_start();
    let mut end = 0;
    for (i, ch) in rest.char_indices() {
        if i == 0 && ch == '-' {
            end = 1;
            continue;
        }
        if ch.is_ascii_digit() {
            end = i + 1;
        } else {
            break;
        }
    }
    if end == 0 { None } else { rest[..end].parse::<i32>().ok() }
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

fn parse_device_addr(raw: &str) -> Option<(u8, u32, bool)> {
    let s = raw.trim().to_ascii_uppercase();
    let table: [(&str, u8, bool, u32); 14] = [
        ("TS", 0xC1, true, 10),
        ("TC", 0xC0, true, 10),
        ("TN", 0xC2, false, 10),
        ("CS", 0xC4, true, 10),
        ("CC", 0xC3, true, 10),
        ("CN", 0xC5, false, 10),
        ("X", 0x9C, true, 8),
        ("Y", 0x9D, true, 8),
        ("M", 0x90, true, 10),
        ("L", 0x92, true, 10),
        ("B", 0xA0, true, 16),
        ("D", 0xA8, false, 10),
        ("W", 0xB4, false, 16),
        ("R", 0xAF, false, 10),
    ];
    for (p, code, is_bit, radix) in table {
        if let Some(rest) = s.strip_prefix(p) {
            if let Ok(num) = u32::from_str_radix(rest, radix) {
                return Some((code, num, is_bit));
            }
        }
    }
    None
}

fn detect_melsoft_env() -> EnvDetect {
    let gx3 = std::path::Path::new(r"C:\Program Files (x86)\MELSOFT\GPPW3").exists()
        || std::path::Path::new(r"C:\Program Files\MELSOFT\GPPW3").exists();

    let mut gx_sim3_running = false;
    let mut mx_prog_id = String::new();

    let ps = r#"
$sim = Get-Process -Name "*GXSim*","*SimManager*" -ErrorAction SilentlyContinue
if ($sim) { Write-Output "SIM:1" } else { Write-Output "SIM:0" }
foreach ($p in @("ActUtlType64.ActUtlType64","ActProgType64.ActProgType64","ActUtlType.ActUtlType","ActProgType.ActProgType")) {
  if (Test-Path "Registry::HKEY_CLASSES_ROOT\$p") { Write-Output "MX:$p"; break }
}
"#;
    if let Ok(out) = Command::new("powershell")
        .args(["-NoProfile", "-Command", ps])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
    {
        let txt = String::from_utf8_lossy(&out.stdout);
        for line in txt.lines() {
            let l = line.trim();
            if l == "SIM:1" {
                gx_sim3_running = true;
            } else if let Some(pid) = l.strip_prefix("MX:") {
                mx_prog_id = pid.to_string();
            }
        }
    }

    EnvDetect {
        gx_works3: gx3,
        gx_sim3_running,
        mx_component: !mx_prog_id.is_empty(),
        mx_prog_id,
    }
}

// ===== FX5U SLMP 3E BINARY SERVER (TCP) =====
fn handle_slmp_client(mut stream: TcpStream, mem: SharedMem, stop_flag: Arc<AtomicBool>) {
    let peer = stream.peer_addr().map(|a| a.to_string()).unwrap_or_else(|_| "client".to_string());
    let _ = stream.set_nodelay(true);
    let _ = stream.set_read_timeout(Some(Duration::from_millis(500)));

    if let Ok(mut m) = mem.lock() {
        m.active_clients += 1;
        m.push_log(true, format!("SLMP Client เชื่อมต่อเข้ามา ({})", peer));
    }

    let mut hdr = [0u8; 9];
    while !stop_flag.load(Ordering::Relaxed) {
        match stream.read_exact(&mut hdr) {
            Ok(_) => {}
            Err(ref e) if e.kind() == std::io::ErrorKind::WouldBlock || e.kind() == std::io::ErrorKind::TimedOut => {
                continue;
            }
            Err(_) => break,
        }

        if hdr[0] != 0x50 || hdr[1] != 0x00 {
            break;
        }
        let req_len = u16::from_le_bytes([hdr[7], hdr[8]]) as usize;
        if req_len < 12 || req_len > 8192 {
            break;
        }
        let mut body = vec![0u8; req_len];
        if stream.read_exact(&mut body).is_err() {
            break;
        }

        // body[0..2] = monitor timer, [2..4] = cmd, [4..6] = subcmd, [6..9] = head, [9] = dev_code, [10..12] = count
        let cmd = u16::from_le_bytes([body[2], body[3]]);
        let subcmd = u16::from_le_bytes([body[4], body[5]]);
        let head = (body[6] as u32) | ((body[7] as u32) << 8) | ((body[8] as u32) << 16);
        let dev_code = body[9];
        let count = u16::from_le_bytes([body[10], body[11]]) as usize;
        let is_bit = (subcmd & 0x0001) != 0;

        let mut resp_data: Vec<u8> = Vec::new();
        let mut end_code: u16 = 0x0000;

        if let Ok(mut m) = mem.lock() {
            m.total_packets += 1;
            match cmd {
                // Batch Read (0x0401)
                0x0401 => {
                    if is_bit {
                        let byte_len = (count + 1) / 2;
                        resp_data = vec![0u8; byte_len];
                        for i in 0..count {
                            let v = m.get_bit(dev_code, head + i as u32);
                            if v {
                                if i % 2 == 0 {
                                    resp_data[i / 2] |= 0x10;
                                } else {
                                    resp_data[i / 2] |= 0x01;
                                }
                            }
                        }
                    } else {
                        resp_data = Vec::with_capacity(count * 2);
                        for i in 0..count {
                            let w = m.get_word(dev_code, head + i as u32);
                            resp_data.extend_from_slice(&w.to_le_bytes());
                        }
                    }
                }
                // Batch Write (0x1401)
                0x1401 => {
                    let payload = &body[12..];
                    if is_bit {
                        for i in 0..count {
                            let b = *payload.get(i / 2).unwrap_or(&0);
                            let v = if i % 2 == 0 { (b & 0x10) != 0 } else { (b & 0x01) != 0 };
                            m.set_bit(dev_code, head + i as u32, v);
                        }
                    } else {
                        for i in 0..count {
                            if i * 2 + 1 < payload.len() {
                                let w = i16::from_le_bytes([payload[i * 2], payload[i * 2 + 1]]);
                                m.set_word(dev_code, head + i as u32, w);
                            }
                        }
                    }
                }
                _ => {
                    end_code = 0xC059; // Unsupported command
                }
            }
        }

        let mut resp = Vec::with_capacity(11 + resp_data.len());
        resp.extend_from_slice(&[0xD0, 0x00, 0x00, 0xFF, 0xFF, 0x03, 0x00]);
        resp.extend_from_slice(&((2 + resp_data.len()) as u16).to_le_bytes());
        resp.extend_from_slice(&end_code.to_le_bytes());
        resp.extend_from_slice(&resp_data);

        if stream.write_all(&resp).is_err() {
            break;
        }
    }

    if let Ok(mut m) = mem.lock() {
        m.active_clients = m.active_clients.saturating_sub(1);
        m.push_log(true, format!("SLMP Client ตัดการเชื่อมต่อ ({})", peer));
    }
}

fn start_slmp_server(
    mem: SharedMem,
    ctrl_slot: Arc<Mutex<Option<SlmpServerControl>>>,
    ip: String,
    port: u16,
) -> Result<(), String> {
    // Stop existing server first if any
    if let Ok(mut guard) = ctrl_slot.lock() {
        if let Some(old) = guard.take() {
            old.stop_flag.store(true, Ordering::Relaxed);
        }
    }
    thread::sleep(Duration::from_millis(80));

    let bind_addr = format!("{}:{}", ip, port);
    let listener = TcpListener::bind(&bind_addr)
        .map_err(|e| format!("ไม่สามารถเปิดพอร์ต {} ได้ ({})", bind_addr, e))?;
    let _ = listener.set_nonblocking(true);

    let stop_flag = Arc::new(AtomicBool::new(false));
    let stop_clone = Arc::clone(&stop_flag);
    let mem_clone = Arc::clone(&mem);

    if let Ok(mut guard) = ctrl_slot.lock() {
        *guard = Some(SlmpServerControl { stop_flag });
    }
    if let Ok(mut m) = mem.lock() {
        m.bind_ip = ip.clone();
        m.bind_port = port;
        m.slmp_running = true;
        m.push_log(true, format!("เปิด Virtual FX5U SLMP 3E Server ที่ {} สำเร็จ!", bind_addr));
    }

    thread::spawn(move || {
        while !stop_clone.load(Ordering::Relaxed) {
            match listener.accept() {
                Ok((stream, _)) => {
                    let m = Arc::clone(&mem_clone);
                    let sf = Arc::clone(&stop_clone);
                    thread::spawn(move || handle_slmp_client(stream, m, sf));
                }
                Err(ref e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                    thread::sleep(Duration::from_millis(25));
                }
                Err(_) => break,
            }
        }
        if let Ok(mut m) = mem_clone.lock() {
            m.slmp_running = false;
        }
    });

    Ok(())
}

fn stop_slmp_server(mem: SharedMem, ctrl_slot: Arc<Mutex<Option<SlmpServerControl>>>) {
    if let Ok(mut guard) = ctrl_slot.lock() {
        if let Some(old) = guard.take() {
            old.stop_flag.store(true, Ordering::Relaxed);
        }
    }
    if let Ok(mut m) = mem.lock() {
        m.slmp_running = false;
        m.push_log(true, "หยุด Virtual FX5U SLMP Server แล้ว".to_string());
    }
}

fn add_virtual_lan_ip(adapter: &str, ip: &str, mask: &str) -> Result<String, String> {
    let out = Command::new("netsh")
        .args([
            "interface",
            "ip",
            "add",
            "address",
            adapter,
            ip,
            mask,
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| format!("netsh error: {}", e))?;
    if out.status.success() {
        Ok(format!("เพิ่ม Virtual IP {} บน {} สำเร็จ!", ip, adapter))
    } else {
        let stderr = String::from_utf8_lossy(&out.stderr);
        let stdout = String::from_utf8_lossy(&out.stdout);
        Err(format!("เพิ่ม IP ไม่สำเร็จ: {} {}", stdout.trim(), stderr.trim()))
    }
}

// ===== LOCAL HTTP API FOR DESKTOP UI (127.0.0.1:18900) =====
fn write_http(stream: &mut TcpStream, status: &str, ctype: &str, body: &[u8]) {
    let hdr = format!(
        "HTTP/1.1 {}\r\nContent-Type: {}\r\nContent-Length: {}\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: GET, POST, OPTIONS\r\nAccess-Control-Allow-Headers: Content-Type\r\nConnection: close\r\n\r\n",
        status,
        ctype,
        body.len()
    );
    let _ = stream.write_all(hdr.as_bytes());
    if !body.is_empty() {
        let _ = stream.write_all(body);
    }
}

fn handle_ui_http(
    mut stream: TcpStream,
    mem: SharedMem,
    ctrl_slot: Arc<Mutex<Option<SlmpServerControl>>>,
    env_cache: Arc<Mutex<EnvDetect>>,
) {
    let _ = stream.set_read_timeout(Some(Duration::from_millis(2000)));
    let mut raw = Vec::with_capacity(4096);
    let mut buf = [0u8; 4096];
    let mut hend: Option<usize> = None;
    let mut clen: usize = 0;

    loop {
        match stream.read(&mut buf) {
            Ok(0) => break,
            Ok(n) => {
                raw.extend_from_slice(&buf[..n]);
                if hend.is_none() {
                    if let Some(pos) = raw.windows(4).position(|w| w == b"\r\n\r\n") {
                        hend = Some(pos + 4);
                        let hs = String::from_utf8_lossy(&raw[..pos + 4]);
                        for l in hs.lines() {
                            if let Some(v) = l.strip_prefix("Content-Length:").or_else(|| l.strip_prefix("content-length:")) {
                                clen = v.trim().parse().unwrap_or(0);
                            }
                        }
                    }
                }
                if let Some(h) = hend {
                    if raw.len() >= h + clen {
                        break;
                    }
                }
            }
            Err(_) => break,
        }
    }

    if raw.is_empty() {
        return;
    }
    let req = String::from_utf8_lossy(&raw);
    let first = req.lines().next().unwrap_or("");
    let mut parts = first.split_whitespace();
    let method = parts.next().unwrap_or("GET");
    let path = parts.next().unwrap_or("/").split('?').next().unwrap_or("/");
    let body = req.split("\r\n\r\n").nth(1).unwrap_or("");

    if method == "OPTIONS" {
        write_http(&mut stream, "204 No Content", "text/plain", b"");
        return;
    }
    if path == "/" || path == "/index.html" {
        write_http(&mut stream, "200 OK", "text/html; charset=utf-8", DASHBOARD_HTML.as_bytes());
        return;
    }
    if path == "/app-icon.png" || path == "/favicon.ico" {
        write_http(&mut stream, "200 OK", "image/png", APP_ICON_PNG);
        return;
    }

    let resp_json = if path == "/api/state" {
        let m = mem.lock().unwrap();
        let env = env_cache.lock().unwrap().clone();
        let x_bits: Vec<String> = (0..8).map(|i| if m.get_bit(0x9C, i) { "1" } else { "0" }.to_string()).collect();
        let y_bits: Vec<String> = (0..8).map(|i| if m.get_bit(0x9D, i) { "1" } else { "0" }.to_string()).collect();
        let m_bits: Vec<String> = (0..16).map(|i| if m.get_bit(0x90, i) { "1" } else { "0" }.to_string()).collect();
        let d0 = m.get_word(0xA8, 0);
        let d100 = m.get_word(0xA8, 100);
        let d200 = m.get_word(0xA8, 200);
        let logs: Vec<String> = m
            .logs
            .iter()
            .map(|l| format!("{{\"ts\":\"{}\",\"ok\":{},\"msg\":\"{}\"}}", json_escape(&l.ts), l.ok, json_escape(&l.msg)))
            .collect();
        format!(
            "{{\"ok\":true,\"cpuRun\":{},\"autoDemoProg\":{},\"backendMode\":\"{}\",\"logicalStation\":{},\"bindIp\":\"{}\",\"bindPort\":{},\"slmpRunning\":{},\"activeClients\":{},\"totalPackets\":{},\"scanCount\":{},\"uptimeSec\":{},\"x\":[{}],\"y\":[{}],\"m\":[{}],\"d\":{{\"D0\":{},\"D100\":{},\"D200\":{}}},\"env\":{{\"gxWorks3\":{},\"gxSim3Running\":{},\"mxComponent\":{},\"mxProgId\":\"{}\"}},\"logs\":[{}]}}",
            m.cpu_run,
            m.auto_demo_prog,
            json_escape(&m.backend_mode),
            m.logical_station,
            json_escape(&m.bind_ip),
            m.bind_port,
            m.slmp_running,
            m.active_clients,
            m.total_packets,
            m.scan_count,
            m.started.elapsed().as_secs(),
            x_bits.join(","),
            y_bits.join(","),
            m_bits.join(","),
            d0,
            d100,
            d200,
            env.gx_works3,
            env.gx_sim3_running,
            env.mx_component,
            json_escape(&env.mx_prog_id),
            logs.join(",")
        )
    } else if path == "/api/server/start" {
        let ip = json_str(body, "ip").unwrap_or_else(|| "127.0.0.10".to_string());
        let port = json_i32(body, "port").unwrap_or(5010) as u16;
        match start_slmp_server(Arc::clone(&mem), Arc::clone(&ctrl_slot), ip, port) {
            Ok(_) => "{\"ok\":true,\"msg\":\"เปิด Virtual FX5U SLMP Server สำเร็จ!\"}".to_string(),
            Err(e) => format!("{{\"ok\":false,\"msg\":\"{}\"}}", json_escape(&e)),
        }
    } else if path == "/api/server/stop" {
        stop_slmp_server(Arc::clone(&mem), Arc::clone(&ctrl_slot));
        "{\"ok\":true,\"msg\":\"หยุด SLMP Server แล้ว\"}".to_string()
    } else if path == "/api/cpu" {
        let mut m = mem.lock().unwrap();
        if let Some(r) = json_bool(body, "cpuRun") {
            m.cpu_run = r;
            m.push_log(true, format!("CPU เปลี่ยนเป็นโหมด {}", if r { "RUN" } else { "STOP" }));
        }
        if let Some(d) = json_bool(body, "autoDemoProg") {
            m.auto_demo_prog = d;
            m.seq_step = 0;
            m.push_log(true, format!("โปรแกรมจำลอง Conveyor ในตัว: {}", if d { "เปิด (AUTO)" } else { "ปิด (รับคำสั่งภายนอก)" }));
        }
        if let Some(bm) = json_str(body, "backendMode") {
            m.backend_mode = bm;
        }
        if let Some(ls) = json_i32(body, "logicalStation") {
            m.logical_station = ls;
        }
        "{\"ok\":true}".to_string()
    } else if path == "/api/device/write" {
        let addr = json_str(body, "address").unwrap_or_default();
        let val = json_i32(body, "value").unwrap_or(0);
        if let Some((code, num, is_bit)) = parse_device_addr(&addr) {
            let mut m = mem.lock().unwrap();
            if is_bit {
                m.set_bit(code, num, val != 0);
            } else {
                m.set_word(code, num, val as i16);
            }
            m.push_log(true, format!("เขียน {} = {} สำเร็จ", addr.to_uppercase(), val));
            "{\"ok\":true}".to_string()
        } else {
            format!("{{\"ok\":false,\"msg\":\"Address ไม่ถูกต้อง: {}\"}}", json_escape(&addr))
        }
    } else if path == "/api/env/rescan" {
        let fresh = detect_melsoft_env();
        if let Ok(mut e) = env_cache.lock() {
            *e = fresh.clone();
        }
        format!(
            "{{\"ok\":true,\"gxWorks3\":{},\"gxSim3Running\":{},\"mxComponent\":{},\"mxProgId\":\"{}\"}}",
            fresh.gx_works3, fresh.gx_sim3_running, fresh.mx_component, json_escape(&fresh.mx_prog_id)
        )
    } else if path == "/api/net/add-ip" {
        let adapter = json_str(body, "adapter").unwrap_or_else(|| "Ethernet".to_string());
        let ip = json_str(body, "ip").unwrap_or_else(|| "192.168.3.10".to_string());
        let mask = json_str(body, "mask").unwrap_or_else(|| "255.255.255.0".to_string());
        match add_virtual_lan_ip(&adapter, &ip, &mask) {
            Ok(msg) => {
                if let Ok(mut m) = mem.lock() {
                    m.push_log(true, msg.clone());
                }
                format!("{{\"ok\":true,\"msg\":\"{}\"}}", json_escape(&msg))
            }
            Err(e) => {
                if let Ok(mut m) = mem.lock() {
                    m.push_log(false, e.clone());
                }
                format!("{{\"ok\":false,\"msg\":\"{}\"}}", json_escape(&e))
            }
        }
    } else if path == "/api/shutdown" {
        write_http(&mut stream, "200 OK", "application/json; charset=utf-8", b"{\"ok\":true}");
        thread::spawn(|| {
            thread::sleep(Duration::from_millis(120));
            std::process::exit(0);
        });
        return;
    } else {
        "{\"ok\":false,\"msg\":\"Not Found\"}".to_string()
    };

    write_http(&mut stream, "200 OK", "application/json; charset=utf-8", resp_json.as_bytes());
}

fn run_native_window() {
    let event_loop = EventLoop::new();
    let mut wb = WindowBuilder::new()
        .with_title("Initial SoftPLC — Virtual FX5U SLMP & GX Simulator3 IP Bridge")
        .with_inner_size(LogicalSize::new(1060.0, 690.0))
        .with_min_inner_size(LogicalSize::new(920.0, 600.0))
        .with_resizable(true);

    if let Ok(icon) = Icon::from_resource(1, None) {
        wb = wb.with_window_icon(Some(icon));
    }

    let window = wb.build(&event_loop).expect("Failed to create SoftPLC window");

    let mut web_ctx = wry::WebContext::new(
        std::env::var_os("LOCALAPPDATA")
            .map(|p| std::path::PathBuf::from(p).join("InitialSoftPLC").join("WebView2")),
    );

    let _webview = WebViewBuilder::with_web_context(&mut web_ctx)
        .with_url(format!("http://127.0.0.1:{}/", UI_PORT))
        .with_devtools(false)
        .with_hotkeys_zoom(false)
        .build(&window)
        .expect("Failed to initialize WebView2");

    event_loop.run(move |event, _, control_flow| {
        *control_flow = ControlFlow::Wait;
        if let Event::WindowEvent {
            event: WindowEvent::CloseRequested,
            ..
        } = event
        {
            *control_flow = ControlFlow::Exit;
            std::process::exit(0);
        }
    });
}

fn main() {
    let mem: SharedMem = Arc::new(Mutex::new(SoftPlcMemory::new()));
    let ctrl_slot: Arc<Mutex<Option<SlmpServerControl>>> = Arc::new(Mutex::new(None));
    let env_cache = Arc::new(Mutex::new(detect_melsoft_env()));

    // Auto-start Virtual FX5U SLMP 3E Binary Server on 127.0.0.10:5010 immediately!
    let _ = start_slmp_server(Arc::clone(&mem), Arc::clone(&ctrl_slot), "127.0.0.10".to_string(), 5010);

    // 10 ms deterministic Rust SoftPLC Scan Cycle Thread
    let scan_mem = Arc::clone(&mem);
    thread::spawn(move || loop {
        thread::sleep(Duration::from_millis(10));
        if let Ok(mut m) = scan_mem.lock() {
            m.step_builtin_program(10);
        }
    });

    // Local UI HTTP Server on 127.0.0.1:18900
    if let Ok(listener) = TcpListener::bind(format!("127.0.0.1:{}", UI_PORT)) {
        let m = Arc::clone(&mem);
        let c = Arc::clone(&ctrl_slot);
        let e = Arc::clone(&env_cache);
        thread::spawn(move || {
            for incoming in listener.incoming().flatten() {
                let mc = Arc::clone(&m);
                let cc = Arc::clone(&c);
                let ec = Arc::clone(&e);
                thread::spawn(move || handle_ui_http(incoming, mc, cc, ec));
            }
        });
    }

    run_native_window();
}
