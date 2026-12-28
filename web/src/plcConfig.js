// Initial Gateways — Unified Multi-Vendor Industrial PLC & I/O Mapping Catalog
// Supports: Mitsubishi Electric (FX5U/iQ-R), Siemens (S7-1200/1500), Allen-Bradley (CompactLogix L1 & Micro800),
// OMRON (NX/NJ/CP2E), and CODESYS (V3.5 / Festo CECC / SoftPLC)

export const PLC_CONFIG_STORAGE_KEY = 'initial_wcs_plc_config_v1';
export const DEFAULT_GATEWAY_URL = 'http://127.0.0.1:18800';

export const PLC_VENDORS = [
  {
    id: 'mitsubishi',
    name: 'Mitsubishi Electric',
    short: 'MITSUBISHI',
    accent: '#dc2626',
    models: ['Mitsubishi FX5U', 'Mitsubishi FX5UC', 'Mitsubishi FX5UJ', 'Mitsubishi iQ-R'],
    protocols: [
      { id: 'slmp_3e_bin', label: 'SLMP / MC Protocol (3E Binary)', defaultPort: 5010 },
      { id: 'slmp_3e_ascii', label: 'SLMP / MC Protocol (3E ASCII)', defaultPort: 5010 },
      { id: 'modbus_tcp', label: 'Modbus TCP/IP', defaultPort: 502 },
    ],
    addressHint: 'X0, Y0, M0, D100, T0, C0',
    defaultIp: '192.168.3.10',
  },
  {
    id: 'siemens',
    name: 'Siemens SIMATIC',
    short: 'SIEMENS',
    accent: '#009999',
    models: ['Siemens S7-1200', 'Siemens S7-1500', 'Siemens ET200SP', 'Siemens S7-300'],
    protocols: [
      { id: 's7comm', label: 'S7comm (ISO-on-TCP / RFC1006)', defaultPort: 102 },
      { id: 'opc_ua', label: 'OPC UA (TCP)', defaultPort: 4840 },
      { id: 'modbus_tcp', label: 'Modbus TCP/IP', defaultPort: 502 },
    ],
    addressHint: 'I0.0, Q0.0, M0.0, DB1.DBW0, IW64, QW64',
    defaultIp: '192.168.0.1',
  },
  {
    id: 'ab_l1',
    name: 'Allen-Bradley CompactLogix L1',
    short: 'AB L1',
    accent: '#b91c1c',
    models: ['CompactLogix 5370 L1 (1769-L16ER)', 'CompactLogix 5370 L1 (1769-L18ER)', 'CompactLogix 5380', 'ControlLogix'],
    protocols: [
      { id: 'ethernet_ip', label: 'EtherNet/IP (CIP Tag)', defaultPort: 44818 },
      { id: 'modbus_tcp', label: 'Modbus TCP/IP', defaultPort: 502 },
    ],
    addressHint: 'Local:1:I.Data.0, Local:1:O.Data.0, Analog_In',
    defaultIp: '192.168.1.10',
  },
  {
    id: 'ab_micro800',
    name: 'Allen-Bradley Micro800',
    short: 'MICRO800',
    accent: '#c2410c',
    models: ['Micro820 (2080-LC20)', 'Micro850 (2080-LC50)', 'Micro870 (2080-LC70)'],
    protocols: [
      { id: 'ethernet_ip', label: 'EtherNet/IP (CIP Symbolic)', defaultPort: 44818 },
      { id: 'modbus_tcp', label: 'Modbus TCP/IP', defaultPort: 502 },
    ],
    addressHint: '_IO_EM_DI_00, _IO_EM_DO_00, _IO_EM_AI_00',
    defaultIp: '192.168.1.20',
  },
  {
    id: 'omron',
    name: 'OMRON SYSMAC',
    short: 'OMRON',
    accent: '#005eb8',
    models: ['OMRON NX1P2 / NX102', 'OMRON NJ501 / NJ301', 'OMRON CP2E / CP1L', 'OMRON CJ2M'],
    protocols: [
      { id: 'fins_tcp', label: 'OMRON FINS / TCP', defaultPort: 9600 },
      { id: 'fins_udp', label: 'OMRON FINS / UDP', defaultPort: 9600 },
      { id: 'ethernet_ip', label: 'EtherNet/IP (CIP)', defaultPort: 44818 },
      { id: 'modbus_tcp', label: 'Modbus TCP/IP', defaultPort: 502 },
    ],
    addressHint: 'CIO 0.00, CIO 100.00, W0.00, D100, T0, C0',
    defaultIp: '192.168.250.1',
  },
  {
    id: 'codesys',
    name: 'CODESYS',
    short: 'CODESYS',
    accent: '#4f46e5',
    models: ['CODESYS V3.5 SoftPLC', 'Festo CECC / CPX-CEC', 'CODESYS Control Win V3', 'CODESYS Raspberry Pi'],
    protocols: [
      { id: 'opc_ua', label: 'OPC UA (CODESYS Symbol)', defaultPort: 4840 },
      { id: 'modbus_tcp', label: 'Modbus TCP/IP', defaultPort: 502 },
      { id: 'codesys_v3', label: 'CODESYS Gateway V3', defaultPort: 11740 },
    ],
    addressHint: '%IX0.0, %QX0.0, %IW0, %QW0, GVL.SensorB1',
    defaultIp: '192.168.3.20',
  },
];

