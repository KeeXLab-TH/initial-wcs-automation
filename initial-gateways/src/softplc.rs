// Built-in Virtual Mitsubishi FX5U SoftPLC Engine (SLMP 3E Binary TCP Server + 10ms Scan Cycle + GX Simulator3 Detector)
use std::collections::HashMap;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::os::windows::process::CommandExt;
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

const CREATE_NO_WINDOW: u32 = 0x08000000;

#[derive(Clone)]
pub struct EnvDetect {
    pub gx_works3: bool,
    pub gx_sim3_running: bool,
    pub mx_component: bool,
    pub mx_prog_id: String,
}

pub struct SoftPlcState {
    pub bits: HashMap<(u8, u32), bool>,
    pub words: HashMap<(u8, u32), i16>,
    pub cpu_run: bool,
    pub auto_demo_prog: bool,
    pub bind_ip: String,
    pub bind_port: u16,
    pub slmp_running: bool,
    pub active_clients: usize,
    pub total_packets: u64,
    pub scan_count: u64,
    pub started: Instant,
    seq_step: u8,
    seq_timer_ms: u32,
}

impl SoftPlcState {
    pub fn new() -> Self {
        let mut words = HashMap::new();
        words.insert((0xA8, 200), 2600); // Default D200 = 2600 (6.5V conveyor speed)
        Self {
            bits: HashMap::new(),
            words,
            cpu_run: true,
            auto_demo_prog: false,
            bind_ip: "127.0.0.10".to_string(),
            bind_port: 5010,
            slmp_running: false,
            active_clients: 0,
            total_packets: 0,
            scan_count: 0,
            started: Instant::now(),
            seq_step: 0,
            seq_timer_ms: 0,
        }
    }

    pub fn get_bit(&self, code: u8, addr: u32) -> bool {
        *self.bits.get(&(code, addr)).unwrap_or(&false)
    }

    pub fn set_bit(&mut self, code: u8, addr: u32, val: bool) {
        self.bits.insert((code, addr), val);
    }

    pub fn get_word(&self, code: u8, addr: u32) -> i16 {
        *self.words.get(&(code, addr)).unwrap_or(&0)
    }

    pub fn set_word(&mut self, code: u8, addr: u32, val: i16) {
        self.words.insert((code, addr), val);
    }

