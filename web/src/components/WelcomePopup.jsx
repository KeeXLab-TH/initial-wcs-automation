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
    <div className="welcome-pop-wrap" role="status" aria-live="polite">
      <div className="welcome-pop-card">
        <div className="welcome-pop-emblem">
          <img src="/logo.png" alt="Initial WCS Automation" />
        </div>

        <div className="welcome-pop-copy">
          <div className="welcome-pop-eyebrow">
            <Sparkles size={12} />
            <span>Initial WCS Automation · {roleLabel}</span>
          </div>
          <h3>ยินดีต้อนรับ, {displayName}!</h3>
          {username && <p className="mono">{username}</p>}
        </div>

        <button
          type="button"
          className="welcome-pop-close"
          onClick={onClose}
          title="ปิด"
          aria-label="ปิดข้อความต้อนรับ"
        >
          <X size={14} />
        </button>

        {/* Smooth 5-second auto-dismiss progress bar */}
        <div className="welcome-pop-progress">
          <div className="welcome-pop-progress-fill" />
        </div>
      </div>
    </div>
  );
}
