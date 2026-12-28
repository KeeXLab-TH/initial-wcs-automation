import React, { useState } from 'react';
import { Ruler, ChevronDown, ChevronUp } from 'lucide-react';

// Live Festo SOEG-RTD-Q20 Overhead Analog Distance Sensor Readout HUD
// Linear mapping: 0.00V -> 20.0 mm | 10.00V -> 80.0 mm (d = 20 + (V / 10) * 60)
export default function DistanceSensorHud({ snapshot }) {
  const [collapsed, setCollapsed] = useState(false);

  const voltage = Number(snapshot?.analog_voltage_v ?? 0);
  const distanceMm =
    snapshot?.analog_distance_mm !== undefined
      ? Number(snapshot.analog_distance_mm)
      : 20 + (voltage / 10) * 60;
  const heightMm = Number(snapshot?.analog_height_mm ?? Math.max(0, 72.8 - distanceMm));
  const rawCounts =
    snapshot?.analog_raw_counts !== undefined
      ? Number(snapshot.analog_raw_counts)
      : Math.round((voltage / 10) * 4000);
  const pct = Math.max(0, Math.min(100, (voltage / 10) * 100));
  const hasPart = heightMm > 2.5;

  if (collapsed) {
    return (
      <button
        type="button"
        className={`dist-hud-pill glass ${hasPart ? 'detecting' : ''}`}
        onClick={() => setCollapsed(false)}
        title="ขยายดูรายละเอียด Distance Sensor (SOEG-RTD-Q20)"
      >
        <span className={`dist-hud-dot ${hasPart ? 'active' : ''}`} />
        <Ruler size={13} />
        <span className="dist-hud-pill-v">{voltage.toFixed(2)} V</span>
        <span className="dist-hud-sep">·</span>
        <span className="dist-hud-pill-mm">{distanceMm.toFixed(1)} mm</span>
        <ChevronDown size={13} />
      </button>
    );
  }

  return (
    <div className={`dist-hud glass ${hasPart ? 'detecting' : ''}`}>
      <div className="dist-hud-hd">
        <div className="dist-hud-title">
          <span className={`dist-hud-dot ${hasPart ? 'active' : ''}`} />
          <Ruler size={14} className="dist-hud-ico" />
          <span>Distance Sensor</span>
          <span className="dist-hud-tag">C.AI0 · D100</span>
        </div>
        <button
          type="button"
          className="dist-hud-min"
          onClick={() => setCollapsed(true)}
          title="ย่อให้เล็กลง"
        >
          <ChevronUp size={14} />
        </button>
      </div>

      <div className="dist-hud-metrics">
        <div className="dist-metric">
          <span className="dist-metric-lbl">แรงดันอนาล็อก</span>
          <div className="dist-metric-val blue">
            {voltage.toFixed(2)}
            <small>V</small>
          </div>
        </div>
        <div className="dist-metric-div" />
        <div className="dist-metric">
          <span className="dist-metric-lbl">ระยะห่าง (คำนวณ)</span>
          <div className="dist-metric-val navy">
            {distanceMm.toFixed(1)}
            <small>mm</small>
          </div>
        </div>
      </div>

      <div className="dist-bar-wrap">
        <div className="dist-bar-track">
          <div className="dist-bar-fill" style={{ width: `${pct.toFixed(1)}%` }} />
        </div>
        <div className="dist-bar-scale">
          <span>0 V · 20 mm</span>
          <span>10 V · 80 mm</span>
        </div>
      </div>

      <div className="dist-hud-foot">
        <span>
          D100: <strong>{rawCounts}</strong>
        </span>
        <span className={`dist-height-chip ${hasPart ? 'has-part' : ''}`}>
          ความสูงชิ้นงาน: <strong>{heightMm.toFixed(1)} mm</strong>
        </span>
      </div>
    </div>
  );
}
