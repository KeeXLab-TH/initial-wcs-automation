import React, { useEffect } from 'react';
import { Sparkles, X } from 'lucide-react';

export default function WelcomePopup({ open, userProfile, authUser, onClose }) {
  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => {
      onClose?.();
    }, 5000);
    return () => clearTimeout(timer);
  }, [open, onClose]);

  if (!open) return null;

  const displayName =
    userProfile?.displayName ||
    authUser?.displayName ||
    userProfile?.username ||
    authUser?.email?.split('@')[0] ||
    'ผู้ใช้งาน';

  const username = userProfile?.username ? `@${userProfile.username}` : authUser?.email || '';
  const roleLabel =
    userProfile?.role === 'admin'
      ? 'Administrator'
      : userProfile?.role === 'instructor'
      ? 'Instructor'
      : 'Student';

  return (
    <div
      className="welcome-pop-backdrop"
      role="status"
      aria-live="polite"
      onClick={onClose}
    >
      <div className="welcome-pop-card" onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          className="welcome-pop-close"
          onClick={onClose}
          title="ปิด"
          aria-label="ปิดข้อความต้อนรับ"
        >
          <X size={15} />
        </button>

        <div className="welcome-pop-orbit">
          <span className="welcome-ring r1" />
          <span className="welcome-ring r2" />
          <div className="welcome-pop-emblem">
            <img src="/logo.png" alt="Initial WCS Automation" />
          </div>
        </div>

        <div className="welcome-pop-eyebrow">
          <Sparkles size={13} />
          <span>Initial WCS Automation · {roleLabel}</span>
        </div>

        <h3 className="welcome-pop-title">ยินดีต้อนรับ, {displayName}!</h3>
        {username && <p className="welcome-pop-sub mono">{username}</p>}

        {/* Smooth 5-second auto-dismiss progress bar */}
        <div className="welcome-pop-progress">
          <div className="welcome-pop-progress-fill" />
        </div>
      </div>
    </div>
  );
}
