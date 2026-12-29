// Firebase Configuration — Initial Automation LAB (initial-wcs-automation)
import { initializeApp } from 'firebase/app';
import { getAnalytics, isSupported as isAnalyticsSupported } from 'firebase/analytics';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signInWithPopup,
  updateProfile,
  signOut,
  deleteUser,
  onAuthStateChanged,
  setPersistence,
  browserLocalPersistence,
  browserSessionPersistence,
} from 'firebase/auth';
import {
  getFirestore,
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  serverTimestamp,
  query,
  orderBy,
  where,
  onSnapshot,
} from 'firebase/firestore';

export const firebaseConfig = {
  apiKey: 'AIzaSyBki8GZzkVrlyfCvAkA2exxk6J7Cepu24U',
  authDomain: 'initial-wcs-automation.firebaseapp.com',
  projectId: 'initial-wcs-automation',
  storageBucket: 'initial-wcs-automation.firebasestorage.app',
  messagingSenderId: '979638945527',
  appId: '1:979638945527:web:57fb102a3a4c687fcb35f2',
  measurementId: 'G-D7XKBMRC00',
};

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);
export const googleProvider = new GoogleAuthProvider();

// Initialize Analytics safely (only in supported browser contexts)
isAnalyticsSupported()
  .then((yes) => {
    if (yes) getAnalytics(app);
  })
  .catch(() => {});

export {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signInWithPopup,
  updateProfile,
  signOut,
  onAuthStateChanged,
  setPersistence,
  browserLocalPersistence,
  browserSessionPersistence,
};

// Map Firebase Auth error codes to clear Thai messages
export function formatAuthError(err) {
  const code = err?.code || '';
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'อีเมลหรือรหัสผ่านไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง';
    case 'auth/invalid-email':
      return 'รูปแบบอีเมลไม่ถูกต้อง';
    case 'auth/email-already-in-use':
      return 'อีเมลนี้ถูกใช้งานแล้ว กรุณาเข้าสู่ระบบแทน';
    case 'auth/weak-password':
      return 'รหัสผ่านต้องมีอย่างน้อย 6 ตัวอักษร';
    case 'auth/popup-closed-by-user':
      return 'ยกเลิกการเข้าสู่ระบบด้วย Google';
    case 'auth/operation-not-allowed':
      return 'ยังไม่ได้เปิดใช้งานวิธี Login นี้ใน Firebase Console (Authentication → Sign-in method)';
    case 'auth/too-many-requests':
      return 'ลองเข้าสู่ระบบหลายครั้งเกินไป กรุณารอสักครู่แล้วลองใหม่';
    default:
      return err?.message || 'เกิดข้อผิดพลาดในการเข้าสู่ระบบ';
  }
}

// Validate & normalize username (3-24 chars: a-z, 0-9, _, ., -)
export function normalizeUsername(raw) {
  return String(raw || '').trim().toLowerCase();
}

export function validateUsername(raw) {
  const clean = normalizeUsername(raw);
  if (clean.length < 3 || clean.length > 24) {
    return 'ชื่อผู้ใช้ (Username) ต้องมีความยาว 3–24 ตัวอักษร';
  }
  if (!/^[a-z0-9._-]+$/.test(clean)) {
    return 'ชื่อผู้ใช้ใช้ได้เฉพาะตัวอักษรภาษาอังกฤษ ตัวเลข และ . _ - เท่านั้น';
  }
  return '';
}

// Check whether a username is already taken in Firestore
export async function isUsernameAvailable(username) {
  const clean = normalizeUsername(username);
  if (!clean) return false;
  try {
    const snap = await getDoc(doc(db, 'usernames', clean));
    return !snap.exists();
  } catch {
    return true;
  }
}

