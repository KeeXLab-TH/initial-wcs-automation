import React, { useState } from 'react';
import {
  Palette,
  Save,
  RotateCcw,
  Undo2,
  MousePointerClick,
  SquareDashedMousePointer,
  Paintbrush,
  Eraser,
  BookmarkPlus,
  Trash2,
  Check,
  X,
} from 'lucide-react';
import { PAINTABLE_PARTS, COLOR_SWATCHES } from '../colorStudioConfig.js';

const PAINT_TOOLS = [
  {
    id: 'face',
    label: 'ผิวหน้า',
    icon: SquareDashedMousePointer,
    tip: 'คลิกเลือกเฉพาะผิวหน้า CAD (เช่น แค่ ENDCAP ด้านหน้า ไม่ลามไปโปรไฟล์ด้านหลัง) แล้วกด "ลงสีส่วนที่เลือก"',
  },
  {
    id: 'part',
    label: 'ชิ้นย่อย',
    icon: MousePointerClick,
    tip: 'คลิกเลือกชิ้นส่วนย่อยทั้งชิ้น (ไฮไลต์สีฟ้า) เลือกได้หลายชิ้นพร้อมกัน แล้วกด "ลงสีส่วนที่เลือก"',
  },
  {
    id: 'brush',
    label: 'พู่กัน',
    icon: Paintbrush,
    tip: 'คลิกแต้มสีเฉพาะจุดตามขนาดหัวแปรง (5–60 mm) บนโมเดล 3D ทันที',
  },
  {
    id: 'eraser',
    label: 'ยางลบ',
    icon: Eraser,
    tip: 'คลิกแต้มบนจุดที่ลงสีไว้เพื่อลบกลับเป็นสีเดิมจาก CAD',
  },
];

