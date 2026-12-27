// Pure Node.js Mitsubishi MELSEC iQ-F FX5U SLMP (MC Protocol 3E Binary) + Modbus TCP Client
// Zero external dependencies — supports full Read & Force Write for X, Y, M, D, T (TS/TC/TN), C (CS/CC/CN)!

import net from 'node:net';

// Official Mitsubishi SLMP 3E Binary Device Codes
export const SLMP_DEVICE_CODES = {
  X:  { code: 0x9c, isBit: true,  radix: 8  }, // Input (Octal: X0..X7, X10..X17)
  Y:  { code: 0x9d, isBit: true,  radix: 8  }, // Output (Octal: Y0..Y7, Y10..Y17)
  M:  { code: 0x90, isBit: true,  radix: 10 }, // Internal Relay
  L:  { code: 0x92, isBit: true,  radix: 10 }, // Latch Relay
  B:  { code: 0xa0, isBit: true,  radix: 16 }, // Link Relay
  D:  { code: 0xa8, isBit: false, radix: 10 }, // Data Register (16-bit Word)
  W:  { code: 0xb4, isBit: false, radix: 16 }, // Link Register
  R:  { code: 0xaf, isBit: false, radix: 10 }, // File Register
  TS: { code: 0xc1, isBit: true,  radix: 10 }, // Timer Contact (Bit)
  TC: { code: 0xc0, isBit: true,  radix: 10 }, // Timer Coil (Bit)
  TN: { code: 0xc2, isBit: false, radix: 10 }, // Timer Current Value (Word)
  CS: { code: 0xc4, isBit: true,  radix: 10 }, // Counter Contact (Bit)
  CC: { code: 0xc3, isBit: true,  radix: 10 }, // Counter Coil (Bit)
  CN: { code: 0xc5, isBit: false, radix: 10 }, // Counter Current Value (Word)
};

export function parseFx5uAddress(addrStr) {
  const s = String(addrStr || '').trim().toUpperCase();
  // Match 2-letter codes first (TS, TC, TN, CS, CC, CN), then 1-letter (X, Y, M, D, T, C...)
  const m = s.match(/^(TS|TC|TN|CS|CC|CN|X|Y|M|L|B|D|W|R|T|C)([0-9A-F]+)$/);
  if (!m) return null;
  let letter = m[1];
  // Shorthand T0 -> TS0 (bit) and C0 -> CS0 (bit)
  if (letter === 'T') letter = 'TS';
  if (letter === 'C') letter = 'CS';
  const dev = SLMP_DEVICE_CODES[letter];
  if (!dev) return null;
  const num = parseInt(m[2], dev.radix);
  if (Number.isNaN(num) || num < 0) return null;
  return { letter, number: num, ...dev };
}

export function formatDeviceLabel(letter, number) {
  const dev = SLMP_DEVICE_CODES[letter];
  if (!dev) return `${letter}${number}`;
  return `${letter}${number.toString(dev.radix).toUpperCase()}`;
}

// Build SLMP 3E Binary Batch Read frame (Command 0x0401)
export function buildSlmp3eReadFrame(devCode, headNo, count, bitUnits = false) {
  const buf = Buffer.alloc(21);
  buf[0] = 0x50;
  buf[1] = 0x00;
  buf[2] = 0x00;
  buf[3] = 0xff;
  buf[4] = 0xff;
  buf[5] = 0x03;
  buf[6] = 0x00;
  buf.writeUInt16LE(12, 7);
  buf.writeUInt16LE(0x0010, 9);
  buf.writeUInt16LE(0x0401, 11);
  buf.writeUInt16LE(bitUnits ? 0x0001 : 0x0000, 13);
  buf[15] = headNo & 0xff;
  buf[16] = (headNo >> 8) & 0xff;
  buf[17] = (headNo >> 16) & 0xff;
  buf[18] = devCode;
  buf.writeUInt16LE(count, 19);
  return buf;
}

