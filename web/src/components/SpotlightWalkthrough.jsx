import React, { useEffect, useMemo, useState } from 'react';
import { X, ArrowRight, ArrowLeft, Sparkles, CheckCircle2 } from 'lucide-react';

// Compute ISO week key (e.g. "2026-W52") so the Spotlight Walkthrough auto-shows once per week
export function getCurrentWeekKey(date = new Date()) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = d.getUTCDay() || 7; // Mon=1 .. Sun=7
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((d - yearStart) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export function shouldAutoShowWeeklySpotlight(mode = 'home') {
  try {
    return localStorage.getItem(`initial_wcs_spotlight_week_${mode}`) !== getCurrentWeekKey();
  } catch {
    return false;
  }
}

export function markWeeklySpotlightShown(mode = 'home') {
  try {
    localStorage.setItem(`initial_wcs_spotlight_week_${mode}`, getCurrentWeekKey());
  } catch {
    // ignore
  }
}

const HOME_STEPS = [
  {
    selector: '[data-tour="home-project-card"]',
    title: 'คลิกที่การ์ดโปรเจกต์ตรงนี้เพื่อเข้าสู่ 3D Simulator',
    desc: 'เลือกชุดฝึก Conveyor & Stacking Magazine Station เพื่อเปิดหน้าจำลอง 3 มิติพร้อมเซ็นเซอร์และระบบลมนิวเมติกส์จริง',
  },
  {
    selector: '[data-tour="home-gateways-btn"]',
    title: 'กดตรงนี้เพื่อตั้งค่า Initial Gateways (PLC จริง)',
    desc: 'เพิ่มและจัดการ PLC หลายเครื่องพร้อมกัน 6 แบรนด์ (FX5U, Siemens S7, AB, OMRON, CODESYS) และซิงก์กับ Initial_Gateways.exe อัตโนมัติ',
  },
  {
    selector: '[data-tour="home-guide-btn"]',
    title: 'เปิดคู่มือหรือเรียกพาสอนใช้งานซ้ำได้ตรงนี้',
    desc: 'ดูวิธีควบคุมมุมกล้องของ PC / ไอแพด / มือถือ, ตาราง I/O Mapping และคีย์ลัดได้ทุกเมื่อจากปุ่มนี้ครับ',
  },
];

const SIM_STEPS = [
  {
    selector: '[data-tour="sim-play-btn"]',
    title: 'กดปุ่ม “เริ่มจำลอง” ตรงนี้!',
    desc: 'เริ่มรันการทำงานของชุดสายพานและท่อ Magazine ทันที (กดปุ่มเดิมอีกครั้งเมื่อต้องการหยุดการทำงานชั่วคราว)',
  },
  {
    selector: '[data-tour="sim-estop-btn"]',
    title: 'ปุ่มหยุดฉุกเฉิน (Emergency Stop)',
    desc: 'กดเพื่อตัดไฟมอเตอร์สายพานและตัดลมนิวเมติกส์ทั้งหมดทันทีเหมือนปุ่มเห็ด E-Stop บนตู้ควบคุมจริง',
  },
  {
    selector: '[data-tour="sim-gateways-btn"]',
    title: 'เชื่อมต่อ PLC จริง (Initial Gateways)',
    desc: 'กดตรงนี้เพื่อตั้งค่า IP / พอร์ต, ดูจุด I/O Mapping หรือเข้าหน้า TEST I/O เพื่อ Force ค่า X / Y / M / D ไปยัง PLC จริง',
  },
  {
    selector: '[data-tour="sim-tool-dock"]',
    title: 'แถบเครื่องมือมุมมอง 3 มิติ',
    desc: 'สลับโหมดแสดงผลโมเดล (Edges, Shaded, Wireframe, X-Ray), เปิด-ปิดเส้น Grid, แกน XYZ และจัดกล้องพอดีหน้าจอ',
  },
  {
    selector: '[data-tour="sim-camera-bar"]',
    title: 'แถบสลับมุมกล้องมาตรฐาน',
    desc: 'กดสลับมุมมอง Iso, Front, Back, Left, Right, Top, Bottom ได้ทันทีในคลิกเดียว (บน PC กดเลข 1–7 บนคีย์บอร์ดได้ด้วย)',
  },
  {
    selector: '[data-tour="sim-inspector-toggle"]',
    title: 'เปิด / ปิดแผงควบคุมหลัก',
    desc: 'กดปุ่มนี้เพื่อเปิดหรือซ่อนแผงควบคุม (บนมือถือจะเลื่อนขึ้นมาเป็น Bottom Sheet สวยๆ ด้านล่าง)',
  },
  {
    selector: '[data-tour="sim-op-modes"]',
    needInspectorTab: 'hmi',
    title: 'เลือกโหมดการทำงาน 3 แบบตรงนี้',
    desc: 'สลับระหว่าง จำลอง (DEMO) · ควบคุมเอง (MANUAL สำหรับกด Force สายพาน/ตัวกั้น/ตัวดีดเอง) · และ เขียน PLC (PROGRAMMER ให้ PLC จริงคุม 100%)',
  },
  {
    selector: '[data-tour="sim-inspector-tabs"]',
    needInspectorTab: 'hmi',
    title: 'สลับแท็บ ควบคุม · สถานะ I/O · แต่งสี',
    desc: 'ดูไฟเซ็นเซอร์ X/Y และค่า Analog 0–10V แบบเรียลไทม์ในแท็บ “สถานะ I/O” หรือจิ้มแต่งสีชิ้นส่วน 3D ทีละหน้าในแท็บ “แต่งสี”',
  },
];

export default function SpotlightWalkthrough({
  open,
  mode = 'sim', // 'home' | 'sim'
  onClose,
  onEnsureInspectorTab,
}) {
  const steps = useMemo(() => (mode === 'home' ? HOME_STEPS : SIM_STEPS), [mode]);
  const [idx, setIdx] = useState(0);
  const [rect, setRect] = useState(null);

  useEffect(() => {
    if (open) setIdx(0);
  }, [open, mode]);

  const currentStep = steps[idx] || steps[0];

  // Auto-open Inspector Drawer / switch tab when a step targets an element inside the Inspector
  useEffect(() => {
    if (!open || !currentStep) return;
    if (currentStep.needInspectorTab && onEnsureInspectorTab) {
      onEnsureInspectorTab(currentStep.needInspectorTab);
    }
  }, [open, currentStep, onEnsureInspectorTab]);

  // Measure target element rect live (handles drawer slide-in, resize, scroll)
  useEffect(() => {
    if (!open || !currentStep) return;
    let alive = true;

    const measure = () => {
      if (!alive) return;
      const el = document.querySelector(currentStep.selector);
      if (!el) {
        setRect(null);
        return;
      }
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) {
        setRect(null);
        return;
      }
      setRect({
        top: r.top,
        left: r.left,
        width: r.width,
        height: r.height,
        right: r.right,
        bottom: r.bottom,
      });
    };

    measure();
    const t1 = setTimeout(measure, 120);
    const t2 = setTimeout(measure, 320);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      alive = false;
      clearTimeout(t1);
      clearTimeout(t2);
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [open, currentStep, idx]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
      else if (e.key === 'ArrowRight') {
        if (idx < steps.length - 1) setIdx((i) => i + 1);
        else onClose?.();
      } else if (e.key === 'ArrowLeft' && idx > 0) {
        setIdx((i) => i - 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, idx, steps.length, onClose]);

  if (!open || !currentStep) return null;

  const vw = typeof window !== 'undefined' ? window.innerWidth : 1200;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const pad = 7;

  // Smart tooltip positioning: never clips off-screen on 390px mobile, iPad, or PC!
  const tipWidth = Math.min(340, vw - 24);
  const tipEstHeight = 196;
  let tipLeft = (vw - tipWidth) / 2;
  let tipTop = (vh - tipEstHeight) / 2;
  let placement = 'center';

  if (rect) {
    const centerX = rect.left + rect.width / 2;
    tipLeft = Math.max(12, Math.min(vw - tipWidth - 12, centerX - tipWidth / 2));

    const spaceBelow = vh - (rect.bottom + pad + 14);
    const spaceAbove = rect.top - pad - 14;

    if (spaceBelow >= tipEstHeight) {
      tipTop = rect.bottom + pad + 14;
      placement = 'below';
    } else if (spaceAbove >= tipEstHeight) {
      tipTop = Math.max(12, rect.top - pad - 14 - tipEstHeight);
      placement = 'above';
    } else {
      // Fallback: place in whichever half has more vertical space
      if (spaceBelow >= spaceAbove) {
        tipTop = Math.min(vh - tipEstHeight - 12, rect.bottom + pad + 12);
        placement = 'below';
      } else {
        tipTop = Math.max(12, rect.top - pad - 12 - tipEstHeight);
        placement = 'above';
      }
    }
  }

  return (
    <div className="spot-layer" role="dialog" aria-modal="true" aria-label="พาสอนใช้งานทีละปุ่ม">
      {/* Clickable transparent shield so user clicks Next/Back/Close cleanly */}
      <div className="spot-click-shield" onClick={onClose} />

      {/* Glowing Spotlight Cutout around the real UI element */}
      {rect ? (
        <div
          className="spot-ring"
          style={{
            top: `${Math.max(4, rect.top - pad)}px`,
            left: `${Math.max(4, rect.left - pad)}px`,
            width: `${rect.width + pad * 2}px`,
            height: `${rect.height + pad * 2}px`,
          }}
        >
          <span className="spot-ping-tag">กดตรงนี้</span>
        </div>
      ) : (
        <div className="spot-dim-fallback" />
      )}

      {/* Floating Coach-Mark Tooltip */}
      <div
        className={`spot-tooltip place-${placement}`}
        style={{
          top: `${tipTop}px`,
          left: `${tipLeft}px`,
          width: `${tipWidth}px`,
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="spot-tip-head">
          <span className="spot-step-pill">
            <Sparkles size={12} />
            <span>จุดที่ {idx + 1} / {steps.length}</span>
          </span>
          <button type="button" className="spot-close" onClick={onClose} title="ปิดการสอน [ESC]">
            <X size={15} />
          </button>
        </div>

        <h3 className="spot-tip-title">{currentStep.title}</h3>
        <p className="spot-tip-desc">{currentStep.desc}</p>

        <div className="spot-tip-foot">
          <div className="spot-mini-dots">
            {steps.map((_, i) => (
              <span key={i} className={`spot-dot ${i === idx ? 'active' : i < idx ? 'done' : ''}`} />
            ))}
          </div>

          <div className="spot-tip-btns">
            {idx > 0 && (
              <button type="button" className="tour-btn ghost spot-sm" onClick={() => setIdx((i) => i - 1)}>
                <ArrowLeft size={13} />
                <span>ก่อนหน้า</span>
              </button>
            )}
            {idx < steps.length - 1 ? (
              <button type="button" className="tour-btn primary spot-sm" onClick={() => setIdx((i) => i + 1)}>
                <span>จุดถัดไป</span>
                <ArrowRight size={13} />
              </button>
            ) : (
              <button type="button" className="tour-btn primary spot-sm" onClick={onClose}>
                <CheckCircle2 size={13} />
                <span>เข้าใจแล้ว!</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