// Resolve a username OR email into an email address for Firebase Auth sign-in
export async function resolveLoginEmail(identifier) {
  const trimmed = String(identifier || '').trim();
  if (!trimmed) throw new Error('กรุณากรอกชื่อผู้ใช้หรืออีเมล');
  if (trimmed.includes('@')) return trimmed;

  const clean = normalizeUsername(trimmed);
  try {
    const unameSnap = await getDoc(doc(db, 'usernames', clean));
    if (unameSnap.exists() && unameSnap.data()?.email) {
      return unameSnap.data().email;
    }
    const q = query(collection(db, 'users'), where('usernameLower', '==', clean));
    const qs = await getDocs(q);
    if (!qs.empty && qs.docs[0].data()?.email) {
      return qs.docs[0].data().email;
    }
  } catch (err) {
    console.warn('Username lookup error:', err?.message);
    throw new Error('ไม่สามารถตรวจสอบชื่อผู้ใช้ได้ กรุณาตรวจ Firestore Rules หรือลองใช้อีเมล');
  }
  throw new Error(`ไม่พบบัญชีชื่อผู้ใช้ "@${clean}" ในระบบ`);
}

// Supported account expiration durations selectable by Admin
export const EXPIRY_OPTIONS = [
  { id: '1h', label: '1 ชม.', hours: 1 },
  { id: '3h', label: '3 ชม.', hours: 3 },
  { id: '6h', label: '6 ชม.', hours: 6 },
  { id: '12h', label: '12 ชม.', hours: 12 },
  { id: '1d', label: '1 วัน', days: 1 },
  { id: '3d', label: '3 วัน', days: 3 },
  { id: '7d', label: '7 วัน', days: 7 },
  { id: '15d', label: '15 วัน', days: 15 },
  { id: '30d', label: '30 วัน', days: 30 },
  { id: '1m', label: '1 เดือน', months: 1 },
  { id: '2m', label: '2 เดือน', months: 2 },
  { id: '3m', label: '3 เดือน', months: 3 },
  { id: '4m', label: '4 เดือน', months: 4 },
  { id: '5m', label: '5 เดือน', months: 5 },
  { id: '6m', label: '6 เดือน', months: 6 },
  { id: 'never', label: 'ไม่หมดอายุ', never: true },
];

export function computeExpiryDateMs(optionId) {
  const opt = EXPIRY_OPTIONS.find((o) => o.id === optionId);
  if (!opt || opt.never) return null;
  const now = new Date();
  if (opt.hours) {
    return now.getTime() + opt.hours * 60 * 60 * 1000;
  }
  if (opt.days) {
    now.setDate(now.getDate() + opt.days);
  } else if (opt.months) {
    now.setMonth(now.getMonth() + opt.months);
  }
  return now.getTime();
}

export function isProfileExpired(profile, nowMs = Date.now()) {
  if (!profile || profile.role === 'admin') return false;
  if (profile.status === 'expired') return true;
  if (!profile.expiresAtMs) return false;
  return nowMs >= Number(profile.expiresAtMs);
}

export function formatRemainingTime(expiresAtMs, nowMs = Date.now(), status = '') {
  if (status === 'expired') return 'หมดอายุแล้ว';
  if (!expiresAtMs) return 'ไม่หมดอายุ';
  const diff = Number(expiresAtMs) - nowMs;
  if (diff <= 0) return 'หมดอายุแล้ว';
  const totalHours = Math.floor(diff / (1000 * 60 * 60));
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  if (days >= 1) return `เหลือ ${days} วัน ${hours} ชม. (${totalHours} ชม.)`;
  const mins = Math.max(1, Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60)));
  return totalHours > 0 ? `เหลือ ${totalHours} ชม. ${mins} นาที` : `เหลือ ${mins} นาที`;
}

// Delete a user's Firestore doc + username reservation (+ Auth user if it's the currently signed-in user)
export async function purgeUserAccount(uid, usernameLower = '', isSelf = false) {
  try {
    await deleteDoc(doc(db, 'users', uid));
  } catch {
    // ignore
  }
  if (usernameLower) {
    try {
      await deleteDoc(doc(db, 'usernames', normalizeUsername(usernameLower)));
    } catch {
      // ignore
    }
  }
  if (isSelf && auth.currentUser && auth.currentUser.uid === uid) {
    try {
      await deleteUser(auth.currentUser);
    } catch {
      // If Firebase requires recent login for deleteUser, sign out immediately
      await signOut(auth).catch(() => {});
    }
  }
}

