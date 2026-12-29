import React from 'react';
import { Radio, Zap, BarChart3, Terminal, Wrench, RotateCcw, Ruler, Cpu } from 'lucide-react';

function InputRow({ idx, tag, label, active, color = 'blue', canForce, forceState, onForce }) {
  const isForced = canForce && forceState !== -1;
  return (
    <div className={`io-row ${active ? 'is-on' : ''} ${isForced ? 'is-forced' : ''}`}>
      <span className="io-tag mono">{tag}</span>
      <span className="io-label">{label}</span>
      {canForce && (
        <div className="force-mini-group" title="Force Input (AUTO / 0 / 1)">
          <button
            type="button"
            className={`fm-btn ${forceState === -1 ? 'active' : ''}`}
            onClick={() => onForce(idx, -1)}
          >
            A
          </button>
          <button
            type="button"
            className={`fm-btn ${forceState === 0 ? 'active-off' : ''}`}
            onClick={() => onForce(idx, 0)}
          >
            0
          </button>
          <button
            type="button"
            className={`fm-btn ${forceState === 1 ? 'active-on' : ''}`}
            onClick={() => onForce(idx, 1)}
          >
            1
          </button>
        </div>
      )}
      <span className={`io-led ${active ? `led-${color}` : ''}`} />
    </div>
  );
}

function OutputRow({ idx, tag, label, active, color = 'green', canForce, forcedOn, estop, onForce }) {
  return (
    <div className={`io-row ${active ? 'is-on' : ''} ${forcedOn ? 'is-forced' : ''}`}>
      <span className="io-tag mono">{tag}</span>
      <span className="io-label">{label}</span>
      {canForce && (
        <button
          type="button"
          className={`force-out-btn mono ${forcedOn ? 'is-active' : ''}`}
          disabled={estop}
          onClick={() => onForce(idx, !forcedOn)}
        >
          {forcedOn ? 'ON' : 'OFF'}
        </button>
      )}
      <span className={`io-led ${active ? `led-${color}` : ''}`} />
    </div>
  );
}

