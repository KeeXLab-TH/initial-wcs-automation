import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ShieldCheck,
  Users,
  FolderKanban,
  Plus,
  Trash2,
  RefreshCw,
  Search,
  X,
  CheckCircle2,
  AlertTriangle,
  ExternalLink,
  UserCheck,
  Clock,
  Check,
  Copy,
  Radio,
} from 'lucide-react';
import {
  EXPIRY_OPTIONS,
  formatRemainingTime,
  fetchAllUsers,
  subscribeAllUsers,
  isUserOnline,
  formatLastSeen,
  updateUserProfile,
  approveUserWithExpiry,
  updateUserExpiry,
  removeUserProfile,
  fetchAllProjects,
  createProject,
  updateProject,
  removeProject,
} from '../firebase.js';

const STATION_MODELS = [
  'Conveyor_Station.STEP (Festo MPS · WorldSkills 2027)',
  'Distribution_Station.STEP (Festo MPS)',
  'Sorting_Station.STEP (Festo MPS)',
  'Handling_Station.STEP (Festo MPS)',
];

const PLC_TARGETS = [
  'Mitsubishi FX5U (SLMP 3E · 192.168.3.10)',
  'Siemens S7-1200 / S7-1500 (S7comm)',
  'Allen-Bradley CompactLogix L1 (EtherNet/IP)',
  'Allen-Bradley Micro850 (EtherNet/IP)',
  'OMRON NX1P2 / NJ (FINS/TCP)',
  'CODESYS V3.5 / Festo CECC (OPC UA)',
];