// Build SLMP 3E Binary Batch Write frame (Command 0x1401)
export function buildSlmp3eWriteFrame(devCode, headNo, values, bitUnits = false) {
  let payload;
  if (bitUnits) {
    const byteLen = Math.ceil(values.length / 2);
    payload = Buffer.alloc(byteLen);
    for (let i = 0; i < values.length; i++) {
      const bit = values[i] ? 1 : 0;
      if (i % 2 === 0) payload[i >> 1] |= bit << 4;
      else payload[i >> 1] |= bit;
    }
  } else {
    payload = Buffer.alloc(values.length * 2);
    for (let i = 0; i < values.length; i++) {
      payload.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(values[i]))), i * 2);
    }
  }
  const reqDataLen = 12 + payload.length;
  const buf = Buffer.alloc(9 + reqDataLen);
  buf[0] = 0x50;
  buf[1] = 0x00;
  buf[2] = 0x00;
  buf[3] = 0xff;
  buf[4] = 0xff;
  buf[5] = 0x03;
  buf[6] = 0x00;
  buf.writeUInt16LE(reqDataLen, 7);
  buf.writeUInt16LE(0x0010, 9);
  buf.writeUInt16LE(0x1401, 11);
  buf.writeUInt16LE(bitUnits ? 0x0001 : 0x0000, 13);
  buf[15] = headNo & 0xff;
  buf[16] = (headNo >> 8) & 0xff;
  buf[17] = (headNo >> 16) & 0xff;
  buf[18] = devCode;
  buf.writeUInt16LE(values.length, 19);
  payload.copy(buf, 21);
  return buf;
}

function makeConnectOpts(ip, port, localIp) {
  const opts = { host: ip, port: Number(port) || 5010 };
  if (localIp && /^\d+\.\d+\.\d+\.\d+$/.test(localIp) && !localIp.startsWith('127.')) {
    const a = String(ip).split('.');
    const b = String(localIp).split('.');
    if (a.length === 4 && b.length === 4 && a[0] === b[0] && a[1] === b[1] && a[2] === b[2]) {
      opts.localAddress = localIp;
    }
  }
  return opts;
}

// Low-level single SLMP 3E Binary request/response exchange via the shared single TCP socket per ip:port
// (Mitsubishi FX5U SLMP ports allow 1 active TCP connection per port — pooling avoids ECONNREFUSED/hangs!)
export async function slmp3eExchange({ ip, port, localIp, frame }) {
  const conn = getOrCreateConn(ip, port, localIp);
  const res = await conn.sendFrame(frame);
  if (res.ok) {
    return { ok: true, latencyMs: res.latencyMs, endCode: res.endCode, data: res.data };
  }
  return {
    ok: false,
    latencyMs: res.latencyMs,
    endCode: res.endCode,
    msg: res.msg || `FX5U ตอบ SLMP Error ${res.endCode || ''}`,
  };
}

// Read contiguous block of devices (X, Y, M, D, TS, TC, TN, CS, CC, CN)
export async function readSlmpBlock({ ip, port, localIp, device, head = 0, count = 16 }) {
  const key = String(device || '').toUpperCase();
  const dev = SLMP_DEVICE_CODES[key];
  if (!dev) return { ok: false, msg: `ไม่รู้จักชนิดอุปกรณ์ ${device}` };
  const safeCount = Math.max(1, Math.min(256, Number(count) || 16));
  const headNo = Math.max(0, Number(head) || 0);

  const frame = buildSlmp3eReadFrame(dev.code, headNo, safeCount, dev.isBit);
  const res = await slmp3eExchange({ ip, port, localIp, frame });
  if (!res.ok) return res;

  const values = [];
  if (dev.isBit) {
    for (let i = 0; i < safeCount; i++) {
      const byte = res.data[i >> 1] ?? 0;
      const bit = i % 2 === 0 ? (byte >> 4) & 1 : byte & 1;
      values.push(bit);
    }
  } else {
    for (let i = 0; i < safeCount; i++) {
      values.push(i * 2 + 1 < res.data.length ? res.data.readInt16LE(i * 2) : 0);
    }
  }
  return { ok: true, device: key, head: headNo, radix: dev.radix, isBit: dev.isBit, values, latencyMs: res.latencyMs };
}

