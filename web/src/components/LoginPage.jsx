import React, { useState } from 'react';
import {
  Mail,
  Lock,
  User,
  AtSign,
  Eye,
  EyeOff,
  ArrowRight,
  AlertCircle,
  ExternalLink,
} from 'lucide-react';
import {
  auth,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
  setPersistence,
  browserLocalPersistence,
  browserSessionPersistence,
  syncUserProfile,
  validateUsername,
  isUsernameAvailable,
  resolveLoginEmail,
  formatAuthError,
  beginRegistration,
} from '../firebase.js';

const REMEMBER_LOGIN_KEY = 'initial_wcs_remember_login_v1';

export default function LoginPage({ notice = '' }) {
  const [mode, setMode] = useState('login'); // 'login' | 'register'
  const [identifier, setIdentifier] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(REMEMBER_LOGIN_KEY) || 'null');
      return saved?.identifier || '';
    } catch {
      return '';
    }
  });
  const [rememberMe, setRememberMe] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(REMEMBER_LOGIN_KEY) || 'null');
      return saved ? Boolean(saved.remember) : true;
    } catch {
      return true;
    }
  });
  const [username, setUsername] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      if (mode === 'register') {
        const uErr = validateUsername(username);
        if (uErr) {
          setError(uErr);
          setLoading(false);
          return;
        }
        if (!email.trim() || !password) {
          setError('กรุณากรอกข้อมูลให้ครบถ้วน');
          setLoading(false);
          return;
        }
        const avail = await isUsernameAvailable(username);
        if (!avail) {
          setError(`ชื่อผู้ใช้ "@${username.trim()}" ถูกใช้งานแล้ว กรุณาใช้ชื่ออื่น`);
          setLoading(false);
          return;
        }
        const finishReg = beginRegistration();
        try {
          const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
          const display = name.trim() || username.trim();
          await updateProfile(cred.user, { displayName: display });
          await syncUserProfile(cred.user, {
            displayName: display,
            username: username.trim(),
            isRegister: true,
          });
        } finally {
          finishReg();
        }
      } else {
        if (!identifier.trim() || !password) {
          setError('กรุณากรอกชื่อผู้ใช้ (หรืออีเมล) และรหัสผ่าน');
          setLoading(false);
          return;
        }
        const resolvedEmail = await resolveLoginEmail(identifier);
        await setPersistence(
          auth,
          rememberMe ? browserLocalPersistence : browserSessionPersistence
        );
        const cred = await signInWithEmailAndPassword(auth, resolvedEmail, password);
        if (rememberMe) {
          localStorage.setItem(
            REMEMBER_LOGIN_KEY,
            JSON.stringify({ remember: true, identifier: identifier.trim() })
          );
        } else {
          localStorage.removeItem(REMEMBER_LOGIN_KEY);
        }
        await syncUserProfile(cred.user);
      }
    } catch (err) {
      setError(formatAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="simple-auth-bg">
      <div className="simple-auth-grid" aria-hidden="true" />
      <div className="simple-auth-glow g-blue" aria-hidden="true" />
      <div className="simple-auth-glow g-orange" aria-hidden="true" />

      <div className="simple-auth-wrap">
        <div className="simple-auth-card">
          {/* Logo & Brand Header (Matched to logo.png) */}
          <div className="simple-auth-brand">
            <img src="/logo.png" alt="Initial WCS Automation" className="simple-auth-logo" />
            <h1>
              <span className="brand-navy">Initial</span>{' '}
              <span className="brand-blue">WCS</span>{' '}
              <span className="brand-orange">Automation</span>
            </h1>
            <p>
              {mode === 'login'
                ? 'เข้าสู่ระบบด้วยชื่อผู้ใช้ (Username) หรืออีเมล'
                : 'สมัครสมาชิกเพื่อเข้าใช้งาน 3D Simulator'}
            </p>
          </div>

          {/* Mode Tabs */}
          <div className="login-seg">
            <button
              type="button"
              className={`login-seg-btn ${mode === 'login' ? 'active' : ''}`}
              onClick={() => {
                setMode('login');
                setError('');
              }}
            >
              เข้าสู่ระบบ
            </button>
            <button
              type="button"
              className={`login-seg-btn ${mode === 'register' ? 'active' : ''}`}
              onClick={() => {
                setMode('register');
                setError('');
              }}
            >
              สมัครสมาชิก
            </button>
          </div>

          {(error || notice) && (
            <div className="login-alert">
              <AlertCircle size={15} />
              <span>{error || notice}</span>
            </div>
          )}

          <form className="login-form" onSubmit={handleSubmit}>
            {mode === 'login' ? (
              <label className="login-field">
                <span>ชื่อผู้ใช้ (Username) หรือ อีเมล</span>
                <div className="login-input-box">
                  <AtSign size={16} />
                  <input
                    type="text"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="engineer01 หรือ engineer@example.com"
                    autoComplete="username"
                    required
                  />
                </div>
              </label>
            ) : (
              <>
                <div className="login-grid-2">
                  <label className="login-field">
                    <span>Username *</span>
                    <div className="login-input-box">
                      <AtSign size={15} />
                      <input
                        type="text"
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        placeholder="engineer01"
                        autoComplete="username"
                        required
                      />
                    </div>
                  </label>
                  <label className="login-field">
                    <span>ชื่อ-นามสกุล</span>
                    <div className="login-input-box">
                      <User size={15} />
                      <input
                        type="text"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="สมชาย ใจดี"
                        autoComplete="name"
                      />
                    </div>
                  </label>
                </div>

                <label className="login-field">
                  <span>อีเมล (Email) *</span>
                  <div className="login-input-box">
                    <Mail size={16} />
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="engineer@example.com"
                      autoComplete="email"
                      required
                    />
                  </div>
                </label>
              </>
            )}

            <label className="login-field">
              <span>รหัสผ่าน (Password)</span>
              <div className="login-input-box">
                <Lock size={16} />
                <input
                  type={showPwd ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="อย่างน้อย 6 ตัวอักษร"
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  required
                />
                <button
                  type="button"
                  className="login-eye"
                  onClick={() => setShowPwd((v) => !v)}
                  tabIndex={-1}
                  aria-label="แสดงหรือซ่อนรหัสผ่าน"
                >
                  {showPwd ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </label>

            {mode === 'login' && (
              <label className="login-remember-row">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                />
                <span>จดจำการเข้าสู่ระบบบนเครื่องนี้</span>
              </label>
            )}

            <button type="submit" className="login-cta" disabled={loading}>
              <span>
                {loading
                  ? 'กำลังดำเนินการ...'
                  : mode === 'login'
                  ? 'เข้าสู่ระบบ'
                  : 'สร้างบัญชีและเริ่มใช้งาน'}
              </span>
              <ArrowRight size={17} />
            </button>
          </form>
        </div>

        <div className="simple-auth-foot-block">
          <p className="simple-auth-foot">
            Initial WCS Automation · 3D Conveyor &amp; PLC Simulator
          </p>
          <p className="simple-auth-credit">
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
          </p>
          <div className="login-ver-strip">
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
        </div>
      </div>
    </div>
  );
}
