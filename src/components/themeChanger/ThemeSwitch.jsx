import React, { useState, useEffect, useRef } from 'react';
import './themeChanger.css';

export default function ThemeSwitch({
  checked: controlledChecked,
  defaultChecked = false,
  onChange,
  disabled = false,
  label,
  description,
  id,
  className = '',
  ariaControls,
  style,
  ...props
}) {
  const [internalChecked, setInternalChecked] = useState(defaultChecked);
  const [isAnimating, setIsAnimating] = useState(false);
  const animTimerRef = useRef(null);

  const isChecked = controlledChecked !== undefined ? controlledChecked : internalChecked;
  const switchId = id || `sn-sw-${Math.random().toString(36).slice(2, 9)}`;

  const toggle = () => {
    if (disabled) return;
    const nextVal = !isChecked;

    // Trigger spring stretch animation
    setIsAnimating(true);
    if (animTimerRef.current) clearTimeout(animTimerRef.current);
    animTimerRef.current = setTimeout(() => {
      setIsAnimating(false);
    }, 550);

    if (controlledChecked === undefined) {
      setInternalChecked(nextVal);
    }
    if (onChange) {
      onChange(nextVal);
    }
  };

  const handleKeyDown = (e) => {
    if (disabled) return;
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      toggle();
    }
  };

  useEffect(() => {
    return () => {
      if (animTimerRef.current) clearTimeout(animTimerRef.current);
    };
  }, []);

  const switchButton = (
    <button
      type="button"
      role="switch"
      id={switchId}
      aria-checked={isChecked}
      aria-controls={ariaControls}
      disabled={disabled}
      onClick={toggle}
      onKeyDown={handleKeyDown}
      className={`sn-sw ${isAnimating ? 'is-cambia' : ''} ${className}`}
      style={style}
      {...props}
    >
      <span className="sn-pista">
        <i className="sn-pulgar" />
      </span>
    </button>
  );

  if (!label && !description) {
    return switchButton;
  }

  return (
    <div className="sn-fila" data-fila onClick={toggle} style={{ cursor: disabled ? 'not-allowed' : 'pointer' }}>
      <div className="sn-txt">
        {label && <span className="sn-t" id={`${switchId}-label`}>{label}</span>}
        {description && <p className="sn-d">{description}</p>}
      </div>
      <div onClick={(e) => e.stopPropagation()}>
        {switchButton}
      </div>
    </div>
  );
}
