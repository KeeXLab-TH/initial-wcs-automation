import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Cpu,
  Plus,
  Trash2,
  X,
  Save,
  Check,
  RotateCcw,
  Download,
  Wifi,
  WifiOff,
  ArrowDownToLine,
  ArrowUpFromLine,
  Sliders,
  Network,
  RefreshCw,
  Server,
  Zap,
  Play,
  Square,
  ListChecks,
  Activity,
  ArrowLeft,
  ChevronRight,
  Globe,
  HardDrive,
} from 'lucide-react';
import {
  PLC_VENDORS,
  getVendorById,
  getGatewayEndpoint,
  createDefaultPlcConfig,
  readLiveIoValue,
  syncFleetToGateway,
  pingGatewayHeartbeat,
} from '../plcConfig.js';
import PlcTestIoPanel from './PlcTestIoPanel.jsx';
import PlcWiringBoard from './PlcWiringBoard.jsx';

export default function PlcConfigModal({
  open,
  onClose,
  plcConfig,
  onSaveConfig,
  snapshot,
  initialPlcId = null,
  initialSubTab = 'list',
  onRouteChange,
}) {
  const [draft, setDraft] = useState(plcConfig);
  const [selectedPlcId, setSelectedPlcId] = useState(plcConfig?.plcs?.[0]?.id || 'plc_1');
  const [modalView, setModalView] = useState('list'); // 'list' (Device Hub) | 'detail' (Connection / I/O Mapping / Monitor I/O)
  const [studioTab, setStudioTab] = useState('mapping'); // 'connection' | 'mapping' | 'testio'
  const [filterType, setFilterType] = useState('ALL'); // ALL | DI | AI | DO | AO
  const [showAllPlcsIo, setShowAllPlcsIo] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const [testState, setTestState] = useState({}); // { [plcId]: { status: 'testing'|'ready'|'offline', msg } }
  const [netAdapters, setNetAdapters] = useState([]);
  const [netLoading, setNetLoading] = useState(false);
  const [gwAppOnline, setGwAppOnline] = useState(false);
  const gwOnlineRef = useRef(false);
  const lastGwVersionRef = useRef(0);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  // Real PLC Live Read & Force state for the Mapping tab
  const [plcLiveMap, setPlcLiveMap] = useState({}); // { [plcAddress]: number }
  const [plcPollOn, setPlcPollOn] = useState(false);
  const [plcReadMeta, setPlcReadMeta] = useState('');
  const [wordWriteDraft, setWordWriteDraft] = useState({});

  const fetchLocalAdapters = async () => {
    setNetLoading(true);
    try {
      const res = await fetch(getGatewayEndpoint('/network-interfaces', draft.gatewayUrl));
      if (!res.ok) return;
      const data = await res.json();
      const list = Array.isArray(data.adapters) ? data.adapters : [];
      setNetAdapters(list);
      if (list.length > 0) {
        const preferred = list.find((a) => a.isEthernet) || list[0];
        setDraft((prev) => {
          const alreadyValid = list.some((a) => a.address === prev.localIp);
          if (alreadyValid) return prev;
          return { ...prev, localAdapter: preferred.name, localIp: preferred.address };
        });
      }
    } catch {
      // ignore if offline/static build
    } finally {
      setNetLoading(false);
    }
  };

  // Auto-ping all enabled PLCs so every card immediately shows live Online (ms) / Offline status!
  const probeAllPlcs = async (plcsList, localIpOverride, gwUrl, { silent = false } = {}) => {
    const enabled = (plcsList || []).filter((p) => p.enabled && p.ip);
    if (enabled.length === 0) return;
    if (!silent) {
      setTestState((prev) => {
        const next = { ...prev };
        for (const p of enabled) {
          next[p.id] = { status: 'testing', msg: 'กำลังตรวจสอบการเชื่อมต่อ...', latencyMs: null };
        }
        return next;
      });
    }
    await Promise.all(
      enabled.map(async (plc) => {
        try {
          const res = await fetch(getGatewayEndpoint('/plc/test', gwUrl), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              ip: plc.ip,
              port: plc.port,
              protocol: plc.protocol,
              vendor: plc.vendor,
              localIp: localIpOverride || '',
            }),
          });
          const data = await res.json();
          setTestState((prev) => ({
            ...prev,
            [plc.id]: {
              status: data.ok ? 'ready' : 'offline',
              latencyMs: data.ok ? data.latencyMs ?? null : null,
              msg: data.msg || (data.ok ? 'เชื่อมต่อสำเร็จ' : 'ออฟไลน์'),
            },
          }));
        } catch {
          setTestState((prev) => ({
            ...prev,
            [plc.id]: { status: 'offline', latencyMs: null, msg: 'ออฟไลน์ · ไม่พบ Initial Gateways' },
          }));
        }
      })
    );
  };

  // Sync draft, restore URL sub-view (list | mapping | testio), detect PC Ethernet IP & auto-ping PLCs
  useEffect(() => {
    if (open) {
      setDraft(plcConfig);
      if (initialPlcId && plcConfig.plcs.some((p) => p.id === initialPlcId)) {
        setSelectedPlcId(initialPlcId);
        setModalView('detail');
        setStudioTab(
          initialSubTab === 'testio'
            ? 'testio'
            : initialSubTab === 'connection'
            ? 'connection'
            : 'mapping'
        );
      } else {
        setModalView('list');
        setSelectedPlcId((prev) =>
          plcConfig.plcs.some((p) => p.id === prev) ? prev : plcConfig.plcs[0]?.id || ''
        );
      }
      fetchLocalAdapters();
      probeAllPlcs(plcConfig.plcs, plcConfig.localIp, plcConfig.gatewayUrl);
      syncFleetToGateway(plcConfig.plcs, plcConfig.gatewayUrl).then((r) => setGwAppOnline(!!r.connected));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialPlcId, initialSubTab]);

  // Keep browser URL in sync with Gateways sub-views (/gateways | /gateways/:id | /gateways/:id/test)
  useEffect(() => {
    if (!open || !onRouteChange) return;
    if (modalView === 'detail' && selectedPlcId) {
      onRouteChange(selectedPlcId, studioTab);
    } else {
      onRouteChange(null, 'list');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, modalView, selectedPlcId, studioTab]);

  // Auto-push draft PLC list changes to Initial_Gateways.exe immediately
  useEffect(() => {
    if (!open) return;
    syncFleetToGateway(draft.plcs, draft.gatewayUrl).then((r) => {
      gwOnlineRef.current = !!r.connected;
      setGwAppOnline(!!r.connected);
      if (r.version) lastGwVersionRef.current = r.version;
    });
  }, [open, draft.plcs, draft.gatewayUrl]);

  // Real-time Auto-Discovery & Live Reconnect (zero manual refresh needed!)
  // - Detects Initial_Gateways.exe launching or closing within 2s (and instantly on window focus)
  // - Auto-pushes PLC fleet, refreshes PC Ethernet NICs, and live-probes all PLCs when Gateway comes online
  // - Silently refreshes PLC online/ms status every 6s on the Device Hub
  useEffect(() => {
    if (!open) return;
    let alive = true;
    let inFlight = false;
    let tickCount = 0;

    const checkGatewayLive = async () => {
      if (inFlight || !alive) return;
      inFlight = true;
      try {
        const cur = draftRef.current;
        const res = await pingGatewayHeartbeat(cur.gatewayUrl);
        if (!alive) return;

        const wasOnline = gwOnlineRef.current;
        const nowOnline = !!res.connected;
        gwOnlineRef.current = nowOnline;
        setGwAppOnline(nowOnline);

        if (!nowOnline) {
          // Always ensure every PLC shows Offline when Initial_Gateways.exe is closed (prevents stale Online state)
          setTestState((prev) => {
            let changed = false;
            const next = { ...prev };
            for (const p of cur.plcs) {
              if (next[p.id]?.status !== 'offline') {
                next[p.id] = { status: 'offline', latencyMs: null, msg: 'ออฟไลน์ · ไม่พบ Initial Gateways' };
                changed = true;
              }
            }
            return changed ? next : prev;
          });
        } else if (!wasOnline && nowOnline) {
          // Gateway .exe just launched! Sync fleet + scan NICs + probe PLCs immediately
          const synced = await syncFleetToGateway(cur.plcs, cur.gatewayUrl);
          if (synced.version) lastGwVersionRef.current = synced.version;
          fetchLocalAdapters();
          probeAllPlcs(cur.plcs, cur.localIp, cur.gatewayUrl, { silent: false });
        } else {
          // 2-way sync: if user added/edited a PLC inside Initial_Gateways.exe, pull it live!
          if (res.version && lastGwVersionRef.current && res.version > lastGwVersionRef.current && Array.isArray(res.plcs) && res.plcs.length > 0) {
            lastGwVersionRef.current = res.version;
            setDraft((prev) => {
              const updated = { ...prev, plcs: res.plcs };
              onSaveConfig(updated);
              return updated;
            });
            probeAllPlcs(res.plcs, cur.localIp, cur.gatewayUrl, { silent: true });
          } else {
            if (res.version) lastGwVersionRef.current = res.version;
            tickCount += 1;
            if (tickCount % 5 === 0) {
              // Silent live PLC health check every ~6s
              probeAllPlcs(cur.plcs, cur.localIp, cur.gatewayUrl, { silent: true });
            }
          }
        }
      } finally {
        inFlight = false;
      }
    };

    checkGatewayLive();
    const intervalId = setInterval(checkGatewayLive, 1200);
    const onFocus = () => {
      checkGatewayLive();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') checkGatewayLive();
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      alive = false;
      clearInterval(intervalId);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // ESC to close
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const activePlc = useMemo(
    () => draft.plcs.find((p) => p.id === selectedPlcId) || draft.plcs[0],
    [draft.plcs, selectedPlcId]
  );
  const activeVendor = useMemo(
    () => getVendorById(activePlc?.vendor),
    [activePlc?.vendor]
  );

  // Read all mapped PLC addresses for the active PLC via Initial Gateways
  const readMappedPlcValues = async () => {
    if (!activePlc?.ip) return;
    const addrs = draft.ioMappings
      .filter((m) => m.plcId === activePlc.id && m.plcAddress)
      .map((m) => m.plcAddress);
    if (addrs.length === 0) return;
    const localIp = draft.localIp || netAdapters[0]?.address || '';
    try {
      const res = await fetch(getGatewayEndpoint('/plc/read-batch', draft.gatewayUrl), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ip: activePlc.ip,
          port: activePlc.port,
          localIp,
          addresses: addrs,
        }),
      });
      const data = await res.json();
      if (data.ok) {
        setPlcLiveMap(data.values || {});
        setPlcReadMeta(`อ่านค่า PLC สด (${data.latencyMs} ms)`);
      } else {
        setPlcReadMeta(data.msg || 'อ่านค่า PLC ไม่สำเร็จ');
      }
    } catch {
      setPlcReadMeta('เชื่อมต่อ Initial Gateways ไม่สำเร็จ');
    }
  };

  useEffect(() => {
    if (!open || !plcPollOn || studioTab !== 'mapping') return;
    readMappedPlcValues();
    const id = setInterval(readMappedPlcValues, 350);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, plcPollOn, studioTab, activePlc?.id, activePlc?.ip, activePlc?.port]);

  const forceMappedPlcValue = async (address, value) => {
    if (!activePlc?.ip) return;
    const localIp = draft.localIp || netAdapters[0]?.address || '';
    try {
      const res = await fetch(getGatewayEndpoint('/plc/write', draft.gatewayUrl), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ip: activePlc.ip,
          port: activePlc.port,
          localIp,
          address,
          value,
        }),
      });
      const data = await res.json();
      setPlcReadMeta(data.msg || (data.ok ? `Force ${address} สำเร็จ` : 'Force ไม่สำเร็จ'));
      if (data.ok) readMappedPlcValues();
    } catch (err) {
      setPlcReadMeta(`Force ผิดพลาด: ${err?.message}`);
    }
  };

  const visibleMappings = useMemo(() => {
    return draft.ioMappings.filter((item) => {
      if (!showAllPlcsIo && activePlc && item.plcId !== activePlc.id) return false;
      if (filterType !== 'ALL' && item.signalType !== filterType) return false;
      return true;
    });
  }, [draft.ioMappings, showAllPlcsIo, activePlc, filterType]);

  const inputMappings = useMemo(
    () => visibleMappings.filter((m) => m.direction === 'INPUT'),
    [visibleMappings]
  );
  const outputMappings = useMemo(
    () => visibleMappings.filter((m) => m.direction === 'OUTPUT'),
    [visibleMappings]
  );

  const counts = useMemo(() => {
    const scoped = showAllPlcsIo
      ? draft.ioMappings
      : draft.ioMappings.filter((m) => !activePlc || m.plcId === activePlc.id);
    return {
      di: scoped.filter((m) => m.signalType === 'DI').length,
      ai: scoped.filter((m) => m.signalType === 'AI').length,
      do: scoped.filter((m) => m.signalType === 'DO').length,
      ao: scoped.filter((m) => m.signalType === 'AO').length,
    };
  }, [draft.ioMappings, showAllPlcsIo, activePlc]);

  if (!open) return null;

  // ===== PLC CRUD =====
  const handleAddPlc = (vendorId = 'mitsubishi') => {
    const vInfo = getVendorById(vendorId);
    const firstProto = vInfo.protocols[0];
    const idx = draft.plcs.length + 1;
    const defaultIp =
      vendorId === 'mitsubishi'
        ? `192.168.3.${Math.min(250, 10 + draft.plcs.length)}`
        : vInfo.defaultIp;
    const newPlc = {
      id: `plc_${Date.now()}`,
      name: `PLC-0${idx} · ${vInfo.short}`,
      vendor: vInfo.id,
      model: vInfo.models[0],
      ip: defaultIp,
      port: firstProto.defaultPort,
      protocol: firstProto.id,
      scanMs: 50,
      enabled: true,
      notes: '',
    };
    setDraft((prev) => ({ ...prev, plcs: [...prev.plcs, newPlc] }));
    setSelectedPlcId(newPlc.id);
    setStudioTab('mapping');
    setModalView('detail');
  };

  const handleOpenPlcDetail = (plcId, tab = 'mapping') => {
    setSelectedPlcId(plcId);
    setStudioTab(tab);
    setModalView('detail');
  };

  const handleUpdatePlc = (id, patch) => {
    const cleanPatch =
      typeof patch.ip === 'string'
        ? { ...patch, ip: patch.ip.replace(/\s+/g, '') }
        : patch;
    setDraft((prev) => ({
      ...prev,
      plcs: prev.plcs.map((p) => (p.id === id ? { ...p, ...cleanPatch } : p)),
    }));
  };

  const handleDeletePlc = (id) => {
    if (draft.plcs.length <= 1) return;
    const remaining = draft.plcs.filter((p) => p.id !== id);
    const fallbackId = remaining[0].id;
    setDraft((prev) => ({
      ...prev,
      plcs: remaining,
      ioMappings: prev.ioMappings.map((m) => (m.plcId === id ? { ...m, plcId: fallbackId } : m)),
    }));
    if (selectedPlcId === id) setSelectedPlcId(fallbackId);
  };

  // ===== I/O Mapping CRUD =====
  const handleUpdateIo = (id, patch) => {
    setDraft((prev) => ({
      ...prev,
      ioMappings: prev.ioMappings.map((m) => (m.id === id ? { ...m, ...patch } : m)),
    }));
  };

  const handleAddIo = (direction, signalType) => {
    const targetPlcId = activePlc?.id || draft.plcs[0]?.id || 'plc_1';
    const prefix =
      signalType === 'DI' ? 'X' : signalType === 'DO' ? 'Y' : 'D';
    const nextNum =
      signalType === 'AI'
        ? 110 + draft.ioMappings.filter((m) => m.signalType === 'AI').length
        : signalType === 'AO'
        ? 210 + draft.ioMappings.filter((m) => m.signalType === 'AO').length
        : 10 + draft.ioMappings.filter((m) => m.signalType === signalType).length;

    const newIo = {
      id: `io_custom_${Date.now()}`,
      plcId: targetPlcId,
      direction,
      signalType,
      polarity: signalType === 'DI' ? 'NO' : signalType === 'DO' ? 'COIL' : '0-10V',
      festoPin: `EXT.${prefix}${nextNum}`,
      plcAddress: `${prefix}${nextNum}`,
      nameTh:
        direction === 'INPUT'
          ? `อินพุตเสริม (${signalType})`
          : `เอาต์พุตเสริม (${signalType})`,
      simKey: '',
      unit: signalType === 'AI' || signalType === 'AO' ? '0–10V / 0–4000' : 'BOOL',
      builtIn: false,
    };
    setDraft((prev) => ({ ...prev, ioMappings: [...prev.ioMappings, newIo] }));
  };

  const handleDeleteIo = (id) => {
    setDraft((prev) => ({
      ...prev,
      ioMappings: prev.ioMappings.filter((m) => m.id !== id),
    }));
  };

  // ===== Save / Reset / Export / Test Bridge =====
  const handleSave = () => {
    onSaveConfig(draft);
    setJustSaved(true);
    setTimeout(() => setJustSaved(false), 1600);
  };

  const handleResetDefault = () => {
    const fresh = createDefaultPlcConfig();
    setDraft(fresh);
    setSelectedPlcId(fresh.plcs[0].id);
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(draft, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `fx5u_io_config_${(activePlc?.ip || '192.168.3.10').replace(/\./g, '_')}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleTestBridge = async (plc) => {
    const localIp = draft.localIp || netAdapters[0]?.address || '';
    setTestState((prev) => ({
      ...prev,
      [plc.id]: {
        status: 'testing',
        msg: `Initial Gateways กำลังเชื่อมต่อผ่าน ${localIp || 'Ethernet'} → ${plc.ip}:${plc.port} (${plc.model})...`,
      },
    }));
    try {
      const res = await fetch(getGatewayEndpoint('/plc/test', draft.gatewayUrl), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ip: plc.ip,
          port: plc.port,
          protocol: plc.protocol,
          vendor: plc.vendor,
          localIp,
        }),
      });
      const data = await res.json();
      setTestState((prev) => ({
        ...prev,
        [plc.id]: {
          status: data.ok ? 'ready' : 'offline',
          latencyMs: data.ok ? data.latencyMs ?? null : null,
          msg: data.msg || (data.ok ? 'เชื่อมต่อสำเร็จ' : 'เชื่อมต่อไม่สำเร็จ'),
        },
      }));
    } catch (err) {
      setTestState((prev) => ({
        ...prev,
        [plc.id]: {
          status: 'offline',
          msg: `ไม่พบ Initial Gateways บนเครื่องนี้ (${err?.message || 'เปิดโปรแกรม Initial Gateways เพื่อเชื่อมสาย LAN'})`,
        },
      }));
    }
  };

  const renderIoTable = (items, direction) => {
    const isInput = direction === 'INPUT';
    const digitalItems = items.filter((i) => i.signalType === (isInput ? 'DI' : 'DO'));
    const analogItems = items.filter((i) => i.signalType === (isInput ? 'AI' : 'AO'));

    const renderGroup = (list, sigType, title, subtitle) => {
      if (filterType !== 'ALL' && filterType !== sigType) return null;
      return (
        <div className="plc-io-subblock">
          <div className="plc-io-subhead">
            <div className="plc-io-subtitle-wrap">
              <span className={`plc-type-pill type-${sigType.toLowerCase()}`}>{sigType}</span>
              <strong>{title}</strong>
              <span className="plc-sub-meta">{subtitle}</span>
            </div>
            <button
              type="button"
              className="plc-mini-add"
              onClick={() => handleAddIo(direction, sigType)}
              title={`เพิ่มจุด ${sigType}`}
            >
              <Plus size={12} />
              <span>เพิ่ม {sigType}</span>
            </button>
          </div>

          {list.length === 0 ? (
            <div className="plc-empty-row">ยังไม่มีจุด {sigType} สำหรับ PLC ตัวนี้</div>
          ) : (
            <div className="plc-io-list">
              {list.map((item) => {
                const live = readLiveIoValue(item, snapshot);
                const plcRaw = plcLiveMap[item.plcAddress];
                const hasPlcVal = plcRaw !== undefined && plcRaw !== null;
                const isWord = item.signalType === 'AI' || item.signalType === 'AO';
                const plcIsOn = isWord ? Number(plcRaw) > 0 : Number(plcRaw) === 1;
                const ledOn = hasPlcVal ? plcIsOn : live.active;
                return (
                  <div key={item.id} className={`plc-io-row ${ledOn ? 'is-live' : ''}`}>
                    <span
                      className={`plc-live-led ${
                        ledOn
                          ? isInput
                            ? 'led-input-on'
                            : 'led-output-on'
                          : ''
                      }`}
                      title={hasPlcVal ? `ค่าจาก FX5U: ${plcRaw}` : `ค่าจาก Simulator: ${live.display}`}
                    />

                    <input
                      type="text"
                      className="plc-pin-input mono"
                      value={item.festoPin}
                      onChange={(e) => handleUpdateIo(item.id, { festoPin: e.target.value })}
                      title="Festo Terminal Pin"
                    />

                    <span className="plc-arrow">→</span>

                    <input
                      type="text"
                      className="plc-addr-input mono"
                      value={item.plcAddress}
                      onChange={(e) =>
                        handleUpdateIo(item.id, { plcAddress: e.target.value.toUpperCase() })
                      }
                      title="Mitsubishi FX5U Device Address (เช่น X0, Y0, D100)"
                    />

                    <input
                      type="text"
                      className="plc-desc-input"
                      value={item.nameTh}
                      onChange={(e) => handleUpdateIo(item.id, { nameTh: e.target.value })}
                    />

                    {sigType === 'DI' ? (
                      <select
                        className="plc-pol-select mono"
                        value={item.polarity}
                        onChange={(e) => handleUpdateIo(item.id, { polarity: e.target.value })}
                        title="ชนิดหน้าสัมผัส"
                      >
                        <option value="NO">NO</option>
                        <option value="NC">NC</option>
                      </select>
                    ) : (
                      <span className="plc-unit-tag mono">{item.polarity}</span>
                    )}

                    {draft.plcs.length > 1 && (
                      <select
                        className="plc-assign-select"
                        value={item.plcId}
                        onChange={(e) => handleUpdateIo(item.id, { plcId: e.target.value })}
                        title="เลือก PLC ที่รับผิดชอบจุด I/O นี้"
                      >
                        {draft.plcs.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.ip}
                          </option>
                        ))}
                      </select>
                    )}

                    {/* Direct Force to real FX5U right from the I/O row! */}
                    {isWord ? (
                      <div className="plc-row-word-force">
                        <input
                          type="number"
                          className="mono"
                          value={wordWriteDraft[item.id] ?? (hasPlcVal ? String(plcRaw) : '0')}
                          onChange={(e) =>
                            setWordWriteDraft((prev) => ({ ...prev, [item.id]: e.target.value }))
                          }
                          title={`ค่าที่ต้องการส่งไป ${item.plcAddress}`}
                        />
                        <button
                          type="button"
                          onClick={() =>
                            forceMappedPlcValue(
                              item.plcAddress,
                              Number(wordWriteDraft[item.id] ?? plcRaw ?? 0)
                            )
                          }
                          title={`Force Write ${item.plcAddress} ไปยัง FX5U`}
                        >
                          Force
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className={`plc-row-force-btn mono ${plcIsOn ? 'is-on' : ''}`}
                        onClick={() => forceMappedPlcValue(item.plcAddress, plcIsOn ? 0 : 1)}
                        title={`คลิกเพื่อ Force ${item.plcAddress} บน FX5U จริง`}
                      >
                        {hasPlcVal ? (plcIsOn ? 'PLC: 1' : 'PLC: 0') : 'Force'}
                      </button>
                    )}

                    {!item.builtIn ? (
                      <button
                        type="button"
                        className="plc-row-del"
                        onClick={() => handleDeleteIo(item.id)}
                        title="ลบจุด I/O นี้"
                      >
                        <Trash2 size={13} />
                      </button>
                    ) : (
                      <span className="plc-row-lock" />
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      );
    };

    return (
      <div className={`plc-io-col ${isInput ? 'col-input' : 'col-output'}`}>
        <div className="plc-io-col-head">
          <div className="plc-col-title">
            {isInput ? <ArrowDownToLine size={16} /> : <ArrowUpFromLine size={16} />}
            <div>
              <h3>{isInput ? 'INPUT (เซ็นเซอร์เข้า PLC)' : 'OUTPUT (PLC สั่งงานเครื่อง)'}</h3>
              <span>
                {isInput
                  ? 'Simulator → Mitsubishi FX5U (X / D)'
                  : 'Mitsubishi FX5U (Y / D) → Simulator'}
              </span>
            </div>
          </div>
          <span className="plc-col-count mono">{items.length} จุด</span>
        </div>

        {renderGroup(
          digitalItems,
          isInput ? 'DI' : 'DO',
          isInput ? 'Digital Input' : 'Digital Output',
          isInput ? 'Bit · X0–X7 / M' : 'Coil · Y0–Y7 / M'
        )}
        {renderGroup(
          analogItems,
          isInput ? 'AI' : 'AO',
          isInput ? 'Analog Input' : 'Analog Output',
          '16-bit Word · 0–10V (0–4000)'
        )}
      </div>
    );
  };

  const activeTest = activePlc ? testState[activePlc.id] : null;
  const activeLocalIp = draft.localIp || netAdapters[0]?.address || '192.168.3.100';
  const activeLocalNic =
    netAdapters.find((a) => a.address === activeLocalIp) || netAdapters[0] || null;
  const sameSubnet = (() => {
    if (!activePlc?.ip || !activeLocalIp) return false;
    const a = activePlc.ip.trim().split('.');
    const b = activeLocalIp.trim().split('.');
    return a.length === 4 && b.length === 4 && a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
  })();

  return (
    <div className="plc-modal-backdrop" onClick={onClose}>
      <div className="plc-modal-shell glass" onClick={(e) => e.stopPropagation()}>
        {/* Slim Single-Line Full-Screen Modal Header (Zero Wrapping!) */}
        <header className="plc-modal-header plc-hdr-slim">
          <div className="plc-modal-brand">
            {modalView === 'detail' ? (
              <button
                type="button"
                className="plc-back-btn"
                onClick={() => setModalView('list')}
                title="กลับไปหน้ารายการอุปกรณ์ PLC"
              >
                <ArrowLeft size={15} />
                <span>รายการ PLC</span>
              </button>
            ) : (
              <div className="plc-modal-logo">
                <img src="/logo.png" alt="Initial WCS Automation" />
              </div>
            )}
            <div className="plc-brand-inline">
              <h2>
                <span className="brand-navy">Initial</span>{' '}
                <span className="brand-blue">Gateways</span>
                <span className="brand-orange-pill">
                  {modalView === 'detail' && activePlc ? activePlc.name : 'MULTI-PLC'}
                </span>
              </h2>
              {modalView === 'list' && (
                <p>
                  Mitsubishi FX5U · Siemens S7 · Allen-Bradley L1 &amp; Micro800 · OMRON · CODESYS
                </p>
              )}
            </div>
          </div>

          {modalView === 'detail' && (
            <div className="plc-mode-switch">
              <button
                type="button"
                className={`plc-mode-btn ${studioTab === 'connection' ? 'active' : ''}`}
                onClick={() => setStudioTab('connection')}
              >
                <Sliders size={14} />
                <span>Connection</span>
              </button>
              <button
                type="button"
                className={`plc-mode-btn ${studioTab === 'mapping' ? 'active' : ''}`}
                onClick={() => setStudioTab('mapping')}
              >
                <ListChecks size={14} />
                <span>I/O Mapping</span>
              </button>
              <button
                type="button"
                className={`plc-mode-btn ${studioTab === 'testio' ? 'active' : ''}`}
                onClick={() => setStudioTab('testio')}
              >
                <Activity size={14} />
                <span>Monitor I/O</span>
              </button>
            </div>
          )}

          <div className="plc-modal-actions">
            <a
              className="plc-hdr-btn plc-dl-gw-btn"
              href="/downloads/Initial_Gateways.exe"
              download="Initial Gateways v.1.8.2.exe"
              title="ดาวน์โหลด Initial Gateways v.1.8.2.exe"
            >
              <Download size={14} />
              <span>Gateway .exe</span>
            </a>
            <button
              type="button"
              className="plc-hdr-btn"
              onClick={handleExportJson}
              title="ส่งออกไฟล์ JSON"
            >
              <Download size={14} />
              <span>JSON</span>
            </button>
            <button
              type="button"
              className="plc-hdr-btn"
              onClick={handleResetDefault}
              title="คืนค่าเริ่มต้น"
            >
              <RotateCcw size={14} />
              <span>รีเซ็ต</span>
            </button>
            <button
              type="button"
              className={`plc-hdr-btn primary ${justSaved ? 'saved' : ''}`}
              onClick={handleSave}
            >
              {justSaved ? <Check size={14} /> : <Save size={14} />}
              <span>{justSaved ? 'บันทึกแล้ว' : 'บันทึก'}</span>
            </button>
            <button
              type="button"
              className="plc-close-btn"
              onClick={onClose}
              title="ปิดหน้าต่าง [ESC]"
            >
              <X size={17} />
            </button>
          </div>
        </header>

        {/* View 1: Modern Centered Hardware Hub | View 2: Selected PLC Config & TEST I/O */}
        {modalView === 'list' ? (
          <div className="gw-hub-stage">
            <div className="gw-hub-container">
              {/* Compact Live Gateway & Ethernet Status Bar */}
              <div className="gw-status-bar">
                <div className="gw-status-left">
                  <div className="gw-status-icon">
                    <Network size={18} />
                  </div>
                  <div>
                    <div className="gw-status-title">
                      <span>การ์ดแลนเครื่องนี้</span>
                      <strong className="mono">{activeLocalIp}</strong>
                      <span
                        className="gw-live-pill"
                        style={
                          gwAppOnline
                            ? undefined
                            : { background: '#fff7ed', color: '#c2410c', borderColor: '#fed7aa' }
                        }
                      >
                        {gwAppOnline ? 'Gateway .exe ซิงก์อยู่' : 'ยังไม่ได้เปิด Gateway .exe'}
                      </span>
                    </div>
                    <div className="gw-status-sub">
                      ออนไลน์{' '}
                      <strong>
                        {draft.plcs.filter((p) => p.enabled && testState[p.id]?.status === 'ready').length}/
                        {draft.plcs.length}
                      </strong>{' '}
                      เครื่อง · {draft.ioMappings.length} จุด I/O ที่กำหนดไว้
                    </div>
                  </div>
                </div>

                <div className="gw-status-right">
                  <button
                    type="button"
                    className="home-v2-icon-btn"
                    onClick={() => {
                      fetchLocalAdapters();
                      probeAllPlcs(draft.plcs, activeLocalIp, draft.gatewayUrl);
                      syncFleetToGateway(draft.plcs, draft.gatewayUrl).then((r) => setGwAppOnline(!!r.connected));
                    }}
                    title="สแกนการ์ดแลนและตรวจสถานะออนไลน์ PLC ทั้งหมด"
                  >
                    <RefreshCw size={14} className={netLoading ? 'spin' : ''} />
                  </button>
                  <a
                    className="home-v2-btn ghost"
                    href="/downloads/Initial_Gateways.exe"
                    download="Initial Gateways v.1.8.2.exe"
                  >
                    <Download size={14} />
                    <span>ดาวน์โหลด Initial Gateways v.1.8.2.exe</span>
                  </a>
                </div>
              </div>

              {/* Section 1: Configured PLC Hardware Cards */}
              <section className="gw-section">
                <div className="gw-section-head">
                  <h3>อุปกรณ์ PLC ของคุณ</h3>
                  <span className="home-v2-count">{draft.plcs.length}</span>
                </div>

                <div className="gw-plc-grid">
                  {draft.plcs.map((plc) => {
                    const vInfo = getVendorById(plc.vendor);
                    const ioCount = draft.ioMappings.filter((m) => m.plcId === plc.id).length;
                    const protoObj = vInfo.protocols.find((p) => p.id === plc.protocol);
                    const tInfo = testState[plc.id];
                    const st = !plc.enabled ? 'disabled' : tInfo?.status || 'offline';
                    const statusText =
                      st === 'disabled'
                        ? 'ปิดชั่วคราว'
                        : st === 'ready'
                        ? tInfo?.latencyMs != null
                          ? `ออนไลน์ · ${tInfo.latencyMs}ms`
                          : 'ออนไลน์'
                        : st === 'testing'
                        ? 'กำลังตรวจ...'
                        : 'ออฟไลน์';
                    return (
                      <article
                        key={plc.id}
                        className={`gw-plc-card ${!plc.enabled ? 'is-disabled' : ''}`}
                        style={{ '--vendor-accent': vInfo.accent }}
                        onClick={() => handleOpenPlcDetail(plc.id, 'mapping')}
                      >
                        <div className="gw-plc-card-top">
                          <div className="gw-plc-emblem" style={{ background: `${vInfo.accent}16`, color: vInfo.accent }}>
                            <Cpu size={19} />
                          </div>
                          <div className="gw-plc-id">
                            <div className="gw-plc-name-row">
                              <strong>{plc.name}</strong>
                              <span className={`gw-conn-pill st-${st}`}>
                                <span className="gw-conn-dot" />
                                <span>{statusText}</span>
                              </span>
                            </div>
                            <span className="gw-plc-model">{plc.model}</span>
                          </div>
                          {draft.plcs.length > 1 && (
                            <button
                              type="button"
                              className="plc-hub-del"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDeletePlc(plc.id);
                              }}
                              title="ลบ PLC ตัวนี้"
                            >
                              <Trash2 size={14} />
                            </button>
                          )}
                        </div>

                        <div className="gw-plc-specs">
                          <div className="gw-spec-pill mono">{plc.ip}:{plc.port}</div>
                          <div className="gw-spec-pill">{protoObj?.label.split(' ')[0] || plc.protocol}</div>
                          <div className="gw-spec-pill">{ioCount} I/O · {plc.scanMs}ms</div>
                        </div>

                        <div
                          className="gw-plc-card-foot"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            className="gw-btn-soft"
                            onClick={() => handleOpenPlcDetail(plc.id, 'testio')}
                          >
                            <Activity size={13} />
                            <span>Monitor I/O</span>
                          </button>
                          <button
                            type="button"
                            className="gw-btn-primary"
                            onClick={() => handleOpenPlcDetail(plc.id, 'mapping')}
                          >
                            <span>ตั้งค่า &amp; I/O</span>
                            <ChevronRight size={14} />
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>

              {/* Section 2: Add PLC Driver Catalog */}
              <section className="gw-section">
                <div className="gw-section-head">
                  <h3>เพิ่มรุ่น PLC ใหม่</h3>
                  <span className="gw-section-sub">เลือกยี่ห้อเพื่อสร้างการเชื่อมต่อพร้อมพอร์ตมาตรฐานอัตโนมัติ</span>
                </div>

                <div className="gw-driver-grid">
                  {PLC_VENDORS.map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      className="gw-driver-tile"
                      onClick={() => handleAddPlc(v.id)}
                    >
                      <div
                        className="gw-driver-icon"
                        style={{ background: `${v.accent}16`, color: v.accent }}
                      >
                        <span>{v.short.slice(0, 2)}</span>
                      </div>
                      <div className="gw-driver-info">
                        <strong>{v.name}</strong>
                        <span>{v.models.slice(0, 2).join(' · ')}</span>
                        <small className="mono">
                          {v.protocols[0].label.split('(')[0].trim()} · :{v.protocols[0].defaultPort}
                        </small>
                      </div>
                      <span className="gw-driver-plus">
                        <Plus size={15} />
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            </div>
          </div>
        ) : (
        <div className="plc-detail-layout wiring-full">
          {/* Full-width Studio Stage: Connection | I/O Mapping | Monitor I/O */}
          <main className="plc-main-stage">
            {studioTab === 'connection' ? (
              <div className="plc-conn-page">
                {draft.plcs.length > 1 && (
                  <div className="plc-quick-tabs">
                    {draft.plcs.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        className={`plc-qtab ${activePlc?.id === p.id ? 'active' : ''}`}
                        onClick={() => setSelectedPlcId(p.id)}
                      >
                        {p.name}
                      </button>
                    ))}
                  </div>
                )}

                {/* Top Industrial Connection Hero & Live Topology Strip */}
                {activePlc && (
                  <section className="plc-conn-hero">
                    <div className="plc-conn-hero-left">
                      <div className="plc-conn-hero-emblem">
                        <Cpu size={22} />
                      </div>
                      <div>
                        <div className="plc-conn-hero-title">
                          <h3>{activePlc.name}</h3>
                          <span className={`plc-conn-live-pill st-${activeTest?.status || 'offline'}`}>
                            <span className="plc-conn-live-dot" />
                            <span>
                              {activeTest?.status === 'ready'
                                ? activeTest?.latencyMs != null
                                  ? `ONLINE · ${activeTest.latencyMs} ms`
                                  : 'ONLINE'
                                : activeTest?.status === 'testing'
                                ? 'CHECKING...'
                                : 'OFFLINE'}
                            </span>
                          </span>
                        </div>
                        <p className="plc-conn-hero-sub mono">
                          {activePlc.model} · {activePlc.ip}:{activePlc.port} · Scan {activePlc.scanMs} ms
                        </p>
                      </div>
                    </div>

                    {/* Visual 3-Node Live Network Topology */}
                    <div className="plc-conn-topo">
                      <div className="plc-topo-node ok">
                        <Globe size={14} />
                        <span>Web Studio</span>
                      </div>
                      <span className={`plc-topo-link ${gwAppOnline ? 'ok' : 'warn'}`} />
                      <div className={`plc-topo-node ${gwAppOnline ? 'ok' : 'warn'}`}>
                        <Server size={14} />
                        <span>Gateway .exe</span>
                      </div>
                      <span className={`plc-topo-link ${activeTest?.status === 'ready' ? 'ok' : 'idle'}`} />
                      <div className={`plc-topo-node ${activeTest?.status === 'ready' ? 'ok' : 'idle'}`}>
                        <HardDrive size={14} />
                        <span className="mono">{activePlc.ip}</span>
                      </div>
                    </div>

                    <button
                      type="button"
                      className="plc-conn-hero-test"
                      onClick={() => handleTestBridge(activePlc)}
                    >
                      {activeTest?.status === 'ready' ? <Wifi size={15} /> : <WifiOff size={15} />}
                      <span>ทดสอบเชื่อมต่อ</span>
                    </button>
                  </section>
                )}

                <div className="plc-conn-grid">
                  {activePlc && (
                    <section className="plc-rail-card plc-conn-card">
                      <div className="plc-rail-head">
                        <span className="plc-rail-title">
                          <Sliders size={15} />
                          <span>การตั้งค่าการเชื่อมต่อ PLC</span>
                        </span>
                        <label className="plc-switch-toggle">
                          <input
                            type="checkbox"
                            checked={activePlc.enabled}
                            onChange={(e) =>
                              handleUpdatePlc(activePlc.id, { enabled: e.target.checked })
                            }
                          />
                          <span className="plc-switch-track">
                            <span className="plc-switch-thumb" />
                          </span>
                          <span>{activePlc.enabled ? 'เปิดใช้งาน' : 'ปิดชั่วคราว'}</span>
                        </label>
                      </div>

                      {/* Quick 1-Click IP Presets */}
                      <div className="plc-preset-row">
                        <span className="plc-preset-lbl">ตั้งค่าด่วน:</span>
                        <button
                          type="button"
                          className={`plc-preset-chip ${activePlc.ip === '127.0.0.10' ? 'active' : ''}`}
                          onClick={() => handleUpdatePlc(activePlc.id, { ip: '127.0.0.10', port: 5010 })}
                        >
                          SoftPLC (127.0.0.10:5010)
                        </button>
                        <button
                          type="button"
                          className={`plc-preset-chip ${activePlc.ip === '192.168.3.10' ? 'active' : ''}`}
                          onClick={() => handleUpdatePlc(activePlc.id, { ip: '192.168.3.10', port: 5010 })}
                        >
                          FX5U LAN (192.168.3.10:5010)
                        </button>
                      </div>

                      <div className="plc-rail-form">
                        <label className="plc-field">
                          <span>ชื่ออุปกรณ์</span>
                          <input
                            type="text"
                            value={activePlc.name}
                            onChange={(e) => handleUpdatePlc(activePlc.id, { name: e.target.value })}
                          />
                        </label>

                        <div className="plc-field-row2">
                          <label className="plc-field">
                            <span>ยี่ห้อ</span>
                            <select
                              value={activeVendor.id}
                              onChange={(e) => {
                                const nextV = getVendorById(e.target.value);
                                const firstProto = nextV.protocols[0];
                                handleUpdatePlc(activePlc.id, {
                                  vendor: nextV.id,
                                  model: nextV.models[0],
                                  protocol: firstProto.id,
                                  port: firstProto.defaultPort,
                                });
                              }}
                            >
                              {PLC_VENDORS.map((v) => (
                                <option key={v.id} value={v.id}>
                                  {v.short}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label className="plc-field">
                            <span>รุ่น PLC</span>
                            <select
                              value={activePlc.model}
                              onChange={(e) => handleUpdatePlc(activePlc.id, { model: e.target.value })}
                            >
                              {activeVendor.models.map((m) => (
                                <option key={m} value={m}>
                                  {m}
                                </option>
                              ))}
                            </select>
                          </label>
                        </div>

                        <div className="plc-field-row2">
                          <label className="plc-field">
                            <span>IP Address</span>
                            <input
                              type="text"
                              className="mono"
                              value={activePlc.ip}
                              onChange={(e) => handleUpdatePlc(activePlc.id, { ip: e.target.value })}
                              placeholder={activeVendor.defaultIp}
                            />
                          </label>
                          <label className="plc-field">
                            <span>Port</span>
                            <input
                              type="number"
                              className="mono"
                              value={activePlc.port}
                              onChange={(e) =>
                                handleUpdatePlc(activePlc.id, { port: Number(e.target.value) || 5010 })
                              }
                            />
                          </label>
                        </div>

                        <div className="plc-field-row2">
                          <label className="plc-field">
                            <span>โปรโตคอล</span>
                            <select
                              value={activePlc.protocol}
                              onChange={(e) => {
                                const proto = activeVendor.protocols.find((p) => p.id === e.target.value);
                                handleUpdatePlc(activePlc.id, {
                                  protocol: e.target.value,
                                  port: proto?.defaultPort || activePlc.port,
                                });
                              }}
                            >
                              {activeVendor.protocols.map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.label}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label className="plc-field">
                            <span>Scan (ms)</span>
                            <input
                              type="number"
                              className="mono"
                              min={10}
                              max={1000}
                              step={10}
                              value={activePlc.scanMs}
                              onChange={(e) =>
                                handleUpdatePlc(activePlc.id, { scanMs: Number(e.target.value) || 50 })
                              }
                            />
                          </label>
                        </div>

                        <button
                          type="button"
                          className="plc-ping-full"
                          onClick={() => handleTestBridge(activePlc)}
                        >
                          {activeTest?.status === 'ready' ? <Wifi size={14} /> : <WifiOff size={14} />}
                          <span>ทดสอบเชื่อมต่อ PLC</span>
                        </button>

                        {activeTest && (
                          <div className={`plc-test-banner status-${activeTest.status}`}>
                            <span>{activeTest.msg}</span>
                          </div>
                        )}

                        <div className="plc-addr-hint-compact mono">
                          รูปแบบ Address ที่รองรับ: {activeVendor.addressHint}
                        </div>
                      </div>
                    </section>
                  )}

                  {/* Right Column: PC Network Diagnostics + I/O Summary & Quick Navigation */}
                  <div className="plc-conn-right-col">
                    <section className="plc-rail-card plc-conn-card">
                      <div className="plc-rail-head">
                        <span className="plc-rail-title">
                          <Network size={15} />
                          <span>การ์ดแลนเครื่องนี้ &amp; Gateway</span>
                        </span>
                        <button
                          type="button"
                          className="plc-nic-refresh"
                          onClick={fetchLocalAdapters}
                          title="สแกน IP การ์ดแลนใหม่"
                        >
                          <RefreshCw size={12} className={netLoading ? 'spin' : ''} />
                        </button>
                      </div>

                      <div className="plc-rail-form">
                        <label className="plc-field">
                          <span>เลือกการ์ดแลนที่ใช้เชื่อมต่อ PLC</span>
                          {netAdapters.length > 0 ? (
                            <select
                              className="plc-bridge-input mono"
                              value={activeLocalIp}
                              onChange={(e) => {
                                const found = netAdapters.find((a) => a.address === e.target.value);
                                setDraft((prev) => ({
                                  ...prev,
                                  localIp: e.target.value,
                                  localAdapter: found?.name || prev.localAdapter,
                                }));
                              }}
                            >
                              {netAdapters.map((a) => (
                                <option key={`${a.name}_${a.address}`} value={a.address}>
                                  {a.name} · {a.address}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <div className="plc-nic-static mono">Ethernet · {activeLocalIp}</div>
                          )}
                        </label>

                        <div className="plc-diag-grid">
                          <div className={`plc-diag-tile ${gwAppOnline ? 'ok' : 'warn'}`}>
                            <span className="plc-diag-lbl">Gateway Runtime</span>
                            <strong>{gwAppOnline ? 'ออนไลน์ · ซิงก์สด' : 'ยังไม่เปิด .exe'}</strong>
                            <small className="mono">127.0.0.1:18800</small>
                          </div>
                          <div className={`plc-diag-tile ${sameSubnet || activePlc?.ip?.startsWith('127.') ? 'ok' : 'warn'}`}>
                            <span className="plc-diag-lbl">เครือข่ายปลายทาง</span>
                            <strong>
                              {activePlc?.ip?.startsWith('127.')
                                ? 'SoftPLC Loopback'
                                : sameSubnet
                                ? 'วง LAN เดียวกัน'
                                : 'คนละวง LAN'}
                            </strong>
                            <small className="mono">{activePlc?.ip}:{activePlc?.port}</small>
                          </div>
                        </div>
                      </div>
                    </section>

                    <section className="plc-rail-card plc-conn-card plc-conn-summary-card">
                      <div className="plc-rail-head">
                        <span className="plc-rail-title">
                          <ListChecks size={15} />
                          <span>สรุปจุด I/O ที่ผูกกับ PLC ตัวนี้</span>
                        </span>
                        <span className="plc-col-count mono">
                          {inputMappings.length + outputMappings.length} จุด
                        </span>
                      </div>

                      <div className="plc-io-kpi-grid">
                        <div className="plc-io-kpi kpi-di">
                          <span className="plc-io-kpi-tag">DI</span>
                          <strong>{inputMappings.filter((m) => m.signalType === 'DI').length}</strong>
                          <small>Digital In</small>
                        </div>
                        <div className="plc-io-kpi kpi-ai">
                          <span className="plc-io-kpi-tag">AI</span>
                          <strong>{inputMappings.filter((m) => m.signalType === 'AI').length}</strong>
                          <small>Analog In</small>
                        </div>
                        <div className="plc-io-kpi kpi-do">
                          <span className="plc-io-kpi-tag">DO</span>
                          <strong>{outputMappings.filter((m) => m.signalType === 'DO').length}</strong>
                          <small>Digital Out</small>
                        </div>
                        <div className="plc-io-kpi kpi-ao">
                          <span className="plc-io-kpi-tag">AO</span>
                          <strong>{outputMappings.filter((m) => m.signalType === 'AO').length}</strong>
                          <small>Analog Out</small>
                        </div>
                      </div>

                      <div className="plc-conn-quick-nav">
                        <button
                          type="button"
                          className="plc-qnav-btn primary"
                          onClick={() => setStudioTab('mapping')}
                        >
                          <ListChecks size={14} />
                          <span>ไปหน้า I/O Mapping</span>
                          <ChevronRight size={14} />
                        </button>
                        <button
                          type="button"
                          className="plc-qnav-btn"
                          onClick={() => setStudioTab('testio')}
                        >
                          <Activity size={14} />
                          <span>เปิด Monitor I/O</span>
                          <ChevronRight size={14} />
                        </button>
                      </div>
                    </section>
                  </div>
                </div>
              </div>
            ) : studioTab === 'testio' ? (
              <PlcTestIoPanel
                plc={activePlc}
                localIp={activeLocalIp}
                gatewayUrl={draft.gatewayUrl}
                ioMappings={[...inputMappings, ...outputMappings]}
                activeTest={activeTest}
              />
            ) : (
              <PlcWiringBoard
                activePlc={activePlc}
                activeTest={activeTest}
                inputMappings={inputMappings}
                outputMappings={outputMappings}
                snapshot={snapshot}
                plcLiveValues={plcLiveMap}
                plcPollOn={plcPollOn}
                plcReadMeta={plcReadMeta}
                showSettings={false}
                onToggleSettings={() => setStudioTab('connection')}
                onTestBridge={handleTestBridge}
                onReadPlc={readMappedPlcValues}
                onTogglePoll={() => setPlcPollOn((v) => !v)}
                onUpdateMapping={handleUpdateIo}
                onForceDigital={(item) => {
                  const cur = Number(plcLiveMap[item.plcAddress] ?? 0);
                  forceMappedPlcValue(item.plcAddress, cur ? 0 : 1);
                }}
                onForceAnalog={(item, val) => forceMappedPlcValue(item.plcAddress, val)}
              />
            )}
          </main>
        </div>
        )}
      </div>
    </div>
  );
}
