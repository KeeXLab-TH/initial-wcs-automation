import React, { useEffect, useState } from 'react';
import {
  X,
  BookOpen,
  Sparkles,
  Monitor,
  Tablet,
  Smartphone,
  MousePointerClick,
  Hand,
  Cpu,
  Sliders,
  Palette,
  Wifi,
  Download,
  HelpCircle,
  Play,
  Keyboard,
  Layers,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import { detectDeviceCategory } from './OnboardingTourModal.jsx';

const SECTIONS = [
  { id: 'quickstart', label: 'เริ่มต้นใช้งาน', icon: Play },
  { id: 'controls', label: 'ควบคุม 3D & คีย์ลัด', icon: Keyboard },
  { id: 'modes', label: 'โหมด & ตาราง I/O', icon: Sliders },
  { id: 'plc', label: 'เชื่อมต่อ PLC จริง', icon: Cpu },
  { id: 'tips', label: 'ทริค & แก้ปัญหา', icon: HelpCircle },
];

const SHORTCUTS = [
  { keys: '1 – 7', desc: 'สลับมุมกล้องมาตรฐาน (Iso, Front, Back, Left, Right, Top, Bottom)' },
  { keys: 'F', desc: 'จัดมุมกล้อง Isometric ให้พอดีหน้าจอ (Fit to Screen)' },
  { keys: 'G', desc: 'เปิด/ปิด เส้นตารางพื้น (Grid)' },
  { keys: 'X', desc: 'เปิด/ปิด แกนพิกัด X Y Z (Axes)' },
  { keys: 'B', desc: 'เปิด/ปิด กรอบขอบเขตชิ้นงาน (Bounding Box)' },
  { keys: 'R', desc: 'หมุนกล้องรอบเครื่องอัตโนมัติ (Auto-Rotate)' },
  { keys: 'I', desc: 'เปิด/ปิด แผงควบคุมด้านขวา (Inspector Drawer)' },
  { keys: 'ESC', desc: 'ปิดหน้าต่าง Modal (Gateways, Admin, คู่มือ)' },
];

const IO_REFERENCE = [
  { addr: 'X0', festo: 'C.I0', dir: 'IN', desc: 'เซ็นเซอร์ตรวจจับชิ้นงานต้นสายพาน (Start Sensor)' },
  { addr: 'X1', festo: 'C.I1', dir: 'IN', desc: 'เซ็นเซอร์ตรวจจับชิ้นงานจุดตัวกั้น (Mid / Separator Sensor)' },
  { addr: 'X2', festo: 'C.I2', dir: 'IN', desc: 'เซ็นเซอร์ตรวจจับชิ้นงานปลายสายพาน (End Sensor)' },
  { addr: 'X3', festo: 'M.I0', dir: 'IN', desc: 'เซ็นเซอร์ตรวจจับชิ้นงานในท่อ Magazine (Part Present)' },
  { addr: 'X4', festo: 'M.I1', dir: 'IN', desc: 'รีดสวิตช์กระบอกสูบดีดหดสุด (Ejector Retracted)' },
  { addr: 'X5', festo: 'M.I2', dir: 'IN', desc: 'รีดสวิตช์กระบอกสูบดีดยืดสุด (Ejector Extended)' },
  { addr: 'D100', festo: 'C.AI0', dir: 'AI', desc: 'เซ็นเซอร์วัดระยะความสูง SOEG-RTD-Q20 (0–10V / 0–4000)' },
  { addr: 'Y0', festo: 'C.Q0', dir: 'OUT', desc: 'มอเตอร์สายพานเดินหน้า (Conveyor Forward)' },
  { addr: 'Y1', festo: 'C.Q1', dir: 'OUT', desc: 'มอเตอร์สายพานถอยหลัง (Conveyor Reverse)' },
  { addr: 'Y2', festo: 'C.Q2', dir: 'OUT', desc: 'โซลินอยด์ตัวกั้นคัดแยก (Rotary Separator Gate)' },
  { addr: 'Y3', festo: 'M.Q0', dir: 'OUT', desc: 'โซลินอยด์กระบอกสูบดีดชิ้นงานออกจาก Magazine (Ejector)' },
  { addr: 'D200', festo: 'C.AQ0', dir: 'AO', desc: 'อนาล็อกควบคุมความเร็วสายพาน (0–10V / 0–4000)' },
];

export default function UserGuideModal({ open, onClose, onReplayTour, onStartSpotlight }) {
  const [section, setSection] = useState('quickstart');
  const [device, setDevice] = useState(() => detectDeviceCategory());

  useEffect(() => {
    if (open) {
      setDevice(detectDeviceCategory());
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="plc-modal-backdrop" onClick={onClose}>
      <div className="plc-modal-shell glass guide-shell" onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <header className="plc-modal-header plc-hdr-slim guide-header">
          <div className="plc-modal-brand">
            <div className="plc-modal-logo">
              <img src="/logo.png" alt="Initial WCS Automation" />
            </div>
            <div className="plc-brand-inline">
              <h2>
                <span className="brand-navy">คู่มือ</span>{' '}
                <span className="brand-blue">การใช้งาน</span>
                <span className="brand-orange-pill">USER GUIDE</span>
              </h2>
              <p>เรียนรู้การใช้งาน 3D Simulator และเชื่อมต่อ PLC จริง (PC · ไอแพด · มือถือ)</p>
            </div>
          </div>

          <div className="plc-modal-actions">
            {onStartSpotlight && (
              <button
                type="button"
                className="plc-hdr-btn"
                onClick={onStartSpotlight}
                title="พาชี้แนะนำปุ่มจริงทีละจุดบนหน้าจอ"
              >
                <MousePointerClick size={14} />
                <span>พาชี้ปุ่มจริง</span>
              </button>
            )}
            <button
              type="button"
              className="plc-hdr-btn primary"
              onClick={() => {
                onClose?.();
                onReplayTour?.();
              }}
            >
              <Sparkles size={14} />
              <span>เล่นทัวร์สอนใช้งาน</span>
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

        {/* Body: Left Nav + Scrollable Content */}
        <div className="guide-layout">
          <aside className="guide-sidebar">
            <div className="guide-device-box">
              <span className="guide-device-label">แสดงคู่มือสำหรับอุปกรณ์:</span>
              <div className="guide-device-pills">
                <button
                  type="button"
                  className={device === 'pc' ? 'active' : ''}
                  onClick={() => setDevice('pc')}
                >
                  <Monitor size={13} />
                  <span>PC</span>
                </button>
                <button
                  type="button"
                  className={device === 'ipad' ? 'active' : ''}
                  onClick={() => setDevice('ipad')}
                >
                  <Tablet size={13} />
                  <span>ไอแพด</span>
                </button>
                <button
                  type="button"
                  className={device === 'mobile' ? 'active' : ''}
                  onClick={() => setDevice('mobile')}
                >
                  <Smartphone size={13} />
                  <span>มือถือ</span>
                </button>
              </div>
            </div>

            <nav className="guide-nav" aria-label="หัวข้อคู่มือ">
              {SECTIONS.map((s) => {
                const Icon = s.icon;
                return (
                  <button
                    key={s.id}
                    type="button"
                    className={`guide-nav-btn ${section === s.id ? 'active' : ''}`}
                    onClick={() => setSection(s.id)}
                  >
                    <Icon size={15} />
                    <span>{s.label}</span>
                  </button>
                );
              })}
            </nav>
          </aside>

          <main className="guide-content">
            {section === 'quickstart' && (
              <div className="guide-section fade-slide-in">
                <div className="guide-hero">
                  <div>
                    <span className="guide-eyebrow">
                      <BookOpen size={13} /> Quick Start ·{' '}
                      {device === 'pc' ? 'คอมพิวเตอร์ (PC)' : device === 'ipad' ? 'ไอแพด (iPad)' : 'มือถือ (Mobile)'}
                    </span>
                    <h3>เริ่มต้นใช้งาน Initial WCS Automation ใน 4 ขั้นตอน</h3>
                    <p>
                      จำลองการทำงานของชุดฝึก <strong>Festo MPS Conveyor &amp; Stacking Magazine</strong>{' '}
                      แบบเรียลไทม์ด้วยเอนจินฟิสิกส์ Rust WebAssembly พร้อมเชื่อมต่อ PLC จริง
                    </p>
                  </div>
                </div>

                <div className="guide-step-grid">
                  <div className="guide-step-card">
                    <div className="guide-step-num">1</div>
                    <h4>เลือกโปรเจกต์จากหน้า Home</h4>
                    <p>
                      หลังเข้าสู่ระบบ เลือกการ์ด <strong>Conveyor &amp; Stacking Magazine Station</strong>{' '}
                      เพื่อเข้าสู่หน้าจำลอง 3 มิติ (URL จะเปลี่ยนเป็น <code>/projects/...</code> กดรีเฟรชได้ไม่หลุด)
                    </p>
                  </div>
                  <div className="guide-step-card">
                    <div className="guide-step-num">2</div>
                    <h4>กด “เริ่มจำลอง” เพื่อดูการทำงาน</h4>
                    <p>
                      ในโหมด <strong>DEMO MODE</strong> กดปุ่มสีฟ้า <strong>เริ่มจำลอง</strong> ด้านบน
                      ระบบจะดีดชิ้นงานจากท่อ Magazine วิ่งผ่านเซ็นเซอร์วัดความสูงและคัดแยกอัตโนมัติ
                    </p>
                  </div>
                  <div className="guide-step-card">
                    <div className="guide-step-num">3</div>
                    <h4>เปิดแผงควบคุม &amp; สถานะ I/O</h4>
                    <p>
                      {device === 'mobile'
                        ? 'แตะไอคอนมุมขวาบนเพื่อเลื่อนแผง Bottom Sheet ขึ้นมาสลับโหมด ควบคุม / สถานะ I/O / แต่งสี'
                        : 'ใช้แผงด้านขวาเพื่อปรับความเร็วสายพาน (0–10V), ดูไฟเซ็นเซอร์สด, Force I/O ในโหมด Manual และแต่งสี 3D'}
                    </p>
                  </div>
                  <div className="guide-step-card">
                    <div className="guide-step-num">4</div>
                    <h4>เชื่อมต่อ PLC จริงด้วย Gateways</h4>
                    <p>
                      เปิดแอป <strong>Initial_Gateways.exe</strong> บนคอมที่เสียบสาย LAN กับ PLC
                      แล้วสลับเป็นโหมด <strong>PROGRAMMER</strong> เพื่อเขียน Ladder คุมเครื่อง 3D จริง!
                    </p>
                  </div>
                </div>
              </div>
            )}

            {section === 'controls' && (
              <div className="guide-section fade-slide-in">
                <div className="guide-section-head">
                  <h3>
                    การควบคุมมุมกล้อง 3 มิติ —{' '}
                    {device === 'pc' ? 'พีซี (เมาส์ & คีย์บอร์ด)' : device === 'ipad' ? 'ไอแพด (สัมผัส)' : 'มือถือ (สัมผัส)'}
                  </h3>
                  <p>เลือกอุปกรณ์ด้านซ้ายเพื่อดูวิธีควบคุมที่เหมาะกับหน้าจอที่คุณใช้งานอยู่</p>
                </div>

                {device === 'pc' ? (
                  <>
                    <div className="tour-gesture-grid guide-gestures">
                      <div className="tour-gesture-box">
                        <div className="gesture-anim anim-orbit"><MousePointerClick size={22} /></div>
                        <strong>คลิกซ้าย + ลาก</strong>
                        <span>หมุนมุมกล้อง 360° รอบชุดสายพาน</span>
                      </div>
                      <div className="tour-gesture-box">
                        <div className="gesture-anim anim-zoom"><span className="wheel-pill" /></div>
                        <strong>เลื่อนลูกกลิ้งเมาส์</strong>
                        <span>ซูมเข้า-ออกตรงตำแหน่งเคอร์เซอร์</span>
                      </div>
                      <div className="tour-gesture-box">
                        <div className="gesture-anim anim-pan"><Layers size={20} /></div>
                        <strong>คลิกขวา + ลาก</strong>
                        <span>เลื่อนฉากซ้าย-ขวา / ขึ้น-ลง (Pan)</span>
                      </div>
                    </div>

                    <div className="guide-card">
                      <h4><Keyboard size={15} /> คีย์ลัดทั้งหมดบนคีย์บอร์ด (PC)</h4>
                      <div className="guide-kbd-list">
                        {SHORTCUTS.map((sc) => (
                          <div key={sc.keys} className="guide-kbd-row">
                            <kbd>{sc.keys}</kbd>
                            <span>{sc.desc}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="tour-gesture-grid guide-gestures">
                    <div className="tour-gesture-box">
                      <div className="gesture-anim anim-orbit"><Hand size={22} /></div>
                      <strong>1 นิ้วลากบนฉาก 3D</strong>
                      <span>หมุนดูโมเดลได้รอบทิศทาง 360°</span>
                    </div>
                    <div className="tour-gesture-box">
                      <div className="gesture-anim anim-pinch">
                        <span className="pinch-dot d1" />
                        <span className="pinch-dot d2" />
                      </div>
                      <strong>2 นิ้วถ่าง / หุบ (Pinch)</strong>
                      <span>ซูมเข้าใกล้เซ็นเซอร์ หรือถอยดูภาพรวม</span>
                    </div>
                    <div className="tour-gesture-box">
                      <div className="gesture-anim anim-sheet"><span className="mini-sheet" /></div>
                      <strong>{device === 'mobile' ? 'แถบเครื่องมือ & Bottom Sheet' : 'แผงควบคุม Overlay'}</strong>
                      <span>
                        {device === 'mobile'
                          ? 'แถบเครื่องมืออยู่ด้านบน แถบมุมกล้องอยู่ด้านล่าง และแผงควบคุมเลื่อนขึ้นจากด้านล่าง'
                          : 'แตะไอคอนมุมขวาบนเพื่อเปิด-ปิดแผงควบคุมโดยไม่เบียดพื้นที่โมเดล 3D'}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            )}

            {section === 'modes' && (
              <div className="guide-section fade-slide-in">
                <div className="guide-section-head">
                  <h3>โหมดการทำงาน 3 แบบ &amp; ตาราง I/O มาตรฐาน</h3>
                  <p>อ้างอิงตามชุดฝึก Festo MPS Conveyor &amp; Stacking Magazine (WorldSkills 2027)</p>
                </div>

                <div className="tour-mode-cards guide-modes">
                  <div className="tour-mode-card m-demo">
                    <div className="tm-icon"><Play size={16} /></div>
                    <strong>DEMO MODE (จำลองอัตโนมัติ)</strong>
                    <span>ดีดชิ้นงานอัตโนมัติ หยุดวัดความสูงที่ SOEG-RTD-Q20 (0–10V) และคัดแยกชิ้นงานที่มี Coin ให้อัตโนมัติ</span>
                  </div>
                  <div className="tour-mode-card m-manual">
                    <div className="tm-icon"><Sliders size={16} /></div>
                    <strong>MANUAL (ควบคุมเอง)</strong>
                    <span>กดสั่ง Force มอเตอร์เดินหน้า/ถอยหลัง, เปิด-ปิดตัวกั้น Separator และยิงกระบอกสูบดีดชิ้นงานทีละจุดได้อิสระ</span>
                  </div>
                  <div className="tour-mode-card m-prog">
                    <div className="tm-icon"><Cpu size={16} /></div>
                    <strong>PROGRAMMER (เขียน PLC คุม)</strong>
                    <span>ล็อกการสั่งงานบนเว็บทั้งหมด รอรับสัญญาณ Output (Y0–Y3, D200) จาก PLC จริงและส่งเซ็นเซอร์ (X0–X5, D100) กลับแบบเรียลไทม์</span>
                  </div>
                </div>

                <div className="guide-card">
                  <h4>ตาราง I/O Mapping มาตรฐาน (Mitsubishi FX5U / Festo Mini-I/O)</h4>
                  <div className="guide-table-wrap">
                    <table className="guide-io-table">
                      <thead>
                        <tr>
                          <th>PLC Addr</th>
                          <th>Festo Tag</th>
                          <th>ชนิด</th>
                          <th>หน้าที่การทำงาน</th>
                        </tr>
                      </thead>
                      <tbody>
                        {IO_REFERENCE.map((row) => (
                          <tr key={row.addr}>
                            <td className="mono"><strong>{row.addr}</strong></td>
                            <td className="mono">{row.festo}</td>
                            <td>
                              <span className={`guide-dir-tag t-${row.dir.toLowerCase()}`}>{row.dir}</span>
                            </td>
                            <td>{row.desc}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {section === 'plc' && (
              <div className="guide-section fade-slide-in">
                <div className="guide-section-head">
                  <h3>คู่มือเชื่อมต่อ PLC จริงด้วย Initial_Gateways.exe</h3>
                  <p>รองรับหลายเครื่องพร้อมกัน 6 แบรนด์: Mitsubishi FX5U · Siemens S7 · Allen-Bradley L1 &amp; Micro800 · OMRON · CODESYS</p>
                </div>

                <div className="plc-flow-diagram guide-flow">
                  <div className="flow-node n-web"><Monitor size={20} /><span>เว็บ Simulator</span></div>
                  <div className="flow-wire"><span className="flow-packet p1" /><span className="flow-packet p2" /></div>
                  <div className="flow-node n-gw"><Wifi size={20} /><span>Gateways .exe</span></div>
                  <div className="flow-wire"><span className="flow-packet p1" /><span className="flow-packet p2" /></div>
                  <div className="flow-node n-plc"><Cpu size={20} /><span>PLC (Ethernet)</span></div>
                </div>

                <div className="guide-step-grid">
                  <div className="guide-step-card">
                    <div className="guide-step-num">1</div>
                    <h4>ตั้งค่า IP การ์ดแลนให้วงเดียวกัน</h4>
                    <p>
                      เช่น หากตั้ง PLC FX5U ไว้ที่ <code>192.168.3.10</code> (Port <code>5010</code> SLMP 3E Binary)
                      ให้ตั้งการ์ดแลนคอมพิวเตอร์เป็น <code>192.168.3.100</code> Subnet <code>255.255.255.0</code>
                    </p>
                  </div>
                  <div className="guide-step-card">
                    <div className="guide-step-num">2</div>
                    <h4>ดาวน์โหลดและเปิด Initial_Gateways.exe</h4>
                    <p>
                      เป็นแอป Windows แบบพกพาไฟล์เดียว ไม่ต้องติดตั้ง ดับเบิลคลิกแล้วกดยืนยันสิทธิ์ Admin
                      ระบบจะเปิดพอร์ต <code>127.0.0.1:18800</code> อัตโนมัติ
                    </p>
                  </div>
                  <div className="guide-step-card">
                    <div className="guide-step-num">3</div>
                    <h4>ซิงก์รายการ PLC อัตโนมัติ 2 ทาง</h4>
                    <p>
                      เปิดหน้า <strong>Initial Gateways</strong> บนเว็บ ป้ายจะขึ้นสีเขียว <strong>“Gateway .exe ซิงก์อยู่”</strong>{' '}
                      และรายการ PLC ทั้งหมดจะซิงก์หากันทันทีโดยไม่ต้องกดรีเฟรช
                    </p>
                  </div>
                  <div className="guide-step-card">
                    <div className="guide-step-num">4</div>
                    <h4>ทดสอบใน TEST I/O ก่อนรันจริง</h4>
                    <p>
                      กดปุ่ม <strong>TEST I/O</strong> เพื่อลองอ่าน/เขียนค่า <code>X, Y, M, D, T, C</code> โดยตรง
                      เมื่อไฟตอบสนองตรงกันแล้ว สลับเป็นโหมด <strong>PROGRAMMER</strong> ได้เลย!
                    </p>
                  </div>
                </div>

                <div className="guide-dl-banner">
                  <div>
                    <strong>ยังไม่มีโปรแกรม Initial Gateways?</strong>
                    <span>ดาวน์โหลดเวอร์ชันล่าสุด (Portable Native Windows App · 2.2 MB)</span>
                  </div>
                  <a
                    className="home-v2-btn primary"
                    href="/downloads/Initial_Gateways.exe"
                    download="Initial Gateways v.1.8.2.exe"
                  >
                    <Download size={14} />
                    <span>ดาวน์โหลด Initial Gateways v.1.8.2.exe</span>
                  </a>
                </div>
              </div>
            )}

            {section === 'tips' && (
              <div className="guide-section fade-slide-in">
                <div className="guide-section-head">
                  <h3>ทริคการใช้งาน &amp; การแก้ปัญหาเบื้องต้น</h3>
                  <p>รวมเทคนิคเล็กๆ ที่ช่วยให้ใช้งานได้คล่องและแก้ปัญหาเฉพาะหน้าได้ทันที</p>
                </div>

                <div className="guide-tips-list">
                  <div className="guide-tip-item">
                    <div className="tip-ico blue"><Palette size={17} /></div>
                    <div>
                      <h4>วิธีแต่งสีโมเดล 3D เฉพาะหน้า (ไม่เลอะชิ้นอื่น)</h4>
                      <p>
                        เปิดแท็บ <strong>แต่งสี</strong> → เลือกโหมด <strong>เลือกหน้า CAD</strong> →
                        คลิกจิ้มผิวชิ้นส่วนบนโมเดล 3D (จะเรืองแสงสีฟ้า) → จากนั้นค่อยเลือกสีและกด{' '}
                        <strong>ลงสีส่วนที่เลือก</strong> ระบบบันทึกสีไว้ในเครื่องให้อัตโนมัติ
                      </p>
                    </div>
                  </div>
                  <div className="guide-tip-item">
                    <div className="tip-ico orange"><CheckCircle2 size={17} /></div>
                    <div>
                      <h4>เมื่อชิ้นงานในท่อ Magazine หมด (ครบ 7 ชิ้น)</h4>
                      <p>
                        จะมีแถบแจ้งเตือนสีส้ม-แดงเด้งขึ้นมาด้านล่างจอ พร้อมปุ่ม <strong>เติมชิ้นงาน (7 ชิ้น)</strong>{' '}
                        คลิกเติมได้ทันที หรือกดปุ่ม <strong>รีเซ็ต (RESET)</strong> ในแผงควบคุม
                      </p>
                    </div>
                  </div>
                  <div className="guide-tip-item">
                    <div className="tip-ico green"><Wifi size={17} /></div>
                    <div>
                      <h4>กดรีเฟรช (F5) แล้วไม่เด้งกลับหน้าแรก</h4>
                      <p>
                        ทุกหน้ามี URL ประจำหน้า (<code>/home</code>, <code>/projects/...</code>, <code>/gateways</code>,{' '}
                        <code>/guide</code>, <code>/admin</code>) สามารถกดรีเฟรชหรือคัดลอกลิงก์ไปเปิดหน้าเดิมได้ทันที
                      </p>
                    </div>
                  </div>
                  <div className="guide-tip-item">
                    <div className="tip-ico red"><AlertTriangle size={17} /></div>
                    <div>
                      <h4>เชื่อมต่อ FX5U ไม่ได้ / ขึ้นออฟไลน์?</h4>
                      <p>
                        1) ตรวจสอบว่าเปิด <strong>Initial_Gateways.exe</strong> อยู่ (ป้ายขึ้นสีเขียว)<br />
                        2) ตรวจสอบสาย LAN และ IP การ์ดแลนต้องอยู่วงเดียวกับ PLC (เช่น <code>192.168.3.x</code>)<br />
                        3) ใน GX Works3 ตรวจสอบว่าเปิด <strong>SLMP Connection Module (Binary · Port 5010)</strong> แล้ว และไม่มีโปรแกรมอื่นแย่งพอร์ต 5010
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </main>
        </div>
      </div>
    </div>
  );
}