// Force / Write a single FX5U device address (e.g., Y0=1, M10=1, D100=2500, TS0=1, TN0=50, CS0=1, CN0=3)
export async function writeSlmpDevice({ ip, port, localIp, address, value }) {
  const parsed = parseFx5uAddress(address);
  if (!parsed) return { ok: false, msg: `รูปแบบ Address ไม่ถูกต้อง: ${address}` };

  const numVal = parsed.isBit ? (Number(value) ? 1 : 0) : Number(value) || 0;
  const frame = buildSlmp3eWriteFrame(parsed.code, parsed.number, [numVal], parsed.isBit);
  const res = await slmp3eExchange({ ip, port, localIp, frame });
  if (!res.ok) return res;
  return {
    ok: true,
    address: formatDeviceLabel(parsed.letter, parsed.number),
    value: numVal,
    isBit: parsed.isBit,
    latencyMs: res.latencyMs,
    msg: `Force ${formatDeviceLabel(parsed.letter, parsed.number)} = ${parsed.isBit ? (numVal ? 'ON (1)' : 'OFF (0)') : numVal} สำเร็จ (${res.latencyMs} ms)`,
  };
}

// Read arbitrary list of FX5U addresses sequentially over the shared single TCP connection!
export async function readSlmpAddressList({ ip, port, localIp, addresses = [] }) {
  const startT = Date.now();
  const parsedList = addresses.map((a) => ({ raw: a, parsed: parseFx5uAddress(a) })).filter((x) => x.parsed);
  if (parsedList.length === 0) {
    return { ok: true, values: {}, latencyMs: 0 };
  }
  const conn = getOrCreateConn(ip, port, localIp);
  const values = {};
  for (const { raw, parsed } of parsedList) {
    const frame = buildSlmp3eReadFrame(parsed.code, parsed.number, 1, parsed.isBit);
    const r = await conn.sendFrame(frame);
    if (r.ok && r.data) {
      values[raw] = parsed.isBit
        ? ((r.data[0] ?? 0) >> 4) & 1
        : r.data.length >= 2
        ? r.data.readInt16LE(0)
        : 0;
    } else if (r.msg && r.msg.includes('TCP')) {
      return { ok: false, msg: r.msg };
    } else {
      values[raw] = null;
    }
  }
  return { ok: true, values, latencyMs: Date.now() - startT };
}

// Write a batch of { address, value } pairs over a single persistent/reusable TCP connection
// so live 3D simulation X & Y states mirror to Mitsubishi FX5U with minimal latency!
const persistentPool = new Map(); // key: `${ip}:${port}` -> { socket, queue, busy, rxBuf }