// Approve a pending user and set their expiration duration
export async function approveUserWithExpiry(uid, expiryOptionId = '30d') {
  const opt = EXPIRY_OPTIONS.find((o) => o.id === expiryOptionId) || EXPIRY_OPTIONS[4];
  const expiresAtMs = computeExpiryDateMs(opt.id);
  await updateDoc(doc(db, 'users', uid), {
    status: 'active',
    expiryPreset: opt.id,
    expiryLabel: opt.label,
    expiresAtMs: expiresAtMs,
    approvedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return { status: 'active', expiryPreset: opt.id, expiryLabel: opt.label, expiresAtMs };
}

// Force-expire a user immediately (kicks them to /login in real-time via onSnapshot!)
export async function forceExpireUser(uid) {
  const expiredMs = Date.now() - 1000;
  const patch = {
    status: 'expired',
    expiryPreset: 'expired',
    expiryLabel: 'หมดอายุแล้ว',
    expiresAtMs: expiredMs,
    isOnline: false,
  };
  await updateDoc(doc(db, 'users', uid), {
    ...patch,
    updatedAt: serverTimestamp(),
  });
  return patch;
}

// Update expiration duration for an existing user (supports 'expire_now' for immediate kick!)
export async function updateUserExpiry(uid, expiryOptionId) {
  if (expiryOptionId === 'expire_now') {
    return forceExpireUser(uid);
  }
  const opt =
    EXPIRY_OPTIONS.find((o) => o.id === expiryOptionId) ||
    EXPIRY_OPTIONS[EXPIRY_OPTIONS.length - 1];
  const expiresAtMs = computeExpiryDateMs(opt.id);
  const patch = {
    status: 'active',
    expiryPreset: opt.id,
    expiryLabel: opt.label,
    expiresAtMs,
  };
  await updateDoc(doc(db, 'users', uid), {
    ...patch,
    updatedAt: serverTimestamp(),
  });
  return patch;
}

// Subscribe to the currently signed-in user's own profile in real-time (instant force-expire kick!)
export function subscribeUserProfile(uid, onUpdate) {
  if (!uid) return () => {};
  return onSnapshot(
    doc(db, 'users', uid),
    (snap) => {
      if (!snap.exists()) {
        onUpdate?.(null);
      } else {
        onUpdate?.({ uid: snap.id, ...snap.data() });
      }
    },
    () => {}
  );
}

// Registration lock prevents `onAuthStateChanged` from racing ahead of `syncUserProfile(..., { isRegister: true })`
let pendingRegPromise = null;

export function beginRegistration() {
  let resolveFn = () => {};
  pendingRegPromise = new Promise((resolve) => {
    resolveFn = resolve;
  });
  return () => {
    resolveFn();
    pendingRegPromise = null;
  };
}

export async function waitForPendingRegistration() {
  if (pendingRegPromise) {
    try {
      await pendingRegPromise;
    } catch {
      // ignore
    }
  }
}

// Sync user profile to Firestore `/users/{uid}` and reserve `/usernames/{usernameLower}`.
// First user ever registered becomes 'admin' (active, never expires); all subsequent users start 'pending' until Admin approves!
export async function syncUserProfile(user, extra = {}) {
  if (!user) return null;
  const isNewRegistration = typeof extra === 'object' && Boolean(extra?.isRegister);
  if (!isNewRegistration) {
    await waitForPendingRegistration();
  }
  const extraName = typeof extra === 'string' ? extra : extra?.displayName || '';
  const extraUsername = typeof extra === 'object' ? extra?.username || '' : '';
  const defaultUname =
    normalizeUsername(extraUsername) ||
    normalizeUsername((user.email || '').split('@')[0].replace(/[^a-z0-9._-]/gi, '')) ||
    `user_${user.uid.slice(0, 6)}`;

  const fallback = {
    uid: user.uid,
    username: extraUsername.trim() || defaultUname,
    usernameLower: defaultUname,
    email: user.email || '',
    displayName: extraName || user.displayName || defaultUname,
    photoURL: user.photoURL || '',
    role: 'admin',
    status: 'active',
    expiresAtMs: null,
    expiryPreset: 'never',
    expiryLabel: 'ไม่หมดอายุ',
  };

  try {
    const userRef = doc(db, 'users', user.uid);
    const snap = await getDoc(userRef);

    if (snap.exists()) {
      const existing = snap.data();
      const profile = { uid: user.uid, ...existing };

      // Check expiration immediately! If expired -> sign out & notify!
      if (isProfileExpired(profile)) {
        await signOut(auth).catch(() => {});
        return { expiredDeleted: true };
      }

      const uname = existing.username || fallback.username;
      const unameLower = existing.usernameLower || normalizeUsername(uname);
      const updated = {
        email: user.email || existing.email || '',
        displayName: existing.displayName || fallback.displayName,
        username: uname,
        usernameLower: unameLower,
        photoURL: user.photoURL || existing.photoURL || '',
        lastLoginAt: serverTimestamp(),
      };
      await updateDoc(userRef, updated);
      if (unameLower && updated.email) {
        await setDoc(
          doc(db, 'usernames', unameLower),
          { uid: user.uid, email: updated.email, username: uname },
          { merge: true }
        ).catch(() => {});
      }
      return { uid: user.uid, ...existing, ...updated };
    }

    // If user is logging in (NOT registering, and NOT a brand-new account created < 30s ago)
    // and their Firestore doc was already deleted (expired/removed by admin)
    const createdMs = Date.parse(user?.metadata?.creationTime || '');
    const isJustCreated = Number.isFinite(createdMs) && Date.now() - createdMs < 30000;
    if (!isNewRegistration && !isJustCreated) {
      const allSnap = await getDocs(collection(db, 'users'));
      if (!allSnap.empty) {
        await purgeUserAccount(user.uid, defaultUname, true);
        return { expiredDeleted: true };
      }
    }

    // Check if there are any users yet — first user gets Admin role (active, never expires); others start 'pending'!
    let isFirstUser = false;
    try {
      const allSnap = await getDocs(collection(db, 'users'));
      isFirstUser = allSnap.empty;
    } catch {
      isFirstUser = true;
    }

    const newProfile = {
      uid: user.uid,
      username: fallback.username,
      usernameLower: fallback.usernameLower,
      email: fallback.email,
      displayName: fallback.displayName,
      photoURL: fallback.photoURL,
      role: isFirstUser ? 'admin' : 'student',
      status: isFirstUser ? 'active' : 'pending',
      expiryPreset: isFirstUser ? 'never' : '30d',
      expiryLabel: isFirstUser ? 'ไม่หมดอายุ' : 'รอแอดมินกำหนด',
      expiresAtMs: null,
      createdAt: serverTimestamp(),
      lastLoginAt: serverTimestamp(),
    };
    await setDoc(userRef, newProfile);
    if (fallback.usernameLower && fallback.email) {
      await setDoc(doc(db, 'usernames', fallback.usernameLower), {
        uid: user.uid,
        email: fallback.email,
        username: fallback.username,
        createdAt: serverTimestamp(),
      }).catch(() => {});
    }
    return newProfile;
  } catch (err) {
    console.warn('Firestore profile sync skipped (check Firestore rules):', err?.message);
    return fallback;
  }
}

export const ONLINE_TIMEOUT_MS = 45_000;

export function isUserOnline(userDoc, nowMs = Date.now()) {
  if (!userDoc || !userDoc.isOnline || !userDoc.lastActiveMs) return false;
  return nowMs - Number(userDoc.lastActiveMs) <= ONLINE_TIMEOUT_MS;
}

export function formatLastSeen(lastActiveMs, nowMs = Date.now()) {
  if (!lastActiveMs) return 'ยังไม่เคยออนไลน์';
  const diffSec = Math.max(0, Math.floor((nowMs - Number(lastActiveMs)) / 1000));
  if (diffSec < 60) return 'เมื่อสักครู่';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins} นาทีที่แล้ว`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} ชม. ที่แล้ว`;
  const days = Math.floor(hrs / 24);
  return `${days} วันที่แล้ว`;
}

export async function heartbeatUserPresence(uid, page = '') {
  if (!uid) return;
  try {
    await updateDoc(doc(db, 'users', uid), {
      isOnline: true,
      lastActiveMs: Date.now(),
      ...(page ? { lastActivePage: page } : {}),
    });
  } catch {
    // ignore if offline or doc not yet created
  }
}

export async function setUserOffline(uid) {
  if (!uid) return;
  try {
    await updateDoc(doc(db, 'users', uid), {
      isOnline: false,
      lastActiveMs: Date.now(),
    });
  } catch {
    // ignore
  }
}

// Live real-time Firestore subscription for Admin Console (instant Online/Offline & new user updates)
export function subscribeAllUsers(onUpdate, onError) {
  const q = query(collection(db, 'users'), orderBy('createdAt', 'desc'));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => ({ uid: d.id, ...d.data() }));
      onUpdate?.(list);
    },
    (err) => {
      onError?.(err);
    }
  );
}

