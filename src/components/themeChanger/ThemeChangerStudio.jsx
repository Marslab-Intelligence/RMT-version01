import React, { useState } from 'react';
import { useTheme } from '../../context/ThemeContext';
import ThemeWindow from './ThemeWindow';
import ThemeSwitch from './ThemeSwitch';
import ThemeSegmented from './ThemeSegmented';
import ThemeSlider from './ThemeSlider';
import ThemeModePicker from './ThemeModePicker';
import ThemeAccentPicker from './ThemeAccentPicker';
import ThemeMasterGroup from './ThemeMasterGroup';

export default function ThemeChangerStudio({ onClose }) {
  const { themeMode, setThemeMode, isDarkMode } = useTheme();
  const [activeTab, setActiveTab] = useState('apariencia');
  const [saveStatus, setSaveStatus] = useState('idle');

  // General state
  const [spaceName, setSpaceName] = useState('My Enterprise Workspace');
  const [language, setLanguage] = useState('en');
  const [autoLock, setAutoLock] = useState(true);
  const [launchStartup, setLaunchStartup] = useState(true);

  // Appearance state
  const [accent, setAccent] = useState(() => {
    try {
      return localStorage.getItem('theme_accent') || 'indigo';
    } catch {
      return 'indigo';
    }
  });
  const [textSize, setTextSize] = useState(() => {
    try {
      const s = localStorage.getItem('theme_scale');
      return s ? Number(s) : 100;
    } catch {
      return 100;
    }
  });

  // Notifications state
  const [notificationsEnabled, setNotificationsEnabled] = useState(true);
  const [emailNotifs, setEmailNotifs] = useState(true);
  const [mobileNotifs, setMobileNotifs] = useState(true);
  const [weeklyDigest, setWeeklyDigest] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [dndNight, setDndNight] = useState(true);
  const [badgeCount, setBadgeCount] = useState(true);

  // Privacy state
  const [visibility, setVisibility] = useState('team');
  const [telemetry, setTelemetry] = useState(true);
  const [hidePreviews, setHidePreviews] = useState(false);
  const [twoFactor, setTwoFactor] = useState(true);

  // Trigger simulated auto-save pill on change
  const triggerAutoSave = () => {
    setSaveStatus('saving');
    setTimeout(() => {
      setSaveStatus('saved');
      setTimeout(() => {
        setSaveStatus('idle');
      }, 1400);
    }, 450);
  };

  const tabs = [
    {
      id: 'general',
      label: 'General',
      title: 'General Settings',
      description: 'Configure your profile name, language, and desktop preferences.',
      icon: (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4.5 7h8M17 7h2.5M4.5 17h2.5M11.5 17h8" />
          <circle cx="14.6" cy="7" r="2.3" />
          <circle cx="9.2" cy="17" r="2.3" />
        </svg>
      ),
    },
    {
      id: 'apariencia',
      label: 'Appearance',
      title: 'Appearance & Themes',
      description: 'Personalize your interface with themes, dynamic accents, and text scaling.',
      icon: (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="8" />
          <path d="M12 4v16a8 8 0 0 0 0-16z" className="sn-relleno" />
        </svg>
      ),
    },
    {
      id: 'avisos',
      label: 'Notifications',
      title: 'Alerts & Notifications',
      description: 'Select communication channels and schedule quiet hours.',
      icon: (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M6.5 16.5V11a5.5 5.5 0 0 1 11 0v5.5l1.5 2h-14z" />
          <path d="M10 20.5a2.2 2.2 0 0 0 4 0" />
        </svg>
      ),
    },
    {
      id: 'privacidad',
      label: 'Privacy',
      title: 'Privacy & Security',
      description: 'Manage data sharing, visibility permissions, and two-factor authentication.',
      icon: (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 3.5 5.5 6v5.6c0 4 2.7 7.2 6.5 8.9 3.8-1.7 6.5-4.9 6.5-8.9V6z" />
          <path d="m9.2 12 2.1 2.1 3.6-3.8" />
        </svg>
      ),
    },
  ];

  const handleReset = () => {
    setSpaceName('My Enterprise Workspace');
    setLanguage('en');
    if (setThemeMode) setThemeMode('system');
    setAccent('indigo');
    setTextSize(100);
    if (typeof document !== 'undefined') {
      const root = document.documentElement;
      root.style.setProperty('--sn-acento', '#5b5bf0');
      root.style.setProperty('--sn-acento-2', '#8a8aff');
      root.style.setProperty('--sn-acento-texto', '#a5a5ff');
      root.style.setProperty('--accent-primary', '#5b5bf0');
      root.style.setProperty('--accent-primary-hover', '#8a8aff');
      root.style.removeProperty('--app-font-scale');
      try {
        localStorage.removeItem('theme_accent');
        localStorage.removeItem('theme_scale');
      } catch (_) {}
    }
    setNotificationsEnabled(true);
    triggerAutoSave();
  };

  return (
    <ThemeWindow
      title="Theme Changer"
      tabs={tabs}
      activeTab={activeTab}
      onTabChange={setActiveTab}
      saveStatus={saveStatus}
      onReset={handleReset}
    >
      {/* ── PANEL 1: GENERAL ── */}
      <section
        className="sn-panel"
        role="tabpanel"
        id="sn-panel-general"
        hidden={activeTab !== 'general'}
      >
        <div className="sn-grupo">
          <div className="sn-fila">
            <div className="sn-txt">
              <label className="sn-t" htmlFor="sn-space-name">Workspace Name</label>
              <p className="sn-d">Shown on headers, exports, and customer reports.</p>
            </div>
            <input
              id="sn-space-name"
              className="sn-campo"
              type="text"
              value={spaceName}
              onChange={(e) => {
                setSpaceName(e.target.value);
                triggerAutoSave();
              }}
            />
          </div>

          <div className="sn-fila">
            <div className="sn-txt">
              <span className="sn-t" id="sn-lang-label">System Language</span>
              <p className="sn-d">Choose interface translation.</p>
            </div>
            <ThemeSegmented
              label="System Language"
              value={language}
              onChange={(val) => {
                setLanguage(val);
                triggerAutoSave();
              }}
              options={[
                { id: 'en', label: 'English' },
              ]}
            />
          </div>
        </div>

        <div className="sn-grupo">
          <ThemeSwitch
            label="Auto-Lock Workspace"
            description="Require biometrics or password after 15 minutes of inactivity."
            checked={autoLock}
            onChange={(val) => {
              setAutoLock(val);
              triggerAutoSave();
            }}
          />

          <ThemeSwitch
            label="Launch on Startup"
            description="Start RMT background renewal scheduler on system boot."
            checked={launchStartup}
            onChange={(val) => {
              setLaunchStartup(val);
              triggerAutoSave();
            }}
          />
        </div>
      </section>

      {/* ── PANEL 2: APPEARANCE ── */}
      <section
        className="sn-panel"
        role="tabpanel"
        id="sn-panel-apariencia"
        hidden={activeTab !== 'apariencia'}
      >
        <div className="sn-grupo p-4 sm:p-5 mb-4">
          <ThemeModePicker
            label="Interface Theme"
            onChange={() => triggerAutoSave()}
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="sn-grupo p-4 sm:p-5">
            <ThemeAccentPicker
              label="Accent Palette"
              value={accent}
              onChange={(acc) => {
                setAccent(acc);
                triggerAutoSave();
              }}
            />
          </div>

          <div className="sn-grupo p-4 sm:p-5">
            <ThemeSlider
              label="Display Scaling"
              value={textSize}
              min={85}
              max={125}
              step={5}
              unit="%"
              showPreview={false}
              onChange={(val) => {
                setTextSize(val);
                triggerAutoSave();
              }}
            />
          </div>
        </div>
      </section>

      {/* ── PANEL 3: NOTIFICATIONS ── */}
      <section
        className="sn-panel"
        role="tabpanel"
        id="sn-panel-avisos"
        hidden={activeTab !== 'avisos'}
      >
        <ThemeMasterGroup
          label="Push & Email Notifications"
          description="Choose where and when automated contract alerts arrive."
          enabled={notificationsEnabled}
          onChange={(val) => {
            setNotificationsEnabled(val);
            triggerAutoSave();
          }}
        >
          <ThemeSwitch
            label="Email Alerts"
            description="High-priority expiry notices delivered to your inbox."
            checked={emailNotifs}
            onChange={(val) => {
              setEmailNotifs(val);
              triggerAutoSave();
            }}
          />

          <ThemeSwitch
            label="Mobile App Push"
            description="Instant push notifications for quote sign-offs."
            checked={mobileNotifs}
            onChange={(val) => {
              setMobileNotifs(val);
              triggerAutoSave();
            }}
          />

          <ThemeSwitch
            label="Weekly Intelligence Digest"
            description="Executive PDF digest every Monday at 09:00 IST."
            checked={weeklyDigest}
            onChange={(val) => {
              setWeeklyDigest(val);
              triggerAutoSave();
            }}
          />

          <ThemeSwitch
            label="Sound Effects"
            description="Play subtle audio chimes on new actions."
            checked={soundEnabled}
            onChange={(val) => {
              setSoundEnabled(val);
              triggerAutoSave();
            }}
          />
        </ThemeMasterGroup>

        <div className="sn-grupo sn-grupo-sec">
          <ThemeSwitch
            label="Do Not Disturb (Night Mode)"
            description="Silence non-critical alerts between 22:00 and 07:00."
            checked={dndNight}
            onChange={(val) => {
              setDndNight(val);
              triggerAutoSave();
            }}
          />

          <ThemeSwitch
            label="App Icon Badge Count"
            description="Display pending approval counter on the dock/taskbar icon."
            checked={badgeCount}
            onChange={(val) => {
              setBadgeCount(val);
              triggerAutoSave();
            }}
          />
        </div>
      </section>

      {/* ── PANEL 4: PRIVACY ── */}
      <section
        className="sn-panel"
        role="tabpanel"
        id="sn-panel-privacidad"
        hidden={activeTab !== 'privacidad'}
      >
        <div className="sn-grupo">
          <div className="sn-fila">
            <div className="sn-txt">
              <span className="sn-t">Profile Visibility</span>
              <p className="sn-d">Controls who can assign renewal records to you.</p>
            </div>
            <ThemeSegmented
              label="Profile Visibility"
              variant="long"
              value={visibility}
              onChange={(val) => {
                setVisibility(val);
                triggerAutoSave();
              }}
              options={[
                { id: 'all', label: 'Everyone' },
                { id: 'team', label: 'Team Only' },
                { id: 'none', label: 'Private' },
              ]}
            />
          </div>
        </div>

        <div className="sn-grupo">
          <ThemeSwitch
            label="Usage & Diagnostics Telemetry"
            description="Anonymized metrics to optimize system performance."
            checked={telemetry}
            onChange={(val) => {
              setTelemetry(val);
              triggerAutoSave();
            }}
          />

          <ThemeSwitch
            label="Hide Financial Previews in Alerts"
            description="Mask invoice amounts on lock-screen notifications."
            checked={hidePreviews}
            onChange={(val) => {
              setHidePreviews(val);
              triggerAutoSave();
            }}
          />

          <ThemeSwitch
            label="Two-Factor Authentication (2FA)"
            description="Require TOTP authenticator code on each sign in."
            checked={twoFactor}
            onChange={(val) => {
              setTwoFactor(val);
              triggerAutoSave();
            }}
          />
        </div>
      </section>
    </ThemeWindow>
  );
}