function getOrCreateConn(ip, port, localIp) {
  const key = `${ip}:${port}`;
  let entry = persistentPool.get(key);
  if (entry && !entry.socket.destroyed && entry.socket.writable) {
    return entry;
  }
  const socket = net.createConnection(makeConnectOpts(ip, port, localIp));
  socket.setNoDelay(true);
  entry = { key, socket, queue: [], busy: false, rxBuf: Buffer.alloc(0), current: null };

  const failCurrent = (msg) => {
    if (entry.current) {
      clearTimeout(entry.current.timer);
      entry.current.resolve({ ok: false, msg });
      entry.current = null;
    }
    while (entry.queue.length > 0) {
      const q = entry.queue.shift();
      q.resolve({ ok: false, msg });
    }
    entry.busy = false;
  };

  const pump = () => {
    if (entry.busy || entry.queue.length === 0) return;
    if (socket.destroyed || !socket.writable) {
      failCurrent('TCP socket closed');
      return;
    }
    const job = entry.queue.shift();
    entry.busy = true;
    entry.current = job;
    entry.rxBuf = Buffer.alloc(0);
    job.startT = Date.now();
    job.timer = setTimeout(() => {
      entry.current = null;
      entry.busy = false;
      try {
        socket.destroy();
      } catch {
        // ignore
      }
      persistentPool.delete(key);
      job.resolve({ ok: false, msg: `หมดเวลาเชื่อมต่อ ${ip}:${port}` });
    }, 1800);
    socket.write(job.frame);
  };

  socket.on('data', (chunk) => {
    if (!entry.current) return;
    entry.rxBuf = Buffer.concat([entry.rxBuf, chunk]);
    if (entry.rxBuf.length < 11) return;
    const respLen = entry.rxBuf.readUInt16LE(7);
    if (entry.rxBuf.length < 9 + respLen) return;
    const endCode = entry.rxBuf.readUInt16LE(9);
    const job = entry.current;
    clearTimeout(job.timer);
    entry.current = null;
    entry.busy = false;
    job.resolve({
      ok: endCode === 0x0000,
      endCode: '0x' + endCode.toString(16).toUpperCase().padStart(4, '0'),
      data: entry.rxBuf.subarray(11, 9 + respLen),
      latencyMs: Date.now() - job.startT,
    });
    pump();
  });

  socket.on('error', (err) => {
    persistentPool.delete(key);
    failCurrent(`TCP error (${err?.code || err?.message})`);
  });

  socket.on('close', () => {
    persistentPool.delete(key);
    failCurrent('TCP connection closed');
  });

  entry.sendFrame = (frame) =>
    new Promise((resolve) => {
      entry.queue.push({ frame, resolve });
      pump();
    });

  persistentPool.set(key, entry);
  return entry;
}

export async function syncSlmpMirror({ ip, port, localIp, writes = [] }) {
  if (!Array.isArray(writes) || writes.length === 0) {
    return { ok: true, written: 0, latencyMs: 0 };
  }
  const startT = Date.now();
  const conn = getOrCreateConn(ip, port, localIp);
  let written = 0;
  let lastErr = '';

  for (const w of writes) {
    const parsed = parseFx5uAddress(w.address);
    if (!parsed) continue;
    const numVal = parsed.isBit ? (Number(w.value) ? 1 : 0) : Number(w.value) || 0;
    const frame = buildSlmp3eWriteFrame(parsed.code, parsed.number, [numVal], parsed.isBit);
    const r = await conn.sendFrame(frame);
    if (r.ok) {
      written++;
    } else {
      lastErr = r.msg || `SLMP ${r.endCode}`;
      // If TCP dropped, abort rest of batch so next tick reconnects cleanly
      if (r.msg && r.msg.includes('TCP')) break;
    }
  }

  return {
    ok: written > 0 || !lastErr,
    written,
    total: writes.length,
    latencyMs: Date.now() - startT,
    msg: lastErr || `Synced ${written} I/O (${Date.now() - startT} ms)`,
  };
}

