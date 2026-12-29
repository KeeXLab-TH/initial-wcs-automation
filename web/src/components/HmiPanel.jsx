import React from 'react';
import {
  Play,
  Square,
  RotateCcw,
  OctagonAlert,
  Sliders,
  ArrowRight,
  ArrowLeft,
  MoveHorizontal,
  PackagePlus,
  RefreshCw,
  Trash2,
  Filter,
  Cpu,
} from 'lucide-react';

export default function HmiPanel({
  snapshot,
  controls,
  programmerMode = false,
  plcConfig,
  plcSyncStatus,
  onSelectOpMode,
  onOpenPlcModal,
  autoRefillMag = false,
  onToggleAutoRefillMag,
}) {
  const state = snapshot?.state || 'IDLE';
  const isAuto = snapshot?.is_auto ?? true;
  const estop = snapshot?.estop_engaged ?? false;
  const speed = Math.round(snapshot?.speed_percent ?? 65);
  const beltMms = Math.round(snapshot?.belt_speed_mms ?? 0);
  const sortingRule = snapshot?.sorting_rule ?? 0;
  const autoFeed = snapshot?.auto_feed ?? true;
  const magCount = snapshot?.magazine_stack?.length ?? 0;
  const magCap = snapshot?.mag_capacity ?? 7;
  const aq0V = (snapshot?.analog_aq0_v ?? (speed / 10)).toFixed(1);
  const [feedWithCoin, setFeedWithCoin] = React.useState(true);

  const activeOpMode = programmerMode ? 'programmer' : isAuto ? 'demo' : 'manual';
  const primaryPlc = (plcConfig?.plcs || []).find((p) => p.enabled) || plcConfig?.plcs?.[0];
  const plcLive = programmerMode && plcSyncStatus?.state === 'live';

  return (
    <aside className="panel hmi-panel">
      <div className="panel-header">
        <div>
          <h2 className="panel-title">แผงควบคุมเครื่องจักร</h2>
          <span className="panel-subtitle mono">HMI CONTROL STATION</span>
        </div>
        <span
          className={`mode-tag mono ${
            programmerMode ? 'mode-programmer' : isAuto ? 'mode-auto' : 'mode-manual'
          }`}
        >
          {programmerMode ? 'PROGRAMMER' : isAuto ? 'DEMO MODE' : 'MANUAL'}
        </span>
      </div>

      {/* Mode Selector: DEMO MODE | MANUAL | PROGRAMMER */}
      <section className="control-card">
        <div className="section-label">โหมดการทำงาน (Operation Mode)</div>
        <div className="segmented-control seg-3" data-tour="sim-op-modes">
          <button
            type="button"
            className={`seg-btn ${activeOpMode === 'demo' ? 'active' : ''}`}
            disabled={estop}
            onClick={() => onSelectOpMode?.('demo')}
          >
            <span>จำลอง</span>
            <small className="mono">DEMO MODE</small>
          </button>
          <button
            type="button"
            className={`seg-btn ${activeOpMode === 'manual' ? 'active-orange' : ''}`}
            disabled={estop}
            onClick={() => onSelectOpMode?.('manual')}
          >
            <span>ควบคุมเอง</span>
            <small className="mono">MANUAL</small>
          </button>
          <button
            type="button"
            className={`seg-btn ${activeOpMode === 'programmer' ? 'active-navy' : ''}`}
            disabled={estop}
            onClick={() => onSelectOpMode?.('programmer')}
          >
            <span>เขียน PLC</span>
            <small className="mono">PROGRAMMER</small>
          </button>
        </div>

        {programmerMode && (
          <div className={`prog-mode-banner ${plcLive ? 'is-live' : ''}`}>
            <div className="prog-mode-head">
              <Cpu size={14} />
              <strong>โหมด Programmer — รอคำสั่งจาก PLC เท่านั้น</strong>
            </div>
            <p>
              ระบบปิดการจำลองอัตโนมัติแล้ว เครื่องจักรจะทำงานตามคำสั่ง{' '}
              <span className="mono">Y0–Y3 / D200</span> จาก{' '}
              <strong className="mono">
                {primaryPlc ? `${primaryPlc.ip}:${primaryPlc.port}` : 'PLC'}
              </strong>{' '}
              เท่านั้น (ส่งเซ็นเซอร์ <span className="mono">X0–X6 / D100</span> เข้า PLC สด
              {plcLive && plcSyncStatus?.latencyMs !== null ? ` · ${plcSyncStatus.latencyMs} ms` : ''})
            </p>
            <button type="button" className="prog-gw-btn" onClick={onOpenPlcModal}>
              ตั้งค่า Initial Gateways / TEST I/O
            </button>
          </div>
        )}
      </section>

      {/* Primary Pushbuttons */}
      <section className="control-card">
        <div className="section-label">ปุ่มสั่งงานหลัก (Main Controls)</div>
        <div className="btn-grid-3">
          <button
            type="button"
            className={`hmi-btn btn-start ${!programmerMode && state === 'RUNNING' ? 'is-active' : ''}`}
            disabled={estop || programmerMode}
            onClick={controls.start}
            title={programmerMode ? 'โหมด Programmer รอคำสั่งจาก PLC เท่านั้น' : 'เริ่มจำลอง (Demo Mode)'}
          >
            <Play size={18} />
            <span>เริ่มทำงาน</span>
            <small className="mono">START</small>
          </button>
          <button
            type="button"
            className="hmi-btn btn-stop"
            disabled={estop || programmerMode}
            onClick={controls.stop}
          >
            <Square size={18} />
            <span>หยุด</span>
            <small className="mono">STOP</small>
          </button>
          <button
            type="button"
            className="hmi-btn btn-reset"
            disabled={estop}
            onClick={controls.reset}
          >
            <RotateCcw size={18} />
            <span>รีเซ็ต</span>
            <small className="mono">RESET</small>
          </button>
        </div>

        {/* Emergency Stop Mushroom Button */}
        <button
          type="button"
          className={`estop-btn ${estop ? 'engaged' : ''}`}
          onClick={() => controls.toggleEstop(!estop)}
        >
          <div className="estop-ring">
            <OctagonAlert size={22} />
          </div>
          <div className="estop-copy">
            <strong>{estop ? 'ปลดปุ่มฉุกเฉิน (RELEASE E-STOP)' : 'หยุดฉุกเฉิน (EMERGENCY STOP)'}</strong>
            <span>
              {estop
                ? 'ระบบตัดไฟและลมนิวเมติกส์อยู่ — คลิกเพื่อปลดล็อก'
                : 'ตัดไฟมอเตอร์และลมนิวเมติกส์ทันที'}
            </span>
          </div>
        </button>
      </section>

      {/* Conveyor Speed (C.AQ0 0-10V) */}
      <section className="control-card">
        <div className="section-label-row">
          <span className="section-label">
            <Sliders size={14} /> ความเร็วสายพาน (AQ0)
          </span>
          <span className="speed-readout mono">
            {aq0V} V <small>({beltMms} mm/s)</small>
          </span>
        </div>
        <input
          id="conveyor-speed"
          name="conveyorSpeed"
          type="range"
          min="0"
          max="100"
          step="1"
          value={speed}
          disabled={estop || programmerMode}
          onChange={(e) => controls.setSpeed(Number(e.target.value))}
          className="range-slider"
        />
        <div className="slider-ticks mono">
          <span>0%</span>
          <span>50%</span>
          <span>100%</span>
        </div>
      </section>

      {/* Sorting Rule */}
      <section className="control-card">
        <div className="section-label-row">
          <span className="section-label">
            <Filter size={14} /> เงื่อนไขคัดแยก (Sorting Logic)
          </span>
          <label className="toggle-inline">
            <input
              id="auto-feed"
              name="autoFeed"
              type="checkbox"
              checked={autoFeed}
              onChange={(e) => controls.setAutoFeed(e.target.checked)}
            />
            <span>ป้อนอัตโนมัติ</span>
          </label>
        </div>
        <select
          id="sorting-rule"
          name="sortingRule"
          className="select-input"
          value={sortingRule}
          onChange={(e) => controls.setSortingRule(Number(e.target.value))}
        >
          <option value={0}>ตรวจเหรียญ Coin (SOEG-RTD-Q20) — Pass มีเหรียญ</option>
          <option value={1}>คัดแยกอโลหะออก — Pass โลหะ / Reject พลาสติก</option>
          <option value={2}>คัดแยกชิ้นงานสีดำเท่านั้น — Reject Black</option>
        </select>
      </section>

      {/* Manual Controls & Magazine Feed */}
      <section className="control-card">
        <div className="section-label-row">
          <span className="section-label">
            <PackagePlus size={14} /> ป้อนชิ้นงาน &amp; ควบคุมแมนนวล
          </span>
          <span className="mag-pill mono">MAG: {magCount}/{magCap}</span>
        </div>

        <label className="toggle-inline">
          <input
            id="feed-with-coin"
            name="feedWithCoin"
            type="checkbox"
            checked={feedWithCoin}
            onChange={(e) => setFeedWithCoin(e.target.checked)}
          />
          <span>ใส่เหรียญ Coin (Ø32×7 mm) ในถ้วย</span>
        </label>

        <div className="feed-grid">
          <button
            type="button"
            className="part-btn part-metal"
            disabled={estop || programmerMode}
            onClick={() => controls.feedPart(0, feedWithCoin)}
          >
            <span className="swatch swatch-metal" />
            <span>เงิน/โลหะ</span>
          </button>
          <button
            type="button"
            className="part-btn part-red"
            disabled={estop || programmerMode}
            onClick={() => controls.feedPart(1, feedWithCoin)}
          >
            <span className="swatch swatch-red" />
            <span>แดง</span>
          </button>
          <button
            type="button"
            className="part-btn part-black"
            disabled={estop || programmerMode}
            onClick={() => controls.feedPart(2, feedWithCoin)}
          >
            <span className="swatch swatch-black" />
            <span>ดำ</span>
          </button>
        </div>

        {!isAuto && !programmerMode && (
          <div className="manual-jog-box">
            <div className="manual-jog-title mono">MANUAL JOG / ACTUATORS</div>
            <div className="jog-row">
              <button
                type="button"
                className="jog-btn"
                disabled={estop}
                onMouseDown={() => controls.jogBelt(-1)}
                onMouseUp={() => controls.jogBelt(0)}
                onMouseLeave={() => controls.jogBelt(0)}
                onTouchStart={() => controls.jogBelt(-1)}
                onTouchEnd={() => controls.jogBelt(0)}
              >
                <ArrowLeft size={15} /> ถอยหลัง
              </button>
              <button
                type="button"
                className="jog-btn jog-fwd"
                disabled={estop}
                onMouseDown={() => controls.jogBelt(1)}
                onMouseUp={() => controls.jogBelt(0)}
                onMouseLeave={() => controls.jogBelt(0)}
                onTouchStart={() => controls.jogBelt(1)}
                onTouchEnd={() => controls.jogBelt(0)}
              >
                เดินหน้า <ArrowRight size={15} />
              </button>
            </div>
            <button
              type="button"
              className="jog-btn jog-pusher"
              disabled={estop}
              onMouseDown={() => controls.manualPusher(true)}
              onMouseUp={() => controls.manualPusher(false)}
              onMouseLeave={() => controls.manualPusher(false)}
              onTouchStart={() => controls.manualPusher(true)}
              onTouchEnd={() => controls.manualPusher(false)}
            >
              <MoveHorizontal size={15} /> กดค้างเพื่อหมุนตัวกั้นคัดแยก (Rotary Gate Y3)
            </button>
          </div>
        )}

        <label className="toggle-inline" style={{ marginBottom: 8 }}>
          <input
            id="auto-refill-magazine"
            name="autoRefillMagazine"
            type="checkbox"
            checked={autoRefillMag}
            onChange={(e) => onToggleAutoRefillMag?.(e.target.checked)}
          />
          <span>เติม Magazine อัตโนมัติเมื่อชิ้นงานหมด</span>
        </label>

        <div className="utility-row">
          <button type="button" className="util-btn" onClick={controls.refillMagazine}>
            <RefreshCw size={14} /> เติม Magazine
          </button>
          <button type="button" className="util-btn" onClick={controls.clearParts}>
            <Trash2 size={14} /> เคลียร์ชิ้นงาน
          </button>
        </div>
      </section>
    </aside>
  );
}
