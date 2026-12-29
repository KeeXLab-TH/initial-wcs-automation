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
    pub cpu_model: String,
    pub auto_demo_prog: bool,
    pub bind_ip: String,
    pub bind_port: u16,
    pub slmp_running: bool,
    pub modbus_running: bool,
    pub active_clients: usize,
    pub total_packets: u64,
    pub scan_count: u64,
    pub started: Instant,
    pub mx_bridge_active: bool,
    pub mx_connected: bool,
    pub mx_manual_stop: bool,
    pub mx_station: i32,
    pub mx_last_msg: String,
    pub mx_sync_count: u64,
    pub mx_pending_writes: Vec<(String, i32)>,
    pub mx_watch_reads: Vec<(u8, u32, bool)>,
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
            cpu_model: "FX5U".to_string(),
            auto_demo_prog: false,
            bind_ip: "127.0.0.10".to_string(),
            bind_port: 5010,
            slmp_running: false,
            modbus_running: false,
            active_clients: 0,
            total_packets: 0,
            scan_count: 0,
            started: Instant::now(),
            mx_bridge_active: false,
            mx_connected: false,
            mx_manual_stop: false,
            mx_station: 1,
            mx_last_msg: "ยังไม่ได้เชื่อมต่อ MX Component".to_string(),
            mx_sync_count: 0,
            mx_pending_writes: Vec::new(),
            mx_watch_reads: Vec::new(),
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

    pub fn watch_mx_read(&mut self, code: u8, addr: u32, is_word_block: bool) {
        // Align bit-word reads to 16-bit boundary so K4M0 / K4M16 / K4Y0 work cleanly
        let norm_addr = if is_bit_device_code(code) && is_word_block {
            (addr / 16) * 16
        } else {
            addr
        };
        let entry = (code, norm_addr, is_word_block);
        if !self.mx_watch_reads.contains(&entry) {
            self.mx_watch_reads.push(entry);
            if self.mx_watch_reads.len() > 36 {
                self.mx_watch_reads.remove(0);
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
        // Instant 0ms startup: only pure filesystem check on main thread; run PowerShell scan in background!
        let gx3 = std::path::Path::new(r"C:\Program Files (x86)\MELSOFT\GPPW3").exists()
            || std::path::Path::new(r"C:\Program Files\MELSOFT\GPPW3").exists();
        let rt = Arc::new(Self {
            state: Arc::new(Mutex::new(SoftPlcState::new())),
            stop_flag: Mutex::new(None),
            mx_stop_flag: Mutex::new(None),
            env: Mutex::new(EnvDetect {
                gx_works3: gx3,
                gx_sim3_running: false,
                mx_component: false,
                mx_prog_id: String::new(),
            }),
        });

        // Background async MELSOFT / MX Component scan + auto-connect (zero startup delay!)
        let rt_init = Arc::clone(&rt);
        thread::spawn(move || {
            let fresh = rt_init.rescan_env();
            if fresh.gx_sim3_running && fresh.mx_component {
                let _ = rt_init.start_mx_bridge(1);
            }
        });

        // 10 ms deterministic SoftPLC scan cycle thread
        let st = Arc::clone(&rt.state);
        thread::spawn(move || loop {
            thread::sleep(Duration::from_millis(10));
            if let Ok(mut guard) = st.lock() {
                guard.step_scan(10);
            }
        });

        // 2-second lightweight GX Simulator3 process watcher (real-time online/offline + auto-reconnect!)
        let rt_watch = Arc::clone(&rt);
        thread::spawn(move || loop {
            thread::sleep(Duration::from_secs(2));
            let running = is_gx_sim3_running();
            let has_mx = if let Ok(mut e) = rt_watch.env.lock() {
                e.gx_sim3_running = running;
                e.mx_component
            } else {
                false
            };
            if !running {
                let mx_on = rt_watch.state.lock().map(|s| s.mx_bridge_active).unwrap_or(false);
                if mx_on {
                    rt_watch.stop_mx_bridge_internal(false);
                    if let Ok(mut s) = rt_watch.state.lock() {
                        s.mx_last_msg = "GX Simulator3 ปิดการจำลองแล้ว (Offline)".to_string();
                    }
                }
            } else if has_mx {
                let (mx_on, manual_stop, stn) = rt_watch
                    .state
                    .lock()
                    .map(|s| (s.mx_bridge_active, s.mx_manual_stop, s.mx_station))
                    .unwrap_or((true, true, 1));
                if !mx_on && !manual_stop {
                    let _ = rt_watch.start_mx_bridge(stn);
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

        // Also start lightweight Modbus TCP Server on port 502 (for FactoryTalk Optix / Ignition / SCADA)
        let mb_addr = format!("{}:502", if bind_addr.starts_with("0.0.0.0:") { "0.0.0.0" } else { bind_addr.split(':').next().unwrap_or("127.0.0.10") });
        if let Ok(mb_listener) = TcpListener::bind(&mb_addr) {
            let _ = mb_listener.set_nonblocking(true);
            let mb_flag = self.stop_flag.lock().ok().and_then(|g| g.clone());
            let mb_state = Arc::clone(&self.state);
            if let Ok(mut s) = self.state.lock() {
                s.modbus_running = true;
            }
            if let Some(mf) = mb_flag {
                thread::spawn(move || {
                    while !mf.load(Ordering::Relaxed) {
                        match mb_listener.accept() {
                            Ok((stream, _)) => {
                                let st = Arc::clone(&mb_state);
                                let sf = Arc::clone(&mf);
                                thread::spawn(move || handle_modbus_client(stream, st, sf));
                            }
                            Err(ref e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                                thread::sleep(Duration::from_millis(30));
                            }
                            Err(_) => break,
                        }
                    }
                    if let Ok(mut s) = mb_state.lock() {
                        s.modbus_running = false;
                    }
                });
            }
        }

        Ok(format!("เปิด Virtual FX5U (SLMP 3E {} + Modbus TCP :502) สำเร็จ!", bind_addr))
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
        self.stop_mx_bridge_internal(true);
    }

    pub fn stop_mx_bridge_internal(&self, manual: bool) {
        if let Ok(mut g) = self.mx_stop_flag.lock() {
            if let Some(flag) = g.take() {
                flag.store(true, Ordering::Relaxed);
            }
        }
        if let Ok(mut s) = self.state.lock() {
            s.mx_bridge_active = false;
            s.mx_connected = false;
            if manual {
                s.mx_manual_stop = true;
            }
            s.mx_last_msg = "หยุดการเชื่อมต่อ MX Component แล้ว".to_string();
        }
    }

    pub fn start_mx_bridge(&self, station: i32) -> Result<String, String> {
        self.stop_mx_bridge_internal(false);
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
  $prevX = @(-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1)
  $prevD100 = -999999
  while (($line = [Console]::In.ReadLine()) -ne $null) {{
    if ($line -eq 'QUIT') {{ break }}
    $parts = $line.Split('|')
    $ins = $parts[0].Split(',')
    if ($ins.Length -ge 17) {{
      for ($i = 0; $i -lt 16; $i++) {{
        $v = [int]$ins[$i]
        if ($v -ne $prevX[$i]) {{
          $xName = if ($i -lt 8) {{ 'X' + $i }} else {{ 'X1' + ($i - 8) }}
          $plc.SetDevice($xName, $v) | Out-Null
          $prevX[$i] = $v
        }}
      }}
      $d100 = [int]$ins[16]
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
    $vyPack = 0
    $rcY = $plc.GetDevice('K4Y0', [ref]$vyPack)
    if ($rcY -ne 0) {{
      [Console]::Out.WriteLine(('ERR:GX Simulator3 ตัดการเชื่อมต่อ (0x{{0:X8}})' -f $rcY))
      [Console]::Out.Flush()
      break
    }}
    $outs.Add([string]$vyPack)
    $vd200 = 0; $plc.GetDevice('D200', [ref]$vd200) | Out-Null
    $outs.Add([string]$vd200)
    $vd0 = 0; $plc.GetDevice('D0', [ref]$vd0) | Out-Null
    $outs.Add([string]$vd0)
    $dynOuts = New-Object System.Collections.Generic.List[string]
    if ($parts.Length -ge 3 -and $parts[2].Length -gt 0) {{
      foreach ($dev in $parts[2].Split(';')) {{
        if ($dev.Length -gt 0) {{
          $dv = 0
          $plc.GetDevice($dev, [ref]$dv) | Out-Null
          $dynOuts.Add([string]$dv)
        }}
      }}
    }}
    [Console]::Out.WriteLine('OK:' + ($outs -join ',') + '|' + ($dynOuts -join ','))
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
            s.mx_manual_stop = false;
            s.mx_station = station;
            s.auto_demo_prog = false; // Hand control over to GX Simulator3 Ladder!
            s.mx_sync_count = 0;
            s.mx_last_msg = format!("เชื่อมต่อ GX Simulator3 (Station {}) สำเร็จ!", station);
        }

        thread::spawn(move || {
            let mut resp_line = String::new();
            while !flag_clone.load(Ordering::Relaxed) {
                let (x_str, extra_str, dyn_specs, dyn_str) = {
                    if let Ok(mut s) = st_clone.lock() {
                        let mut xs = Vec::with_capacity(17);
                        for i in 0..16 {
                            xs.push(if s.get_bit(0x9C, i) { "1" } else { "0" }.to_string());
                        }
                        xs.push(s.get_word(0xA8, 100).to_string());
                        // Pulse-safe drain: emit at most 1 transition per device per tick
                        // so rapid momentary press (1 -> 0) is guaranteed to hold for at least 1 GX Simulator3 scan!
                        let mut batch_now: Vec<String> = Vec::new();
                        let mut seen_devs: Vec<String> = Vec::new();
                        let mut remaining: Vec<(String, i32)> = Vec::new();
                        for (a, v) in s.mx_pending_writes.drain(..) {
                            if seen_devs.contains(&a) {
                                remaining.push((a, v));
                            } else {
                                seen_devs.push(a.clone());
                                batch_now.push(format!("{}={}", a, v));
                            }
                        }
                        s.mx_pending_writes = remaining;
                        let extras = batch_now;
                        let specs = s.mx_watch_reads.clone();
                        let dnames: Vec<String> = specs
                            .iter()
                            .filter_map(|&(code, addr, is_wb)| {
                                if is_bit_device_code(code) && is_wb {
                                    slmp_dev_to_mx_name(code, addr).map(|n| format!("K4{}", n))
                                } else {
                                    slmp_dev_to_mx_name(code, addr)
                                }
                            })
                            .collect();
                        (xs.join(","), extras.join(";"), specs, dnames.join(";"))
                    } else {
                        break;
                    }
                };

                let cmd = format!("{}|{}|{}\n", x_str, extra_str, dyn_str);
                if child_stdin.write_all(cmd.as_bytes()).is_err() || child_stdin.flush().is_err() {
                    break;
                }

                resp_line.clear();
                match reader.read_line(&mut resp_line) {
                    Ok(0) | Err(_) => break,
                    Ok(_) => {
                        let t = resp_line.trim();
                        if let Some(rest) = t.strip_prefix("OK:") {
                            let mut segs = rest.split('|');
                            let base_csv = segs.next().unwrap_or("");
                            let dyn_csv = segs.next().unwrap_or("");
                            let vals: Vec<i32> = base_csv
                                .split(',')
                                .map(|v| v.trim().parse::<i32>().unwrap_or(0))
                                .collect();
                            if vals.len() >= 3 {
                                if let Ok(mut s) = st_clone.lock() {
                                    let y_pack = vals[0] as u16;
                                    for i in 0..16 {
                                        s.set_bit(0x9D, i as u32, ((y_pack >> i) & 1) != 0);
                                    }
                                    s.set_word(0xA8, 200, vals[1] as i16);
                                    s.set_word(0xA8, 0, vals[2] as i16);
                                    if !dyn_csv.is_empty() {
                                        let dvals: Vec<i32> = dyn_csv
                                            .split(',')
                                            .map(|v| v.trim().parse::<i32>().unwrap_or(0))
                                            .collect();
                                        for (idx, &(code, addr, is_wb)) in dyn_specs.iter().enumerate() {
                                            if let Some(&v) = dvals.get(idx) {
                                                if is_bit_device_code(code) && is_wb {
                                                    let uw = v as u16;
                                                    for b in 0..16 {
                                                        s.set_bit(code, addr + b, ((uw >> b) & 1) != 0);
                                                    }
                                                } else if is_bit_device_code(code) {
                                                    s.set_bit(code, addr, v != 0);
                                                } else {
                                                    s.set_word(code, addr, v as i16);
                                                }
                                            }
                                        }
                                    }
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
                // Fast low-latency sleep: wake up immediately if a new HMI/SCADA write arrives
                // (or hold 14ms when a pulse separation is pending so GX Simulator3 catches the rising edge!)
                let has_deferred = st_clone
                    .lock()
                    .map(|s| !s.mx_pending_writes.is_empty())
                    .unwrap_or(false);
                if has_deferred {
                    thread::sleep(Duration::from_millis(14));
                } else {
                    for _ in 0..5 {
                        thread::sleep(Duration::from_millis(2));
                        if flag_clone.load(Ordering::Relaxed) { break; }
                        let urgent = st_clone
                            .lock()
                            .map(|s| !s.mx_pending_writes.is_empty())
                            .unwrap_or(false);
                        if urgent { break; }
                    }
                }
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

    let mut first2 = [0u8; 2];
    while !stop_flag.load(Ordering::Relaxed) {
        match stream.read_exact(&mut first2) {
            Ok(_) => {}
            Err(ref e) if e.kind() == std::io::ErrorKind::WouldBlock || e.kind() == std::io::ErrorKind::TimedOut => {
                continue;
            }
            Err(_) => break,
        }

        // ===== AUTO-DETECT MC PROTOCOL 1E BINARY (used by FactoryTalk Optix MELSEC FX3U driver!) =====
        if first2[0] != 0x50 {
            if !handle_mc1e_frame(&mut stream, first2, &state) {
                break;
            }
            continue;
        }
        if first2[1] != 0x00 {
            break;
        }

        // ===== MC PROTOCOL / SLMP 3E BINARY (0x50 0x00) =====
        let mut hdr_rest = [0u8; 7];
        if stream.read_exact(&mut hdr_rest).is_err() {
            break;
        }
        let req_len = u16::from_le_bytes([hdr_rest[5], hdr_rest[6]]) as usize;
        if req_len < 6 || req_len > 8192 {
            break;
        }
        let mut body = vec![0u8; req_len];
        if stream.read_exact(&mut body).is_err() {
            break;
        }

        let cmd = u16::from_le_bytes([body[2], body[3]]);
        let subcmd = u16::from_le_bytes([body[4], body[5]]);
        let is_bit = (subcmd & 0x0001) != 0;

        let mut resp_data: Vec<u8> = Vec::new();
        let mut end_code: u16 = 0x0000;

        if let Ok(mut s) = state.lock() {
            s.total_packets += 1;
            match cmd {
                // 0x0101: Read CPU Type Name (responds with currently selected Mitsubishi model!)
                0x0101 => {
                    let (label, code): (&[u8; 16], u16) = match s.cpu_model.as_str() {
                        "FX5UC" => (b"FX5UC-32MT/D    ", 0x4A02),
                        "FX3U" => (b"FX3U-32MT/ES    ", 0x0206),
                        "R04CPU" => (b"R04CPU          ", 0x4801),
                        "R08CPU" => (b"R08CPU          ", 0x4802),
                        "Q03UDECPU" => (b"Q03UDECPU       ", 0x0212),
                        _ => (b"FX5U-32MT/ES    ", 0x4A01),
                    };
                    resp_data.extend_from_slice(label);
                    resp_data.extend_from_slice(&code.to_le_bytes());
                }
                // 0x0619: Loopback Self-Test
                0x0619 => {
                    if body.len() > 6 {
                        resp_data.extend_from_slice(&body[6..]);
                    }
                }
                // 0x0401: Batch Read (supports both bit-unit and 16-bit word-packed bit devices for SCADA!)
                0x0401 if body.len() >= 12 => {
                    let head = (body[6] as u32) | ((body[7] as u32) << 8) | ((body[8] as u32) << 16);
                    let dev_code = body[9];
                    let count = u16::from_le_bytes([body[10], body[11]]) as usize;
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
                    } else if is_bit_device_code(dev_code) {
                        // 16-bit word-packed read of X/Y/M/L/B/SM (used heavily by Optix Studio & Ignition)
                        resp_data = Vec::with_capacity(count * 2);
                        for i in 0..count {
                            let mut w: u16 = 0;
                            let base = head + (i as u32) * 16;
                            for b in 0..16 {
                                if s.get_bit(dev_code, base + b) {
                                    w |= 1u16 << b;
                                }
                            }
                            resp_data.extend_from_slice(&w.to_le_bytes());
                        }
                    } else {
                        resp_data = Vec::with_capacity(count * 2);
                        for i in 0..count {
                            let w = s.get_word(dev_code, head + i as u32);
                            resp_data.extend_from_slice(&w.to_le_bytes());
                        }
                    }
                }
                // 0x0403: Random Read (Word + DWord list — used by SCADA multi-tag polling)
                0x0403 if body.len() >= 8 => {
                    let word_cnt = body[6] as usize;
                    let dword_cnt = body[7] as usize;
                    let mut off = 8usize;
                    for _ in 0..word_cnt {
                        if off + 4 > body.len() { break; }
                        let addr = (body[off] as u32) | ((body[off + 1] as u32) << 8) | ((body[off + 2] as u32) << 16);
                        let code = body[off + 3];
                        off += 4;
                        let w = read_slmp_word(&s, code, addr);
                        resp_data.extend_from_slice(&w.to_le_bytes());
                    }
                    for _ in 0..dword_cnt {
                        if off + 4 > body.len() { break; }
                        let addr = (body[off] as u32) | ((body[off + 1] as u32) << 8) | ((body[off + 2] as u32) << 16);
                        let code = body[off + 3];
                        off += 4;
                        let w0 = read_slmp_word(&s, code, addr);
                        let w1 = read_slmp_word(&s, code, addr + 1);
                        resp_data.extend_from_slice(&w0.to_le_bytes());
                        resp_data.extend_from_slice(&w1.to_le_bytes());
                    }
                }
                // 0x1401: Batch Write (bit-unit, word-packed bit devices, and word devices)
                0x1401 if body.len() >= 12 => {
                    let head = (body[6] as u32) | ((body[7] as u32) << 8) | ((body[8] as u32) << 16);
                    let dev_code = body[9];
                    let count = u16::from_le_bytes([body[10], body[11]]) as usize;
                    let payload = &body[12..];
                    if is_bit {
                        for i in 0..count {
                            let b = *payload.get(i / 2).unwrap_or(&0);
                            let v = if i % 2 == 0 { (b & 0x10) != 0 } else { (b & 0x01) != 0 };
                            let addr = head + i as u32;
                            write_slmp_bit(&mut s, dev_code, addr, v);
                        }
                    } else if is_bit_device_code(dev_code) {
                        for i in 0..count {
                            if i * 2 + 1 < payload.len() {
                                let w = u16::from_le_bytes([payload[i * 2], payload[i * 2 + 1]]);
                                let base = head + (i as u32) * 16;
                                for b in 0..16 {
                                    write_slmp_bit(&mut s, dev_code, base + b, ((w >> b) & 1) != 0);
                                }
                            }
                        }
                    } else {
                        for i in 0..count {
                            if i * 2 + 1 < payload.len() {
                                let w = i16::from_le_bytes([payload[i * 2], payload[i * 2 + 1]]);
                                write_slmp_word(&mut s, dev_code, head + i as u32, w);
                            }
                        }
                    }
                }
                // 0x1402: Random Write (Bit or Word/DWord — used by Optix Studio / SCADA tag writes)
                0x1402 if body.len() >= 8 => {
                    if is_bit {
                        let cnt = body[6] as usize;
                        let mut off = 7usize;
                        for _ in 0..cnt {
                            if off + 5 > body.len() { break; }
                            let addr = (body[off] as u32) | ((body[off + 1] as u32) << 8) | ((body[off + 2] as u32) << 16);
                            let code = body[off + 3];
                            let v = body[off + 4] != 0;
                            off += 5;
                            write_slmp_bit(&mut s, code, addr, v);
                        }
                    } else {
                        let word_cnt = body[6] as usize;
                        let dword_cnt = body[7] as usize;
                        let mut off = 8usize;
                        for _ in 0..word_cnt {
                            if off + 6 > body.len() { break; }
                            let addr = (body[off] as u32) | ((body[off + 1] as u32) << 8) | ((body[off + 2] as u32) << 16);
                            let code = body[off + 3];
                            let w = i16::from_le_bytes([body[off + 4], body[off + 5]]);
                            off += 6;
                            if is_bit_device_code(code) {
                                let uw = w as u16;
                                for b in 0..16 {
                                    write_slmp_bit(&mut s, code, addr + b, ((uw >> b) & 1) != 0);
                                }
                            } else {
                                write_slmp_word(&mut s, code, addr, w);
                            }
                        }
                        for _ in 0..dword_cnt {
                            if off + 8 > body.len() { break; }
                            let addr = (body[off] as u32) | ((body[off + 1] as u32) << 8) | ((body[off + 2] as u32) << 16);
                            let code = body[off + 3];
                            let w0 = i16::from_le_bytes([body[off + 4], body[off + 5]]);
                            let w1 = i16::from_le_bytes([body[off + 6], body[off + 7]]);
                            off += 8;
                            write_slmp_word(&mut s, code, addr, w0);
                            write_slmp_word(&mut s, code, addr + 1, w1);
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

fn map_mc1e_dev(b0: u8, b1: u8) -> u8 {
    match (b0, b1) {
        (0x20, 0x58) | (0x58, 0x20) => 0x9C, // X
        (0x20, 0x59) | (0x59, 0x20) => 0x9D, // Y
        (0x20, 0x4D) | (0x4D, 0x20) => 0x90, // M
        (0x20, 0x44) | (0x44, 0x20) => 0xA8, // D
        (0x20, 0x52) | (0x52, 0x20) => 0xAF, // R
        (0x20, 0x53) | (0x53, 0x20) => 0x98, // S
        (0x4E, 0x54) | (0x54, 0x4E) | (0x53, 0x54) | (0x54, 0x53) => 0xC1, // TN/TS
        (0x4E, 0x43) | (0x43, 0x4E) | (0x53, 0x43) | (0x43, 0x53) => 0xC4, // CN/CS
        _ => 0xA8,
    }
}

// Handles Mitsubishi MC Protocol 1E Binary frames (used by FactoryTalk Optix MELSEC FX3U Station!)
fn handle_mc1e_frame(stream: &mut TcpStream, first2: [u8; 2], state: &SharedSoftPlc) -> bool {
    let subhdr = first2[0];
    match subhdr {
        // 0x15: Read PLC Type Name (4-byte request: subhdr, pc_no, timer_lo, timer_hi)
        0x15 => {
            let mut timer = [0u8; 2];
            if stream.read_exact(&mut timer).is_err() { return false; }
            if let Ok(mut s) = state.lock() { s.total_packets += 1; }
            // 0x95 = response subheader, 0x00 = OK, 0xF3 0x00 = FX3U/FX5U CPU code
            stream.write_all(&[0x95, 0x00, 0xF3, 0x00]).is_ok()
        }
        // 0x16: Loopback Test
        0x16 => {
            let mut hdr = [0u8; 4]; // timer(2) + len(1) + pad(1)
            if stream.read_exact(&mut hdr).is_err() { return false; }
            let dlen = hdr[2] as usize;
            let mut data = vec![0u8; dlen];
            if dlen > 0 && stream.read_exact(&mut data).is_err() { return false; }
            if let Ok(mut s) = state.lock() { s.total_packets += 1; }
            let mut resp = vec![0x96, 0x00, hdr[2]];
            resp.extend_from_slice(&data);
            stream.write_all(&resp).is_ok()
        }
        // 0x00: Batch Read Bit | 0x01: Batch Read Word | 0x02: Batch Write Bit | 0x03: Batch Write Word
        0x00 | 0x01 | 0x02 | 0x03 => {
            let mut rest = [0u8; 10]; // timer(2) + head(4) + devcode(2) + count(1) + fixed(1)
            if stream.read_exact(&mut rest).is_err() { return false; }
            let head = u32::from_le_bytes([rest[2], rest[3], rest[4], rest[5]]);
            let dev_code = map_mc1e_dev(rest[6], rest[7]);
            let count = if rest[8] == 0 { 256usize } else { rest[8] as usize };

            let mut resp_data: Vec<u8> = Vec::new();
            match subhdr {
                0x00 => {
                    if let Ok(mut s) = state.lock() {
                        s.total_packets += 1;
                        resp_data = vec![0u8; (count + 1) / 2];
                        for i in 0..count {
                            let a = head + i as u32;
                            if dev_code != 0x9C { s.watch_mx_read(dev_code, a, true); }
                            if s.get_bit(dev_code, a) {
                                if i % 2 == 0 { resp_data[i / 2] |= 0x10; } else { resp_data[i / 2] |= 0x01; }
                            }
                        }
                    }
                }
                0x01 => {
                    if let Ok(mut s) = state.lock() {
                        s.total_packets += 1;
                        resp_data = Vec::with_capacity(count * 2);
                        for i in 0..count {
                            if is_bit_device_code(dev_code) {
                                let a = head + (i as u32) * 16;
                                if dev_code != 0x9C { s.watch_mx_read(dev_code, a, true); }
                                let w = read_slmp_word(&s, dev_code, a);
                                resp_data.extend_from_slice(&w.to_le_bytes());
                            } else {
                                let a = head + i as u32;
                                if dev_code != 0xA8 || (a != 0 && a != 100 && a != 200) {
                                    s.watch_mx_read(dev_code, a, false);
                                }
                                let w = s.get_word(dev_code, a);
                                resp_data.extend_from_slice(&w.to_le_bytes());
                            }
                        }
                    }
                }
                0x02 => {
                    let nbytes = (count + 1) / 2;
                    let mut payload = vec![0u8; nbytes];
                    if stream.read_exact(&mut payload).is_err() { return false; }
                    if let Ok(mut s) = state.lock() {
                        s.total_packets += 1;
                        for i in 0..count {
                            let b = payload[i / 2];
                            let v = if i % 2 == 0 { (b & 0x10) != 0 } else { (b & 0x01) != 0 };
                            write_slmp_bit(&mut s, dev_code, head + i as u32, v);
                        }
                    }
                }
                0x03 => {
                    let mut payload = vec![0u8; count * 2];
                    if stream.read_exact(&mut payload).is_err() { return false; }
                    if let Ok(mut s) = state.lock() {
                        s.total_packets += 1;
                        for i in 0..count {
                            let w = i16::from_le_bytes([payload[i * 2], payload[i * 2 + 1]]);
                            if is_bit_device_code(dev_code) {
                                let uw = w as u16;
                                let base = head + (i as u32) * 16;
                                for b in 0..16 {
                                    write_slmp_bit(&mut s, dev_code, base + b, ((uw >> b) & 1) != 0);
                                }
                            } else {
                                write_slmp_word(&mut s, dev_code, head + i as u32, w);
                            }
                        }
                    }
                }
                _ => {}
            }

            let mut resp = Vec::with_capacity(2 + resp_data.len());
            resp.push(subhdr | 0x80);
            resp.push(0x00); // End code OK
            resp.extend_from_slice(&resp_data);
            stream.write_all(&resp).is_ok()
        }
        _ => false,
    }
}

fn is_bit_device_code(code: u8) -> bool {
    matches!(code, 0x9C | 0x9D | 0x90 | 0x91 | 0x92 | 0xA0 | 0xC1 | 0xC4)
}

fn read_slmp_word(s: &SoftPlcState, code: u8, addr: u32) -> i16 {
    if is_bit_device_code(code) {
        let mut w: u16 = 0;
        for b in 0..16 {
            if s.get_bit(code, addr + b) {
                w |= 1u16 << b;
            }
        }
        w as i16
    } else {
        s.get_word(code, addr)
    }
}

fn write_slmp_bit(s: &mut SoftPlcState, dev_code: u8, addr: u32, v: bool) {
    s.set_bit(dev_code, addr, v);
    // Always forward explicit HMI/SCADA/Force writes to MX Bridge (never drop momentary 1->0 releases!)
    if dev_code != 0x9C || addr >= 8 {
        if let Some(mx_name) = slmp_dev_to_mx_name(dev_code, addr) {
            s.queue_mx_write(mx_name, if v { 1 } else { 0 });
        }
    }
}

fn write_slmp_word(s: &mut SoftPlcState, dev_code: u8, addr: u32, w: i16) {
    s.set_word(dev_code, addr, w);
    if dev_code != 0xA8 || addr != 100 {
        if let Some(mx_name) = slmp_dev_to_mx_name(dev_code, addr) {
            s.queue_mx_write(mx_name, w as i32);
        }
    }
}

// Lightweight Modbus TCP Server (Port 502) sharing the exact same FX5U SoftPLC memory
// Coils 0..=63 -> Y0..Y77 | Discrete Inputs 0..=63 -> X0..X77 | Holding/Input Regs 0..=999 -> D0..D999
fn handle_modbus_client(mut stream: TcpStream, state: SharedSoftPlc, stop_flag: Arc<AtomicBool>) {
    let _ = stream.set_nodelay(true);
    let _ = stream.set_read_timeout(Some(Duration::from_millis(500)));
    if let Ok(mut s) = state.lock() {
        s.active_clients += 1;
    }
    let mut mbap = [0u8; 7];
    while !stop_flag.load(Ordering::Relaxed) {
        match stream.read_exact(&mut mbap) {
            Ok(_) => {}
            Err(ref e) if e.kind() == std::io::ErrorKind::WouldBlock || e.kind() == std::io::ErrorKind::TimedOut => continue,
            Err(_) => break,
        }
        let len = u16::from_be_bytes([mbap[4], mbap[5]]) as usize;
        if len < 2 || len > 512 { break; }
        let mut pdu = vec![0u8; len - 1];
        if stream.read_exact(&mut pdu).is_err() { break; }
        let fc = pdu[0];
        let mut resp_pdu: Vec<u8> = Vec::new();

        if let Ok(mut s) = state.lock() {
            s.total_packets += 1;
            match fc {
                // FC 01: Read Coils (Y) | FC 02: Read Discrete Inputs (X)
                0x01 | 0x02 if pdu.len() >= 5 => {
                    let start = u16::from_be_bytes([pdu[1], pdu[2]]) as u32;
                    let qty = (u16::from_be_bytes([pdu[3], pdu[4]]) as usize).min(2000);
                    let dev = if fc == 0x01 { 0x9D } else { 0x9C };
                    let nbytes = (qty + 7) / 8;
                    resp_pdu.push(fc);
                    resp_pdu.push(nbytes as u8);
                    let mut packed = vec![0u8; nbytes];
                    for i in 0..qty {
                        if s.get_bit(dev, start + i as u32) {
                            packed[i / 8] |= 1u8 << (i % 8);
                        }
                    }
                    resp_pdu.extend_from_slice(&packed);
                }
                // FC 03: Read Holding Registers (D) | FC 04: Read Input Registers (D)
                0x03 | 0x04 if pdu.len() >= 5 => {
                    let start = u16::from_be_bytes([pdu[1], pdu[2]]) as u32;
                    let qty = (u16::from_be_bytes([pdu[3], pdu[4]]) as usize).min(125);
                    resp_pdu.push(fc);
                    resp_pdu.push((qty * 2) as u8);
                    for i in 0..qty {
                        let w = s.get_word(0xA8, start + i as u32);
                        resp_pdu.extend_from_slice(&w.to_be_bytes());
                    }
                }
                // FC 05: Write Single Coil (Y)
                0x05 if pdu.len() >= 5 => {
                    let addr = u16::from_be_bytes([pdu[1], pdu[2]]) as u32;
                    let val = u16::from_be_bytes([pdu[3], pdu[4]]) != 0;
                    write_slmp_bit(&mut s, 0x9D, addr, val);
                    resp_pdu.extend_from_slice(&pdu[..5]);
                }
                // FC 06: Write Single Holding Register (D)
                0x06 if pdu.len() >= 5 => {
                    let addr = u16::from_be_bytes([pdu[1], pdu[2]]) as u32;
                    let val = i16::from_be_bytes([pdu[3], pdu[4]]);
                    write_slmp_word(&mut s, 0xA8, addr, val);
                    resp_pdu.extend_from_slice(&pdu[..5]);
                }
                // FC 15: Write Multiple Coils (Y)
                0x0F if pdu.len() >= 6 => {
                    let start = u16::from_be_bytes([pdu[1], pdu[2]]) as u32;
                    let qty = u16::from_be_bytes([pdu[3], pdu[4]]) as usize;
                    let data = &pdu[6..];
                    for i in 0..qty {
                        let b = *data.get(i / 8).unwrap_or(&0);
                        write_slmp_bit(&mut s, 0x9D, start + i as u32, ((b >> (i % 8)) & 1) != 0);
                    }
                    resp_pdu.extend_from_slice(&pdu[..5]);
                }
                // FC 16: Write Multiple Holding Registers (D)
                0x10 if pdu.len() >= 6 => {
                    let start = u16::from_be_bytes([pdu[1], pdu[2]]) as u32;
                    let qty = u16::from_be_bytes([pdu[3], pdu[4]]) as usize;
                    let data = &pdu[6..];
                    for i in 0..qty {
                        if i * 2 + 1 < data.len() {
                            let w = i16::from_be_bytes([data[i * 2], data[i * 2 + 1]]);
                            write_slmp_word(&mut s, 0xA8, start + i as u32, w);
                        }
                    }
                    resp_pdu.extend_from_slice(&pdu[..5]);
                }
                _ => {
                    resp_pdu.push(fc | 0x80);
                    resp_pdu.push(0x01); // Illegal function
                }
            }
        }

        let mut out = Vec::with_capacity(7 + resp_pdu.len());
        out.extend_from_slice(&mbap[0..4]); // Tx ID + Protocol ID (0x0000)
        out.extend_from_slice(&((1 + resp_pdu.len()) as u16).to_be_bytes());
        out.push(mbap[6]); // Unit ID
        out.extend_from_slice(&resp_pdu);
        if stream.write_all(&out).is_err() { break; }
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