// Full Bi-Directional SLMP 3E Exchange over persistent TCP:
// Writes Simulator sensors (X / D100 / etc.) -> FX5U, then Reads FX5U outputs (Y / D200 / etc.) -> Simulator!
export async function syncSlmpExchange({ ip, port, localIp, writes = [], reads = [] }) {
  const startT = Date.now();
  const conn = getOrCreateConn(ip, port, localIp);
  let written = 0;
  let lastErr = '';
  const values = {};

  for (const w of writes) {
    const parsed = parseFx5uAddress(w.address);
    if (!parsed) continue;
    const numVal = parsed.isBit ? (Number(w.value) ? 1 : 0) : Number(w.value) || 0;
    const frame = buildSlmp3eWriteFrame(parsed.code, parsed.number, [numVal], parsed.isBit);
    const r = await conn.sendFrame(frame);
    if (r.ok) {
      written++;
    } else {
      lastErr = r.msg || `SLMP ${r.endCode}`;
      if (r.msg && r.msg.includes('TCP')) {
        return { ok: false, written, values, latencyMs: Date.now() - startT, msg: lastErr };
      }
    }
  }

  for (const addr of reads) {
    const parsed = parseFx5uAddress(addr);
    if (!parsed) continue;
    const frame = buildSlmp3eReadFrame(parsed.code, parsed.number, 1, parsed.isBit);
    const r = await conn.sendFrame(frame);
    if (r.ok && r.data) {
      if (parsed.isBit) {
        values[addr] = ((r.data[0] ?? 0) >> 4) & 1;
      } else {
        values[addr] = r.data.length >= 2 ? r.data.readInt16LE(0) : 0;
      }
    } else {
      lastErr = r.msg || `SLMP ${r.endCode}`;
      if (r.msg && r.msg.includes('TCP')) {
        return { ok: false, written, values, latencyMs: Date.now() - startT, msg: lastErr };
      }
    }
  }

  return {
    ok: !lastErr || Object.keys(values).length > 0 || written > 0,
    written,
    values,
    latencyMs: Date.now() - startT,
    msg: lastErr || `Exchange OK (${Date.now() - startT} ms)`,
  };
}

