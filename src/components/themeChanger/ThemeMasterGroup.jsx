import React, { useState, useRef, useEffect } from 'react';
import ThemeSwitch from './ThemeSwitch';
import './themeChanger.css';

export default function ThemeMasterGroup({
  label = 'Enable Feature',
  description = 'Turn on to configure advanced options.',
  enabled: controlledEnabled,
  defaultEnabled = true,
  onChange,
  children,
  className = '',
}) {
  const [internalEnabled, setInternalEnabled] = useState(defaultEnabled);
  const isEnabled = controlledEnabled !== undefined ? controlledEnabled : internalEnabled;

  const contentRef = useRef(null);
  const [contentHeight, setContentHeight] = useState('auto');

  useEffect(() => {
    if (contentRef.current) {
      setContentHeight(`${contentRef.current.scrollHeight}px`);
    }
  }, [children, isEnabled]);

  const handleToggle = (nextVal) => {
    if (controlledEnabled === undefined) {
      setInternalEnabled(nextVal);
    }
    if (onChange) {
      onChange(nextVal);
    }
  };

  const groupId = `sn-mg-${Math.random().toString(36).slice(2, 9)}`;

  return (
    <div className={`sn-grupo sn-maestro ${className}`}>
      {/* Master Row */}
      <div className="sn-fila sn-fila-m" data-fila>
        <div className="sn-txt">
          <span className="sn-t" id={`${groupId}-label`}>
            {label}
          </span>
          {description && <p className="sn-d">{description}</p>}
        </div>
        <ThemeSwitch
          checked={isEnabled}
          onChange={handleToggle}
          ariaControls={`${groupId}-children`}
        />
      </div>

      {/* Children Container */}
      <div
        id={`${groupId}-children`}
        className="sn-hijos"
        style={{
          display: 'grid',
          gridTemplateRows: isEnabled ? '1fr' : '0fr',
          opacity: isEnabled ? 1 : 0,
          transition: 'grid-template-rows 0.45s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.4s ease',
        }}
      >
        <div ref={contentRef} className="sn-hijos-i" style={{ overflow: 'hidden' }}>
          {children}
        </div>
      </div>
    </div>
  );
}
