import React, { useMemo, useState } from 'react';
import {
  Wifi,
  WifiOff,
  RefreshCw,
  Play,
  Square,
  X,
  Zap,
  GripVertical,
  ArrowLeftRight,
  Sliders,
} from 'lucide-react';
import { readLiveIoValue } from '../plcConfig.js';

// Standard 16-pt Input (X0..X17) + Analog (D100) and 16-pt Output (Y0..Y17) + Analog (D200)
const INPUT_SLOTS = [
  ...Array.from({ length: 8 }, (_, i) => ({ addr: `X${i}`, type: 'DI' })),
  ...Array.from({ length: 8 }, (_, i) => ({ addr: `X1${i}`, type: 'DI' })),
  { addr: 'D100', type: 'AI' },
];

const OUTPUT_SLOTS = [
  ...Array.from({ length: 8 }, (_, i) => ({ addr: `Y${i}`, type: 'DO' })),
  ...Array.from({ length: 8 }, (_, i) => ({ addr: `Y1${i}`, type: 'DO' })),
  { addr: 'D200', type: 'AO' },
];

function vendorBrandBanner(model = 'Mitsubishi FX5U') {
  const m = String(model).toUpperCase();
  if (m.includes('SIEMENS') || m.includes('S7-')) return 'SIEMENS PLC';
  if (m.includes('MICRO8') || m.includes('COMPACTLOGIX') || m.includes('ALLEN')) return 'ALLEN-BRADLEY';
  if (m.includes('OMRON') || m.includes('NX1') || m.includes('NJ')) return 'OMRON PLC';
  if (m.includes('CODESYS') || m.includes('CECC')) return 'CODESYS PLC';
  return 'MITSUBISHI PLC';
}

