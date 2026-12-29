import React, { useEffect, useMemo, useRef, useState } from 'react';
import { SlidersHorizontal, Activity, Palette, X } from 'lucide-react';
import initWasm, { AutomationSimulator } from './wasm/sim_engine.js';
import Header from './components/Header.jsx';
import Viewport3D from './components/Viewport3D.jsx';
import HmiPanel from './components/HmiPanel.jsx';
import TelemetryPanel from './components/TelemetryPanel.jsx';
import ColorStudioPanel from './components/ColorStudioPanel.jsx';
import PlcConfigModal from './components/PlcConfigModal.jsx';
import LoginPage from './components/LoginPage.jsx';
import HomePage from './components/HomePage.jsx';
import AdminConsoleModal from './components/AdminConsoleModal.jsx';
import OnboardingTourModal from './components/OnboardingTourModal.jsx';
import UserGuideModal from './components/UserGuideModal.jsx';
import WelcomePopup from './components/WelcomePopup.jsx';
import DistanceSensorHud from './components/DistanceSensorHud.jsx';
import SpotlightWalkthrough, {
  shouldAutoShowWeeklySpotlight,
  markWeeklySpotlightShown,
} from './components/SpotlightWalkthrough.jsx';
import {
  auth,
  onAuthStateChanged,
  signOut,
  syncUserProfile,
  subscribeUserProfile,
  isProfileExpired,
  purgeUserAccount,
  fetchAllProjects,
  heartbeatUserPresence,
  setUserOffline,
  heartbeatWebDevice,
  beaconWebDeviceOffline,
} from './firebase.js';
import {
  DEFAULT_BUILTIN_PROJECT,
  parseRoute,
  navigateTo,
} from './router.js';

// Unthrottled background timer via inline Web Worker so Chrome NEVER pauses/throttles
// the 3D physics simulation or real-time PLC I/O sync when the window is minimized or in a background tab!
function createWorkerInterval(callback, intervalMs) {
  const safeMs = Math.max(10, Number(intervalMs) || 33);
  try {
    const code = `let t = setInterval(() => postMessage(0), ${safeMs}); self.onmessage = () => { clearInterval(t); close(); };`;
    const blob = new Blob([code], { type: 'application/javascript' });
    const url = URL.createObjectURL(blob);
    const worker = new Worker(url);
    worker.onmessage = () => callback();
    return () => {
      try {
        worker.postMessage('stop');
        worker.terminate();
      } catch {
        // ignore
      }
      URL.revokeObjectURL(url);
    };
  } catch {
    const id = setInterval(callback, safeMs);
    return () => clearInterval(id);
  }
}

// Keep Chrome from throttling or freezing the tab when minimized to taskbar:
// Combines a Web Lock + silent AudioContext (0 gain) armed on first user gesture.
function startChromeBackgroundKeepalive() {
  let audioCtx = null;
  let releaseLock = null;
  let stopped = false;

  // 1. Hold a Web Lock so Chrome never freezes/discards this tab
  if (typeof navigator !== 'undefined' && navigator.locks?.request) {
    navigator.locks
      .request('initial_wcs_realtime_keepalive', () => new Promise((resolve) => {
        if (stopped) {
          resolve();
        } else {
          releaseLock = resolve;
        }
      }))
      .catch(() => {});
  }

  // 2. Arm a completely silent (gain = 0) Web Audio context on first user interaction
  const armAudio = () => {
    if (stopped || audioCtx) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = new AC();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      gain.gain.value = 0.00001; // inaudible keepalive
      osc.frequency.value = 1;
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      audioCtx = ctx;
      window.removeEventListener('pointerdown', armAudio);
      window.removeEventListener('keydown', armAudio);
    } catch {
      // ignore if blocked
    }
  };

  armAudio();
  window.addEventListener('pointerdown', armAudio, { passive: true });
  window.addEventListener('keydown', armAudio, { passive: true });

  return () => {
    stopped = true;
    window.removeEventListener('pointerdown', armAudio);
    window.removeEventListener('keydown', armAudio);
    if (releaseLock) {
      releaseLock();
      releaseLock = null;
    }
    if (audioCtx) {
      audioCtx.close().catch(() => {});
      audioCtx = null;
    }
  };
}
import {
  loadPlcConfig,
  savePlcConfig,
  computeSimPlcValue,
  getGatewayEndpoint,
  syncFleetToGateway,
  pingGatewayHeartbeat,
} from './plcConfig.js';
import {
  loadSavedColors,
  saveColorsToStorage,
  loadSavedStrokes,
  saveStrokesToStorage,
  loadSavedPresets,
  savePresetsToStorage,
} from './colorStudioConfig.js';

