// Built-in Virtual Mitsubishi FX5U SoftPLC Engine (SLMP 3E Binary TCP Server + 10ms Scan Cycle + Live MX Component Bridge)
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::os::windows::process::CommandExt;
use std::process::{Command, Stdio};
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
    pub mx_bridge_active: bool,
    pub mx_connected: bool,
    pub mx_station: i32,
    pub mx_last_msg: String,
    pub mx_sync_count: u64,
    pub mx_pending_writes: Vec<(String, i32)>,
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
            mx_bridge_active: false,
            mx_connected: false,
            mx_station: 1,
            mx_last_msg: "ยังไม่ได้เชื่อมต่อ MX Component".to_string(),
            mx_sync_count: 0,
            mx_pending_writes: Vec::new(),
            seq_step: 0,
            seq_timer_ms: 0,
        }
    }

    pub fn queue_mx_write(&mut self, addr: String, val: i32) {
        if self.mx_bridge_active {
            self.mx_pending_writes.push((addr, val));
            if self.mx_pending_writes.len() > 64 {
                self.mx_pending_writes.remove(0);
            }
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
    pub mx_stop_flag: Mutex<Option<Arc<AtomicBool>>>,
    pub env: Mutex<EnvDetect>,
}

impl SoftPlcRuntime {
    pub fn new() -> Arc<Self> {
        let rt = Arc::new(Self {
            state: Arc::new(Mutex::new(SoftPlcState::new())),
            stop_flag: Mutex::new(None),
            mx_stop_flag: Mutex::new(None),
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

        // 2-second lightweight GX Simulator3 process watcher (real-time online/offline detection)
        let rt_watch = Arc::clone(&rt);
        thread::spawn(move || loop {
            thread::sleep(Duration::from_secs(2));
            let running = is_gx_sim3_running();
            if let Ok(mut e) = rt_watch.env.lock() {
                e.gx_sim3_running = running;
            }
            if !running {
                let mx_on = rt_watch.state.lock().map(|s| s.mx_bridge_active).unwrap_or(false);
                if mx_on {
                    rt_watch.stop_mx_bridge();
                    if let Ok(mut s) = rt_watch.state.lock() {
                        s.mx_last_msg = "GX Simulator3 ปิดการจำลองแล้ว (Offline)".to_string();
                    }
                }
            }
        });

        // Auto-connect MX Component Bridge on startup if GX Simulator3 & MX Component are already ready
        let rt_auto = Arc::clone(&rt);
        thread::spawn(move || {
            thread::sleep(Duration::from_millis(600));
            let ready = rt_auto
                .env
                .lock()
                .map(|e| e.gx_sim3_running && e.mx_component)
                .unwrap_or(false);
            if ready {
                let _ = rt_auto.start_mx_bridge(1);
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

    pub fn stop_mx_bridge(&self) {
        if let Ok(mut g) = self.mx_stop_flag.lock() {
            if let Some(flag) = g.take() {
                flag.store(true, Ordering::Relaxed);
            }
        }
        if let Ok(mut s) = self.state.lock() {
            s.mx_bridge_active = false;
            s.mx_connected = false;
            s.mx_last_msg = "หยุดการเชื่อมต่อ MX Component แล้ว".to_string();
        }
    }

    pub fn start_mx_bridge(&self, station: i32) -> Result<String, String> {
        self.stop_mx_bridge();
        thread::sleep(Duration::from_millis(80));

        let env = self.rescan_env();
        if !env.mx_component {
            return Err("ไม่พบ MX Component บนเครื่องนี้ (กรุณาติดตั้ง MX Component ก่อน)".to_string());
        }

        // Choose 32-bit PowerShell for 32-bit ActUtlType.ActUtlType, or 64-bit for ActUtlType64
        let is_64 = env.mx_prog_id.contains("64");
        let ps_exe = if is_64 {
            r"C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe"
        } else {
            r"C:\Windows\SysWOW64\WindowsPowerShell\v1.0\powershell.exe"
        };
        let prog_id = if is_64 {
            "ActUtlType64.ActUtlType64"
        } else {
            "ActUtlType.ActUtlType"
        };

        let ps_script = format!(
r#"$ErrorActionPreference = 'Stop'
try {{
  $plc = New-Object -ComObject '{prog_id}'
  $plc.ActLogicalStationNumber = {station}
  $rc = $plc.Open()
  if ($rc -ne 0) {{
    [Console]::Out.WriteLine(('ERR:Open ล้มเหลว (0x{{0:X8}}) — กรุณาเปิด GX Simulator3 ให้ขึ้น RUN และเช็ค Logical Station {station}' -f $rc))
    [Console]::Out.Flush()
    exit 1
  }}
  [Console]::Out.WriteLine('READY')
  [Console]::Out.Flush()
  $prevX = @(-1,-1,-1,-1,-1,-1,-1,-1)
  $prevD100 = -999999
  while (($line = [Console]::In.ReadLine()) -ne $null) {{
    if ($line -eq 'QUIT') {{ break }}
    $parts = $line.Split('|')
    $ins = $parts[0].Split(',')
    if ($ins.Length -ge 9) {{
      for ($i = 0; $i -lt 8; $i++) {{
        $v = [int]$ins[$i]
        if ($v -ne $prevX[$i]) {{
          $plc.SetDevice(('X' + $i), $v) | Out-Null
          $prevX[$i] = $v
        }}
      }}
      $d100 = [int]$ins[8]
      if ($d100 -ne $prevD100) {{
        $plc.SetDevice('D100', $d100) | Out-Null
        $prevD100 = $d100
      }}
    }}
    if ($parts.Length -ge 2 -and $parts[1].Length -gt 0) {{
      foreach ($kv in $parts[1].Split(';')) {{
        $p = $kv.Split('=')
        if ($p.Length -eq 2) {{
          $plc.SetDevice($p[0], [int]$p[1]) | Out-Null
        }}
      }}
    }}
    $outs = New-Object System.Collections.Generic.List[string]
    $readErr = 0
    for ($i = 0; $i -lt 8; $i++) {{
      $vy = 0
      $rcY = $plc.GetDevice(('Y' + $i), [ref]$vy)
      if ($rcY -ne 0) {{ $readErr = $rcY; break }}
      $outs.Add([string]$vy)
    }}
    if ($readErr -ne 0) {{
      [Console]::Out.WriteLine(('ERR:GX Simulator3 ตัดการเชื่อมต่อ (0x{{0:X8}})' -f $readErr))
      [Console]::Out.Flush()
      break
    }}
    $vd200 = 0; $plc.GetDevice('D200', [ref]$vd200) | Out-Null
    $outs.Add([string]$vd200)
    $vd0 = 0; $plc.GetDevice('D0', [ref]$vd0) | Out-Null
    $outs.Add([string]$vd0)
    [Console]::Out.WriteLine('OK:' + ($outs -join ','))
    [Console]::Out.Flush()
  }}
  $plc.Close() | Out-Null
}} catch {{
  [Console]::Out.WriteLine('ERR:' + $_.Exception.Message)
  [Console]::Out.Flush()
  exit 1
}}"#,
            prog_id = prog_id,
            station = station
        );

        let encoded = encode_utf16le_base64(&ps_script);
        let mut child = Command::new(ps_exe)
            .args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-EncodedCommand", &encoded])
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| format!("ไม่สามารถเริ่ม MX Worker ได้: {}", e))?;

        let mut child_stdin = child.stdin.take().ok_or("MX Worker stdin error")?;
        let child_stdout = child.stdout.take().ok_or("MX Worker stdout error")?;
        let mut reader = BufReader::new(child_stdout);

        let mut first_line = String::new();
        reader
            .read_line(&mut first_line)
            .map_err(|e| format!("อ่านผลจาก MX Component ไม่ได้: {}", e))?;
        let first_trim = first_line.trim();
        if first_trim != "READY" {
            let _ = child.kill();
            let err_txt = first_trim.strip_prefix("ERR:").unwrap_or(first_trim);
            let msg = if err_txt.is_empty() {
                "ไม่สามารถเปิด MX Component ได้ (ตรวจสอบว่าเปิด GX Simulator3 RUN แล้ว)".to_string()
            } else {
                err_txt.to_string()
            };
            if let Ok(mut s) = self.state.lock() {
                s.mx_bridge_active = false;
                s.mx_connected = false;
                s.mx_last_msg = msg.clone();
            }
            return Err(msg);
        }

        let flag = Arc::new(AtomicBool::new(false));
        let flag_clone = Arc::clone(&flag);
        let st_clone = Arc::clone(&self.state);
        if let Ok(mut g) = self.mx_stop_flag.lock() {
            *g = Some(flag);
        }
        if let Ok(mut s) = self.state.lock() {
            s.mx_bridge_active = true;
            s.mx_connected = true;
            s.mx_station = station;
            s.auto_demo_prog = false; // Hand control over to GX Simulator3 Ladder!
            s.mx_sync_count = 0;
            s.mx_last_msg = format!("เชื่อมต่อ GX Simulator3 (Station {}) สำเร็จ!", station);
        }

        thread::spawn(move || {
            let mut resp_line = String::new();
            while !flag_clone.load(Ordering::Relaxed) {
                let (x_str, extra_str) = {
                    if let Ok(mut s) = st_clone.lock() {
                        let mut xs = Vec::with_capacity(9);
                        for i in 0..8 {
                            xs.push(if s.get_bit(0x9C, i) { "1" } else { "0" }.to_string());
                        }
                        xs.push(s.get_word(0xA8, 100).to_string());
                        let extras: Vec<String> = s
                            .mx_pending_writes
                            .drain(..)
                            .map(|(a, v)| format!("{}={}", a, v))
                            .collect();
                        (xs.join(","), extras.join(";"))
                    } else {
                        break;
                    }
                };

                let cmd = format!("{}|{}\n", x_str, extra_str);
                if child_stdin.write_all(cmd.as_bytes()).is_err() || child_stdin.flush().is_err() {
                    break;
                }

                resp_line.clear();
                match reader.read_line(&mut resp_line) {
                    Ok(0) | Err(_) => break,
                    Ok(_) => {
                        let t = resp_line.trim();
                        if let Some(csv) = t.strip_prefix("OK:") {
                            let vals: Vec<i32> = csv
                                .split(',')
                                .map(|v| v.trim().parse::<i32>().unwrap_or(0))
                                .collect();
                            if vals.len() >= 10 {
                                if let Ok(mut s) = st_clone.lock() {
                                    for i in 0..8 {
                                        s.set_bit(0x9D, i as u32, vals[i] != 0);
                                    }
                                    s.set_word(0xA8, 200, vals[8] as i16);
                                    s.set_word(0xA8, 0, vals[9] as i16);
                                    s.mx_sync_count += 1;
                                    s.mx_connected = true;
                                }
                            }
                        } else if let Some(err) = t.strip_prefix("ERR:") {
                            if let Ok(mut s) = st_clone.lock() {
                                s.mx_connected = false;
                                s.mx_last_msg = err.to_string();
                            }
                            break;
                        }
                    }
                }
                thread::sleep(Duration::from_millis(30));
            }
            let _ = child_stdin.write_all(b"QUIT\n");
            let _ = child_stdin.flush();
            let _ = child.kill();
            let _ = child.wait();
            if let Ok(mut s) = st_clone.lock() {
                s.mx_bridge_active = false;
                s.mx_connected = false;
            }
        });

        Ok(format!(
            "เชื่อมต่อ GX Simulator3 ผ่าน MX Component (Logical Station {}) สำเร็จ! พร้อมรับ Ladder สด",
            station
        ))
    }
}

fn encode_utf16le_base64(s: &str) -> String {
    let mut bytes = Vec::with_capacity(s.len() * 2);
    for u in s.encode_utf16() {
        bytes.extend_from_slice(&u.to_le_bytes());
    }
    const TBL: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity((bytes.len() + 2) / 3 * 4);
    let mut i = 0;
    while i < bytes.len() {
        let b0 = bytes[i] as u32;
        let b1 = if i + 1 < bytes.len() { bytes[i + 1] as u32 } else { 0 };
        let b2 = if i + 2 < bytes.len() { bytes[i + 2] as u32 } else { 0 };
        let n = (b0 << 16) | (b1 << 8) | b2;
        out.push(TBL[((n >> 18) & 63) as usize] as char);
        out.push(TBL[((n >> 12) & 63) as usize] as char);
        out.push(if i + 1 < bytes.len() { TBL[((n >> 6) & 63) as usize] as char } else { '=' });
        out.push(if i + 2 < bytes.len() { TBL[(n & 63) as usize] as char } else { '=' });
        i += 3;
    }
    out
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
                            let addr = head + i as u32;
                            let prev = s.get_bit(dev_code, addr);
                            s.set_bit(dev_code, addr, v);
                            if (dev_code != 0x9C || addr >= 8) && prev != v {
                                if let Some(mx_name) = slmp_dev_to_mx_name(dev_code, addr) {
                                    s.queue_mx_write(mx_name, if v { 1 } else { 0 });
                                }
                            }
                        }
                    } else {
                        for i in 0..count {
                            if i * 2 + 1 < payload.len() {
                                let w = i16::from_le_bytes([payload[i * 2], payload[i * 2 + 1]]);
                                let addr = head + i as u32;
                                let prev = s.get_word(dev_code, addr);
                                s.set_word(dev_code, addr, w);
                                if (dev_code != 0xA8 || addr != 100) && prev != w {
                                    if let Some(mx_name) = slmp_dev_to_mx_name(dev_code, addr) {
                                        s.queue_mx_write(mx_name, w as i32);
                                    }
                                }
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

fn slmp_dev_to_mx_name(code: u8, addr: u32) -> Option<String> {
    match code {
        0x9C => Some(format!("X{:o}", addr)),
        0x9D => Some(format!("Y{:o}", addr)),
        0x90 => Some(format!("M{}", addr)),
        0xA8 => Some(format!("D{}", addr)),
        0xC1 => Some(format!("T{}", addr)),
        0xC4 => Some(format!("C{}", addr)),
        _ => None,
    }
}

pub fn is_gx_sim3_running() -> bool {
    if let Ok(out) = Command::new("tasklist")
        .args(["/NH", "/FI", "IMAGENAME eq FSimRun3.exe"])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
    {
        let txt = String::from_utf8_lossy(&out.stdout);
        if txt.to_ascii_lowercase().contains("fsimrun3.exe") {
            return true;
        }
    }
    if let Ok(out) = Command::new("tasklist")
        .args(["/NH", "/FI", "IMAGENAME eq FSim3Dlg.exe"])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
    {
        let txt = String::from_utf8_lossy(&out.stdout);
        if txt.to_ascii_lowercase().contains("fsim3dlg.exe") {
            return true;
        }
    }
    false
}

pub fn detect_melsoft_env() -> EnvDetect {
    let gx3 = std::path::Path::new(r"C:\Program Files (x86)\MELSOFT\GPPW3").exists()
        || std::path::Path::new(r"C:\Program Files\MELSOFT\GPPW3").exists();
    let mut gx_sim3_running = false;
    let mut mx_prog_id = String::new();

    let ps = r#"
$sim = Get-Process -Name "*FSimRun*","*FSim3*","*GXSim*","*SimManager*" -ErrorAction SilentlyContinue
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