    pub fn step_scan(&mut self, dt_ms: u32) {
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
                self.set_bit(0x9D, 0, false);
                self.set_bit(0x9D, 2, false);
                if x3_mag && !x0_start {
                    self.set_bit(0x9D, 3, true);
                    self.seq_step = 1;
                    self.seq_timer_ms = 0;
                }
            }
            1 => {
                self.seq_timer_ms += dt_ms;
                if x5_ext || x0_start || self.seq_timer_ms > 900 {
                    self.set_bit(0x9D, 3, false);
                    self.set_bit(0x9D, 0, true);
                    self.seq_step = 2;
                    self.seq_timer_ms = 0;
                }
            }
            2 => {
                self.set_bit(0x9D, 0, true);
                if x1_mid {
                    self.set_bit(0x9D, 0, false);
                    self.seq_step = 3;
                    self.seq_timer_ms = 0;
                }
            }
            3 => {
                self.seq_timer_ms += dt_ms;
                if self.seq_timer_ms >= 600 {
                    let pass = d100_h >= 1800;
                    self.set_bit(0x9D, 2, !pass);
                    self.set_bit(0x9D, 0, true);
                    self.seq_step = 4;
                    self.seq_timer_ms = 0;
                }
            }
            4 => {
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

pub type SharedSoftPlc = Arc<Mutex<SoftPlcState>>;

pub struct SoftPlcRuntime {
    pub state: SharedSoftPlc,
    pub stop_flag: Mutex<Option<Arc<AtomicBool>>>,
    pub env: Mutex<EnvDetect>,
}

impl SoftPlcRuntime {
    pub fn new() -> Arc<Self> {
        let rt = Arc::new(Self {
            state: Arc::new(Mutex::new(SoftPlcState::new())),
            stop_flag: Mutex::new(None),
            env: Mutex::new(detect_melsoft_env()),
        });

        // 10 ms deterministic SoftPLC scan cycle thread
        let st = Arc::clone(&rt.state);
        thread::spawn(move || loop {
            thread::sleep(Duration::from_millis(10));
            if let Ok(mut guard) = st.lock() {
                guard.step_scan(10);
            }
        });

        rt
    }

    pub fn start_server(&self, ip: String, port: u16) -> Result<String, String> {
        self.stop_server();
        thread::sleep(Duration::from_millis(60));

        let bind_addr = format!("{}:{}", ip, port);
        let listener = TcpListener::bind(&bind_addr)
            .map_err(|e| format!("ไม่สามารถเปิด SoftPLC ที่ {} ได้ ({})", bind_addr, e))?;
        let _ = listener.set_nonblocking(true);

        let flag = Arc::new(AtomicBool::new(false));
        let flag_clone = Arc::clone(&flag);
        let st_clone = Arc::clone(&self.state);

        if let Ok(mut g) = self.stop_flag.lock() {
            *g = Some(flag);
        }
        if let Ok(mut s) = self.state.lock() {
            s.bind_ip = ip;
            s.bind_port = port;
            s.slmp_running = true;
        }

        thread::spawn(move || {
            while !flag_clone.load(Ordering::Relaxed) {
                match listener.accept() {
                    Ok((stream, _)) => {
                        let st = Arc::clone(&st_clone);
                        let sf = Arc::clone(&flag_clone);
                        thread::spawn(move || handle_slmp_client(stream, st, sf));
                    }
                    Err(ref e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                        thread::sleep(Duration::from_millis(25));
                    }
                    Err(_) => break,
                }
            }
            if let Ok(mut s) = st_clone.lock() {
                s.slmp_running = false;
            }
        });

        Ok(format!("เปิด Virtual FX5U SLMP 3E Server ที่ {} สำเร็จ!", bind_addr))
    }

    pub fn stop_server(&self) {
        if let Ok(mut g) = self.stop_flag.lock() {
            if let Some(old) = g.take() {
                old.store(true, Ordering::Relaxed);
            }
        }
        if let Ok(mut s) = self.state.lock() {
            s.slmp_running = false;
        }
    }

    pub fn rescan_env(&self) -> EnvDetect {
        let fresh = detect_melsoft_env();
        if let Ok(mut g) = self.env.lock() {
            *g = fresh.clone();
        }
        fresh
    }
}

fn handle_slmp_client(mut stream: TcpStream, state: SharedSoftPlc, stop_flag: Arc<AtomicBool>) {
    let _ = stream.set_nodelay(true);
    let _ = stream.set_read_timeout(Some(Duration::from_millis(500)));

    if let Ok(mut s) = state.lock() {
        s.active_clients += 1;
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

        let cmd = u16::from_le_bytes([body[2], body[3]]);
        let subcmd = u16::from_le_bytes([body[4], body[5]]);
        let head = (body[6] as u32) | ((body[7] as u32) << 8) | ((body[8] as u32) << 16);
        let dev_code = body[9];
        let count = u16::from_le_bytes([body[10], body[11]]) as usize;
        let is_bit = (subcmd & 0x0001) != 0;

        let mut resp_data: Vec<u8> = Vec::new();
        let mut end_code: u16 = 0x0000;

        if let Ok(mut s) = state.lock() {
            s.total_packets += 1;
            match cmd {
                0x0401 => {
                    if is_bit {
                        resp_data = vec![0u8; (count + 1) / 2];
                        for i in 0..count {
                            if s.get_bit(dev_code, head + i as u32) {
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
                            let w = s.get_word(dev_code, head + i as u32);
                            resp_data.extend_from_slice(&w.to_le_bytes());
                        }
                    }
                }
                0x1401 => {
                    let payload = &body[12..];
                    if is_bit {
                        for i in 0..count {
                            let b = *payload.get(i / 2).unwrap_or(&0);
                            let v = if i % 2 == 0 { (b & 0x10) != 0 } else { (b & 0x01) != 0 };
                            s.set_bit(dev_code, head + i as u32, v);
                        }
                    } else {
                        for i in 0..count {
                            if i * 2 + 1 < payload.len() {
                                let w = i16::from_le_bytes([payload[i * 2], payload[i * 2 + 1]]);
                                s.set_word(dev_code, head + i as u32, w);
                            }
                        }
                    }
                }
                _ => end_code = 0xC059,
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

    if let Ok(mut s) = state.lock() {
        s.active_clients = s.active_clients.saturating_sub(1);
    }
}

pub fn detect_melsoft_env() -> EnvDetect {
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

pub fn add_virtual_lan_ip(adapter: &str, ip: &str, mask: &str) -> Result<String, String> {
    let out = Command::new("netsh")
        .args(["interface", "ip", "add", "address", adapter, ip, mask])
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
