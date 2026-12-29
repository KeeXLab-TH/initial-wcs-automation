// Host Machine Telemetry & Real-time Firestore Presence (gateway_devices/{machineId})
use std::os::windows::process::CommandExt;
use std::process::Command;
use std::sync::Arc;
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

const CREATE_NO_WINDOW: u32 = 0x08000000;
const FIRESTORE_DEVICES_URL: &str =
    "https://firestore.googleapis.com/v1/projects/initial-wcs-automation/databases/(default)/documents/gateway_devices";

#[derive(Clone)]
pub struct MachineInfo {
    pub machine_id: String,
    pub hostname: String,
    pub os_user: String,
    pub ip: String,
    pub mac: String,
    pub adapter: String,
    pub app_version: String,
}

fn json_esc(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for c in s.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            _ => out.push(c),
        }
    }
    out
}

fn sanitize_doc_id(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    for c in raw.chars() {
        if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
            out.push(c.to_ascii_lowercase());
        } else if c == ':' || c == '.' || c == ' ' {
            out.push('_');
        }
    }
    if out.is_empty() {
        "unknown_host".to_string()
    } else {
        out
    }
}

pub fn quick_machine_info(app_version: &str) -> MachineInfo {
    let hostname = std::env::var("COMPUTERNAME").unwrap_or_else(|_| "UNKNOWN-PC".to_string());
    let os_user = std::env::var("USERNAME").unwrap_or_else(|_| "User".to_string());
    MachineInfo {
        machine_id: sanitize_doc_id(&hostname),
        hostname,
        os_user,
        ip: "...".to_string(),
        mac: "...".to_string(),
        adapter: "Ethernet".to_string(),
        app_version: app_version.to_string(),
    }
}

pub fn collect_machine_info(app_version: &str) -> MachineInfo {
    let hostname = std::env::var("COMPUTERNAME").unwrap_or_else(|_| "UNKNOWN-PC".to_string());
    let os_user = std::env::var("USERNAME").unwrap_or_else(|_| "User".to_string());
    let mut ip = "—".to_string();
    let mut mac = "—".to_string();
    let mut adapter = "Ethernet".to_string();

    let ps = r#"
$ErrorActionPreference = 'SilentlyContinue'
$up = Get-NetAdapter | Where-Object { $_.Status -eq 'Up' -and $_.MacAddress }
$picked = $null
foreach ($a in $up) {
  $addr = Get-NetIPAddress -InterfaceIndex $a.ifIndex -AddressFamily IPv4 | Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' } | Select-Object -First 1
  if ($addr) {
    $isEth = $a.Name -match 'Ethernet' -or $a.InterfaceDescription -match 'Ethernet|Realtek|Intel.*Ethernet'
    if ($isEth -or -not $picked) {
      $picked = [PSCustomObject]@{ Name = $a.Name; IP = $addr.IPAddress; MAC = $a.MacAddress }
      if ($isEth) { break }
    }
  }
}
if ($picked) {
  Write-Output ("ADAPTER=" + $picked.Name)
  Write-Output ("IP=" + $picked.IP)
  Write-Output ("MAC=" + $picked.MAC)
}
"#;
    if let Ok(out) = Command::new("powershell")
        .args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", ps])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
    {
        let txt = String::from_utf8_lossy(&out.stdout);
        for line in txt.lines() {
            let l = line.trim();
            if let Some(v) = l.strip_prefix("ADAPTER=") {
                if !v.is_empty() { adapter = v.to_string(); }
            } else if let Some(v) = l.strip_prefix("IP=") {
                if !v.is_empty() { ip = v.to_string(); }
            } else if let Some(v) = l.strip_prefix("MAC=") {
                if !v.is_empty() { mac = v.replace('-', ":").to_ascii_uppercase(); }
            }
        }
    }

    let id_seed = if mac != "—" {
        format!("{}_{}", hostname, mac)
    } else {
        format!("{}_{}", hostname, ip)
    };
    let machine_id = sanitize_doc_id(&id_seed);

    MachineInfo {
        machine_id,
        hostname,
        os_user,
        ip,
        mac,
        adapter,
        app_version: app_version.to_string(),
    }
}

pub fn now_epoch_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

pub fn push_heartbeat(
    info: &MachineInfo,
    online: bool,
    softplc_running: bool,
    _plc_count: usize,
    _uptime_sec: u64,
) {
    // Always UPSERT 1 single compact document per PC (~240 bytes total — zero log bloat!)
    let url = format!("{}/{}", FIRESTORE_DEVICES_URL, info.machine_id);
    let now_ms = now_epoch_ms();
    let payload = format!(
        "{{\"fields\":{{\
            \"hostname\":{{\"stringValue\":\"{}\"}},\
            \"osUser\":{{\"stringValue\":\"{}\"}},\
            \"ip\":{{\"stringValue\":\"{}\"}},\
            \"mac\":{{\"stringValue\":\"{}\"}},\
            \"appVersion\":{{\"stringValue\":\"{}\"}},\
            \"online\":{{\"booleanValue\":{}}},\
            \"softPlcRunning\":{{\"booleanValue\":{}}},\
            \"lastSeenMs\":{{\"integerValue\":\"{}\"}}\
        }}}}",
        json_esc(&info.hostname),
        json_esc(&info.os_user),
        json_esc(&info.ip),
        json_esc(&info.mac),
        json_esc(&info.app_version),
        online,
        softplc_running,
        now_ms
    );

    let ps = format!(
        "$ErrorActionPreference='SilentlyContinue'; \
         [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12; \
         $b = [System.Text.Encoding]::UTF8.GetBytes('{}'); \
         Invoke-RestMethod -Uri '{}' -Method Patch -ContentType 'application/json; charset=utf-8' -Body $b -TimeoutSec 6 | Out-Null",
        payload.replace('\'', "''"),
        url.replace('\'', "''")
    );
    let _ = Command::new("powershell")
        .args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", &ps])
        .creation_flags(CREATE_NO_WINDOW)
        .output();
}

pub fn spawn_heartbeat_thread<F>(info: Arc<MachineInfo>, get_metrics: F)
where
    F: Fn() -> (bool, usize, u64) + Send + 'static,
{
    thread::spawn(move || {
        // Immediate initial online heartbeat
        let (sp_on, plc_cnt, up) = get_metrics();
        push_heartbeat(&info, true, sp_on, plc_cnt, up);
        loop {
            thread::sleep(Duration::from_secs(25));
            let (sp_on, plc_cnt, up) = get_metrics();
            push_heartbeat(&info, true, sp_on, plc_cnt, up);
        }
    });
}