export default function ColorStudioPanel({
  customColors,
  paintStrokes = [],
  selectedTargets = [],
  activeColor,
  onChangeActiveColor,
  paintTool,
  onChangePaintTool,
  brushRadiusMm,
  onChangeBrushRadiusMm,
  onChangePartColor,
  onApplyToSelected,
  onEraseSelected,
  onClearSelection,
  onUndoStroke,
  onResetAll,
  onSaveColors,
  savedPresets,
  onSavePreset,
  onLoadPreset,
  onDeletePreset,
  hasUnsavedChanges,
}) {
  const [presetName, setPresetName] = useState('');
  const [justSaved, setJustSaved] = useState(false);

  const activeToolObj = PAINT_TOOLS.find((t) => t.id === paintTool) || PAINT_TOOLS[0];
  const workpieceParts = PAINTABLE_PARTS.filter((p) => p.group === 'workpiece');
  const isSelectMode = paintTool === 'face' || paintTool === 'part';

  const handleSaveNow = () => {
    onSaveColors();
    setJustSaved(true);
    setTimeout(() => setJustSaved(false), 1600);
  };

  const handleAddPreset = (e) => {
    e.preventDefault();
    const trimmed = presetName.trim();
    if (!trimmed) return;
    onSavePreset(trimmed);
    setPresetName('');
  };

  return (
    <div className="panel-stack">
      {/* Paint Tool Mode Switcher */}
      <section className="control-card paint-card">
        <div className="paint-card-head">
          <span className="paint-card-title">
            <Palette size={14} />
            <span>เลือกส่วน &amp; ลงสีอิสระ</span>
          </span>
          {paintStrokes.length > 0 && (
            <button
              type="button"
              className="btn-link-reset"
              onClick={onUndoStroke}
              title="ย้อนกลับ 1 ขั้น"
            >
              <Undo2 size={12} />
              <span>ย้อนกลับ ({paintStrokes.length})</span>
            </button>
          )}
        </div>

        <div className="paint-tool-grid">
          {PAINT_TOOLS.map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                className={`paint-tool-btn ${paintTool === t.id ? 'active' : ''}`}
                onClick={() => onChangePaintTool(t.id)}
                title={t.tip}
              >
                <Icon size={14} />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        <div className="paint-tip">{activeToolObj.tip}</div>

        {/* Active Selection Bar (Select First -> Apply Color!) */}
        {isSelectMode && (
          <div className={`paint-sel-box ${selectedTargets.length > 0 ? 'has-sel' : ''}`}>
            <div className="paint-sel-top">
              <span>
                {selectedTargets.length > 0
                  ? `เลือกอยู่ ${selectedTargets.length} จุด (ไฮไลต์สีฟ้าบน 3D)`
                  : 'ยังไม่ได้เลือก — คลิกจิ้มบนโมเดล 3D ก่อน'}
              </span>
              {selectedTargets.length > 0 && (
                <button
                  type="button"
                  className="paint-sel-clear"
                  onClick={onClearSelection}
                  title="ยกเลิกการเลือกทั้งหมด"
                >
                  <X size={12} />
                  <span>ล้าง</span>
                </button>
              )}
            </div>

            {selectedTargets.length > 0 && (
              <div className="paint-sel-actions">
                <button
                  type="button"
                  className="paint-apply-btn"
                  onClick={() => onApplyToSelected(activeColor)}
                >
                  <span className="paint-apply-dot" style={{ background: activeColor }} />
                  <span>ลงสีส่วนที่เลือก</span>
                </button>
                <button
                  type="button"
                  className="paint-erase-sel-btn"
                  onClick={onEraseSelected}
                  title="คืนค่าสีเดิมเฉพาะส่วนที่เลือก"
                >
                  <Eraser size={13} />
                  <span>ลบสี</span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* Brush Size Slider (for Brush & Eraser modes) */}
        {(paintTool === 'brush' || paintTool === 'eraser') && (
          <div className="paint-brush-row">
            <div className="paint-brush-head">
              <span>ขนาดหัวแปรง</span>
              <strong className="mono">{brushRadiusMm} mm</strong>
            </div>
            <input
              type="range"
              min="5"
              max="60"
              step="1"
              value={brushRadiusMm}
              onChange={(e) => onChangeBrushRadiusMm(Number(e.target.value))}
              className="range-slider"
            />
          </div>
        )}

        {/* Color Picker + Swatches */}
        {paintTool !== 'eraser' && (
          <>
            <div className="paint-picker-row">
              <label className="paint-native-picker" title="เลือกสีอิสระทุกเฉด">
                <input
                  type="color"
                  value={activeColor}
                  onChange={(e) => onChangeActiveColor(e.target.value)}
                />
                <span className="paint-native-swatch" style={{ background: activeColor }} />
                <span className="mono paint-hex-code">{activeColor.toUpperCase()}</span>
              </label>
              <span className="paint-en-badge">เลือกสีที่ต้องการ</span>
            </div>

            <div className="paint-swatches">
              {COLOR_SWATCHES.map((sw) => (
                <button
                  key={sw.hex}
                  type="button"
                  className={`paint-swatch-btn ${
                    activeColor.toLowerCase() === sw.hex.toLowerCase() ? 'active' : ''
                  }`}
                  style={{ background: sw.hex }}
                  title={sw.name}
                  onClick={() => onChangeActiveColor(sw.hex)}
                />
              ))}
            </div>
          </>
        )}

        <div className="paint-action-row">
          <button
            type="button"
            className={`btn-save-colors ${justSaved ? 'saved' : ''}`}
            onClick={handleSaveNow}
          >
            {justSaved ? <Check size={14} /> : <Save size={14} />}
            <span>
              {justSaved
                ? 'บันทึกเรียบร้อย!'
                : hasUnsavedChanges
                ? 'บันทึกสีลงเครื่อง *'
                : 'บันทึกสีลงเครื่อง'}
            </span>
          </button>
          <button
            type="button"
            className="btn-reset-all"
            onClick={onResetAll}
            title="ล้างสีทั้งหมดกลับเป็นสีเดิมจาก CAD"
          >
            <RotateCcw size={13} />
            <span>รีเซ็ตทั้งหมด</span>
          </button>
        </div>
      </section>

      {/* Quick Workpiece Color Section */}
      <section className="control-card paint-card">
        <div className="paint-card-head">
          <span className="paint-card-title">สีชิ้นงาน (Workpieces)</span>
          <span className="paint-count-pill">{workpieceParts.length}</span>
        </div>
        <div className="paint-wp-grid">
          {workpieceParts.map((part) => {
            const hex = customColors[part.id] || part.defaultColor;
            return (
              <label key={part.id} className="paint-wp-chip" title={`เปลี่ยนสี ${part.label}`}>
                <input
                  type="color"
                  value={hex}
                  onChange={(e) => onChangePartColor(part.id, e.target.value)}
                />
                <span className="paint-part-dot" style={{ background: hex }} />
                <span>{part.label}</span>
              </label>
            );
          })}
        </div>
      </section>

      {/* Named Presets */}
      <section className="control-card paint-card">
        <div className="paint-card-head">
          <span className="paint-card-title">พรีเซ็ตสีที่บันทึกไว้</span>
          <span className="paint-count-pill">{savedPresets.length}</span>
        </div>

        <form className="preset-form" onSubmit={handleAddPreset}>
          <input
            type="text"
            className="preset-input"
            placeholder="ตั้งชื่อชุดสี..."
            value={presetName}
            onChange={(e) => setPresetName(e.target.value)}
            maxLength={32}
          />
          <button type="submit" className="preset-add-btn" disabled={!presetName.trim()}>
            <BookmarkPlus size={14} />
            <span>บันทึก</span>
          </button>
        </form>

        {savedPresets.length === 0 ? (
          <div className="preset-empty">ยังไม่มีพรีเซ็ต — ลงสีแล้วตั้งชื่อบันทึกไว้สลับใช้ได้</div>
        ) : (
          <div className="preset-list">
            {savedPresets.map((preset) => (
              <div key={preset.id} className="preset-item">
                <button
                  type="button"
                  className="preset-load-btn"
                  onClick={() => onLoadPreset(preset)}
                >
                  <span className="preset-name">{preset.name}</span>
                </button>
                <button
                  type="button"
                  className="preset-del-btn"
                  onClick={() => onDeletePreset(preset.id)}
                  title="ลบพรีเซ็ตนี้"
                >
                  <Trash2 size={13} />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