// ===== Firestore Users CRUD =====
export async function fetchAllUsers() {
  const q = query(collection(db, 'users'), orderBy('createdAt', 'desc'));
  const snap = await getDocs(q);
  const users = snap.docs.map((d) => ({ uid: d.id, ...d.data() }));
  return { users, purgedCount: 0 };
}

export async function updateUserProfile(uid, patch) {
  await updateDoc(doc(db, 'users', uid), {
    ...patch,
    updatedAt: serverTimestamp(),
  });
}

export async function removeUserProfile(uid, usernameLower = '') {
  await purgeUserAccount(uid, usernameLower, false);
}

// ===== Firestore Projects CRUD =====
export async function fetchAllProjects() {
  const q = query(collection(db, 'projects'), orderBy('createdAt', 'desc'));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

export async function createProject(data) {
  const ref = await addDoc(collection(db, 'projects'), {
    name: data.name || 'New Station Project',
    stationModel: data.stationModel || 'Conveyor_Station.STEP (Festo MPS)',
    plcTarget: data.plcTarget || 'Mitsubishi FX5U (192.168.3.10)',
    status: data.status || 'active',
    description: data.description || '',
    ownerEmail: data.ownerEmail || '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return ref.id;
}

export async function updateProject(id, patch) {
  await updateDoc(doc(db, 'projects', id), {
    ...patch,
    updatedAt: serverTimestamp(),
  });
}

export async function removeProject(id) {
  await deleteDoc(doc(db, 'projects', id));
}

// ===== Unified Real-Time Device & Web Visitor Presence (gateway_devices) =====
// Shared between Web App (source: 'web') and Initial Gateways .exe (source: 'desktop')
// Always upserts 1 compact doc per browser (~260 bytes) — zero log bloat!
export const DEVICE_ONLINE_TIMEOUT_MS = 65_000;
const WEB_DEVICE_KEY = 'initial_wcs_web_dev_id';
const WEB_IP_CACHE_KEY = 'initial_wcs_web_ip';
const FIRESTORE_DEVICES_REST =
  'https://firestore.googleapis.com/v1/projects/initial-wcs-automation/databases/(default)/documents/gateway_devices';

export function getOrCreateWebDeviceId() {
  try {
    let id = localStorage.getItem(WEB_DEVICE_KEY);
    if (!id) {
      const rand = Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
      id = `web_${rand}`;
      localStorage.setItem(WEB_DEVICE_KEY, id);
    }
    return id;
  } catch {
    return `web_${Math.random().toString(36).slice(2, 10)}`;
  }
}

export function detectWebClientInfo() {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  let browser = 'Browser';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/OPR\/|Opera/i.test(ua)) browser = 'Opera';
  else if (/Chrome\//i.test(ua) && !/Edg\//i.test(ua)) browser = 'Chrome';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua)) browser = 'Safari';

  let os = 'Unknown OS';
  if (/Windows/i.test(ua)) os = 'Windows';
  else if (/iPhone|iPad|iPod/i.test(ua)) os = /iPad/i.test(ua) ? 'iPadOS' : 'iOS';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/Mac OS X|Macintosh/i.test(ua)) os = 'macOS';
  else if (/Linux/i.test(ua)) os = 'Linux';

  let form = 'Desktop';
  if (/iPad|Tablet/i.test(ua)) form = 'Tablet';
  else if (/Mobi|Android|iPhone/i.test(ua)) form = 'Mobile';

  const screenTag =
    typeof window !== 'undefined' && window.screen
      ? `${window.screen.width}×${window.screen.height}`
      : 'Web';

  return {
    hostname: `${browser} · ${os} (${form})`,
    mac: `Web · ${screenTag}`,
    adapter: `${browser} (${form})`,
  };
}

let ipFetchPromise = null;
export async function resolvePublicIpOnce() {
  try {
    const cached = sessionStorage.getItem(WEB_IP_CACHE_KEY);
    if (cached) return cached;
  } catch {
    // ignore
  }
  if (!ipFetchPromise) {
    ipFetchPromise = (async () => {
      try {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 2500);
        const res = await fetch('https://api.ipify.org?format=json', { signal: ctrl.signal });
        clearTimeout(t);
        const data = await res.json();
        const ip = data?.ip || '—';
        try {
          sessionStorage.setItem(WEB_IP_CACHE_KEY, ip);
        } catch {
          // ignore
        }
        return ip;
      } catch {
        return '—';
      }
    })();
  }
  return ipFetchPromise;
}

export async function heartbeatWebDevice({
  online = true,
  userProfile = null,
  authUser = null,
  page = '',
} = {}) {
  const id = getOrCreateWebDeviceId();
  const info = detectWebClientInfo();
  const ip = await resolvePublicIpOnce();
  const email = userProfile?.email || authUser?.email || '';
  const displayName =
    userProfile?.displayName ||
    authUser?.displayName ||
    (email ? email.split('@')[0] : 'ผู้เยี่ยมชม (ยังไม่ล็อกอิน)');
  const currentPage = page || (typeof window !== 'undefined' ? window.location.pathname : '/');

  try {
    await setDoc(
      doc(db, 'gateway_devices', id),
      {
        source: 'web',
        hostname: info.hostname,
        osUser: displayName,
        userEmail: email,
        ip,
        mac: info.mac,
        adapter: info.adapter,
        appVersion: 'Web',
        page: currentPage,
        online: Boolean(online),
        softPlcRunning: false,
        lastSeenMs: Date.now(),
      },
      { merge: true }
    );
  } catch {
    // ignore offline/network errors
  }
}

export function beaconWebDeviceOffline() {
  const id = getOrCreateWebDeviceId();
  const nowMs = Date.now();
  const url = `${FIRESTORE_DEVICES_REST}/${encodeURIComponent(id)}?updateMask.fieldPaths=online&updateMask.fieldPaths=lastSeenMs`;
  try {
    fetch(url, {
      method: 'PATCH',
      keepalive: true,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fields: {
          online: { booleanValue: false },
          lastSeenMs: { integerValue: String(nowMs) },
        },
      }),
    }).catch(() => {});
  } catch {
    // ignore
  }
}