export function getVendorById(vendorId) {
  return PLC_VENDORS.find((v) => v.id === vendorId) || PLC_VENDORS[0];
}

export function inferVendorFromModel(model = '') {
  const m = String(model).toLowerCase();
  if (m.includes('siemens') || m.includes('s7-') || m.includes('et200')) return 'siemens';
  if (m.includes('micro8')) return 'ab_micro800';
  if (m.includes('compactlogix') || m.includes('controllogix') || m.includes('allen-bradley')) return 'ab_l1';
  if (m.includes('omron') || m.includes('nx1') || m.includes('nj') || m.includes('cp2') || m.includes('cj2')) return 'omron';
  if (m.includes('codesys') || m.includes('cecc')) return 'codesys';
  return 'mitsubishi';
}

// Resolve API base: uses built-in '/api' on local Vite dev, or Initial Gateways local service when hosted on Vercel/Cloud
export function getGatewayEndpoint(path, gatewayUrl = DEFAULT_GATEWAY_URL) {
  const isLocalDev =
    typeof window !== 'undefined' &&
    (window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost') &&
    window.location.port === '5173';
  if (isLocalDev) return `/api${path}`;
  const cleanBase = String(gatewayUrl || DEFAULT_GATEWAY_URL).replace(/\/+$/, '');
  return `${cleanBase}/api${path}`;
}

export function createDefaultPlcConfig() {
  return {
    localAdapter: 'Ethernet',
    localIp: '192.168.3.100',
    gatewayUrl: DEFAULT_GATEWAY_URL,
    plcs: [
      {
        id: 'plc_1',
        name: 'PLC-01 · Conveyor & Magazine',
        vendor: 'mitsubishi',
        model: 'Mitsubishi FX5U',
        ip: '192.168.3.10',
        port: 5010,
        protocol: 'slmp_3e_bin',
        scanMs: 50,
        enabled: true,
        notes: 'Main Station Controller (WorldSkills 2027)',
      },
    ],
    ioMappings: [
      // ===== INPUTS: Simulator -> PLC =====
      {
        id: 'io_ci0',
        plcId: 'plc_1',
        direction: 'INPUT',
        signalType: 'DI',
        polarity: 'NO',
        festoPin: 'C.I0',
        plcAddress: 'X0',
        nameTh: 'เซ็นเซอร์ B1 ฝั่งตัวกั้น (Start / Sep)',
        simKey: 'sensors.conv_s1_left',
        unit: 'BOOL',
        builtIn: true,
      },
      {
        id: 'io_ci1',
        plcId: 'plc_1',
        direction: 'INPUT',
        signalType: 'DI',
        polarity: 'NO',
        festoPin: 'C.I1',
        plcAddress: 'X1',
        nameTh: 'เซ็นเซอร์ B2 กึ่งกลางสายพาน (Magazine)',
        simKey: 'sensors.conv_s2_mid',
        unit: 'BOOL',
        builtIn: true,
      },
      {
        id: 'io_ci2',
        plcId: 'plc_1',
        direction: 'INPUT',
        signalType: 'DI',
        polarity: 'NC',
        festoPin: 'C.I2',
        plcAddress: 'X2',
        nameTh: 'เซ็นเซอร์ B3 ปลายสายพาน (Active-Low NC)',
        simKey: 'sensors.conv_s3_right',
        unit: 'BOOL',
        builtIn: true,
      },
      {
        id: 'io_ci3',
        plcId: 'plc_1',
        direction: 'INPUT',
        signalType: 'DI',
        polarity: 'NO',
        festoPin: 'C.I3',
        plcAddress: 'X3',
        nameTh: 'เซ็นเซอร์ตรวจตัวกั้นคัดแยก (Separator)',
        simKey: 'sensors.sort_pusher_extended',
        unit: 'BOOL',
        builtIn: true,
      },
      {
        id: 'io_mi0',
        plcId: 'plc_1',
        direction: 'INPUT',
        signalType: 'DI',
        polarity: 'NO',
        festoPin: 'M.I0',
        plcAddress: 'X4',
        nameTh: 'ลิมิตกระบอกสูบถีบหดสุด (Mag Retracted)',
        simKey: 'sensors.mag_pusher_retracted',
        unit: 'BOOL',
        builtIn: true,
      },
      {
        id: 'io_mi1',
        plcId: 'plc_1',
        direction: 'INPUT',
        signalType: 'DI',
        polarity: 'NO',
        festoPin: 'M.I1',
        plcAddress: 'X5',
        nameTh: 'ลิมิตกระบอกสูบถีบยืดสุด (Mag Extended)',
        simKey: 'sensors.mag_pusher_extended',
        unit: 'BOOL',
        builtIn: true,
      },
      {
        id: 'io_mi2',
        plcId: 'plc_1',
        direction: 'INPUT',
        signalType: 'DI',
        polarity: 'NO',
        festoPin: 'M.I2',
        plcAddress: 'X6',
        nameTh: 'เซ็นเซอร์เช็คชิ้นงานหมดท่อ (Mag Empty)',
        simKey: 'sensors.mag_empty',
        unit: 'BOOL',
        builtIn: true,
      },
      {
        id: 'io_cai0',
        plcId: 'plc_1',
        direction: 'INPUT',
        signalType: 'AI',
        polarity: '0-10V',
        festoPin: 'C.AI0',
        plcAddress: 'D100',
        nameTh: 'เซ็นเซอร์วัดระยะ SOEG-RTD-Q20 (20–80mm)',
        simKey: 'analog_voltage_v',
        unit: '0–10V / 0–4000',
        builtIn: true,
      },

      // ===== OUTPUTS: PLC -> Simulator =====
      {
        id: 'io_cq0',
        plcId: 'plc_1',
        direction: 'OUTPUT',
        signalType: 'DO',
        polarity: 'COIL',
        festoPin: 'C.Q0',
        plcAddress: 'Y0',
        nameTh: 'มอเตอร์สายพานเดินหน้า (Conveyor Fwd)',
        simKey: 'actuators.conveyor_fwd',
        forceOutputIdx: 0,
        unit: 'BOOL',
        builtIn: true,
      },
      {
        id: 'io_cq1',
        plcId: 'plc_1',
        direction: 'OUTPUT',
        signalType: 'DO',
        polarity: 'COIL',
        festoPin: 'C.Q1',
        plcAddress: 'Y1',
        nameTh: 'มอเตอร์สายพานถอยหลัง (Conveyor Rev)',
        simKey: 'actuators.conveyor_rev',
        forceOutputIdx: 1,
        unit: 'BOOL',
        builtIn: true,
      },
      {
        id: 'io_cq2',
        plcId: 'plc_1',
        direction: 'OUTPUT',
        signalType: 'DO',
        polarity: 'COIL',
        festoPin: 'C.Q2',
        plcAddress: 'Y2',
        nameTh: 'โซลินอยด์ตัวกั้นคัดแยก (Rotary Separator)',
        simKey: 'actuators.solenoid_sort_push',
        forceOutputIdx: 3,
        unit: 'BOOL',
        builtIn: true,
      },
      {
        id: 'io_mq0',
        plcId: 'plc_1',
        direction: 'OUTPUT',
        signalType: 'DO',
        polarity: 'COIL',
        festoPin: 'M.Q0',
        plcAddress: 'Y3',
        nameTh: 'โซลินอยด์วาล์วถีบชิ้นงาน (Magazine Ejector)',
        simKey: 'actuators.solenoid_mag_eject',
        forceOutputIdx: 2,
        unit: 'BOOL',
        builtIn: true,
      },
      {
        id: 'io_caq0',
        plcId: 'plc_1',
        direction: 'OUTPUT',
        signalType: 'AO',
        polarity: '0-10V',
        festoPin: 'C.AQ0',
        plcAddress: 'D200',
        nameTh: 'สัญญาณคุมความเร็วสายพาน (Speed Ref 0–10V)',
        simKey: 'speed_percent',
        unit: '0–10V / 0–4000',
        builtIn: true,
      },
    ],
  };
}

export function loadPlcConfig() {
  try {
    const raw = localStorage.getItem(PLC_CONFIG_STORAGE_KEY);
    if (!raw) return createDefaultPlcConfig();
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.plcs) || !Array.isArray(parsed.ioMappings)) {
      return createDefaultPlcConfig();
    }
    if (!parsed.gatewayUrl) parsed.gatewayUrl = DEFAULT_GATEWAY_URL;
    parsed.plcs = parsed.plcs.map((p) => ({
      ...p,
      ip: typeof p.ip === 'string' ? p.ip.replace(/\s+/g, '') : p.ip,
      vendor: p.vendor || inferVendorFromModel(p.model),
    }));
    // Auto-migrate legacy simKey names so Analog IN (D100), Separator (Y2), Ejector (Y3) work immediately!
    parsed.ioMappings = parsed.ioMappings.map((m) => {
      const next = { ...m };
      if (next.simKey === 'analog_height_v') next.simKey = 'analog_voltage_v';
      if (next.simKey === 'actuators.sort_pusher') next.simKey = 'actuators.solenoid_sort_push';
      if (next.simKey === 'actuators.mag_pusher') next.simKey = 'actuators.solenoid_mag_eject';
      if (next.id === 'io_cq0') {
        next.simKey = 'actuators.conveyor_fwd';
        next.forceOutputIdx = 0;
      } else if (next.id === 'io_cq1') {
        next.simKey = 'actuators.conveyor_rev';
        next.forceOutputIdx = 1;
      } else if (next.id === 'io_mq0') {
        next.simKey = 'actuators.solenoid_mag_eject';
        next.forceOutputIdx = 2;
      } else if (next.id === 'io_cq2') {
        next.simKey = 'actuators.solenoid_sort_push';
        next.forceOutputIdx = 3;
      }
      return next;
    });
    return parsed;
  } catch {
    return createDefaultPlcConfig();
  }
}

