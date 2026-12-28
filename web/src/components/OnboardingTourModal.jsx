import React, { useEffect, useState } from 'react';
import {
  X,
  ArrowRight,
  ArrowLeft,
  Monitor,
  Smartphone,
  Tablet,
  Sparkles,
  BookOpen,
  Cpu,
  Sliders,
  Palette,
  MousePointerClick,
  Hand,
  Wifi,
  CheckCircle2,
  Play,
} from 'lucide-react';

export const ONBOARDING_STORAGE_KEY = 'initial_wcs_onboarding_done_v1';

export function detectDeviceCategory() {
  if (typeof window === 'undefined') return 'pc';
  const w = window.innerWidth;
  if (w <= 680) return 'mobile';
  if (w <= 1024) return 'ipad';
  return 'pc';
}

export default function OnboardingTourModal({ open, onClose, onOpenFullGuide, onStartSpotlight }) {
  const [step, setStep] = useState(0);
  const [device, setDevice] = useState(() => detectDeviceCategory());

  useEffect(() => {
    if (open) {
      setStep(0);
      setDevice(detectDeviceCategory());
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === 'Escape') handleFinish();
      else if (e.key === 'ArrowRight' && step < 4) setStep((s) => s + 1);
      else if (e.key === 'ArrowLeft' && step > 0) setStep((s) => s - 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, step]);

  if (!open) return null;

  const handleFinish = () => {
    try {
      localStorage.setItem(ONBOARDING_STORAGE_KEY, '1');
    } catch {
      // ignore
    }
    onClose?.();
  };

  const handleOpenGuide = () => {
    try {
      localStorage.setItem(ONBOARDING_STORAGE_KEY, '1');
    } catch {
      // ignore
    }
    onClose?.();
    onOpenFullGuide?.();
  };

  const totalSteps = 5;

  return (
    <div className="tour-backdrop" onClick={handleFinish}>
      <div className="tour-card" onClick={(e) => e.stopPropagation()}>
        {/* Top Progress Bar */}
        <div className="tour-top-bar">
          <div className="tour-badge">
            <Sparkles size={13} />
            <span>ทัวร์แนะนำการใช้งาน · ขั้นตอน {step + 1}/{totalSteps}</span>
          </div>
          <button
            type="button"
            className="tour-skip-btn"
            onClick={handleFinish}
            title="ข้ามการแนะนำ"
          >
            <span>ข้าม</span>
            <X size={15} />
          </button>
        </div>

        {/* Animated Visual Stage */}
        <div className="tour-stage" key={`step-${step}-${device}`}>
          {step === 0 && (
            <div className="tour-visual tour-vis-welcome">
              <div className="tour-orbit-wrap">
                <span className="tour-ring ring-a" />
                <span className="tour-ring ring-b" />
                <div className="tour-logo-core">
                  <img src="/logo.png" alt="Initial WCS Automation" />
                </div>
              </div>
              <div className="tour-float-chips">
                <span className="tour-chip c-blue">3D CAD เสมือนจริง</span>
                <span className="tour-chip c-orange">เชื่อม PLC 6 แบรนด์</span>
                <span className="tour-chip c-green">รองรับ PC · iPad · มือถือ</span>
              </div>
            </div>
          )}

          {step === 1 && (
            <div className="tour-visual tour-vis-controls">
              {/* Device Switcher */}
              <div className="tour-device-switch">
                <button
                  type="button"
                  className={device === 'pc' ? 'active' : ''}
                  onClick={() => setDevice('pc')}
                >
                  <Monitor size={14} />
                  <span>PC</span>
                </button>
                <button
                  type="button"
                  className={device === 'ipad' ? 'active' : ''}
                  onClick={() => setDevice('ipad')}
                >
                  <Tablet size={14} />
                  <span>ไอแพด</span>
                </button>
                <button
                  type="button"
                  className={device === 'mobile' ? 'active' : ''}
                  onClick={() => setDevice('mobile')}
                >
                  <Smartphone size={14} />
                  <span>มือถือ</span>
                </button>
              </div>

              {device === 'pc' ? (
                <div className="tour-gesture-grid">
                  <div className="tour-gesture-box">
                    <div className="gesture-anim anim-orbit">
                      <MousePointerClick size={22} />
                    </div>
                    <strong>คลิกซ้าย + ลาก</strong>
                    <span>หมุนดูเครื่อง 360°</span>
                  </div>
                  <div className="tour-gesture-box">
                    <div className="gesture-anim anim-zoom">
                      <span className="wheel-pill" />
                    </div>
                    <strong>ลูกกลิ้งเมาส์</strong>
                    <span>ซูมเข้า-ออกตามจุดชี้</span>
                  </div>
                  <div className="tour-gesture-box">
                    <div className="gesture-anim anim-pan">
                      <span className="kbd-key">1–7</span>
                    </div>
                    <strong>ปุ่ม 1–7 / F / I</strong>
                    <span>สลับมุมกล้อง / เปิดแผงข้าง</span>
                  </div>
                </div>
              ) : (
                <div className="tour-gesture-grid">
                  <div className="tour-gesture-box">
                    <div className="gesture-anim anim-orbit">
                      <Hand size={22} />
                    </div>
                    <strong>1 นิ้วลาก</strong>
                    <span>หมุนดูโมเดล 3 มิติ</span>
                  </div>
                  <div className="tour-gesture-box">
                    <div className="gesture-anim anim-pinch">
                      <span className="pinch-dot d1" />
                      <span className="pinch-dot d2" />
                    </div>
                    <strong>2 นิ้วถ่าง / หุบ</strong>
                    <span>ซูมเข้า-ออกอย่างอิสระ</span>
                  </div>
                  <div className="tour-gesture-box">
                    <div className="gesture-anim anim-sheet">
                      <span className="mini-sheet" />
                    </div>
                    <strong>{device === 'mobile' ? 'แผง Bottom Sheet' : 'แผงควบคุมข้างจอ'}</strong>
                    <span>แตะไอคอนมุมขวาบนเพื่อเปิด</span>
                  </div>
                </div>
              )}
            </div>
          )}

          {step === 2 && (
            <div className="tour-visual tour-vis-modes">
              <div className="tour-mode-cards">
                <div className="tour-mode-card m-demo">
                  <div className="tm-icon"><Play size={16} /></div>
                  <strong>DEMO MODE</strong>
                  <span>จำลองลำดับอัตโนมัติ ตรวจความสูง Coin &amp; คัดแยกครบวงจร</span>
                </div>
                <div className="tour-mode-card m-manual">
                  <div className="tm-icon"><Sliders size={16} /></div>
                  <strong>MANUAL</strong>
                  <span>กด Force สายพาน เดินหน้า/ถอยหลัง ตัวกั้น และตัวดีดเอง</span>
                </div>
                <div className="tour-mode-card m-prog">
                  <div className="tm-icon"><Cpu size={16} /></div>
                  <strong>PROGRAMMER</strong>
                  <span>ล็อกปุ่มบนเว็บ — รอรับคำสั่งจากโปรแกรม PLC จริง 100%</span>
                </div>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="tour-visual tour-vis-plc">
              <div className="plc-flow-diagram">
                <div className="flow-node n-web">
                  <Monitor size={20} />
                  <span>Web 3D Sim</span>
                </div>
                <div className="flow-wire">
                  <span className="flow-packet p1" />
                  <span className="flow-packet p2" />
                </div>
                <div className="flow-node n-gw">
                  <Wifi size={20} />
                  <span>Gateways .exe</span>
                </div>
                <div className="flow-wire">
                  <span className="flow-packet p1" />
                  <span className="flow-packet p2" />
                </div>
                <div className="flow-node n-plc">
                  <Cpu size={20} />
                  <span>PLC จริง (LAN)</span>
                </div>
              </div>
              <div className="tour-plc-brands">
                <span>Mitsubishi FX5U</span>
                <span>Siemens S7</span>
                <span>Allen-Bradley</span>
                <span>OMRON</span>
                <span>CODESYS</span>
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="tour-visual tour-vis-paint">
              <div className="paint-demo-box">
                <div className="paint-cad-face">
                  <span className="paint-swatch s1" />
                  <span className="paint-swatch s2" />
                  <span className="paint-swatch s3" />
                </div>
                <div className="paint-demo-info">
                  <div className="paint-tag"><Palette size={13} /> แต่งสี CAD ทีละหน้า</div>
                  <p>เลือกชิ้นส่วนก่อนแล้วค่อยลงสี หรือเติมชิ้นงานในท่อ Magazine ได้ทันทีเมื่อชิ้นงานหมด</p>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Step Copy */}
        <div className="tour-copy">
          {step === 0 && (
            <>
              <h2>ยินดีต้อนรับสู่ Initial WCS Automation</h2>
              <p>
                แพลตฟอร์มจำลองชุดฝึก <strong>Festo MPS Conveyor &amp; Magazine 3 มิติ</strong> พร้อมเชื่อมต่อ
                PLC จริงผ่านสาย LAN — มาดูวิธีใช้งานแบบเร็วๆ ใน 30 วินาทีกันครับ!
              </p>
            </>
          )}
          {step === 1 && (
            <>
              <h2>
                การควบคุมมุมกล้อง 3 มิติ (
                {device === 'pc' ? 'พีซี' : device === 'ipad' ? 'ไอแพด' : 'มือถือ'})
              </h2>
              <p>
                {device === 'pc'
                  ? 'ใช้เมาส์หมุน-ซูมได้ลื่นเหมือนโปรแกรม CAD พร้อมแถบมุมกล้องด้านล่าง (Iso, Front, Top) และคีย์ลัด 1–7'
                  : 'ออกแบบสำหรับหน้าจอสัมผัสโดยเฉพาะ หมุนซูมได้ด้วยนิ้ว และเปิดแผงควบคุมได้จากปุ่มมุมขวาบน'}
              </p>
            </>
          )}
          {step === 2 && (
            <>
              <h2>3 โหมดการทำงานอัจฉริยะ</h2>
              <p>
                สลับโหมดได้ตลอดเวลาในแถบ <strong>ควบคุม</strong> — เริ่มลองดูการทำงานใน{' '}
                <strong>DEMO MODE</strong> หรือสลับเป็น <strong>PROGRAMMER</strong> เพื่อทดสอบโค้ด PLC จริง
              </p>
            </>
          )}
          {step === 3 && (
            <>
              <h2>เชื่อมต่อ PLC จริงแบบเรียลไทม์ (Initial Gateways)</h2>
              <p>
                ดาวน์โหลดและเปิด <strong>Initial_Gateways.exe</strong> บนคอมที่ต่อสาย LAN กับ PLC
                เว็บจะตรวจจับและซิงก์รายการ PLC ให้อัตโนมัติทันทีโดยไม่ต้องรีเฟรช!
              </p>
            </>
          )}
          {step === 4 && (
            <>
              <h2>พร้อมเริ่มต้นใช้งานแล้ว!</h2>
              <p>
                คุณสามารถแต่งสีชิ้นส่วน 3D, ดูสถานะเซ็นเซอร์สด, หรือเปิดดู{' '}
                <strong>คู่มือการใช้งานฉบับเต็ม</strong> ได้ทุกเมื่อจากปุ่มรูปหนังสือด้านบนครับ
              </p>
            </>
          )}
        </div>

        {/* Footer Stepper + Controls */}
        <div className="tour-footer">
          <div className="tour-dots" role="tablist" aria-label="Tour Steps">
            {Array.from({ length: totalSteps }).map((_, idx) => (
              <button
                key={idx}
                type="button"
                className={`tour-dot ${idx === step ? 'active' : idx < step ? 'done' : ''}`}
                onClick={() => setStep(idx)}
                aria-label={`ขั้นตอนที่ ${idx + 1}`}
              />
            ))}
          </div>

          <div className="tour-actions">
            {step > 0 ? (
              <button
                type="button"
                className="tour-btn ghost"
                onClick={() => setStep((s) => s - 1)}
              >
                <ArrowLeft size={14} />
                <span>ย้อนกลับ</span>
              </button>
            ) : (
              <button type="button" className="tour-btn ghost" onClick={handleOpenGuide}>
                <BookOpen size={14} />
                <span>เปิดคู่มือเต็ม</span>
              </button>
            )}

            {step < totalSteps - 1 ? (
              <button
                type="button"
                className="tour-btn primary"
                onClick={() => setStep((s) => s + 1)}
              >
                <span>ถัดไป</span>
                <ArrowRight size={14} />
              </button>
            ) : (
              <>
                {onStartSpotlight && (
                  <button
                    type="button"
                    className="tour-btn ghost"
                    onClick={() => {
                      try { localStorage.setItem(ONBOARDING_STORAGE_KEY, '1'); } catch {}
                      onStartSpotlight();
                    }}
                  >
                    <MousePointerClick size={14} />
                    <span>พาชี้ปุ่มจริง</span>
                  </button>
                )}
                <button type="button" className="tour-btn primary" onClick={handleFinish}>
                  <CheckCircle2 size={15} />
                  <span>เริ่มใช้งานเลย!</span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
