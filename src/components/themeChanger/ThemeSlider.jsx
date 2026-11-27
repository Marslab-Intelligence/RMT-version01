import React, { useState } from 'react';
import './themeChanger.css';
import { applyScale, getSavedScale } from './themeApply';

export default function ThemeSlider({
  label = 'Text Size',
  value: controlledValue,
  defaultValue = 100,
  min = 85,
  max = 130,
  step = 5,
  unit = '%',
  minLabel = 'A',
  maxLabel = 'A',
  onChange,
  showPreview = true,
  previewTitle = 'A great day to start',
  previewText = 'This is how your workspace will feel.',
  previewLinkText = 'Learn more',
  className = '',
}) {
  const [internalValue, setInternalValue] = useState(() => getSavedScale(defaultValue));
  const currentValue = controlledValue !== undefined ? controlledValue : internalValue;

  const handleChange = (e) => {
    const num = Number(e.target.value);
    if (controlledValue === undefined) {
      setInternalValue(num);
    }
    applyScale(num);
    if (onChange) {
      onChange(num);
    }
  };

  return (
    <div className={`sn-bloque ${className}`}>
      <div className="sn-t-fila">
        <label className="sn-t sn-t-bloque" htmlFor="sn-slider-input">
          {label}
        </label>
        <output className="sn-valor" htmlFor="sn-slider-input">
          {currentValue} {unit}
        </output>
      </div>

      <div className="sn-deslizador">
        <input
          id="sn-slider-input"
          className="sn-rango"
          type="range"
          min={min}
          max={max}
          step={step}
          value={currentValue}
          aria-valuetext={`${currentValue} ${unit}`}
          style={{
            '--p': `${Math.max(0, Math.min(100, ((currentValue - min) / (max - min)) * 100))}%`,
          }}
          onChange={handleChange}
        />
        <div className="sn-marcas" aria-hidden="true">
          <span>{minLabel}</span>
          <span>{maxLabel}</span>
        </div>
      </div>

      {showPreview && (
        <div className="sn-vista">
          <h3>{previewTitle}</h3>
          <p>
            {previewText} {previewLinkText && <a href="#preview" onClick={(e) => e.preventDefault()}>{previewLinkText}</a>}
          </p>
        </div>
      )}
    </div>
  );
}