export default function PlcWiringBoard({
  activePlc,
  activeTest,
  inputMappings,
  outputMappings,
  snapshot,
  plcLiveValues,
  plcPollOn,
  plcReadMeta,
  showSettings,
  onToggleSettings,
  onTestBridge,
  onReadPlc,
  onTogglePoll,
  onUpdateMapping,
  onForceDigital,
  onForceAnalog,
}) {
  const [dragItem, setDragItem] = useState(null); // { id, direction, signalType }
  const [hoverSlot, setHoverSlot] = useState(null); // e.g. 'IN:X0' or 'OUT:Y0'
  const [pickedItem, setPickedItem] = useState(null); // Click-to-assign support for touch/iPad

  const inputByAddr = useMemo(() => {
    const map = {};
    for (const m of inputMappings) {
      const a = String(m.plcAddress || '').trim().toUpperCase();
      if (a) map[a] = m;
    }
    return map;
  }, [inputMappings]);

  const outputByAddr = useMemo(() => {
    const map = {};
    for (const m of outputMappings) {
      const a = String(m.plcAddress || '').trim().toUpperCase();
      if (a) map[a] = m;
    }
    return map;
  }, [outputMappings]);

  const assignedInputIds = useMemo(
    () => new Set(INPUT_SLOTS.map((s) => inputByAddr[s.addr]?.id).filter(Boolean)),
    [inputByAddr]
  );
  const assignedOutputIds = useMemo(
    () => new Set(OUTPUT_SLOTS.map((s) => outputByAddr[s.addr]?.id).filter(Boolean)),
    [outputByAddr]
  );

  const unmappedInputs = useMemo(
    () => inputMappings.filter((m) => !assignedInputIds.has(m.id)),
    [inputMappings, assignedInputIds]
  );
  const unmappedOutputs = useMemo(
    () => outputMappings.filter((m) => !assignedOutputIds.has(m.id)),
    [outputMappings, assignedOutputIds]
  );

  const assignToSlot = (item, direction, slotAddr, slotType) => {
    if (!item || item.direction !== direction) return;
    // Prevent placing Analog into Digital slot or vice-versa
    const isAnalogItem = item.signalType === 'AI' || item.signalType === 'AO';
    const isAnalogSlot = slotType === 'AI' || slotType === 'AO';
    if (isAnalogItem !== isAnalogSlot) return;

    const prevAddr = String(item.plcAddress || '').trim().toUpperCase();
    // If another item already occupies this slot, SWAP them cleanly! (or unassign if dragged from tray)
    const existing = direction === 'INPUT' ? inputByAddr[slotAddr] : outputByAddr[slotAddr];
    if (existing && existing.id !== item.id) {
      onUpdateMapping(existing.id, { plcAddress: prevAddr || '' });
    }
    onUpdateMapping(item.id, { plcAddress: slotAddr });
    setDragItem(null);
    setHoverSlot(null);
    setPickedItem(null);
  };

  const unassignItem = (id) => {
    onUpdateMapping(id, { plcAddress: '' });
    if (pickedItem?.id === id) setPickedItem(null);
  };

  const handleDragStart = (e, item) => {
    setDragItem(item);
    setPickedItem(null);
    try {
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', item.id);
    } catch {}
  };

  const handleSlotClick = (direction, slotAddr, slotType) => {
    if (pickedItem && pickedItem.direction === direction) {
      assignToSlot(pickedItem, direction, slotAddr, slotType);
    }
  };

  const getLiveBit = (item) => {
    if (!item) return { active: false, display: '0' };
    const addr = String(item.plcAddress || '').trim().toUpperCase();
    const plcVal = addr ? plcLiveValues[addr] : undefined;
    if (plcVal !== undefined) {
      if (item.signalType === 'AI' || item.signalType === 'AO') {
        const v = (Number(plcVal) / 4000) * 10;
        return { active: Number(plcVal) > 20, display: `${v.toFixed(1)}V` };
      }
      return { active: Number(plcVal) !== 0, display: Number(plcVal) ? '1' : '0' };
    }
    return readLiveIoValue(item, snapshot);
  };

  const isOnline = activeTest?.status === 'ready';
  const brandSpine = vendorBrandBanner(activePlc?.model);

  return (
    <div className="fio-stage">
      {/* LEFT TRAY: UNMAPPED SENSORS */}
      <aside
        className="fio-tray fio-tray-left"
        onDragOver={(e) => {
          if (dragItem?.direction === 'INPUT') e.preventDefault();
        }}
        onDrop={(e) => {
          e.preventDefault();
          if (dragItem?.direction === 'INPUT') unassignItem(dragItem.id);
          setDragItem(null);
        }}
      >
        <div className="fio-tray-head">
          <span className="fio-tray-dot green" />
          <h4>SENSORS (เซ็นเซอร์ 3D)</h4>
          <span className="fio-tray-cnt">{unmappedInputs.length}</span>
        </div>
        <div className="fio-tray-sub">ลากหรือคลิกวางบนขา Input (X / D100)</div>

        <div className="fio-tray-list">
          {unmappedInputs.length === 0 ? (
            <div className="fio-tray-empty">
              ต่อสายเซ็นเซอร์ครบทุกจุดแล้ว
              <span>ลากจากขา PLC กลับมาวางตรงนี้เพื่อถอดสาย</span>
            </div>
          ) : (
            unmappedInputs.map((item) => {
              const isAi = item.signalType === 'AI';
              const picked = pickedItem?.id === item.id;
              return (
                <div
                  key={item.id}
                  draggable
                  onDragStart={(e) => handleDragStart(e, item)}
                  onDragEnd={() => {
                    setDragItem(null);
                    setHoverSlot(null);
                  }}
                  onClick={() => setPickedItem(picked ? null : item)}
                  className={`fio-chip ${isAi ? 'is-analog' : 'is-bool'} ${picked ? 'is-picked' : ''}`}
                  title="ลากไปวางบนขา Input ของ PLC หรือคลิกเลือกแล้วจิ้มขาเป้าหมาย"
                >
                  <GripVertical size={13} className="fio-grip" />
                  <div className="fio-chip-txt">
                    <strong>{item.nameTh}</strong>
                    <span className="mono">{item.festoPin} · {item.signalType}</span>
                  </div>
                  <span className={`fio-type-bar ${isAi ? 'blue' : 'green'}`} />
                </div>
              );
            })
          )}
        </div>
      </aside>

      {/* CENTER: INTERACTIVE VISUAL PLC MODULE (Factory I/O style in Light Studio!) */}
      <section className="fio-plc-rack">
        <div className="fio-plc-top">
          <div className="fio-plc-identity">
            <span className="fio-plc-vendor">{activePlc?.model || 'Mitsubishi FX5U'}</span>
            <span className="fio-plc-ip mono">
              {activePlc?.ip}:{activePlc?.port}
            </span>
          </div>

          <div className="fio-plc-btns">
            <button
              type="button"
              className={`fio-settings-btn ${showSettings ? 'active' : ''}`}
              onClick={onToggleSettings}
              title="เปิด/ปิดแผงตั้งค่า IP, Port และรุ่น PLC"
            >
              <Sliders size={12} />
              <span>{showSettings ? 'ซ่อนตั้งค่า' : 'ตั้งค่า PLC'}</span>
            </button>
            <button
              type="button"
              className={`fio-connect-btn ${isOnline ? 'online' : ''}`}
              onClick={() => activePlc && onTestBridge(activePlc)}
            >
              {isOnline ? <Wifi size={13} /> : <WifiOff size={13} />}
              <span>{isOnline ? 'CONNECTED' : 'CONNECT'}</span>
            </button>
            <button
              type="button"
              className="fio-icon-btn"
              onClick={onReadPlc}
              title="อ่านค่าจาก PLC ตอนนี้"
            >
              <RefreshCw size={13} />
            </button>
            <button
              type="button"
              className={`fio-icon-btn ${plcPollOn ? 'polling' : ''}`}
              onClick={onTogglePoll}
              title={plcPollOn ? 'หยุดอ่านค่าสด' : 'เริ่มอ่านค่าสด'}
            >
              {plcPollOn ? <Square size={12} /> : <Play size={12} />}
            </button>
          </div>
          {plcReadMeta && <div className="fio-plc-meta mono">{plcReadMeta}</div>}
        </div>

        {/* Visual Pin Matrix: Left Inputs (X0-X17 + D100) | Open Center Spine ("MITSUBISHI PLC") | Right Outputs (Y0-Y17 + D200) */}
        <div className="fio-pin-matrix">
          <div className="fio-module-housing" aria-hidden="true">
            <div className="fio-spine-brand">{brandSpine}</div>
          </div>

          {INPUT_SLOTS.map((inSlot, idx) => {
            const outSlot = OUTPUT_SLOTS[idx];
            const inItem = inputByAddr[inSlot.addr];
            const outItem = outputByAddr[outSlot.addr];
            const inLive = getLiveBit(inItem);
            const outLive = getLiveBit(outItem);
            const inKey = `IN:${inSlot.addr}`;
            const outKey = `OUT:${outSlot.addr}`;
            const inIsAi = inSlot.type === 'AI';
            const outIsAo = outSlot.type === 'AO';

            const canDropIn =
              (dragItem || pickedItem)?.direction === 'INPUT' &&
              ((dragItem || pickedItem)?.signalType === 'AI') === inIsAi;
            const canDropOut =
              (dragItem || pickedItem)?.direction === 'OUTPUT' &&
              ((dragItem || pickedItem)?.signalType === 'AO') === outIsAo;

            return (
              <div
                key={inSlot.addr}
                className={`fio-pin-row ${inIsAi ? 'is-analog-row' : ''}`}
              >
                {/* LEFT DOCKED SENSOR */}
                <div
                  className={`fio-dock left ${hoverSlot === inKey ? 'drop-hot' : ''} ${
                    canDropIn ? 'drop-ready' : ''
                  }`}
                  onDragOver={(e) => {
                    if (canDropIn) {
                      e.preventDefault();
                      setHoverSlot(inKey);
                    }
                  }}
                  onDragLeave={() => setHoverSlot((h) => (h === inKey ? null : h))}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (dragItem) assignToSlot(dragItem, 'INPUT', inSlot.addr, inSlot.type);
                  }}
                  onClick={() => handleSlotClick('INPUT', inSlot.addr, inSlot.type)}
                >
                  {inItem ? (
                    <div
                      className={`fio-docked-tag ${inIsAi ? 'analog' : 'bool'} ${
                        inLive.active ? 'lit' : ''
                      }`}
                      draggable
                      onDragStart={(e) => handleDragStart(e, inItem)}
                      onDragEnd={() => {
                        setDragItem(null);
                        setHoverSlot(null);
                      }}
                    >
                      <button
                        type="button"
                        className="fio-unmap"
                        onClick={(e) => {
                          e.stopPropagation();
                          unassignItem(inItem.id);
                        }}
                        title="ถอดสายออกจากขานี้"
                      >
                        <X size={10} />
                      </button>
                      {!inIsAi && (
                        <button
                          type="button"
                          className={`fio-pol ${inItem.polarity === 'NC' ? 'nc' : ''}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            onUpdateMapping(inItem.id, {
                              polarity: inItem.polarity === 'NC' ? 'NO' : 'NC',
                            });
                          }}
                          title="คลิกสลับ NO / NC"
                        >
                          {inItem.polarity || 'NO'}
                        </button>
                      )}
                      <span className="fio-docked-name" title={inItem.nameTh}>
                        {inItem.nameTh}
                      </span>
                      {inIsAi && <span className="fio-docked-val mono">{inLive.display}</span>}
                    </div>
                  ) : (
                    <span className="fio-empty-slot">
                      {canDropIn ? 'วางที่นี่' : ''}
                    </span>
                  )}
                </div>

                {/* PLC TERMINAL BLOCK CENTER (Input LED + Pin | Open Spine | Output Pin + LED) */}
                <div className="fio-terminal">
                  <button
                    type="button"
                    className={`fio-pin-side left ${inIsAi ? 'analog' : ''} ${
                      inLive.active ? 'on' : ''
                    } ${canDropIn ? 'targetable' : ''}`}
                    onClick={() => handleSlotClick('INPUT', inSlot.addr, inSlot.type)}
                    onDragOver={(e) => {
                      if (canDropIn) {
                        e.preventDefault();
                        setHoverSlot(inKey);
                      }
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      if (dragItem) assignToSlot(dragItem, 'INPUT', inSlot.addr, inSlot.type);
                    }}
                  >
                    <span className={`fio-led ${inIsAi ? 'blue' : 'green'} ${inLive.active ? 'on' : ''}`} />
                    <span className="fio-pin-code mono">{inSlot.addr}</span>
                  </button>

                  <div className="fio-spine-gap" />

                  <button
                    type="button"
                    className={`fio-pin-side right ${outIsAo ? 'analog' : ''} ${
                      outLive.active ? 'on' : ''
                    } ${canDropOut ? 'targetable' : ''}`}
                    onClick={() => handleSlotClick('OUTPUT', outSlot.addr, outSlot.type)}
                    onDragOver={(e) => {
                      if (canDropOut) {
                        e.preventDefault();
                        setHoverSlot(outKey);
                      }
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      if (dragItem) assignToSlot(dragItem, 'OUTPUT', outSlot.addr, outSlot.type);
                    }}
                  >
                    <span className="fio-pin-code mono">{outSlot.addr}</span>
                    <span className={`fio-led ${outIsAo ? 'violet' : 'orange'} ${outLive.active ? 'on' : ''}`} />
                  </button>
                </div>

                {/* RIGHT DOCKED ACTUATOR */}
                <div
                  className={`fio-dock right ${hoverSlot === outKey ? 'drop-hot' : ''} ${
                    canDropOut ? 'drop-ready' : ''
                  }`}
                  onDragOver={(e) => {
                    if (canDropOut) {
                      e.preventDefault();
                      setHoverSlot(outKey);
                    }
                  }}
                  onDragLeave={() => setHoverSlot((h) => (h === outKey ? null : h))}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (dragItem) assignToSlot(dragItem, 'OUTPUT', outSlot.addr, outSlot.type);
                  }}
                  onClick={() => handleSlotClick('OUTPUT', outSlot.addr, outSlot.type)}
                >
                  {outItem ? (
                    <div
                      className={`fio-docked-tag out ${outIsAo ? 'analog' : 'bool'} ${
                        outLive.active ? 'lit' : ''
                      }`}
                      draggable
                      onDragStart={(e) => handleDragStart(e, outItem)}
                      onDragEnd={() => {
                        setDragItem(null);
                        setHoverSlot(null);
                      }}
                    >
                      <span className="fio-docked-name" title={outItem.nameTh}>
                        {outItem.nameTh}
                      </span>
                      {outIsAo ? (
                        <button
                          type="button"
                          className="fio-force-mini"
                          onClick={(e) => {
                            e.stopPropagation();
                            onForceAnalog(outItem, 2600);
                          }}
                          title="Force D200 = 2600"
                        >
                          <Zap size={10} />
                        </button>
                      ) : (
                        <button
                          type="button"
                          className={`fio-force-mini ${outLive.active ? 'on' : ''}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            onForceDigital(outItem);
                          }}
                          title={`Force สลับ ${outItem.plcAddress}`}
                        >
                          <Zap size={10} />
                        </button>
                      )}
                      <button
                        type="button"
                        className="fio-unmap"
                        onClick={(e) => {
                          e.stopPropagation();
                          unassignItem(outItem.id);
                        }}
                        title="ถอดสายออกจากขานี้"
                      >
                        <X size={10} />
                      </button>
                    </div>
                  ) : (
                    <span className="fio-empty-slot">
                      {canDropOut ? 'วางที่นี่' : ''}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Module Footer Legend */}
        <div className="fio-legend">
          <span>
            <i className="fio-lg-dot green" /> Digital In (DI)
          </span>
          <span>
            <i className="fio-lg-dot blue" /> Analog In (AI)
          </span>
          <span>
            <i className="fio-lg-dot orange" /> Digital Out (DO)
          </span>
          <span>
            <i className="fio-lg-dot violet" /> Analog Out (AO)
          </span>
          <span className="fio-lg-tip">
            <ArrowLeftRight size={11} /> ลากสลับขา PLC ได้ทันที · กด “บันทึก” ด้านบนเพื่อเซฟ
          </span>
        </div>
      </section>

      {/* RIGHT TRAY: UNMAPPED ACTUATORS */}
      <aside
        className="fio-tray fio-tray-right"
        onDragOver={(e) => {
          if (dragItem?.direction === 'OUTPUT') e.preventDefault();
        }}
        onDrop={(e) => {
          e.preventDefault();
          if (dragItem?.direction === 'OUTPUT') unassignItem(dragItem.id);
          setDragItem(null);
        }}
      >
        <div className="fio-tray-head">
          <span className="fio-tray-dot orange" />
          <h4>ACTUATORS (อุปกรณ์ขับเคลื่อน)</h4>
          <span className="fio-tray-cnt">{unmappedOutputs.length}</span>
        </div>
        <div className="fio-tray-sub">ลากหรือคลิกวางบนขา Output (Y / D200)</div>

        <div className="fio-tray-list">
          {unmappedOutputs.length === 0 ? (
            <div className="fio-tray-empty">
              ต่อสาย Actuator ครบทุกจุดแล้ว
              <span>ลากจากขา PLC กลับมาวางตรงนี้เพื่อถอดสาย</span>
            </div>
          ) : (
            unmappedOutputs.map((item) => {
              const isAo = item.signalType === 'AO';
              const picked = pickedItem?.id === item.id;
              return (
                <div
                  key={item.id}
                  draggable
                  onDragStart={(e) => handleDragStart(e, item)}
                  onDragEnd={() => {
                    setDragItem(null);
                    setHoverSlot(null);
                  }}
                  onClick={() => setPickedItem(picked ? null : item)}
                  className={`fio-chip ${isAo ? 'is-ao' : 'is-do'} ${picked ? 'is-picked' : ''}`}
                  title="ลากไปวางบนขา Output ของ PLC หรือคลิกเลือกแล้วจิ้มขาเป้าหมาย"
                >
                  <span className={`fio-type-bar ${isAo ? 'violet' : 'orange'}`} />
                  <div className="fio-chip-txt">
                    <strong>{item.nameTh}</strong>
                    <span className="mono">{item.festoPin} · {item.signalType}</span>
                  </div>
                  <GripVertical size={13} className="fio-grip" />
                </div>
              );
            })
          )}
        </div>
      </aside>
    </div>
  );
}
