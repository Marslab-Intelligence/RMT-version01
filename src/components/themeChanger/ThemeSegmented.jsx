import React, { useState, useEffect, useRef } from 'react';
import './themeChanger.css';

export default function ThemeSegmented({
  options = [],
  value: controlledValue,
  defaultValue,
  onChange,
  name,
  label,
  variant = 'default', // 'default' | 'long'
  className = '',
  disabled = false,
}) {
  const normalizedOptions = options.map((opt) =>
    typeof opt === 'string' ? { id: opt, label: opt } : opt
  );

  const initialVal = controlledValue !== undefined
    ? controlledValue
    : defaultValue !== undefined
    ? defaultValue
    : normalizedOptions[0]?.id;

  const [activeId, setActiveId] = useState(initialVal);
  const [pillStyle, setPillStyle] = useState({ left: 4, width: 0, opacity: 0 });

  const containerRef = useRef(null);
  const buttonRefs = useRef({});

  const currentVal = controlledValue !== undefined ? controlledValue : activeId;

  // Measure and update sliding pill position
  const updatePill = () => {
    const container = containerRef.current;
    const activeBtn = buttonRefs.current[currentVal];

    if (!container || !activeBtn) {
      setPillStyle((prev) => ({ ...prev, opacity: 0 }));
      return;
    }

    const cRect = container.getBoundingClientRect();
    const bRect = activeBtn.getBoundingClientRect();

    setPillStyle({
      left: bRect.left - cRect.left,
      width: bRect.width,
      opacity: 1,
    });
  };

  useEffect(() => {
    updatePill();
    window.addEventListener('resize', updatePill);
    return () => window.removeEventListener('resize', updatePill);
  }, [currentVal, options]);

  const selectOption = (optId) => {
    if (disabled) return;
    if (controlledValue === undefined) {
      setActiveId(optId);
    }
    if (onChange) {
      onChange(optId);
    }
  };

  const handleKeyDown = (e, index) => {
    if (disabled || normalizedOptions.length === 0) return;

    let nextIndex = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      nextIndex = (index + 1) % normalizedOptions.length;
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      nextIndex = (index - 1 + normalizedOptions.length) % normalizedOptions.length;
    } else if (e.key === 'Home') {
      nextIndex = 0;
    } else if (e.key === 'End') {
      nextIndex = normalizedOptions.length - 1;
    }

    if (nextIndex !== null) {
      e.preventDefault();
      const nextOpt = normalizedOptions[nextIndex];
      selectOption(nextOpt.id);
      buttonRefs.current[nextOpt.id]?.focus();
    }
  };

  return (
    <div
      ref={containerRef}
      role="radiogroup"
      aria-label={label}
      className={`sn-seg ${variant === 'long' ? 'sn-seg-largo' : ''} ${className}`}
    >
      {/* Sliding spring background pill */}
      <i
        className="sn-seg-p"
        aria-hidden="true"
        style={{
          transform: `translateX(${pillStyle.left}px)`,
          width: `${pillStyle.width}px`,
          opacity: pillStyle.opacity,
          left: 0,
        }}
      />

      {normalizedOptions.map((opt, idx) => {
        const isSelected = opt.id === currentVal;
        return (
          <button
            key={opt.id}
            ref={(el) => (buttonRefs.current[opt.id] = el)}
            type="button"
            role="radio"
            aria-checked={isSelected}
            tabIndex={isSelected ? 0 : -1}
            disabled={disabled || opt.disabled}
            onClick={() => selectOption(opt.id)}
            onKeyDown={(e) => handleKeyDown(e, idx)}
            data-v={opt.id}
            style={{ position: 'relative', zIndex: 1 }}
          >
            {opt.icon && <span style={{ marginRight: 6 }}>{opt.icon}</span>}
            <span>{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}