export function savePlcConfig(config) {
  try {
    localStorage.setItem(PLC_CONFIG_STORAGE_KEY, JSON.stringify(config));
    return true;
  } catch {
    return false;
  }
}

// Direct 2-way sync with local Initial_Gateways.exe (http://127.0.0.1:18800)
export async function syncFleetToGateway(plcs, gatewayUrl = DEFAULT_GATEWAY_URL) {
  const base = String(gatewayUrl || DEFAULT_GATEWAY_URL).replace(/\/+$/, '');
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), 1600) : null;
  try {
    const res = await fetch(`${base}/api/fleet`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: ctrl?.signal,
      body: JSON.stringify({
        source: 'web',
        origin: typeof window !== 'undefined' ? window.location.origin : 'https://initial-wcs.vercel.app',
        plcs: Array.isArray(plcs)
          ? plcs.map((p) => ({ ...p, ip: typeof p.ip === 'string' ? p.ip.replace(/\s+/g, '') : p.ip }))
          : [],
      }),
    });
    if (!res.ok) return { connected: false };
    const data = await res.json();
    return { connected: !!data.ok, version: data.version, plcs: data.plcs };
  } catch {
    return { connected: false };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function pingGatewayHeartbeat(gatewayUrl = DEFAULT_GATEWAY_URL) {
  const base = String(gatewayUrl || DEFAULT_GATEWAY_URL).replace(/\/+$/, '');
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), 1000) : null;
  try {
    const res = await fetch(`${base}/api/web-ping?_t=${Date.now()}`, {
      method: 'POST',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      signal: ctrl?.signal,
      body: JSON.stringify({
        origin: typeof window !== 'undefined' ? window.location.origin : 'https://initial-wcs.vercel.app',
      }),
    });
    if (!res.ok) return { connected: false };
    const data = await res.json();
    return { connected: !!data.ok, version: data.version, plcs: data.plcs };
  } catch {
    return { connected: false };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function readLiveIoValue(item, snapshot) {
  if (!snapshot || !item.simKey) {
    return { active: false, display: item.signalType === 'AI' || item.signalType === 'AO' ? '0.00 V (0)' : '0' };
  }
  if (item.simKey === 'analog_voltage_v' || item.simKey === 'analog_height_v') {
    const v = Number(snapshot.analog_voltage_v ?? 0);
    const raw = Math.round((v / 10) * 4000);
    return { active: v > 0.05, display: `${v.toFixed(2)} V · ${raw}` };
  }
  if (item.simKey === 'speed_percent') {
    const pct = Number(snapshot.speed_percent ?? 0);
    const v = (pct / 100) * 10;
    const raw = Math.round((pct / 100) * 4000);
    return { active: pct > 0, display: `${v.toFixed(1)} V · ${raw}` };
  }
  const [group, key] = item.simKey.split('.');
  let val = Boolean(snapshot?.[group]?.[key]);
  if (item.polarity === 'NC') {
    val = !val;
  }
  return { active: val, display: val ? '1 (ON)' : '0 (OFF)' };
}

export function computeSimPlcValue(item, snapshot) {
  if (!snapshot || !item.simKey) return null;
  if (item.simKey === 'analog_voltage_v' || item.simKey === 'analog_height_v') {
    const v = Number(snapshot.analog_voltage_v ?? 0);
    return Math.max(0, Math.min(4000, Math.round((v / 10) * 4000)));
  }
  if (item.simKey === 'speed_percent') {
    const pct = Number(snapshot.speed_percent ?? 0);
    return Math.max(0, Math.min(4000, Math.round((pct / 100) * 4000)));
  }
  const [group, key] = item.simKey.split('.');
  let val = Boolean(snapshot?.[group]?.[key]);
  if (item.polarity === 'NC') {
    val = !val;
  }
  return val ? 1 : 0;
}
