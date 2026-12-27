// Shared part definitions, default colors, swatches, and localStorage persistence
// for the Initial Automation LAB 3D Station & Workpiece Color Studio.

export const COLOR_STORAGE_KEY = 'initial_wcs_station_colors_v1';
export const STROKES_STORAGE_KEY = 'initial_wcs_station_strokes_v1';
export const PRESET_STORAGE_KEY = 'initial_wcs_station_presets_v1';

export const PAINTABLE_PARTS = [
  // Station Hardware Parts
  {
    id: 'belt',
    group: 'station',
    label: 'สายพานลำเลียง',
    en: 'Conveyor Belt',
    defaultColor: '#256c9c',
  },
  {
    id: 'separator',
    group: 'station',
    label: 'ตัวกั้นคัดแยก (Separator)',
    en: 'Rotary Gate',
    defaultColor: '#b8c0c8',
  },
  {
    id: 'conveyor_frame',
    group: 'station',
    label: 'โครงสายพาน & รางข้าง',
    en: 'Conveyor Frame',
    defaultColor: '#b2b8c0',
  },
  {
    id: 'magazine_body',
    group: 'station',
    label: 'ชุดท่อ Magazine',
    en: 'Magazine Module',
    defaultColor: '#b8bfc7',
  },
  {
    id: 'ejector_slide',
    group: 'station',
    label: 'ตัวถีบชิ้นงาน (Ejector)',
    en: 'Ejector Slider',
    defaultColor: '#f1f5f9',
  },
  {
    id: 'valve_unit',
    group: 'station',
    label: 'ชุดวาล์ว & เกจลม',
    en: 'Valve & Regulator',
    defaultColor: '#b4bcc4',
  },
  {
    id: 'profile_plate',
    group: 'station',
    label: 'แผ่นฐานอะลูมิเนียม',
    en: 'Profile Plate',
    defaultColor: '#c2c8cf',
  },

  // Workpiece Parts (WS2027)
  {
    id: 'wp_red',
    group: 'workpiece',
    label: 'ถ้วยพลาสติกแดง',
    en: 'Red Cup (WP-001)',
    defaultColor: '#ef5b25',
  },
  {
    id: 'wp_black',
    group: 'workpiece',
    label: 'ถ้วยพลาสติกดำ',
    en: 'Black Cup (WP-001)',
    defaultColor: '#272c35',
  },
  {
    id: 'wp_metal',
    group: 'workpiece',
    label: 'ถ้วยโลหะเงิน',
    en: 'Metal Cup (WP-001)',
    defaultColor: '#d0dae5',
  },
  {
    id: 'wp_coin',
    group: 'workpiece',
    label: 'เหรียญ Coin ด้านใน',
    en: 'Inner Coin (WP-002)',
    defaultColor: '#d8e0e8',
  },
];

export const COLOR_SWATCHES = [
  { name: 'Festo Blue', hex: '#1b8ff5' },
  { name: 'Belt Blue', hex: '#256c9c' },
  { name: 'Navy', hex: '#0f2d5c' },
  { name: 'Initial Orange', hex: '#fb9020' },
  { name: 'Workpiece Red', hex: '#ef5b25' },
  { name: 'Crimson', hex: '#dc2626' },
  { name: 'Emerald', hex: '#16a34a' },
  { name: 'Teal', hex: '#0d9488' },
  { name: 'Amber Gold', hex: '#eab308' },
  { name: 'Violet', hex: '#7c3aed' },
  { name: 'Pure White', hex: '#f1f5f9' },
  { name: 'Brushed Silver', hex: '#cbd5e1' },
  { name: 'Titanium Gray', hex: '#64748b' },
  { name: 'Carbon Black', hex: '#272c35' },
];

export function loadSavedColors() {
  try {
    const raw = localStorage.getItem(COLOR_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveColorsToStorage(colorMap) {
  try {
    localStorage.setItem(COLOR_STORAGE_KEY, JSON.stringify(colorMap));
    return true;
  } catch {
    return false;
  }
}

export function loadSavedPresets() {
  try {
    const raw = localStorage.getItem(PRESET_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function savePresetsToStorage(presets) {
  try {
    localStorage.setItem(PRESET_STORAGE_KEY, JSON.stringify(presets));
    return true;
  } catch {
    return false;
  }
}


export function loadSavedStrokes() {
  try {
    const raw = localStorage.getItem(STROKES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveStrokesToStorage(strokes) {
  try {
    localStorage.setItem(STROKES_STORAGE_KEY, JSON.stringify(strokes || []));
    return true;
  } catch {
    return false;
  }
}