export function isGatewayDeviceOnline(dev, nowMs = Date.now()) {
  if (!dev || !dev.online || !dev.lastSeenMs) return false;
  return nowMs - Number(dev.lastSeenMs) <= DEVICE_ONLINE_TIMEOUT_MS;
}

export function subscribeGatewayDevices(onUpdate, onError) {
  return onSnapshot(
    collection(db, 'gateway_devices'),
    (snap) => {
      const list = snap.docs.map((d) => {
        const data = d.data() || {};
        return {
          id: d.id,
          source: data.source || (d.id.startsWith('web_') ? 'web' : 'desktop'),
          hostname: data.hostname || 'UNKNOWN',
          osUser: data.osUser || '—',
          userEmail: data.userEmail || '',
          ip: data.ip || '—',
          mac: data.mac || '—',
          adapter: data.adapter || 'Ethernet',
          appVersion: data.appVersion || '—',
          page: data.page || '',
          online: Boolean(data.online),
          softPlcRunning: Boolean(data.softPlcRunning),
          lastSeenMs: Number(data.lastSeenMs || 0),
        };
      });
      onUpdate?.(list);
    },
    (err) => {
      onError?.(err);
    }
  );
}

export async function removeGatewayDevice(id) {
  if (!id) return;
  await deleteDoc(doc(db, 'gateway_devices', id));
}