export default function TelemetryPanel({
  snapshot,
  controls,
  programmerMode = false,
  plcSyncStatus = null,
}) {
  const s = snapshot?.sensors || {};
  const a = snapshot?.actuators || {};
  const events = snapshot?.events || [];
  const isAuto = snapshot?.is_auto ?? true;
  const estop = snapshot?.estop_engaged ?? false;
  const forcedInputs = snapshot?.forced_inputs || [-1, -1, -1, -1, -1, -1, -1];
  const forcedOutputs = snapshot?.forced_outputs || [false, false, false, false];
  const analogV = snapshot?.analog_voltage_v ?? 0;
  const analogH = snapshot?.analog_height_mm ?? 0;
  const analogD = snapshot?.analog_distance_mm ?? 71.3;
  const analogRaw = snapshot?.analog_raw_counts ?? 0;
  const analogForcedV = snapshot?.analog_forced_v ?? -1;
  const isAnalogForced = !isAuto && !programmerMode && analogForcedV >= 0;
  const canForce = !isAuto && !programmerMode;
  const hasAnyForce =
    !programmerMode &&
    (forcedInputs.some((v) => v !== -1) || forcedOutputs.some((v) => v) || isAnalogForced);

  const total = snapshot?.total_processed ?? 0;
  const pass = snapshot?.pass_count ?? 0;
  const reject = snapshot?.reject_count ?? 0;
  const ppm = (snapshot?.throughput_ppm ?? 0).toFixed(1);
  const beltMms = Math.round(snapshot?.belt_speed_mms ?? 0);

  return (
    <aside className="panel telemetry-panel">
      {/* Mode Status Banner: Programmer Mode (External PLC) vs Manual Force I/O */}
      {programmerMode ? (
        <div className="force-banner is-plc">
          <div className="force-banner-left">
            <Cpu size={14} />
            <span>โหมด Programmer · ควบคุมจาก PLC ภายนอก</span>
          </div>
          <span
            className={`plc-banner-pill mono ${plcSyncStatus?.state === 'live' ? 'is-ok' : ''}`}
          >
            {plcSyncStatus?.state === 'live'
              ? plcSyncStatus?.latencyMs != null
                ? `LIVE · ${plcSyncStatus.latencyMs}ms`
                : 'LIVE'
              : 'PLC'}
          </span>
        </div>
      ) : (
        <div className={`force-banner ${canForce ? 'is-manual' : ''}`}>
          <div className="force-banner-left">
            <Wrench size={14} />
            <span>{canForce ? 'โหมด Force I/O เปิดใช้งานอยู่' : 'สลับเป็น Manual เพื่อ Force I/O'}</span>
          </div>
          {canForce ? (
            hasAnyForce && (
              <button type="button" className="force-clear-btn" onClick={controls.clearForces}>
                <RotateCcw size={12} /> ปลด Force
              </button>
            )
          ) : (
            <button
              type="button"
              className="force-switch-btn"
              disabled={estop}
              onClick={() => controls.setMode(false)}
            >
              เปิด Manual
            </button>
          )}
        </div>
      )}

      {/* Live Belt Motion Status + Counters */}
      <section className="control-card">
        <div className="section-label-row">
          <span className="section-label">
            <BarChart3 size={14} /> ตัวนับชิ้นงาน &amp; สายพาน
          </span>
          <span
            className={`belt-live-tag mono ${
              a.conveyor_fwd ? 'is-fwd' : a.conveyor_rev ? 'is-rev' : ''
            }`}
          >
            {a.conveyor_fwd
              ? `▸ FWD ${Math.abs(beltMms)} mm/s`
              : a.conveyor_rev
              ? `◂ REV ${Math.abs(beltMms)} mm/s`
              : '■ STOP'}
          </span>
        </div>
        <div className="kpi-grid">
          <div className="kpi-box">
            <span className="kpi-name">ทั้งหมด (Total)</span>
            <strong className="kpi-val mono">{total}</strong>
          </div>
          <div className="kpi-box">
            <span className="kpi-name">ผ่าน (Pass)</span>
            <strong className="kpi-val mono">{pass}</strong>
          </div>
          <div className="kpi-box">
            <span className="kpi-name">คัดแยก (Reject)</span>
            <strong className="kpi-val mono">{reject}</strong>
          </div>
          <div className="kpi-box">
            <span className="kpi-name">อัตราผลิต</span>
            <strong className="kpi-val mono">
              {ppm} <small>p/m</small>
            </strong>
          </div>
        </div>
      </section>

      {/* Analog 0-10V Distance Sensor — Festo SOEG-RTD-Q20 (20..80 mm -> 0..10 V) */}
      <section className={`control-card ${isAnalogForced ? 'analog-forced-card' : ''}`}>
        <div className="section-label-row">
          <span className="section-label">
            <Ruler size={14} /> C.AI0 — SOEG-RTD-Q20 (20–80 mm)
          </span>
          <strong className="analog-volt-badge mono">{analogV.toFixed(2)} V</strong>
        </div>

        <div className="analog-meter-track">
          <div
            className="analog-meter-fill"
            style={{ width: `${Math.min(100, Math.max(0, (analogV / 10) * 100))}%` }}
          />
        </div>

        <div className="analog-stats-row mono">
          <span>ระยะ: <strong>{analogD.toFixed(1)} mm</strong></span>
          <span>สูง: <strong>{analogH.toFixed(1)} mm</strong></span>
          <span>ADC: <strong>{analogRaw}</strong></span>
        </div>

        {canForce && (
          <div className="analog-force-row">
            <button
              type="button"
              className={`fm-btn ${!isAnalogForced ? 'active' : ''}`}
              onClick={() => controls.forceAnalog(-1)}
            >
              AUTO
            </button>
            <input
              id="force-ai0"
              name="forceAi0"
              type="range"
              min="0"
              max="10"
              step="0.1"
              value={isAnalogForced ? analogForcedV : Number(analogV.toFixed(1))}
              onChange={(e) => controls.forceAnalog(Number(e.target.value))}
              className="range-slider"
            />
          </div>
        )}
      </section>

      {/* PLC Outputs — Festo Mini-I/O-Terminal Pinout */}
      <section className="control-card">
        <div className="section-label">
          <Zap size={14} /> เอาต์พุต (Festo Mini-I/O Outputs)
        </div>
        <div className="io-list">
          <OutputRow
            idx={0}
            tag="C.Q0"
            label="Conveyor forwards (เดินหน้า)"
            active={a.conveyor_fwd}
            color="green"
            canForce={canForce}
            forcedOn={!!forcedOutputs[0]}
            estop={estop}
            onForce={controls.forceOutput}
          />
          <OutputRow
            idx={1}
            tag="C.Q1"
            label="Conveyor backwards (ถอยหลัง)"
            active={a.conveyor_rev}
            color="orange"
            canForce={canForce}
            forcedOn={!!forcedOutputs[1]}
            estop={estop}
            onForce={controls.forceOutput}
          />
          <OutputRow
            idx={2}
            tag="M.Q0"
            label="Slide advance (-MB1 กระบอกดัน)"
            active={a.solenoid_mag_eject}
            color="blue"
            canForce={canForce}
            forcedOn={!!forcedOutputs[2]}
            estop={estop}
            onForce={controls.forceOutput}
          />
          <OutputRow
            idx={3}
            tag="C.Q2"
            label="Feed separator (ตัวกั้นหมุน)"
            active={a.solenoid_sort_push}
            color="orange"
            canForce={canForce}
            forcedOn={!!forcedOutputs[3]}
            estop={estop}
            onForce={controls.forceOutput}
          />
        </div>
      </section>

      {/* PLC Inputs — Festo Mini-I/O-Terminal Pinout */}
      <section className="control-card">
        <div className="section-label">
          <Radio size={14} /> อินพุต (Festo Mini-I/O Inputs)
        </div>
        <div className="io-list">
          <InputRow
            idx={0}
            tag="C.I0"
            label="Part at start (B1 ซ้าย)"
            active={s.conv_s1_left}
            color="blue"
            canForce={canForce}
            forceState={forcedInputs[0] ?? -1}
            onForce={controls.forceInput}
          />
          <InputRow
            idx={1}
            tag="C.I1"
            label="Part at middle (B2 กลาง)"
            active={s.conv_s2_mid}
            color="orange"
            canForce={canForce}
            forceState={forcedInputs[1] ?? -1}
            onForce={controls.forceInput}
          />
          <InputRow
            idx={2}
            tag="C.I2"
            label="No part at end (B3 NC)"
            active={!s.conv_s3_right}
            color="green"
            canForce={canForce}
            forceState={forcedInputs[2] ?? -1}
            onForce={controls.forceInput}
          />
          <InputRow
            idx={3}
            tag="C.I3"
            label="Inductive (ตรวจโลหะ)"
            active={s.inductive_metal}
            color="orange"
            canForce={canForce}
            forceState={forcedInputs[3] ?? -1}
            onForce={controls.forceInput}
          />
          <InputRow
            idx={4}
            tag="M.I0"
            label="Slide retracted (-BG1)"
            active={s.mag_pusher_retracted}
            color="blue"
            canForce={canForce}
            forceState={forcedInputs[4] ?? -1}
            onForce={controls.forceInput}
          />
          <InputRow
            idx={5}
            tag="M.I1"
            label="Slide advanced (-BG2)"
            active={s.mag_pusher_extended}
            color="orange"
            canForce={canForce}
            forceState={forcedInputs[5] ?? -1}
            onForce={controls.forceInput}
          />
          <InputRow
            idx={6}
            tag="M.I2"
            label="Magazine empty"
            active={s.mag_empty}
            color="red"
            canForce={canForce}
            forceState={forcedInputs[6] ?? -1}
            onForce={controls.forceInput}
          />
        </div>
      </section>

      {/* Event Log */}
      <section className="control-card event-log-card">
        <div className="section-label">
          <Terminal size={14} /> บันทึกการทำงาน (Event Log)
        </div>
        <div className="event-log-list">
          {events.length === 0 ? (
            <div className="event-empty">ยังไม่มีเหตุการณ์</div>
          ) : (
            events.slice(0, 10).map((ev) => (
              <div key={ev.id} className={`event-item level-${ev.level}`}>
                <span className="event-time mono">{ev.time_sec.toFixed(1)}s</span>
                <span className="event-msg">{ev.message}</span>
              </div>
            ))
          )}
        </div>
      </section>
    </aside>
  );
}
