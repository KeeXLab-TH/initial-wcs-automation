import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Cpu,
  ShieldCheck,
  LogOut,
  Plus,
  Search,
  RefreshCw,
  ArrowUpRight,
  ExternalLink,
  Download,
  BookOpen,
} from 'lucide-react';
import { fetchAllProjects, formatRemainingTime } from '../firebase.js';

const DEFAULT_PREVIEW_IMG = '/previews/conveyor_station.jpg';

const BUILTIN_DEFAULT_PROJECT = {
  id: 'default_festo_conveyor',
  name: 'Conveyor & Stacking Magazine Station',
  stationModel: 'Conveyor_Station.STEP (Festo MPS · WorldSkills 2027)',
  plcTarget: 'Mitsubishi FX5U (SLMP 3E · 192.168.3.10)',
  previewUrl: DEFAULT_PREVIEW_IMG,
  status: 'active',
  description:
    'ชุดฝึกสายพานลำเลียงพร้อมท่อจ่ายชิ้นงาน 7 ชิ้น, ตัวกั้น Rotary Separator และเซ็นเซอร์ Analog 0–10V',
  isDefault: true,
};

export default function HomePage({
  userProfile,
  authUser,
  isAdmin,
  onOpenProject,
  onOpenAdmin,
  onOpenPlcModal,
  onOpenGuide,
  onLogout,
  refreshKey = 0,
}) {
  const [projects, setProjects] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  const loadProjects = useCallback(async () => {
    setLoading(true);
    try {
      const list = await fetchAllProjects();
      const visible = isAdmin ? list : list.filter((p) => (p.status || 'active') === 'active');
      setProjects(visible);
    } catch {
      setProjects([]);
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    loadProjects();
  }, [loadProjects, refreshKey]);

  const allProjects = useMemo(() => {
    const base = projects.length > 0 ? projects : [BUILTIN_DEFAULT_PROJECT];
    const q = search.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (p) =>
        (p.name || '').toLowerCase().includes(q) ||
        (p.stationModel || '').toLowerCase().includes(q) ||
        (p.plcTarget || '').toLowerCase().includes(q)
    );
  }, [projects, search]);

  const displayName =
    userProfile?.displayName || authUser?.displayName || authUser?.email?.split('@')[0] || 'User';
  const roleLabel =
    userProfile?.role === 'admin'
      ? 'Admin'
      : userProfile?.role === 'instructor'
      ? 'Instructor'
      : 'Student';

  return (
    <div className="home-v2">
      {/* Ultra-Clean Top Navbar */}
      <header className="home-v2-nav">
        <div className="home-v2-brand">
          <img src="/logo.png" alt="Initial WCS Automation" className="home-v2-logo" />
          <div className="home-v2-brand-copy">
            <div className="home-v2-brand-title">
              <span className="c-navy">Initial</span>{' '}
              <span className="c-blue">WCS</span>{' '}
              <span className="c-orange">Automation</span>
            </div>
            <div className="home-v2-brand-sub">3D PLC Simulation Studio</div>
          </div>
        </div>

        <div className="home-v2-actions">
          <a
            className="home-v2-btn ghost"
            href="/downloads/Initial_Gateways.exe"
            download="Initial Gateways v.1.8.2.exe"
            title="ดาวน์โหลด Initial Gateways v.1.8.2.exe สำหรับต่อ PLC จริงผ่านสาย LAN"
          >
            <Download size={14} />
            <span className="hide-sm">Gateway .exe</span>
          </a>

          <button
            type="button"
            className="home-v2-btn"
            data-tour="home-guide-btn"
            onClick={onOpenGuide}
            title="คู่มือการใช้งานและทัวร์สอนใช้งาน"
          >
            <BookOpen size={14} />
            <span>คู่มือ</span>
          </button>

          <button type="button" className="home-v2-btn" data-tour="home-gateways-btn" onClick={onOpenPlcModal}>
            <Cpu size={14} />
            <span>Initial Gateways</span>
          </button>

          {isAdmin && (
            <button type="button" className="home-v2-btn navy" onClick={onOpenAdmin}>
              <ShieldCheck size={14} />
              <span>Admin</span>
            </button>
          )}

          <div className="home-v2-divider" />

          <div className="home-v2-user">
            <span className="home-v2-avatar">{displayName.charAt(0).toUpperCase()}</span>
            <div className="home-v2-user-info">
              <strong>{displayName}</strong>
              <span>
                {roleLabel}
                {!isAdmin && userProfile?.expiresAtMs
                  ? ` · ${formatRemainingTime(userProfile.expiresAtMs)}`
                  : ''}
              </span>
            </div>
          </div>

          <button
            type="button"
            className="home-v2-icon-btn"
            onClick={onLogout}
            title="ออกจากระบบ"
            aria-label="ออกจากระบบ"
          >
            <LogOut size={15} />
          </button>
        </div>
      </header>

      {/* Main Gallery Workspace */}
      <main className="home-v2-main">
        {/* Single Clean Header + Search Row */}
        <div className="home-v2-head">
          <div className="home-v2-head-left">
            <h1>โปรเจกต์จำลอง 3 มิติ</h1>
            <span className="home-v2-count">{allProjects.length}</span>
          </div>

          <div className="home-v2-head-right">
            <div className="home-v2-search">
              <Search size={14} />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="ค้นหาโปรเจกต์..."
              />
            </div>

            <button
              type="button"
              className="home-v2-icon-btn"
              onClick={loadProjects}
              disabled={loading}
              title="รีเฟรชรายการโปรเจกต์"
            >
              <RefreshCw size={14} className={loading ? 'spin' : ''} />
            </button>

            {isAdmin && (
              <button type="button" className="home-v2-btn primary" onClick={onOpenAdmin}>
                <Plus size={15} />
                <span>สร้างโปรเจกต์</span>
              </button>
            )}
          </div>
        </div>

        {/* Clean 3D Thumbnail Project Gallery */}
        <section className="home-v2-grid">
          {allProjects.map((proj) => {
            const thumb = proj.previewUrl || DEFAULT_PREVIEW_IMG;
            const plcShort = (proj.plcTarget || 'Mitsubishi FX5U').split('(')[0].trim();
            return (
              <article
                key={proj.id}
                className="proj-tile"
                data-tour="home-project-card"
                onClick={() => onOpenProject(proj)}
              >
                <div className="proj-thumb-wrap">
                  <img
                    src={thumb}
                    alt={proj.name}
                    className="proj-thumb-img"
                    loading="lazy"
                  />
                  <span className={`proj-badge st-${proj.status || 'active'}`}>
                    {proj.isDefault
                      ? 'Standard'
                      : proj.status === 'draft'
                      ? 'Draft'
                      : proj.status === 'archived'
                      ? 'Archived'
                      : 'Active'}
                  </span>
                  <div className="proj-hover-cta">
                    <span>เปิดจำลอง 3D</span>
                    <ArrowUpRight size={15} />
                  </div>
                </div>

                <div className="proj-tile-body">
                  <h3>{proj.name}</h3>
                  <div className="proj-tile-meta">
                    <span className="proj-meta-dot blue" />
                    <span>{plcShort}</span>
                    <span className="proj-sep">·</span>
                    <span>Festo MPS</span>
                  </div>
                </div>
              </article>
            );
          })}

          {/* Quick "+ Add Project" dashed card for Admins */}
          {isAdmin && (
            <button type="button" className="proj-tile proj-tile-add" onClick={onOpenAdmin}>
              <div className="proj-add-circle">
                <Plus size={22} />
              </div>
              <strong>เพิ่มโปรเจกต์ใหม่</strong>
              <span>สร้างและจัดการชุดฝึกใน Admin Console</span>
            </button>
          )}
        </section>

        {/* Polished Footer with Live Version & Last Updated */}
        <footer className="home-v2-footer">
          <div className="web-ver-meta">
            <strong className="web-ver-brand">Initial WCS Automation</strong>
            <span className="web-ver-pill mono">
              v.{typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.8.3'}
            </span>
            <span className="web-ver-updated">
              <span className="web-ver-dot" />
              <span>
                อัปเดตล่าสุด {typeof __APP_UPDATED_AT__ !== 'undefined' ? __APP_UPDATED_AT__ : ''}
              </span>
            </span>
          </div>
          <span className="simple-auth-credit">
            <span>พัฒนาโดย</span>
            <a
              href="https://keexlab-th.github.io/"
              target="_blank"
              rel="noopener noreferrer"
              className="credit-link"
            >
              <span>ธนภูมิ แดงประดับ</span>
              <ExternalLink size={12} />
            </a>
          </span>
        </footer>
      </main>
    </div>
  );
}
