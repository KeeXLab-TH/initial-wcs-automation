import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Zap,
  RefreshCw,
  Play,
  Square,
  Send,
  Terminal,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';

import { getGatewayEndpoint } from '../plcConfig.js';

const DEVICE_FAMILIES = [
  { id: 'X', label: 'X · Input', sub: 'Bit (Octal)', mode: 'bit', radix: 8 },
  { id: 'Y', label: 'Y · Output', sub: 'Bit (Octal)', mode: 'bit', radix: 8 },
  { id: 'M', label: 'M · Relay', sub: 'Bit (Dec)', mode: 'bit', radix: 10 },
  { id: 'D', label: 'D · Register', sub: 'Word 16-bit', mode: 'word', radix: 10 },
  { id: 'T', label: 'T · Timer', sub: 'TS Bit + TN Val', mode: 'timer', radix: 10 },
  { id: 'C', label: 'C · Counter', sub: 'CS Bit + CN Val', mode: 'counter', radix: 10 },
];

export default function PlcTestIoPanel({ plc, localIp, gatewayUrl }) {
  const [family, setFamily] = useState('Y');
  const [headInput, setHeadInput] = useState('0');
  const [count, setCount] = useState(16);
  const [autoPoll, setAutoPoll] = useState(false);
  const [pollMs, setPollMs] = useState(300);

  // Live values from FX5U
  const [primaryVals, setPrimaryVals] = useState([]); // Bit or Word values (for T/C: Contact TS/CS)
  const [secondaryVals, setSecondaryVals] = useState([]); // For T/C: Current Value TN/CN
  const [wordDrafts, setWordDrafts] = useState({});
  const [busy, setBusy] = useState(false);
  const [lastLatency, setLastLatency] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');

  // Quick single-address Force bar
  const [quickAddr, setQuickAddr] = useState('Y0');
  const [quickVal, setQuickVal] = useState('1');
  const [logs, setLogs] = useState([]);

  const activeDef = DEVICE_FAMILIES.find((d) => d.id === family) || DEVICE_FAMILIES[0];
  const parsedHead = Math.max(0, parseInt(headInput || '0', activeDef.radix) || 0);
  const pollingBusyRef = useRef(false);

  const pushLog = useCallback((ok, text) => {
    const ts = new Date().toLocaleTimeString('th-TH', { hour12: false });
    setLogs((prev) => [{ id: Date.now() + Math.random(), ts, ok, text }, ...prev].slice(0, 6));
  }, []);

  const readNow = useCallback(
    async (silent = false) => {
      if (!plc?.ip || pollingBusyRef.current) return;
      pollingBusyRef.current = true;
      if (!silent) setBusy(true);
      try {
        if (family === 'T' || family === 'C') {
          const bitDev = family === 'T' ? 'TS' : 'CS';
          const wordDev = family === 'T' ? 'TN' : 'CN';
          const [rBit, rWord] = await Promise.all([
            fetch(getGatewayEndpoint('/plc/read', gatewayUrl), {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                ip: plc.ip,
                port: plc.port,
                localIp,
                device: bitDev,
                head: parsedHead,
                count,
              }),
            }).then((r) => r.json()),
            fetch(getGatewayEndpoint('/plc/read', gatewayUrl), {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                ip: plc.ip,
                port: plc.port,
                localIp,
                device: wordDev,
                head: parsedHead,
                count,
              }),
            }).then((r) => r.json()),
          ]);
          if (rBit.ok && rWord.ok) {
            setPrimaryVals(rBit.values || []);
            setSecondaryVals(rWord.values || []);
            setLastLatency(Math.max(rBit.latencyMs || 0, rWord.latencyMs || 0));
            setErrorMsg('');
            if (!silent) {
              pushLog(true, `อ่าน ${family}${parsedHead}..${family}${parsedHead + count - 1} (${rBit.latencyMs} ms)`);
            }
          } else {
            const msg = rBit.msg || rWord.msg || 'อ่านค่าไม่สำเร็จ';
            setErrorMsg(msg);
            if (!silent) pushLog(false, msg);
          }
        } else {
          const res = await fetch(getGatewayEndpoint('/plc/read', gatewayUrl), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              ip: plc.ip,
              port: plc.port,
              localIp,
              device: family,
              head: parsedHead,
              count,
            }),
          });
          const data = await res.json();
          if (data.ok) {
            setPrimaryVals(data.values || []);
            setSecondaryVals([]);
            setLastLatency(data.latencyMs);
            setErrorMsg('');
            if (!silent) {
              pushLog(
                true,
                `อ่าน ${family}${parsedHead.toString(activeDef.radix).toUpperCase()} (${count} จุด · ${data.latencyMs} ms)`
              );
            }
          } else {
            setErrorMsg(data.msg || 'อ่านค่าไม่สำเร็จ');
            if (!silent) pushLog(false, data.msg || 'อ่านค่าไม่สำเร็จ');
          }
        }
      } catch (err) {
        const msg = `เชื่อมต่อไม่สำเร็จ: ${err?.message || 'Error'}`;
        setErrorMsg(msg);
        if (!silent) pushLog(false, msg);
      } finally {
        pollingBusyRef.current = false;
        if (!silent) setBusy(false);
      }
    },
    [plc, localIp, family, parsedHead, count, activeDef.radix, pushLog]
  );

  // Auto-poll loop when enabled
  useEffect(() => {
    if (!autoPoll) return;
    readNow(true);
    const id = setInterval(() => readNow(true), Math.max(150, pollMs));
    return () => clearInterval(id);
  }, [autoPoll, pollMs, readNow]);

  // Clear stale drafts when switching device family
  useEffect(() => {
    setWordDrafts({});
    setPrimaryVals([]);
    setSecondaryVals([]);
    setErrorMsg('');
  }, [family, headInput, count, plc?.id]);

  const forceWrite = async (address, value) => {
    if (!plc?.ip) return;
    try {
      const res = await fetch(getGatewayEndpoint('/plc/write', gatewayUrl), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ip: plc.ip,
          port: plc.port,
          localIp,
          address,
          value,
        }),
      });
      const data = await res.json();
      if (data.ok) {
        setLastLatency(data.latencyMs);
        setErrorMsg('');
        pushLog(true, data.msg);
        readNow(true);
      } else {
        setErrorMsg(data.msg || `Force ${address} ไม่สำเร็จ`);
        pushLog(false, data.msg || `Force ${address} ไม่สำเร็จ`);
      }
    } catch (err) {
      const msg = `Force ${address} ผิดพลาด: ${err?.message}`;
      setErrorMsg(msg);
      pushLog(false, msg);
    }
  };

  const handleQuickForce = (e) => {
    e.preventDefault();
    if (!quickAddr.trim()) return;
    forceWrite(quickAddr.trim().toUpperCase(), Number(quickVal));
  };

  const formatAddr = (prefix, offset) =>
    `${prefix}${(parsedHead + offset).toString(activeDef.radix).toUpperCase()}`;

  return (
    <div className="testio-wrap">
      {/* Device Family Selector + Controls Bar */}
      <div className="testio-toolbar">
        <div className="testio-families">
          {DEVICE_FAMILIES.map((d) => (
            <button
              key={d.id}
              type="button"
              className={`testio-fam-btn ${family === d.id ? 'active' : ''}`}
              onClick={() => {
                setFamily(d.id);
                setHeadInput('0');
                setQuickAddr(d.id === 'T' ? 'TS0' : d.id === 'C' ? 'CS0' : `${d.id}0`);
              }}
            >
              <strong>{d.label}</strong>
              <span>{d.sub}</span>
            </button>
          ))}
        </div>

        <div className="testio-controls">
          <label className="testio-mini-field">
            <span>เริ่ม ({activeDef.radix === 8 ? 'Oct' : 'Dec'})</span>
            <input
              type="text"
              className="mono"
              value={headInput}
              onChange={(e) => setHeadInput(e.target.value)}
            />
          </label>
          <label className="testio-mini-field">
            <span>จำนวน</span>
            <select value={count} onChange={(e) => setCount(Number(e.target.value))}>
              <option value={8}>8</option>
              <option value={16}>16</option>
              <option value={32}>32</option>
              <option value={64}>64</option>
            </select>
          </label>
          <button
            type="button"
            className="testio-btn"
            onClick={() => readNow(false)}
            disabled={busy}
          >
            <RefreshCw size={14} className={busy ? 'spin' : ''} />
            <span>อ่านค่าตอนนี้</span>
          </button>
          <button
            type="button"
            className={`testio-btn ${autoPoll ? 'polling' : 'primary'}`}
            onClick={() => setAutoPoll((v) => !v)}
          >
            {autoPoll ? <Square size={13} /> : <Play size={13} />}
            <span>{autoPoll ? 'หยุด Auto Read' : 'Auto Read สด'}</span>
          </button>
          {lastLatency !== null && (
            <span className="testio-latency mono">{lastLatency} ms</span>
          )}
        </div>
      </div>

      {/* Quick Direct Force Bar (Any X / Y / M / D / TS / TN / CS / CN) */}
      <form className="testio-quick-bar" onSubmit={handleQuickForce}>
        <div className="testio-quick-label">
          <Zap size={14} />
          <span>Force ด่วน (พิมพ์ Address ตรง):</span>
        </div>
        <input
          type="text"
          className="testio-quick-addr mono"
          value={quickAddr}
          onChange={(e) => setQuickAddr(e.target.value.toUpperCase())}
          placeholder="เช่น Y0, M10, D100, TN0, CN0"
        />
        <input
          type="number"
          className="testio-quick-val mono"
          value={quickVal}
          onChange={(e) => setQuickVal(e.target.value)}
          placeholder="ค่า (0/1 หรือตัวเลข)"
        />
        <button type="submit" className="testio-quick-send">
          <Send size={13} />
          <span>Force ทันที</span>
        </button>
        <button
          type="button"
          className="testio-quick-bit on"
          onClick={() => forceWrite(quickAddr.trim().toUpperCase(), 1)}
        >
          ON (1)
        </button>
        <button
          type="button"
          className="testio-quick-bit off"
          onClick={() => forceWrite(quickAddr.trim().toUpperCase(), 0)}
        >
          OFF (0)
        </button>
      </form>

      {errorMsg && (
        <div className="plc-test-banner status-offline">
          <AlertTriangle size={14} style={{ verticalAlign: 'middle', marginRight: 6 }} />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Interactive Live Grid */}
      <div className="testio-grid-card">
        <div className="testio-grid-head">
          <strong>
            ตารางทดสอบ {activeDef.label} · PLC {plc?.ip}:{plc?.port}
          </strong>
          <span>
            {activeDef.mode === 'bit'
              ? 'คลิกที่ช่องเพื่อ Force สลับ 0 ↔ 1 ไปยัง FX5U ทันที'
              : activeDef.mode === 'word'
              ? 'พิมพ์ตัวเลข 16-bit (-32768..32767) แล้วกด Write เพื่อส่งค่าเข้า Register'
              : 'กดปุ่ม Contact (TS/CS) เพื่อ Force Bit หรือกรอกตัวเลข Current Value (TN/CN) แล้วกด Set'}
          </span>
        </div>

        {/* Bit Matrix: X, Y, M */}
        {activeDef.mode === 'bit' && (
          <div className="testio-bit-grid">
            {Array.from({ length: count }).map((_, i) => {
              const addr = formatAddr(family, i);
              const val = primaryVals[i];
              const isOn = val === 1;
              return (
                <button
                  key={addr}
                  type="button"
                  className={`testio-bit-tile ${isOn ? 'is-on' : ''} fam-${family.toLowerCase()}`}
                  onClick={() => forceWrite(addr, isOn ? 0 : 1)}
                  title={`คลิกเพื่อ Force ${addr} เป็น ${isOn ? '0 (OFF)' : '1 (ON)'}`}
                >
                  <span className="testio-bit-addr mono">{addr}</span>
                  <span className="testio-bit-state mono">
                    {val === undefined ? '—' : isOn ? 'ON (1)' : 'OFF (0)'}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {/* Word Grid: D */}
        {activeDef.mode === 'word' && (
          <div className="testio-word-grid">
            {Array.from({ length: count }).map((_, i) => {
              const addr = formatAddr('D', i);
              const val = primaryVals[i];
              const draftVal = wordDrafts[addr] ?? (val !== undefined ? String(val) : '0');
              return (
                <div key={addr} className="testio-word-card">
                  <div className="testio-word-top">
                    <span className="testio-word-addr mono">{addr}</span>
                    <span className="testio-word-live mono">
                      {val === undefined
                        ? '—'
                        : `${val} (0x${(val & 0xffff).toString(16).toUpperCase().padStart(4, '0')})`}
                    </span>
                  </div>
                  <div className="testio-word-edit">
                    <input
                      type="number"
                      className="mono"
                      value={draftVal}
                      onChange={(e) =>
                        setWordDrafts((prev) => ({ ...prev, [addr]: e.target.value }))
                      }
                    />
                    <button
                      type="button"
                      onClick={() => forceWrite(addr, Number(draftVal))}
                    >
                      Write
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Dual Timer (T: TS + TN) & Counter (C: CS + CN) Grid */}
        {(activeDef.mode === 'timer' || activeDef.mode === 'counter') && (
          <div className="testio-word-grid">
            {Array.from({ length: count }).map((_, i) => {
              const bitPrefix = family === 'T' ? 'TS' : 'CS';
              const wordPrefix = family === 'T' ? 'TN' : 'CN';
              const label = `${family}${parsedHead + i}`;
              const bitAddr = `${bitPrefix}${parsedHead + i}`;
              const wordAddr = `${wordPrefix}${parsedHead + i}`;
              const bitVal = primaryVals[i];
              const wordVal = secondaryVals[i];
              const isOn = bitVal === 1;
              const draftVal = wordDrafts[wordAddr] ?? (wordVal !== undefined ? String(wordVal) : '0');
              return (
                <div key={label} className={`testio-word-card ${isOn ? 'tc-active' : ''}`}>
                  <div className="testio-word-top">
                    <span className="testio-word-addr mono">{label}</span>
                    <button
                      type="button"
                      className={`testio-tc-bit mono ${isOn ? 'on' : ''}`}
                      onClick={() => forceWrite(bitAddr, isOn ? 0 : 1)}
                      title={`Force ${bitAddr} (Contact)`}
                    >
                      {bitAddr}: {bitVal === undefined ? '—' : isOn ? 'ON' : 'OFF'}
                    </button>
                  </div>
                  <div className="testio-word-edit">
                    <span className="testio-tc-tag mono">{wordPrefix}</span>
                    <input
                      type="number"
                      className="mono"
                      value={draftVal}
                      onChange={(e) =>
                        setWordDrafts((prev) => ({ ...prev, [wordAddr]: e.target.value }))
                      }
                    />
                    <button
                      type="button"
                      onClick={() => forceWrite(wordAddr, Number(draftVal))}
                    >
                      Set
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Live SLMP Transaction Log Strip */}
      <div className="testio-log-bar">
        <div className="testio-log-title">
          <Terminal size={13} />
          <span>SLMP 3E Log</span>
        </div>
        <div className="testio-log-items">
          {logs.length === 0 ? (
            <span className="testio-log-empty">
              กด &ldquo;อ่านค่าตอนนี้&rdquo; หรือคลิกช่อง I/O เพื่อทดสอบอ่าน/Force ค่ากับ FX5U ({plc?.ip}:{plc?.port})
            </span>
          ) : (
            logs.slice(0, 3).map((l) => (
              <span key={l.id} className={`testio-log-chip mono ${l.ok ? 'ok' : 'err'}`}>
                {l.ok ? <CheckCircle2 size={11} /> : <AlertTriangle size={11} />}
                <span>[{l.ts}] {l.text}</span>
              </span>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
