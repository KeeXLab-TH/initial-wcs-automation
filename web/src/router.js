// Clean History-API URL router for Initial WCS Automation (zero dependencies, Vercel SPA compatible)
// Routes:
//   /login                     -> Sign-in / Register page
//   /home  (and /)             -> Project Hub (HomePage)
//   /projects/:projectId       -> 3D Simulator Studio (?tab=hmi|telemetry|paint)
//   /gateways                  -> Initial Gateways Multi-PLC Hub (?from=<projectId>)
//   /gateways/:plcId           -> PLC Config & I/O Mapping (?from=<projectId>)
//   /gateways/:plcId/test      -> PLC Live TEST I/O Sandbox (?from=<projectId>)
//   /admin                     -> Admin Console (Users & Projects) (?from=<projectId>)

export const DEFAULT_BUILTIN_PROJECT = {
  id: 'default_festo_conveyor',
  name: 'Conveyor & Stacking Magazine Station',
  stationModel: 'Conveyor_Station.STEP (Festo MPS · WorldSkills 2027)',
  plcTarget: 'Mitsubishi FX5U (SLMP 3E · 192.168.3.10)',
  previewUrl: '/previews/conveyor_station.jpg',
  status: 'active',
  description:
    'ชุดฝึกสายพานลำเลียงพร้อมท่อจ่ายชิ้นงาน 7 ชิ้น, ตัวกั้น Rotary Separator และเซ็นเซอร์ Analog 0–10V',
  isDefault: true,
};

export function parseRoute(pathname = window.location.pathname, search = window.location.search) {
  const clean = String(pathname || '/').replace(/\/+$/, '') || '/';
  const params = new URLSearchParams(search || '');
  const fromProjectId = params.get('from') || null;
  const tab = params.get('tab') || null;

  if (clean === '/login') {
    return { page: 'login', projectId: null, plcId: null, subTab: null, fromProjectId: null, tab: null };
  }
  if (clean === '/' || clean === '/home') {
    return { page: 'home', projectId: null, plcId: null, subTab: null, fromProjectId: null, tab: null };
  }
  if (clean === '/admin') {
    return { page: 'admin', projectId: null, plcId: null, subTab: null, fromProjectId, tab: null };
  }
  if (clean === '/guide') {
    return { page: 'guide', projectId: null, plcId: null, subTab: null, fromProjectId, tab: null };
  }
  if (clean === '/gateways') {
    return { page: 'gateways', projectId: null, plcId: null, subTab: 'list', fromProjectId, tab: null };
  }
  if (clean.startsWith('/gateways/')) {
    const parts = clean.slice('/gateways/'.length).split('/').filter(Boolean);
    const plcId = decodeURIComponent(parts[0] || '');
    const subTab =
      parts[1] === 'test' || parts[1] === 'monitor'
        ? 'testio'
        : parts[1] === 'connection'
        ? 'connection'
        : 'mapping';
    return { page: 'gateways', projectId: null, plcId: plcId || null, subTab, fromProjectId, tab: null };
  }
  if (clean.startsWith('/projects/')) {
    const projectId = decodeURIComponent(clean.slice('/projects/'.length).split('/')[0] || '');
    if (projectId) {
      return { page: 'project', projectId, plcId: null, subTab: null, fromProjectId: null, tab };
    }
  }
  return { page: 'home', projectId: null, plcId: null, subTab: null, fromProjectId: null, tab: null };
}

export function buildPath({ page, projectId, plcId, subTab, fromProjectId, tab } = {}) {
  const qs = new URLSearchParams();
  if (fromProjectId && (page === 'gateways' || page === 'admin' || page === 'guide')) {
    qs.set('from', fromProjectId);
  }
  if (page === 'project' && tab && tab !== 'hmi') {
    qs.set('tab', tab);
  }
  const suffix = qs.toString() ? `?${qs.toString()}` : '';

  if (page === 'login') return '/login';
  if (page === 'admin') return `/admin${suffix}`;
  if (page === 'guide') return `/guide${suffix}`;
  if (page === 'gateways') {
    if (plcId) {
      const enc = encodeURIComponent(plcId);
      if (subTab === 'testio') return `/gateways/${enc}/monitor${suffix}`;
      if (subTab === 'connection') return `/gateways/${enc}/connection${suffix}`;
      return `/gateways/${enc}${suffix}`;
    }
    return `/gateways${suffix}`;
  }
  if (page === 'project' && projectId) {
    return `/projects/${encodeURIComponent(projectId)}${suffix}`;
  }
  return '/home';
}

export function navigateTo(routeObj, { replace = false } = {}) {
  if (typeof window === 'undefined') return;
  const target = buildPath(routeObj);
  const current = window.location.pathname + window.location.search;
  if (current === target) return;
  if (replace) {
    window.history.replaceState(null, '', target);
  } else {
    window.history.pushState(null, '', target);
  }
}