export default function App() {
  // Firebase Authentication & Admin Console state (Approval + Expiry enforced)
  const [authReady, setAuthReady] = useState(false);
  const [authUser, setAuthUser] = useState(null);
  const [userProfile, setUserProfile] = useState(null);
  const [authNotice, setAuthNotice] = useState('');
  const [adminModalOpen, setAdminModalOpen] = useState(false);
  const [guideModalOpen, setGuideModalOpen] = useState(false);
  const [tourModalOpen, setTourModalOpen] = useState(false);
  const [spotlightOpen, setSpotlightOpen] = useState(false);
  const [welcomeOpen, setWelcomeOpen] = useState(false);
  const [activeProject, setActiveProject] = useState(null);
  const [projectsRefreshKey, setProjectsRefreshKey] = useState(0);
  const [gatewayRouteTarget, setGatewayRouteTarget] = useState({ plcId: null, subTab: 'list' });
  const routeRestoredRef = useRef(false);

  // Resolve a project object by ID (supports built-in default station + Firestore custom projects)
  const resolveProjectById = async (projectId) => {
    if (!projectId) return null;
    if (projectId === DEFAULT_BUILTIN_PROJECT.id) return DEFAULT_BUILTIN_PROJECT;
    try {
      const list = await fetchAllProjects();
      const found = list.find((p) => p.id === projectId);
      if (found) return found;
    } catch {
      // ignore
    }
    return DEFAULT_BUILTIN_PROJECT;
  };

  // Apply a parsed URL route into React view state (used on initial refresh & browser Back/Forward)
  const applyRouteState = async (route, canAdmin) => {
    if (route.page === 'project' && route.projectId) {
      const proj = await resolveProjectById(route.projectId);
      setActiveProject(proj);
      if (route.tab === 'telemetry' || route.tab === 'paint' || route.tab === 'hmi') {
        setActiveTab(route.tab);
      }
      setPlcModalOpen(false);
      setAdminModalOpen(false);
      return;
    }
    if (route.page === 'gateways') {
      if (route.fromProjectId) {
        const proj = await resolveProjectById(route.fromProjectId);
        setActiveProject(proj);
      } else {
        setActiveProject(null);
      }
      setGatewayRouteTarget({ plcId: route.plcId || null, subTab: route.subTab || 'list' });
      setAdminModalOpen(false);
      setPlcModalOpen(true);
      return;
    }
    if (route.page === 'guide') {
      if (route.fromProjectId) {
        const proj = await resolveProjectById(route.fromProjectId);
        setActiveProject(proj);
      } else {
        setActiveProject(null);
      }
      setPlcModalOpen(false);
      setAdminModalOpen(false);
      setGuideModalOpen(true);
      return;
    }
    if (route.page === 'admin') {
      if (canAdmin) {
        if (route.fromProjectId) {
          const proj = await resolveProjectById(route.fromProjectId);
          setActiveProject(proj);
        } else {
          setActiveProject(null);
        }
        setPlcModalOpen(false);
        setAdminModalOpen(true);
      } else {
        setActiveProject(null);
        setPlcModalOpen(false);
        setAdminModalOpen(false);
        navigateTo({ page: 'home' }, { replace: true });
      }
      return;
    }
    setActiveProject(null);
    setPlcModalOpen(false);
    setAdminModalOpen(false);
    setGuideModalOpen(false);
    navigateTo({ page: 'home' }, { replace: true });
  };

  const refreshMyProfile = async (u = auth.currentUser) => {
    if (!u) return;
    const prof = await syncUserProfile(u);
    if (prof?.expiredDeleted) {
      setAuthUser(null);
      setUserProfile(null);
      setAuthNotice('บัญชีของคุณหมดอายุการใช้งานแล้ว และถูกลบออกจากระบบโดยอัตโนมัติ');
    } else {
      setUserProfile(prof);
    }
  };

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (u) => {
      if (u) {
        const prof = await syncUserProfile(u);
        if (prof?.expiredDeleted) {
          setAuthUser(null);
          setUserProfile(null);
          setAuthNotice('บัญชีของคุณหมดอายุการใช้งานแล้ว กรุณาติดต่อผู้ดูแลระบบเพื่อต่ออายุ');
        } else {
          setAuthUser(u);
          setUserProfile(prof);
          setAuthNotice('');
        }
      } else {
        setAuthUser(null);
        setUserProfile(null);
      }
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  // Real-time Firestore profile watch + 15s countdown check:
  // If Admin force-expires the account OR the timer runs out, kick to /login immediately with notice!
  useEffect(() => {
    if (!authUser?.uid) return;
    const uid = authUser.uid;
    let kicked = false;

    const kickExpiredNow = async () => {
      if (kicked) return;
      kicked = true;
      setAdminModalOpen(false);
      setPlcModalOpen(false);
      setGuideModalOpen(false);
      setSpotlightOpen(false);
      setWelcomeOpen(false);
      setActiveProject(null);
      routeRestoredRef.current = false;
      try {
        sessionStorage.removeItem('initial_wcs_welcomed_uid');
      } catch {
        // ignore
      }
      await setUserOffline(uid);
      beaconWebDeviceOffline();
      setAuthNotice('บัญชีของคุณหมดอายุการใช้งานแล้ว กรุณาติดต่อผู้ดูแลระบบเพื่อต่ออายุ');
      setAuthUser(null);
      setUserProfile(null);
      navigateTo({ page: 'login' }, { replace: true });
      await signOut(auth).catch(() => {});
    };

    const unsub = subscribeUserProfile(uid, (liveProf) => {
      if (!liveProf) {
        kickExpiredNow();
        return;
      }
      setUserProfile(liveProf);
      if (isProfileExpired(liveProf)) {
        kickExpiredNow();
      }
    });

    const id = setInterval(() => {
      setUserProfile((cur) => {
        if (cur && isProfileExpired(cur)) {
          kickExpiredNow();
        }
        return cur;
      });
    }, 15000);

    return () => {
      unsub?.();
      clearInterval(id);
    };
  }, [authUser?.uid]);

  const handleLogout = async () => {
    const uid = authUser?.uid;
    setAdminModalOpen(false);
    setPlcModalOpen(false);
    setGuideModalOpen(false);
    setSpotlightOpen(false);
    setWelcomeOpen(false);
    setActiveProject(null);
    routeRestoredRef.current = false;
    try {
      sessionStorage.removeItem('initial_wcs_welcomed_uid');
    } catch {
      // ignore
    }
    if (uid) {
      await setUserOffline(uid);
    }
    navigateTo({ page: 'login' }, { replace: true });
    try {
      await signOut(auth);
    } catch {
      // ignore
    }
  };

  // URL Navigation helpers (every screen gets its own persistent URL!)
  const openProjectPage = (proj) => {
    if (!proj) return;
    setActiveProject(proj);
    setPlcModalOpen(false);
    setAdminModalOpen(false);
    navigateTo({ page: 'project', projectId: proj.id, tab: activeTab });
  };

  const goHomePage = () => {
    setActiveProject(null);
    setPlcModalOpen(false);
    setAdminModalOpen(false);
    navigateTo({ page: 'home' });
  };

  const openGatewaysPage = () => {
    setGatewayRouteTarget({ plcId: null, subTab: 'list' });
    setAdminModalOpen(false);
    setPlcModalOpen(true);
    navigateTo({ page: 'gateways', fromProjectId: activeProject?.id || null });
  };

  const closeGatewaysPage = () => {
    setPlcModalOpen(false);
    if (activeProject) {
      navigateTo({ page: 'project', projectId: activeProject.id, tab: activeTab });
    } else {
      navigateTo({ page: 'home' });
    }
  };

  const handleGatewaysSubRoute = (plcId, subTab) => {
    navigateTo(
      { page: 'gateways', plcId, subTab, fromProjectId: activeProject?.id || null },
      { replace: false }
    );
  };

  const openAdminPage = () => {
    setPlcModalOpen(false);
    setGuideModalOpen(false);
    setAdminModalOpen(true);
    navigateTo({ page: 'admin', fromProjectId: activeProject?.id || null });
  };

  const closeAdminPage = () => {
    setAdminModalOpen(false);
    setProjectsRefreshKey((k) => k + 1);
    if (activeProject) {
      navigateTo({ page: 'project', projectId: activeProject.id, tab: activeTab });
    } else {
      navigateTo({ page: 'home' });
    }
  };

  const openGuidePage = () => {
    setPlcModalOpen(false);
    setAdminModalOpen(false);
    setGuideModalOpen(true);
    navigateTo({ page: 'guide', fromProjectId: activeProject?.id || null });
  };

  const closeGuidePage = () => {
    setGuideModalOpen(false);
    if (activeProject) {
      navigateTo({ page: 'project', projectId: activeProject.id, tab: activeTab });
    } else {
      navigateTo({ page: 'home' });
    }
  };

  const startSpotlightTour = () => {
    setTourModalOpen(false);
    setGuideModalOpen(false);
    setPlcModalOpen(false);
    setAdminModalOpen(false);
    if (activeProject) {
      navigateTo({ page: 'project', projectId: activeProject.id, tab: activeTab }, { replace: true });
    } else {
      navigateTo({ page: 'home' }, { replace: true });
    }
    setTimeout(() => setSpotlightOpen(true), 120);
  };

  const handleSelectInspectorTab = (tab) => {
    setActiveTab(tab);
    if (activeProject) {
      navigateTo({ page: 'project', projectId: activeProject.id, tab }, { replace: true });
    }
  };

  // Restore exact URL on refresh (F5) once Firebase auth resolves + handle Browser Back/Forward
  useEffect(() => {
    if (!authReady) return;
    if (!authUser) {
      routeRestoredRef.current = false;
      if (window.location.pathname !== '/login') {
        navigateTo({ page: 'login' }, { replace: true });
      }
      return;
    }
    const canAdmin = (userProfile?.role || 'student') === 'admin';
    const approved = canAdmin || (userProfile?.status || 'pending') === 'active';
    if (!approved) return;

    if (!routeRestoredRef.current) {
      routeRestoredRef.current = true;
      const route = parseRoute();
      if (route.page === 'login') {
        navigateTo({ page: 'home' }, { replace: true });
      } else {
        applyRouteState(route, canAdmin);
      }
    }

    const onPop = () => {
      applyRouteState(parseRoute(), canAdmin);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, authUser, userProfile]);

  const simRef = useRef(null);
  const snapshotRef = useRef(null);
  const [snapshot, setSnapshot] = useState(null);
  const [wasmReady, setWasmReady] = useState(false);
  const [wasmError, setWasmError] = useState(null);
  const [fps, setFps] = useState(60);

  const [dockOpen, setDockOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth > 768 : true
  );
  const [activeTab, setActiveTab] = useState('hmi');

  // External PLC (Mitsubishi FX5U TCP/IP) & I/O Studio Modal + Bi-Directional Sync
  // plcSyncMode: 'sim_to_plc' (Sim mirrors X/Y/D -> FX5U) | 'plc_to_sim' (FX5U Y/D drives Sim & reads X/D100) | 'off'
  const [plcModalOpen, setPlcModalOpen] = useState(false);
  const [autoRefillMag, setAutoRefillMag] = useState(() => {
    try {
      return localStorage.getItem('initial_wcs_auto_refill_mag') === '1';
    } catch {
      return false;
    }
  });
  const autoRefillMagRef = useRef(autoRefillMag);
  useEffect(() => {
    autoRefillMagRef.current = autoRefillMag;
    try {
      localStorage.setItem('initial_wcs_auto_refill_mag', autoRefillMag ? '1' : '0');
    } catch {
      // ignore
    }
  }, [autoRefillMag]);
  const [plcConfig, setPlcConfig] = useState(() => loadPlcConfig());

  // Accurate real-time Online / Offline presence heartbeat (20s interval + instant offline on tab hide/close)
  useEffect(() => {
    if (!authUser?.uid) return;
    const uid = authUser.uid;
    const sendBeat = () => {
      heartbeatUserPresence(uid, window.location.pathname || '/home');
    };
    sendBeat();
    const id = setInterval(sendBeat, 20000);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        heartbeatUserPresence(uid, window.location.pathname || '/home');
      }
    };
    const onUnload = () => {
      setUserOffline(uid);
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onUnload);
    window.addEventListener('beforeunload', onUnload);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onUnload);
      window.removeEventListener('beforeunload', onUnload);
    };
  }, [authUser?.uid, activeProject?.id, plcModalOpen, adminModalOpen, guideModalOpen]);

  // Unified Real-time Web Visitor Presence (runs even BEFORE login, synced with Admin Console on Web & Desktop App!)
  useEffect(() => {
    const sendWebBeat = (isOnline = true) => {
      heartbeatWebDevice({
        online: isOnline,
        userProfile,
        authUser,
        page: window.location.pathname || '/',
      });
    };
    sendWebBeat(true);
    const id = setInterval(() => {
      sendWebBeat(true);
    }, 25000);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        sendWebBeat(true);
      }
    };
    const onUnload = () => {
      beaconWebDeviceOffline();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onUnload);
    window.addEventListener('beforeunload', onUnload);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onUnload);
      window.removeEventListener('beforeunload', onUnload);
    };
  }, [authUser, userProfile, activeProject?.id, plcModalOpen, adminModalOpen, guideModalOpen]);

  // Show gorgeous 5-second Welcome Popup once per login session!
  useEffect(() => {
    if (!authReady || !authUser || !userProfile) return;
    const canAdmin = (userProfile?.role || 'student') === 'admin';
    const approved = canAdmin || (userProfile?.status || 'pending') === 'active';
    if (!approved) return;
    try {
      const key = 'initial_wcs_welcomed_uid';
      if (sessionStorage.getItem(key) !== authUser.uid) {
        sessionStorage.setItem(key, authUser.uid);
        setWelcomeOpen(true);
      }
    } catch {
      // ignore
    }
  }, [authReady, authUser, userProfile]);

  // Auto-launch Interactive Spotlight Walkthrough once per week on first visit (Home & 3D Simulator)
  useEffect(() => {
    if (!authReady || !authUser) return;
    const canAdmin = (userProfile?.role || 'student') === 'admin';
    const approved = canAdmin || (userProfile?.status || 'pending') === 'active';
    if (!approved) return;
    if (plcModalOpen || adminModalOpen || guideModalOpen || tourModalOpen || spotlightOpen || welcomeOpen) return;

    const mode = activeProject ? 'sim' : 'home';
    if (!shouldAutoShowWeeklySpotlight(mode)) return;

    const timer = setTimeout(() => {
      markWeeklySpotlightShown(mode);
      setSpotlightOpen(true);
    }, 650);
    return () => clearTimeout(timer);
  }, [
    authReady,
    authUser,
    userProfile,
    activeProject,
    plcModalOpen,
    adminModalOpen,
    guideModalOpen,
    tourModalOpen,
    spotlightOpen,
    welcomeOpen,
  ]);

  // Live 2-way sync of Web PLC Fleet -> local Initial_Gateways.exe + Real-time Auto-Reconnect Heartbeat
  const plcConfigRef = useRef(plcConfig);
  plcConfigRef.current = plcConfig;

  useEffect(() => {
    if (!authUser) return;
    syncFleetToGateway(plcConfig.plcs, plcConfig.gatewayUrl);
  }, [authUser, plcConfig.plcs, plcConfig.gatewayUrl]);

  useEffect(() => {
    if (!authUser) return;
    let wasOnline = false;
    const beat = async () => {
      const cfg = plcConfigRef.current;
      const res = await pingGatewayHeartbeat(cfg.gatewayUrl);
      if (res.connected && !wasOnline) {
        // Gateway .exe just came online -> push full PLC fleet immediately!
        syncFleetToGateway(cfg.plcs, cfg.gatewayUrl);
      }
      wasOnline = !!res.connected;
    };
    beat();
    const id = setInterval(beat, 2500);
    const onFocus = () => beat();
    window.addEventListener('focus', onFocus);
    return () => {
      clearInterval(id);
      window.removeEventListener('focus', onFocus);
    };
  }, [authUser]);
  const [plcSyncMode, setPlcSyncMode] = useState('sim_to_plc');
  const [plcSyncStatus, setPlcSyncStatus] = useState({ state: 'idle', latencyMs: null, err: '' });
  const lastPlcSentRef = useRef({});
  const plcSyncInFlightRef = useRef(false);

  const handleSavePlcConfig = (nextConfig) => {
    setPlcConfig(nextConfig);
    savePlcConfig(nextConfig);
    lastPlcSentRef.current = {};
  };

  // Operation mode coordination:
  // 'demo' (built-in Auto Demo) | 'manual' (browser manual jog/force) | 'programmer' (strictly driven by external PLC!)
  const [programmerMode, setProgrammerMode] = useState(false);

  const selectOperationMode = (mode) => {
    if (mode === 'programmer') {
      setProgrammerMode(true);
      setPlcSyncMode('plc_to_sim');
      if (simRef.current) {
        simRef.current.set_mode(false);
        simRef.current.clear_all_forces();
        syncNow();
      }
    } else if (mode === 'demo') {
      setProgrammerMode(false);
      setPlcSyncMode((prev) => (prev === 'plc_to_sim' ? 'sim_to_plc' : prev));
      if (simRef.current) {
        simRef.current.clear_all_forces();
        simRef.current.set_mode(true);
        syncNow();
      }
    } else {
      setProgrammerMode(false);
      setPlcSyncMode((prev) => (prev === 'plc_to_sim' ? 'sim_to_plc' : prev));
      if (simRef.current) {
        simRef.current.set_mode(false);
        syncNow();
      }
    }
  };

  // When switching PLC sync pill from Header, keep programmerMode in sync!
  const handleCyclePlcSyncMode = () => {
    setPlcSyncMode((prev) => {
      const next = prev === 'sim_to_plc' ? 'plc_to_sim' : prev === 'plc_to_sim' ? 'off' : 'sim_to_plc';
      if (next === 'plc_to_sim') {
        setProgrammerMode(true);
        if (simRef.current) {
          simRef.current.set_mode(false);
          simRef.current.clear_all_forces();
          syncNow();
        }
      } else {
        setProgrammerMode(false);
        if (prev === 'plc_to_sim' && simRef.current) {
          simRef.current.clear_all_forces();
          syncNow();
        }
      }
      return next;
    });
  };

  // Continuous real-time sync loop for BOTH modes:
  // 1) 'sim_to_plc': Simulator -> FX5U (mirrors X0..X6, D100 Analog IN, Y0..Y3, D200 Analog OUT)
  // 2) 'plc_to_sim': FX5U <-> Simulator (writes X0..X6 & D100 -> FX5U; reads Y0..Y3 & D200 <- FX5U to drive 3D machine!)
  useEffect(() => {
    if (plcSyncMode === 'off') {
      setPlcSyncStatus({ state: 'off', latencyMs: null, err: '' });
      return;
    }
    const enabledPlcs = (plcConfig?.plcs || []).filter((p) => p.enabled && p.ip);
    if (enabledPlcs.length === 0) {
      setPlcSyncStatus({ state: 'off', latencyMs: null, err: '' });
      return;
    }

    lastPlcSentRef.current = {};
    let cancelled = false;
    const scanMs = Math.max(50, Math.min(...enabledPlcs.map((p) => Number(p.scanMs) || 50)));

    const pushTick = async () => {
      if (cancelled || plcSyncInFlightRef.current) return;
      const snap = snapshotRef.current;
      const sim = simRef.current;
      if (!snap || !sim) return;

      plcSyncInFlightRef.current = true;
      try {
        for (const plc of enabledPlcs) {
          const mappings = (plcConfig.ioMappings || []).filter(
            (m) => m.plcId === plc.id && m.plcAddress && m.simKey
          );

          if (plcSyncMode === 'sim_to_plc') {
            // Write ALL changed INPUTS (X + D100) and OUTPUTS (Y + D200) -> FX5U
            const writes = [];
            for (const item of mappings) {
              const val = computeSimPlcValue(item, snap);
              if (val === null) continue;
              const cacheKey = `${plc.id}:${item.plcAddress}`;
              if (lastPlcSentRef.current[cacheKey] !== val) {
                writes.push({ address: item.plcAddress, value: val, cacheKey });
              }
            }
            if (writes.length === 0) continue;

            const res = await fetch(getGatewayEndpoint('/plc/sync-mirror', plcConfig.gatewayUrl), {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                ip: plc.ip,
                port: plc.port,
                localIp: plcConfig.localIp || '',
                writes: writes.map(({ address, value }) => ({ address, value })),
              }),
            });
            const data = await res.json();
            if (cancelled) return;
            if (data.ok) {
              for (const w of writes) {
                lastPlcSentRef.current[w.cacheKey] = w.value;
              }
              setPlcSyncStatus({ state: 'live', latencyMs: data.latencyMs, err: '' });
            } else {
              setPlcSyncStatus({ state: 'error', latencyMs: null, err: data.msg || 'PLC offline' });
            }
          } else if (plcSyncMode === 'plc_to_sim') {
            // Bi-directional PLC Control & Debug:
            // 1. Write Simulator INPUTS (X0..X6 + D100 Analog IN) -> FX5U
            const writes = [];
            for (const item of mappings) {
              if (item.direction !== 'INPUT') continue;
              const val = computeSimPlcValue(item, snap);
              if (val === null) continue;
              const cacheKey = `${plc.id}:${item.plcAddress}`;
              if (lastPlcSentRef.current[cacheKey] !== val) {
                writes.push({ address: item.plcAddress, value: val, cacheKey });
              }
            }
            // 2. Read FX5U OUTPUTS (Y0..Y3 + D200 Analog OUT) <- FX5U
            const outputItems = mappings.filter((m) => m.direction === 'OUTPUT');
            const reads = outputItems.map((m) => m.plcAddress);

            const res = await fetch(getGatewayEndpoint('/plc/sync-exchange', plcConfig.gatewayUrl), {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                ip: plc.ip,
                port: plc.port,
                localIp: plcConfig.localIp || '',
                writes: writes.map(({ address, value }) => ({ address, value })),
                reads,
              }),
            });
            const data = await res.json();
            if (cancelled) return;
            if (data.ok) {
              for (const w of writes) {
                lastPlcSentRef.current[w.cacheKey] = w.value;
              }
              const vals = data.values || {};
              // Ensure simulator stays in Manual mode while FX5U drives it
              if (snap.is_auto) {
                sim.set_mode(false);
              }
              for (const out of outputItems) {
                const rawVal = vals[out.plcAddress];
                if (rawVal === undefined || rawVal === null) continue;
                if (out.signalType === 'AO' || out.simKey === 'speed_percent') {
                  // FX5U D200 (0..4000) -> Conveyor Speed (0..100%)
                  const pct = Math.max(0, Math.min(100, Math.round((Number(rawVal) / 4000) * 100)));
                  if (Math.abs(pct - Math.round(snap.speed_percent ?? 0)) >= 1) {
                    sim.set_speed_percent(pct);
                  }
                } else if (typeof out.forceOutputIdx === 'number') {
                  sim.force_output(out.forceOutputIdx, Number(rawVal) === 1);
                }
              }
              setPlcSyncStatus({ state: 'live', latencyMs: data.latencyMs, err: '' });
            } else {
              setPlcSyncStatus({ state: 'error', latencyMs: null, err: data.msg || 'PLC offline' });
            }
          }
        }
      } catch (err) {
        if (!cancelled) {
          setPlcSyncStatus({ state: 'error', latencyMs: null, err: err?.message || 'Error' });
        }
      } finally {
        plcSyncInFlightRef.current = false;
      }
    };

    pushTick();
    const stopPlcTimer = createWorkerInterval(pushTick, scanMs);
    return () => {
      cancelled = true;
      stopPlcTimer();
    };
  }, [plcSyncMode, plcConfig]);

  // Station & Workpiece Color Studio state (Select-First CAD Face, Sub-Part, Brush, Eraser + localStorage)
  const [customColors, setCustomColors] = useState(() => loadSavedColors());
  const [paintStrokes, setPaintStrokes] = useState(() => loadSavedStrokes());
  const [selectedTargets, setSelectedTargets] = useState([]);
  const [savedPresets, setSavedPresets] = useState(() => loadSavedPresets());
  const [selectedPartId, setSelectedPartId] = useState('belt');
  const [activePaintColor, setActivePaintColor] = useState('#272c35');
  const [paintTool, setPaintTool] = useState('face'); // 'face' | 'part' | 'brush' | 'eraser'
  const [brushRadiusMm, setBrushRadiusMm] = useState(18);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);

  const handleToggleSelectTarget = (target) => {
    setSelectedTargets((prev) => {
      const idx = prev.findIndex(
        (t) =>
          t.type === target.type &&
          t.meshKey === target.meshKey &&
          (t.type === 'face' ? t.faceGroupId === target.faceGroupId : t.islandId === target.islandId)
      );
      if (idx >= 0) {
        return prev.filter((_, i) => i !== idx);
      }
      return [...prev, target];
    });
  };

  const handleApplyToSelected = (hex) => {
    if (selectedTargets.length === 0) return;
    const newStrokes = selectedTargets.map((t) =>
      t.type === 'face'
        ? { type: 'face', meshKey: t.meshKey, faceGroupId: t.faceGroupId, hex }
        : { type: 'part', meshKey: t.meshKey, islandId: t.islandId, hex }
    );
    setPaintStrokes((prev) => [...prev, ...newStrokes]);
    setSelectedTargets([]);
    setHasUnsavedChanges(true);
  };

  const handleEraseSelected = () => {
    handleApplyToSelected(null);
  };

  const handleChangePartColor = (partId, hex) => {
    setCustomColors((prev) => {
      const next = { ...prev };
      if (!hex) delete next[partId];
      else next[partId] = hex;
      return next;
    });
    setHasUnsavedChanges(true);
  };

  const handleApplyPaintStroke = (stroke) => {
    setPaintStrokes((prev) => [...prev, stroke]);
    setHasUnsavedChanges(true);
  };

  const handleUndoStroke = () => {
    setPaintStrokes((prev) => prev.slice(0, -1));
    setHasUnsavedChanges(true);
  };

  const handleResetAllColors = () => {
    setCustomColors({});
    setPaintStrokes([]);
    saveColorsToStorage({});
    saveStrokesToStorage([]);
    setHasUnsavedChanges(false);
  };

  const handleSaveColors = () => {
    saveColorsToStorage(customColors);
    saveStrokesToStorage(paintStrokes);
    setHasUnsavedChanges(false);
  };

  const handleSavePreset = (name) => {
    const newPreset = {
      id: `preset_${Date.now()}`,
      name,
      colors: { ...customColors },
      strokes: [...paintStrokes],
    };
    const next = [newPreset, ...savedPresets];
    setSavedPresets(next);
    savePresetsToStorage(next);
    saveColorsToStorage(customColors);
    saveStrokesToStorage(paintStrokes);
    setHasUnsavedChanges(false);
  };

  const handleLoadPreset = (preset) => {
    const loaded = { ...(preset.colors || {}) };
    const loadedStrokes = Array.isArray(preset.strokes) ? preset.strokes : [];
    setCustomColors(loaded);
    setPaintStrokes(loadedStrokes);
    saveColorsToStorage(loaded);
    saveStrokesToStorage(loadedStrokes);
    setHasUnsavedChanges(false);
  };

  const handleDeletePreset = (id) => {
    const next = savedPresets.filter((p) => p.id !== id);
    setSavedPresets(next);
    savePresetsToStorage(next);
  };

  useEffect(() => {
    let cancelled = false;
    let rafId = 0;

    async function boot() {
      try {
        await initWasm();
        if (cancelled) return;

        const sim = new AutomationSimulator();
        simRef.current = sim;
        const initialSnap = JSON.parse(sim.get_snapshot_json());
        snapshotRef.current = initialSnap;
        setSnapshot(initialSnap);
        setWasmReady(true);

        let lastTime = performance.now();
        let lastUiSync = lastTime;
        let frameCount = 0;
        let fpsTimer = lastTime;

        const stepPhysics = (now, isRaf) => {
          if (cancelled) return;
          const elapsed = (now - lastTime) / 1000;
          if (elapsed <= 0.0005) return;
          // Catch up smoothly in <= 50ms sub-steps if a frame was delayed
          let rem = Math.min(elapsed, 0.2);
          while (rem > 0.0005) {
            const dt = Math.min(rem, 0.05);
            sim.step(dt);
            rem -= dt;
          }
          lastTime = now;

          let snap = JSON.parse(sim.get_snapshot_json());
          if (
            autoRefillMagRef.current &&
            (snap.magazine_stack?.length ?? 0) === 0 &&
            (snap.mag_pusher_pos ?? 0) <= 0.08
          ) {
            sim.refill_magazine();
            snap = JSON.parse(sim.get_snapshot_json());
          }
          snapshotRef.current = snap;

          if (now - lastUiSync >= (document.hidden ? 120 : 50)) {
            setSnapshot(snap);
            lastUiSync = now;
          }

          if (isRaf) {
            frameCount++;
            if (now - fpsTimer >= 500) {
              setFps(Math.round((frameCount * 1000) / (now - fpsTimer)));
              frameCount = 0;
              fpsTimer = now;
            }
          }
        };

        const tick = (now) => {
          if (cancelled) return;
          stepPhysics(now, true);
          rafId = requestAnimationFrame(tick);
        };

        // Background Web Worker ticker (40 Hz) keeps physics & PLC sensors/actuators running
        // at full real-time speed even when Chrome is minimized or behind GX Works3!
        const stopBgSim = createWorkerInterval(() => {
          const now = performance.now();
          if (document.hidden || now - lastTime >= 40) {
            stepPhysics(now, false);
          }
        }, 25);
        stopBgSimRef = stopBgSim;

        rafId = requestAnimationFrame(tick);
      } catch (err) {
        console.error('Failed to initialize Rust WASM:', err);
        if (!cancelled) {
          setWasmError(String(err));
        }
      }
    }

    let stopBgSimRef = null;
    const stopKeepalive = startChromeBackgroundKeepalive();
    boot();

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      if (stopBgSimRef) stopBgSimRef();
      stopKeepalive();
      if (simRef.current) {
        simRef.current.free();
        simRef.current = null;
      }
    };
  }, []);

  const syncNow = () => {
    if (!simRef.current) return;
    const snap = JSON.parse(simRef.current.get_snapshot_json());
    snapshotRef.current = snap;
    setSnapshot(snap);
  };

  const controls = useMemo(
    () => ({
      start: () => {
        simRef.current?.cmd_start();
        syncNow();
      },
      stop: () => {
        simRef.current?.cmd_stop();
        syncNow();
      },
      reset: () => {
        simRef.current?.cmd_reset();
        syncNow();
      },
      toggleEstop: (engaged) => {
        simRef.current?.cmd_estop(engaged);
        syncNow();
      },
      setMode: (isAuto) => {
        simRef.current?.set_mode(isAuto);
        syncNow();
      },
      setSpeed: (pct) => {
        simRef.current?.set_speed_percent(pct);
        syncNow();
      },
      setSortingRule: (rule) => {
        simRef.current?.set_sorting_rule(rule);
        syncNow();
      },
      setAutoFeed: (enabled) => {
        simRef.current?.set_auto_feed(enabled);
        syncNow();
      },
      feedPart: (kindCode, hasCoin = true) => {
        simRef.current?.manual_feed_part_with_coin(kindCode, hasCoin);
        syncNow();
      },
      jogBelt: (dir) => {
        simRef.current?.manual_jog_belt(dir);
        syncNow();
      },
      manualPusher: (extend) => {
        simRef.current?.manual_sort_pusher(extend);
        syncNow();
      },
      refillMagazine: () => {
        simRef.current?.refill_magazine();
        syncNow();
      },
      clearParts: () => {
        simRef.current?.clear_workpieces();
        syncNow();
      },
      forceOutput: (idx, active) => {
        simRef.current?.force_output(idx, active);
        syncNow();
      },
      forceInput: (idx, mode) => {
        simRef.current?.force_input(idx, mode);
        syncNow();
      },
      forceAnalog: (voltage) => {
        simRef.current?.force_analog_input(voltage);
        syncNow();
      },
      clearForces: () => {
        simRef.current?.clear_all_forces();
        syncNow();
      },
    }),
    []
  );

  if (!authReady) {
    return (
      <div className="auth-stage">
        <div className="cad-loading-card glass">
          <div className="loader-orbit">
            <span className="orbit-ring orbit-blue" />
            <span className="orbit-ring orbit-orange" />
            <div className="orbit-core">
              <img src="/logo.png" alt="Initial WCS Automation" />
            </div>
          </div>
          <div className="loader-copy">
            <strong>กำลังตรวจสอบสิทธิ์ผู้ใช้งาน...</strong>
            <span className="mono">Firebase Authentication · Initial WCS Automation</span>
          </div>
        </div>
      </div>
    );
  }

  if (!authUser) {
    return <LoginPage notice={authNotice} />;
  }

  // Block pending or suspended non-admin users until Admin approves them!
  const isAdmin = (userProfile?.role || 'student') === 'admin';
  const accountStatus = userProfile?.status || 'pending';

  if (!isAdmin && accountStatus !== 'active') {
    const isSuspended = accountStatus === 'suspended';
    return (
      <div className="simple-auth-bg">
        <div className="simple-auth-grid" aria-hidden="true" />
        <div className="simple-auth-glow g-blue" aria-hidden="true" />
        <div className="simple-auth-glow g-orange" aria-hidden="true" />
        <div className="simple-auth-wrap">
          <div className="simple-auth-card" style={{ textAlign: 'center' }}>
            <div className="simple-auth-brand">
              <img src="/logo.png" alt="Initial WCS Automation" className="simple-auth-logo" />
              <span className={`pending-pill ${isSuspended ? 'suspended' : ''}`}>
                {isSuspended ? 'บัญชีถูกระงับการใช้งาน' : 'รอผู้ดูแลระบบอนุมัติ'}
              </span>
              <h1>{isSuspended ? 'ไม่สามารถเข้าใช้งานได้' : 'สมัครสมาชิกสำเร็จแล้ว!'}</h1>
              <p>
                {isSuspended
                  ? 'บัญชีของคุณถูกระงับชั่วคราว กรุณาติดต่อผู้ดูแลระบบ'
                  : 'กรุณารอผู้ดูแลระบบ (Admin) อนุมัติบัญชีและกำหนดอายุการใช้งานก่อนเข้าสู่ระบบจำลอง'}
              </p>
            </div>

            <div className="pending-user-info">
              <strong>{userProfile?.displayName || authUser.email}</strong>
              <span>
                {userProfile?.username ? `@${userProfile.username} · ` : ''}
                {authUser.email}
              </span>
            </div>

            <div className="pending-actions">
              {!isSuspended && (
                <button
                  type="button"
                  className="login-cta"
                  onClick={() => refreshMyProfile(authUser)}
                >
                  ตรวจสอบสถานะการอนุมัติอีกครั้ง
                </button>
              )}
              <button type="button" className="pending-logout-btn" onClick={handleLogout}>
                ออกจากระบบ
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Show Home Dashboard (Project Selector) first after Login until user picks a Project!
  if (!activeProject) {
    return (
      <>
        <HomePage
          userProfile={userProfile}
          authUser={authUser}
          isAdmin={isAdmin}
          refreshKey={projectsRefreshKey}
          onOpenProject={openProjectPage}
          onOpenAdmin={openAdminPage}
          onOpenPlcModal={openGatewaysPage}
          onOpenGuide={openGuidePage}
          onLogout={handleLogout}
        />

        <UserGuideModal
          open={guideModalOpen}
          onClose={closeGuidePage}
          onReplayTour={() => setTourModalOpen(true)}
          onStartSpotlight={startSpotlightTour}
        />

        <OnboardingTourModal
          open={tourModalOpen}
          onClose={() => setTourModalOpen(false)}
          onOpenFullGuide={openGuidePage}
          onStartSpotlight={startSpotlightTour}
        />

        <SpotlightWalkthrough
          open={spotlightOpen}
          mode="home"
          onClose={() => setSpotlightOpen(false)}
        />

        <WelcomePopup
          open={welcomeOpen}
          userProfile={userProfile}
          authUser={authUser}
          onClose={() => setWelcomeOpen(false)}
        />

        <PlcConfigModal
          open={plcModalOpen}
          onClose={closeGatewaysPage}
          plcConfig={plcConfig}
          onSaveConfig={handleSavePlcConfig}
          snapshot={snapshot}
          initialPlcId={gatewayRouteTarget.plcId}
          initialSubTab={gatewayRouteTarget.subTab}
          onRouteChange={handleGatewaysSubRoute}
        />

        <AdminConsoleModal
          open={adminModalOpen}
          onClose={closeAdminPage}
          currentUser={userProfile || authUser}
          onSelectProject={openProjectPage}
        />
      </>
    );
  }

  return (
    <div className="app-shell">
      {/* Full-Bleed 3D Studio Viewport */}
      {wasmError ? (
        <div className="error-screen glass">
          <h2>ไม่สามารถโหลด WebAssembly Engine ได้</h2>
          <pre className="mono">{wasmError}</pre>
        </div>
      ) : (
        <Viewport3D
          snapshotRef={snapshotRef}
          snapshot={snapshot}
          dockOpen={dockOpen}
          onToggleInspector={() => setDockOpen((v) => !v)}
          onRefillMagazine={controls.refillMagazine}
          customColors={customColors}
          paintStrokes={paintStrokes}
          selectedTargets={selectedTargets}
          paintModeActive={dockOpen && activeTab === 'paint'}
          paintTool={paintTool}
          activePaintColor={activePaintColor}
          brushRadiusMm={brushRadiusMm}
          onPickPart={(partId) => setSelectedPartId(partId)}
          onToggleSelectTarget={handleToggleSelectTarget}
          onApplyPaintStroke={handleApplyPaintStroke}
          onPaintWorkpiece={handleChangePartColor}
        />
      )}

      {/* Floating Glass Top Bar */}
      <Header
        snapshot={snapshot}
        fps={fps}
        wasmReady={wasmReady}
        dockOpen={dockOpen}
        onToggleDock={() => setDockOpen((v) => !v)}
        controls={controls}
        plcConfig={plcConfig}
        plcSyncMode={plcSyncMode}
        plcSyncStatus={plcSyncStatus}
        programmerMode={programmerMode}
        onCyclePlcSyncMode={handleCyclePlcSyncMode}
        onOpenPlcModal={openGatewaysPage}
        userProfile={userProfile}
        isAdmin={isAdmin}
        activeProject={activeProject}
        onGoHome={goHomePage}
        onOpenAdmin={openAdminPage}
        onOpenGuide={openGuidePage}
        onLogout={handleLogout}
      />

      {/* Live Analog Distance Sensor (SOEG-RTD-Q20: Voltage & mm) HUD */}
      {!wasmError && <DistanceSensorHud snapshot={snapshot} />}

      <UserGuideModal
        open={guideModalOpen}
        onClose={closeGuidePage}
        onReplayTour={() => setTourModalOpen(true)}
        onStartSpotlight={startSpotlightTour}
      />

      <OnboardingTourModal
        open={tourModalOpen}
        onClose={() => setTourModalOpen(false)}
        onOpenFullGuide={openGuidePage}
        onStartSpotlight={startSpotlightTour}
      />

      <SpotlightWalkthrough
        open={spotlightOpen}
        mode="sim"
        onClose={() => setSpotlightOpen(false)}
        onEnsureInspectorTab={(tab) => {
          setDockOpen(true);
          setActiveTab(tab);
        }}
      />

      <WelcomePopup
        open={welcomeOpen}
        userProfile={userProfile}
        authUser={authUser}
        onClose={() => setWelcomeOpen(false)}
      />

      {/* Full-Screen Admin Console (Firebase Users & Projects) */}
      <AdminConsoleModal
        open={adminModalOpen}
        onClose={closeAdminPage}
        currentUser={userProfile || authUser}
        onSelectProject={openProjectPage}
      />

      {/* Full-Screen Mitsubishi FX5U PLC Connection & I/O Mapping Modal */}
      <PlcConfigModal
        open={plcModalOpen}
        onClose={closeGatewaysPage}
        plcConfig={plcConfig}
        onSaveConfig={handleSavePlcConfig}
        snapshot={snapshot}
        initialPlcId={gatewayRouteTarget.plcId}
        initialSubTab={gatewayRouteTarget.subTab}
        onRouteChange={handleGatewaysSubRoute}
      />

      {/* Floating Collapsible Right Inspector Drawer */}
      {dockOpen && !wasmError && (
        <aside className="inspector glass">
          <div className="inspector-head">
            <h2>แผงควบคุม &amp; รายละเอียด</h2>
            <button
              type="button"
              className="inspector-close"
              onClick={() => setDockOpen(false)}
              title="ปิดแผงด้านข้าง [I]"
            >
              <X size={16} />
            </button>
          </div>

          <div className="inspector-tabs" data-tour="sim-inspector-tabs">
            <button
              type="button"
              className={`inspector-tab ${activeTab === 'hmi' ? 'active' : ''}`}
              onClick={() => handleSelectInspectorTab('hmi')}
            >
              <SlidersHorizontal size={14} />
              <span>ควบคุม</span>
            </button>
            <button
              type="button"
              className={`inspector-tab ${activeTab === 'telemetry' ? 'active' : ''}`}
              onClick={() => handleSelectInspectorTab('telemetry')}
            >
              <Activity size={14} />
              <span>สถานะ I/O</span>
            </button>
            <button
              type="button"
              className={`inspector-tab ${activeTab === 'paint' ? 'active' : ''}`}
              onClick={() => handleSelectInspectorTab('paint')}
            >
              <Palette size={14} />
              <span>แต่งสี</span>
            </button>
          </div>

          <div className="inspector-body">
            {activeTab === 'hmi' ? (
              <HmiPanel
                snapshot={snapshot}
                controls={controls}
                programmerMode={programmerMode}
                plcConfig={plcConfig}
                plcSyncStatus={plcSyncStatus}
                onSelectOpMode={selectOperationMode}
                onOpenPlcModal={openGatewaysPage}
                autoRefillMag={autoRefillMag}
                onToggleAutoRefillMag={setAutoRefillMag}
              />
            ) : activeTab === 'telemetry' ? (
              <TelemetryPanel
                snapshot={snapshot}
                controls={controls}
                programmerMode={programmerMode}
                plcSyncStatus={plcSyncStatus}
              />
            ) : (
              <ColorStudioPanel
                customColors={customColors}
                paintStrokes={paintStrokes}
                selectedTargets={selectedTargets}
                activeColor={activePaintColor}
                onChangeActiveColor={setActivePaintColor}
                paintTool={paintTool}
                onChangePaintTool={setPaintTool}
                brushRadiusMm={brushRadiusMm}
                onChangeBrushRadiusMm={setBrushRadiusMm}
                onChangePartColor={handleChangePartColor}
                onApplyToSelected={handleApplyToSelected}
                onEraseSelected={handleEraseSelected}
                onClearSelection={() => setSelectedTargets([])}
                onUndoStroke={handleUndoStroke}
                onResetAll={handleResetAllColors}
                onSaveColors={handleSaveColors}
                savedPresets={savedPresets}
                onSavePreset={handleSavePreset}
                onLoadPreset={handleLoadPreset}
                onDeletePreset={handleDeletePreset}
                hasUnsavedChanges={hasUnsavedChanges}
              />
            )}
          </div>
        </aside>
      )}
    </div>
  );
}