export default function AdminConsoleModal({
  open,
  onClose,
  currentUser,
  onSelectProject,
}) {
  const [tab, setTab] = useState('users'); // 'users' | 'projects'
  const [users, setUsers] = useState([]);
  const [projects, setProjects] = useState([]);
  const [loading, setLoading] = useState(false);
  const [errMsg, setErrMsg] = useState('');
  const [toast, setToast] = useState('');

  // Filters & per-user expiry selection draft
  const [userSearch, setUserSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('all'); // all | online | pending | active | admin | instructor | student
  const [projSearch, setProjSearch] = useState('');
  const [pendingExpiryDraft, setPendingExpiryDraft] = useState({}); // { [uid]: '30d' }
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [copiedUid, setCopiedUid] = useState(null);

  // New Project form
  const [showNewProj, setShowNewProj] = useState(false);
  const [newProj, setNewProj] = useState({
    name: '',
    stationModel: STATION_MODELS[0],
    plcTarget: PLC_TARGETS[0],
    status: 'active',
    description: '',
  });

  const flashToast = (text) => {
    setToast(text);
    setTimeout(() => setToast(''), 2200);
  };

  const loadData = useCallback(async () => {
    setLoading(true);
    setErrMsg('');
    try {
      const [uRes, pList] = await Promise.all([fetchAllUsers(), fetchAllProjects()]);
      setUsers(uRes.users || []);
      setProjects(pList);
      if (uRes.purgedCount > 0) {
        flashToast(`ลบบัญชีหมดอายุอัตโนมัติ ${uRes.purgedCount} บัญชี`);
      }
    } catch (err) {
      const msg = err?.message || '';
      if (msg.includes('permission') || msg.includes('PERMISSION_DENIED')) {
        setErrMsg(
          'Firestore ปฏิเสธสิทธิ์เข้าถึง (PERMISSION_DENIED) — กรุณาเปิด Firestore Database และตั้ง Rules อนุญาตผู้ใช้ที่ล็อกอินแล้วใน Firebase Console'
        );
      } else {
        setErrMsg(`โหลดข้อมูล Firebase ไม่สำเร็จ: ${msg}`);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    loadData();
    // Subscribe live to Firestore users collection for instant Online/Offline presence updates
    const unsub = subscribeAllUsers((liveList) => {
      setUsers(liveList);
    });
    // Tick every 5s so stale heartbeats (>45s) immediately flip to Offline accurately
    const tick = setInterval(() => setNowMs(Date.now()), 5000);
    return () => {
      unsub?.();
      clearInterval(tick);
    };
  }, [open, loadData]);

  const handleCopyEmail = (uid, email) => {
    if (!email) return;
    try {
      navigator.clipboard?.writeText(email);
      setCopiedUid(uid);
      flashToast(`คัดลอกอีเมล ${email} แล้ว`);
      setTimeout(() => setCopiedUid(null), 1600);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const onlineCount = useMemo(
    () => users.filter((u) => isUserOnline(u, nowMs)).length,
    [users, nowMs]
  );

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter === 'online' && !isUserOnline(u, nowMs)) return false;
      if (roleFilter === 'pending' && u.status !== 'pending') return false;
      if (roleFilter === 'active' && u.status !== 'active') return false;
      if (
        ['admin', 'instructor', 'student'].includes(roleFilter) &&
        (u.role || 'student') !== roleFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        (u.displayName || '').toLowerCase().includes(q) ||
        (u.username || '').toLowerCase().includes(q) ||
        (u.email || '').toLowerCase().includes(q)
      );
    });
  }, [users, userSearch, roleFilter, nowMs]);

  const filteredProjects = useMemo(() => {
    const q = projSearch.trim().toLowerCase();
    return projects.filter((p) => {
      if (!q) return true;
      return (
        (p.name || '').toLowerCase().includes(q) ||
        (p.plcTarget || '').toLowerCase().includes(q) ||
        (p.stationModel || '').toLowerCase().includes(q)
      );
    });
  }, [projects, projSearch]);

  if (!open) return null;

  const pendingCount = users.filter((u) => u.status === 'pending').length;
  const activeProjCount = projects.filter((p) => p.status === 'active').length;

  const handleApproveUser = async (uid) => {
    const chosen = pendingExpiryDraft[uid] || '30d';
    try {
      const patch = await approveUserWithExpiry(uid, chosen);
      setUsers((prev) => prev.map((u) => (u.uid === uid ? { ...u, ...patch } : u)));
      flashToast(`อนุมัติบัญชีเรียบร้อย (อายุ: ${patch.expiryLabel})`);
    } catch (err) {
      setErrMsg(err?.message || 'อนุมัติไม่สำเร็จ');
    }
  };

  const handleChangeExpiry = async (uid, optionId) => {
    try {
      const patch = await updateUserExpiry(uid, optionId);
      setUsers((prev) => prev.map((u) => (u.uid === uid ? { ...u, ...patch } : u)));
      flashToast(`ตั้งอายุใช้งานเป็น ${patch.expiryLabel} แล้ว`);
    } catch (err) {
      setErrMsg(err?.message || 'ตั้งอายุใช้งานไม่สำเร็จ');
    }
  };

  const handleChangeRole = async (uid, role) => {
    try {
      await updateUserProfile(uid, { role });
      setUsers((prev) => prev.map((u) => (u.uid === uid ? { ...u, role } : u)));
      flashToast('อัปเดตสิทธิ์ผู้ใช้แล้ว');
    } catch (err) {
      setErrMsg(err?.message || 'อัปเดตไม่สำเร็จ');
    }
  };

  const handleToggleUserStatus = async (uid, currentStatus) => {
    const next = currentStatus === 'suspended' ? 'active' : 'suspended';
    try {
      await updateUserProfile(uid, { status: next });
      setUsers((prev) => prev.map((u) => (u.uid === uid ? { ...u, status: next } : u)));
      flashToast(next === 'active' ? 'เปิดใช้งานบัญชีแล้ว' : 'ระงับบัญชีชั่วคราวแล้ว');
    } catch (err) {
      setErrMsg(err?.message || 'อัปเดตไม่สำเร็จ');
    }
  };

  const handleDeleteUser = async (u) => {
    if (u.uid === currentUser?.uid) return;
    try {
      await removeUserProfile(u.uid, u.usernameLower || u.username);
      setUsers((prev) => prev.filter((item) => item.uid !== u.uid));
      flashToast('ลบบัญชีผู้ใช้ออกจากระบบแล้ว');
    } catch (err) {
      setErrMsg(err?.message || 'ลบไม่สำเร็จ');
    }
  };

  const handleCreateProject = async (e) => {
    e.preventDefault();
    if (!newProj.name.trim()) return;
    try {
      await createProject({
        ...newProj,
        name: newProj.name.trim(),
        ownerEmail: currentUser?.email || 'admin@initial-lab',
      });
      setNewProj({
        name: '',
        stationModel: STATION_MODELS[0],
        plcTarget: PLC_TARGETS[0],
        status: 'active',
        description: '',
      });
      setShowNewProj(false);
      flashToast('สร้างโปรเจกต์ใหม่เรียบร้อย!');
      loadData();
    } catch (err) {
      setErrMsg(err?.message || 'สร้างโปรเจกต์ไม่สำเร็จ');
    }
  };

  const handleProjectStatus = async (id, status) => {
    try {
      await updateProject(id, { status });
      setProjects((prev) => prev.map((p) => (p.id === id ? { ...p, status } : p)));
      flashToast('อัปเดตสถานะโปรเจกต์แล้ว');
    } catch (err) {
      setErrMsg(err?.message || 'อัปเดตไม่สำเร็จ');
    }
  };

  const handleDeleteProject = async (id) => {
    try {
      await removeProject(id);
      setProjects((prev) => prev.filter((p) => p.id !== id));
      flashToast('ลบโปรเจกต์แล้ว');
    } catch (err) {
      setErrMsg(err?.message || 'ลบโปรเจกต์ไม่สำเร็จ');
    }
  };

  const formatDate = (ts) => {
    if (!ts) return '—';
    const d = ts?.toDate ? ts.toDate() : new Date(ts);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleDateString('th-TH', { day: '2-digit', month: 'short', year: '2-digit' });
  };

  return (
    <div className="plc-modal-backdrop" onClick={onClose}>
      <div className="plc-modal-shell glass admin-shell" onClick={(e) => e.stopPropagation()}>
        {/* Slim Header */}
        <header className="plc-modal-header plc-hdr-slim">
          <div className="plc-modal-brand">
            <div className="plc-modal-logo">
              <img src="/logo.png" alt="Initial WCS Automation" />
            </div>
            <div className="plc-brand-inline">
              <h2>
                <span className="brand-navy">Initial</span>{' '}
                <span className="brand-blue">WCS Automation</span>
                <span className="brand-orange-pill">ADMIN</span>
              </h2>
              <p>จัดการผู้ใช้งาน (Users) และโปรเจกต์จำลอง (Projects) · initial-wcs-automation</p>
            </div>
          </div>

          <div className="plc-mode-switch">
            <button
              type="button"
              className={`plc-mode-btn ${tab === 'users' ? 'active' : ''}`}
              onClick={() => setTab('users')}
            >
              <Users size={14} />
              <span>ผู้ใช้งาน ({users.length})</span>
            </button>
            <button
              type="button"
              className={`plc-mode-btn ${tab === 'projects' ? 'active' : ''}`}
              onClick={() => setTab('projects')}
            >
              <FolderKanban size={14} />
              <span>โปรเจกต์ ({projects.length})</span>
            </button>
          </div>

          <div className="plc-modal-actions">
            {toast && (
              <span className="admin-toast">
                <CheckCircle2 size={13} />
                <span>{toast}</span>
              </span>
            )}
            <button
              type="button"
              className="plc-hdr-btn"
              onClick={loadData}
              disabled={loading}
              title="รีเฟรชข้อมูลจาก Firestore"
            >
              <RefreshCw size={14} className={loading ? 'spin' : ''} />
              <span>รีเฟรช</span>
            </button>
            <button type="button" className="plc-close-btn" onClick={onClose} title="ปิด [ESC]">
              <X size={17} />
            </button>
          </div>
        </header>

        {/* Body */}
        <div className="admin-body">
          {/* KPI Summary Strip */}
          <div className="admin-kpi-row">
            <div className="admin-kpi-card">
              <div className="admin-kpi-icon blue">
                <Users size={18} />
              </div>
              <div>
                <span className="admin-kpi-label">ผู้ใช้งานทั้งหมด</span>
                <strong className="admin-kpi-val mono">{users.length}</strong>
              </div>
            </div>
            <div className="admin-kpi-card">
              <div className="admin-kpi-icon green">
                <Radio size={18} />
              </div>
              <div>
                <span className="admin-kpi-label">ออนไลน์ตอนนี้</span>
                <strong className="admin-kpi-val mono">{onlineCount} / {users.length}</strong>
              </div>
            </div>
            <div className="admin-kpi-card">
              <div className="admin-kpi-icon orange">
                <Clock size={18} />
              </div>
              <div>
                <span className="admin-kpi-label">รออนุมัติ (Pending)</span>
                <strong className="admin-kpi-val mono">{pendingCount}</strong>
              </div>
            </div>
            <div className="admin-kpi-card">
              <div className="admin-kpi-icon orange">
                <FolderKanban size={18} />
              </div>
              <div>
                <span className="admin-kpi-label">โปรเจกต์ทั้งหมด</span>
                <strong className="admin-kpi-val mono">{projects.length}</strong>
              </div>
            </div>
          </div>

          {errMsg && (
            <div className="plc-test-banner status-offline" style={{ margin: 0 }}>
              <AlertTriangle size={14} style={{ verticalAlign: 'middle', marginRight: 6 }} />
              <span>{errMsg}</span>
            </div>
          )}

          {/* TAB 1: USERS MANAGEMENT */}
          {tab === 'users' && (
            <section className="admin-card">
              <div className="admin-toolbar">
                <div className="admin-search">
                  <Search size={14} />
                  <input
                    type="text"
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                    placeholder="ค้นหาชื่อหรืออีเมลผู้ใช้งาน..."
                  />
                </div>
                <div className="plc-filter-pills">
                  {[
                    { id: 'all', label: `ทั้งหมด (${users.length})` },
                    { id: 'online', label: `ออนไลน์ (${onlineCount})` },
                    { id: 'pending', label: `รออนุมัติ (${pendingCount})` },
                    { id: 'active', label: 'อนุมัติแล้ว' },
                    { id: 'admin', label: 'Admin' },
                    { id: 'instructor', label: 'Instructor' },
                    { id: 'student', label: 'Student' },
                  ].map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      className={`plc-filter-pill ${roleFilter === r.id ? 'active' : ''}`}
                      onClick={() => setRoleFilter(r.id)}
                    >
                      {r.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="admin-table-wrap">
                {filteredUsers.length === 0 ? (
                  <div className="admin-empty">
                    {loading ? 'กำลังโหลดรายชื่อผู้ใช้...' : 'ยังไม่มีข้อมูลผู้ใช้งานใน Firestore'}
                  </div>
                ) : (
                  <table className="admin-table">
                    <thead>
                      <tr>
                        <th>ผู้ใช้งาน</th>
                        <th>อีเมล &amp; สมัครเมื่อ</th>
                        <th>ออนไลน์ / ออฟไลน์</th>
                        <th>บทบาท</th>
                        <th>อายุการใช้งาน</th>
                        <th>สถานะ / อนุมัติ</th>
                        <th style={{ textAlign: 'right' }}>ลบ</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredUsers.map((u) => {
                        const isSelf = u.uid === currentUser?.uid;
                        const isPending = u.status === 'pending';
                        const isAdminRow = u.role === 'admin';
                        const onlineNow = isUserOnline(u, nowMs);
                        const selectedExpiry =
                          pendingExpiryDraft[u.uid] || u.expiryPreset || (isAdminRow ? 'never' : '30d');
                        return (
                          <tr key={u.uid} className={isPending ? 'row-pending' : ''}>
                            <td>
                              <div className="admin-user-cell">
                                <span className="admin-avatar admin-avatar-presence">
                                  {(u.displayName || u.email || 'U').charAt(0).toUpperCase()}
                                  <span
                                    className={`presence-dot ${onlineNow ? 'on' : 'off'}`}
                                    title={onlineNow ? 'ออนไลน์อยู่' : 'ออฟไลน์'}
                                  />
                                </span>
                                <div>
                                  <strong>{u.displayName || 'ไม่ระบุชื่อ'}</strong>
                                  {isSelf && <span className="admin-self-tag">คุณ</span>}
                                  {u.username && (
                                    <div className="admin-uname mono">@{u.username}</div>
                                  )}
                                </div>
                              </div>
                            </td>
                            <td>
                              <div className="admin-email-cell">
                                <span className="mono">{u.email || '—'}</span>
                                {u.email && (
                                  <button
                                    type="button"
                                    className="admin-copy-btn"
                                    onClick={() => handleCopyEmail(u.uid, u.email)}
                                    title="คัดลอกอีเมล"
                                  >
                                    {copiedUid === u.uid ? <Check size={12} /> : <Copy size={12} />}
                                  </button>
                                )}
                              </div>
                              <div className="admin-sub-meta">
                                สมัครเมื่อ {formatDate(u.createdAt)}
                              </div>
                            </td>
                            <td>
                              <div className={`admin-presence-pill ${onlineNow ? 'is-online' : 'is-offline'}`}>
                                <span className="p-dot" />
                                <span>{onlineNow ? 'ออนไลน์' : 'ออฟไลน์'}</span>
                              </div>
                              <div className="admin-sub-meta">
                                {onlineNow
                                  ? u.lastActivePage || '/home'
                                  : formatLastSeen(u.lastActiveMs, nowMs)}
                              </div>
                            </td>
                            <td>
                              <select
                                className={`admin-role-select role-${u.role || 'student'}`}
                                value={u.role || 'student'}
                                onChange={(e) => handleChangeRole(u.uid, e.target.value)}
                              >
                                <option value="admin">Admin</option>
                                <option value="instructor">Instructor</option>
                                <option value="student">Student</option>
                              </select>
                            </td>
                            <td>
                              {isAdminRow ? (
                                <span className="admin-exp-badge never">ไม่หมดอายุ</span>
                              ) : isPending ? (
                                <select
                                  className="admin-exp-select"
                                  value={selectedExpiry}
                                  onChange={(e) =>
                                    setPendingExpiryDraft((prev) => ({
                                      ...prev,
                                      [u.uid]: e.target.value,
                                    }))
                                  }
                                  title="เลือกอายุการใช้งานก่อนอนุมัติ"
                                >
                                  {EXPIRY_OPTIONS.map((o) => (
                                    <option key={o.id} value={o.id}>
                                      {o.label}
                                    </option>
                                  ))}
                                </select>
                              ) : (
                                <div className="admin-exp-cell">
                                  <select
                                    className="admin-exp-select"
                                    value={u.expiryPreset || 'never'}
                                    onChange={(e) => handleChangeExpiry(u.uid, e.target.value)}
                                    title="เปลี่ยนหรือต่ออายุการใช้งาน"
                                  >
                                    {EXPIRY_OPTIONS.map((o) => (
                                      <option key={o.id} value={o.id}>
                                        {o.label}
                                      </option>
                                    ))}
                                  </select>
                                  <span className="admin-exp-rem">
                                    {formatRemainingTime(u.expiresAtMs)}
                                  </span>
                                </div>
                              )}
                            </td>
                            <td>
                              {isPending ? (
                                <button
                                  type="button"
                                  className="admin-approve-btn"
                                  onClick={() => handleApproveUser(u.uid)}
                                >
                                  <Check size={13} />
                                  <span>อนุมัติ</span>
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  className={`admin-status-pill ${
                                    u.status === 'suspended' ? 'suspended' : 'active'
                                  }`}
                                  onClick={() => handleToggleUserStatus(u.uid, u.status)}
                                >
                                  {u.status === 'suspended' ? 'ระงับชั่วคราว' : 'ใช้งานปกติ'}
                                </button>
                              )}
                            </td>
                            <td style={{ textAlign: 'right' }}>
                              <button
                                type="button"
                                className="plc-row-del"
                                disabled={isSelf}
                                onClick={() => handleDeleteUser(u)}
                                title={isSelf ? 'ไม่สามารถลบบัญชีตัวเองได้' : 'ลบบัญชีผู้ใช้นี้'}
                              >
                                <Trash2 size={14} />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            </section>
          )}

          {/* TAB 2: PROJECTS MANAGEMENT */}
          {tab === 'projects' && (
            <section className="admin-card">
              <div className="admin-toolbar">
                <div className="admin-search">
                  <Search size={14} />
                  <input
                    type="text"
                    value={projSearch}
                    onChange={(e) => setProjSearch(e.target.value)}
                    placeholder="ค้นหาชื่อโปรเจกต์, สเตชั่น, หรือ PLC..."
                  />
                </div>
                <button
                  type="button"
                  className="plc-hdr-btn primary"
                  onClick={() => setShowNewProj((v) => !v)}
                >
                  <Plus size={14} />
                  <span>{showNewProj ? 'ปิดฟอร์ม' : 'สร้างโปรเจกต์ใหม่'}</span>
                </button>
              </div>

              {showNewProj && (
                <form className="admin-proj-form" onSubmit={handleCreateProject}>
                  <div className="admin-proj-grid">
                    <label className="plc-field">
                      <span>ชื่อโปรเจกต์ *</span>
                      <input
                        type="text"
                        required
                        value={newProj.name}
                        onChange={(e) => setNewProj((p) => ({ ...p, name: e.target.value }))}
                        placeholder="เช่น WorldSkills 2027 — Conveyor Sorting Lab"
                      />
                    </label>
                    <label className="plc-field">
                      <span>ชุดฝึก / โมเดล 3D</span>
                      <select
                        value={newProj.stationModel}
                        onChange={(e) =>
                          setNewProj((p) => ({ ...p, stationModel: e.target.value }))
                        }
                      >
                        {STATION_MODELS.map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="plc-field">
                      <span>PLC เป้าหมาย</span>
                      <select
                        value={newProj.plcTarget}
                        onChange={(e) => setNewProj((p) => ({ ...p, plcTarget: e.target.value }))}
                      >
                        {PLC_TARGETS.map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="plc-field">
                      <span>รายละเอียดเพิ่มเติม</span>
                      <input
                        type="text"
                        value={newProj.description}
                        onChange={(e) =>
                          setNewProj((p) => ({ ...p, description: e.target.value }))
                        }
                        placeholder="หมายเหตุหรือโจทย์การฝึก..."
                      />
                    </label>
                  </div>
                  <div className="admin-proj-form-actions">
                    <button type="submit" className="plc-hdr-btn primary">
                      <Plus size={14} />
                      <span>บันทึกโปรเจกต์ลง Firebase</span>
                    </button>
                  </div>
                </form>
              )}

              <div className="admin-table-wrap">
                {filteredProjects.length === 0 ? (
                  <div className="admin-empty">
                    {loading
                      ? 'กำลังโหลดโปรเจกต์...'
                      : 'ยังไม่มีโปรเจกต์ — กด "+ สร้างโปรเจกต์ใหม่" เพื่อเริ่มจัดการชุดฝึก'}
                  </div>
                ) : (
                  <div className="admin-proj-list">
                    {filteredProjects.map((p) => (
                      <div key={p.id} className="admin-proj-item">
                        <div className="admin-proj-main">
                          <div className="admin-proj-title">
                            <strong>{p.name}</strong>
                            <select
                              className={`admin-status-select st-${p.status || 'active'}`}
                              value={p.status || 'active'}
                              onChange={(e) => handleProjectStatus(p.id, e.target.value)}
                            >
                              <option value="active">Active</option>
                              <option value="draft">Draft</option>
                              <option value="archived">Archived</option>
                            </select>
                          </div>
                          <div className="admin-proj-meta mono">
                            <span>{p.stationModel}</span>
                            <span>·</span>
                            <span>{p.plcTarget}</span>
                            {p.ownerEmail && (
                              <>
                                <span>·</span>
                                <span>{p.ownerEmail}</span>
                              </>
                            )}
                          </div>
                          {p.description && <p className="admin-proj-desc">{p.description}</p>}
                        </div>
                        <div className="admin-proj-actions">
                          <button
                            type="button"
                            className="plc-hub-btn primary"
                            onClick={() => {
                              onSelectProject?.(p);
                              onClose();
                            }}
                          >
                            <ExternalLink size={13} />
                            <span>เปิดใน Simulator</span>
                          </button>
                          <button
                            type="button"
                            className="plc-hub-del"
                            onClick={() => handleDeleteProject(p.id)}
                            title="ลบโปรเจกต์"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
