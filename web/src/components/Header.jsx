import React from 'react';
import {
  Play,
  Square,
  RotateCcw,
  OctagonAlert,
  PanelRight,
  Cpu,
  Radio,
  ShieldCheck,
  LogOut,
  Home,
  BookOpen,
} from 'lucide-react';

export default function Header({
  snapshot,
  fps,
  wasmReady,
  dockOpen,
  onToggleDock,
  controls,
  plcConfig,
  plcSyncMode,
  plcSyncStatus,
  programmerMode = false,
  onCyclePlcSyncMode,
  onOpenPlcModal,
  userProfile,
  guestMode = false,
  isAdmin = false,
  activeProject,
  onGoHome,
  onOpenAdmin,
  onOpenGuide,
  onLogout,
}) {
  const activePlcs = (plcConfig?.plcs || []).filter((p) => p.enabled);
  const primaryIp = activePlcs[0]?.ip || '192.168.3.10';
  const plcSyncEnabled = plcSyncMode !== 'off';
  const syncLive = plcSyncEnabled && plcSyncStatus?.state === 'live';
  const syncErr = plcSyncEnabled && plcSyncStatus?.state === 'error';
  const syncLabel =
    plcSyncMode === 'sim_to_plc'
      ? 'Sim → PLC'
      : plcSyncMode === 'plc_to_sim'
      ? 'PLC → Sim'
      : 'Sync ปิด';
  const state = snapshot?.state || 'IDLE';
  const estop = snapshot?.estop_engaged ?? false;
  const isRunning = state === 'RUNNING';
  const pressure = (snapshot?.air_pressure_bar ?? 0).toFixed(1);

  const dotCls = estop
    ? 'meta-dot-red'
    : isRunning
    ? 'meta-dot-green'
    : wasmReady
    ? 'meta-dot-green'
    : 'meta-dot-amber';

  return (
    <header className="topbar glass topbar-v2">
      {/* Left Brand + Back to Home Projects */}
      <div className="topbar-left">
        {onGoHome && (
          <button
            type="button"
            className="top-btn top-home-btn"
            onClick={onGoHome}
            title="กลับหน้า Home เลือกโปรเจกต์"
          >
            <Home size={15} />
          </button>
        )}
        <div className="logo-box">
          <img src="/logo.png" alt="Initial WCS Automation" />
        </div>
        <div className="topbar-brand-copy">
          <div className="topbar-brand-title">
            <span className="c-navy">Initial</span>{' '}
            <span className="c-blue">WCS</span>{' '}
            <span className="c-orange">Automation</span>
          </div>
          <span className="topbar-brand-sub">3D PLC Simulator</span>
        </div>
      </div>

      {/* Center Project & Live Telemetry Capsule */}
      <div className="file-chip file-chip-v2">
        <span className={`meta-dot ${dotCls}`} />
        <span className="file-chip-title">
          {activeProject?.name || 'Conveyor_Station.STEP'}
        </span>
        <span className="file-chip-sep">·</span>
        <span className="file-chip-meta mono">
          <span>{fps} FPS</span>
          <span>·</span>
          <span>{pressure} bar</span>
        </span>
      </div>

      {/* Right Streamlined Controls */}
      <div className="topbar-right">
        <button
          type="button"
          className={`top-btn plc-sync-btn ${
            plcSyncMode === 'plc_to_sim'
              ? syncLive
                ? 'is-plc-ctrl'
                : syncErr
                ? 'is-err'
                : 'is-plc-ctrl'
              : syncLive
              ? 'is-live'
              : syncErr
              ? 'is-err'
              : plcSyncEnabled
              ? 'is-on'
              : ''
          }`}
          onClick={onCyclePlcSyncMode}
          title={
            plcSyncMode === 'sim_to_plc'
              ? 'โหมด Sim → PLC: ส่ง X/Y/D ไปยัง PLC · คลิกสลับเป็น PLC → Sim'
              : plcSyncMode === 'plc_to_sim'
              ? 'โหมด PLC → Sim (Programmer): PLC คุมเครื่อง 3D · คลิกเพื่อปิด Sync'
              : 'ปิด Sync อยู่ · คลิกเพื่อเปิด Sim → PLC'
          }
        >
          <Radio size={14} />
          <span>{syncLabel}</span>
          {syncLive && plcSyncStatus.latencyMs !== null && (
            <span className="plc-sync-ms mono">{plcSyncStatus.latencyMs}ms</span>
          )}
        </button>

        <button
          type="button"
          className="top-btn plc-launch-btn"
          data-tour="sim-gateways-btn"
          onClick={onOpenPlcModal}
          title={`เปิด Initial Gateways (${primaryIp})`}
        >
          <Cpu size={14} />
          <span>Gateways</span>
          <span className="plc-launch-badge mono">
            {activePlcs.length > 1 ? `${activePlcs.length}×` : primaryIp}
          </span>
        </button>

        <button
          type="button"
          className={`top-btn ${estop ? 'danger-active' : 'danger-ghost'}`}
          data-tour="sim-estop-btn"
          onClick={() => controls.toggleEstop(!estop)}
          title="หยุดฉุกเฉิน (Emergency Stop)"
        >
          <OctagonAlert size={14} />
          <span>{estop ? 'ปลด E-Stop' : 'E-Stop'}</span>
        </button>

        {programmerMode ? (
          <span className="top-btn prog-header-pill" title="โหมด Programmer: รอคำสั่งจาก PLC เท่านั้น">
            <Cpu size={14} />
            <span>PROGRAMMER</span>
          </span>
        ) : isRunning ? (
          <button
            type="button"
            className="top-btn running"
            data-tour="sim-play-btn"
            disabled={estop}
            onClick={controls.stop}
          >
            <Square size={14} />
            <span>หยุด</span>
          </button>
        ) : (
          <button
            type="button"
            className="top-btn primary"
            data-tour="sim-play-btn"
            disabled={estop}
            onClick={controls.start}
          >
            <Play size={14} />
            <span>เริ่มจำลอง</span>
          </button>
        )}

        {onOpenGuide && (
          <button
            type="button"
            className="top-btn top-icon-btn"
            onClick={onOpenGuide}
            title="คู่มือการใช้งาน & ทัวร์สอนใช้"
          >
            <BookOpen size={15} />
          </button>
        )}

        {isAdmin && (
          <button
            type="button"
            className="top-btn top-icon-btn"
            onClick={onOpenAdmin}
            title="Admin Console"
          >
            <ShieldCheck size={16} />
          </button>
        )}

        <button
          type="button"
          className={`top-btn top-icon-btn ${dockOpen ? 'active' : ''}`}
          data-tour="sim-inspector-toggle"
          onClick={onToggleDock}
          title="เปิด/ปิดแผงควบคุม [I]"
        >
          <PanelRight size={17} />
        </button>
      </div>
    </header>
  );
}