// Test real TCP + SLMP 3E Binary / Modbus TCP connectivity (reuses shared socket for SLMP 3E Binary!)
export async function testPlcConnection({ ip, port, protocol = 'slmp_3e_bin', localIp, timeoutMs = 2500 }) {
  if (protocol === 'slmp_3e_bin') {
    const frame = buildSlmp3eReadFrame(0xa8, 0, 1, false);
    const res = await slmp3eExchange({ ip, port, localIp, frame });
    if (res.ok) {
      const d0Val = res.data && res.data.length >= 2 ? res.data.readInt16LE(0) : 0;
      return {
        ok: true,
        status: 'ready',
        latencyMs: res.latencyMs,
        endCode: '0x0000',
        msg: `เชื่อมต่อ Mitsubishi FX5U (${ip}:${port}) สำเร็จ! · SLMP 3E OK (${res.latencyMs} ms, D0=${d0Val})`,
      };
    }
    return {
      ok: false,
      status: 'offline',
      msg: res.msg || `เชื่อมต่อ ${ip}:${port} ไม่สำเร็จ`,
    };
  }
  return new Promise((resolve) => {
    const startT = Date.now();
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      try {
        socket.destroy();
      } catch {
        // ignore
      }
      resolve(result);
    };

    const socket = net.createConnection(makeConnectOpts(ip, port, localIp));
    socket.setTimeout(timeoutMs);

    let rxBuf = Buffer.alloc(0);

    socket.on('connect', () => {
      const tcpMs = Date.now() - startT;
      if (protocol === 'slmp_3e_bin') {
        const frame = buildSlmp3eReadFrame(0xa8, 0, 1, false);
        socket.write(frame);
      } else if (protocol === 'modbus_tcp') {
        const mb = Buffer.from([0x00, 0x01, 0x00, 0x00, 0x00, 0x06, 0x01, 0x03, 0x00, 0x00, 0x00, 0x01]);
        socket.write(mb);
      } else {
        socket.write('500000FF03FF000018001004010000D*0000000001');
      }
      socket._tcpMs = tcpMs;
    });

    socket.on('data', (chunk) => {
      rxBuf = Buffer.concat([rxBuf, chunk]);
      const rttMs = Date.now() - startT;

      if (protocol === 'slmp_3e_bin') {
        if (rxBuf.length < 11) return;
        const sub = rxBuf.readUInt16LE(0);
        const respLen = rxBuf.readUInt16LE(7);
        if (rxBuf.length < 9 + respLen) return;
        const endCode = rxBuf.readUInt16LE(9);
        if (sub === 0x00d0 && endCode === 0x0000) {
          const d0Val = rxBuf.length >= 13 ? rxBuf.readInt16LE(11) : 0;
          finish({
            ok: true,
            status: 'ready',
            latencyMs: rttMs,
            endCode: '0x0000',
            msg: `เชื่อมต่อ Mitsubishi FX5U (${ip}:${port}) สำเร็จ! · SLMP 3E OK (${rttMs} ms, D0=${d0Val})`,
          });
        } else {
          const hexCode = '0x' + endCode.toString(16).toUpperCase().padStart(4, '0');
          finish({
            ok: false,
            status: 'offline',
            latencyMs: rttMs,
            endCode: hexCode,
            msg: `TCP เชื่อมต่อติดแล้ว แต่ FX5U ตอบ SLMP End Code ${hexCode} (ตรวจสอบโหมด Binary/ASCII ใน GX Works3)`,
          });
        }
      } else if (protocol === 'modbus_tcp') {
        if (rxBuf.length < 9) return;
        finish({
          ok: true,
          status: 'ready',
          latencyMs: rttMs,
          msg: `เชื่อมต่อ Modbus TCP (${ip}:${port}) สำเร็จ! (${rttMs} ms)`,
        });
      } else {
        const txt = rxBuf.toString('ascii');
        if (txt.startsWith('D000')) {
          finish({
            ok: true,
            status: 'ready',
            latencyMs: rttMs,
            msg: `เชื่อมต่อ Mitsubishi FX5U (${ip}:${port}) สำเร็จ! · SLMP 3E ASCII OK (${rttMs} ms)`,
          });
        } else {
          finish({
            ok: false,
            status: 'offline',
            latencyMs: rttMs,
            msg: `TCP ติดต่อได้ (${rttMs} ms) แต่ตอบกลับไม่ใช่ SLMP 3E ASCII: ${txt.slice(0, 24)}`,
          });
        }
      }
    });

    socket.on('timeout', () => {
      if (socket._tcpMs !== undefined) {
        finish({
          ok: false,
          status: 'offline',
          msg: `TCP เชื่อม ${ip}:${port} ติด (${socket._tcpMs} ms) แต่ FX5U ไม่ตอบ SLMP — ตรวจว่าเปิด SLMP (Binary) พอร์ต ${port} ใน GX Works3 แล้วหรือยัง`,
        });
      } else {
        finish({
          ok: false,
          status: 'offline',
          msg: `หมดเวลาเชื่อมต่อ ${ip}:${port} (${timeoutMs} ms) — เช็กสาย LAN, ไฟเปิด FX5U, และพอร์ต SLMP ใน GX Works3`,
        });
      }
    });

    socket.on('error', (err) => {
      const code = err?.code || err?.message || 'ERROR';
      let hint = `เชื่อมต่อ ${ip}:${port} ไม่สำเร็จ (${code})`;
      if (code === 'ECONNREFUSED') {
        hint = `FX5U (${ip}) ปฏิเสธพอร์ต ${port} (ECONNREFUSED) — ตรวจสอบหมายเลขพอร์ต SLMP ใน GX Works3 (External Device Configuration)`;
      } else if (code === 'EHOSTUNREACH' || code === 'ENETUNREACH') {
        hint = `ไม่พบอุปกรณ์ ${ip} บนวง LAN (${code}) — เช็กสาย LAN และการตั้งค่า IP ของ FX5U`;
      } else if (code === 'EADDRNOTAVAIL') {
        hint = `ไม่สามารถผูกกับ IP ${localIp} ได้ (${code}) — เช็กสถานะการ์ดแลน Ethernet`;
      }
      finish({ ok: false, status: 'offline', error: code, msg: hint });
    });
  });
}
