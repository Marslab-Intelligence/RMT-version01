import React from 'react';
import DotGlobe from './DotGlobe';

export default function RemiPresence({ mode = 'idle', size = 'hero', label }) {
  return (
    <div
      className={`remi-presence remi-presence--${size} is-${mode}`}
      aria-label={label || `Remi is ${mode}.`}
      role="img"
    >
      <span className="remi-presence__halo" aria-hidden="true" />
      <DotGlobe points={size === 'mini' ? 180 : 480} spin={mode === 'thinking' ? 1.05 : 0.42} radius={size === 'mini' ? 0.3 : 0.34} />
      <img className="remi-presence__logo ask-logo-light" src="/Marslab_RLogo_Alpha_BG.svg" alt="" aria-hidden="true" />
      <img className="remi-presence__logo ask-logo-dark" src="/Marslab_RLogo_White.svg" alt="" aria-hidden="true" />
      <span className="remi-presence__satellite remi-presence__satellite--one" aria-hidden="true" />
      <span className="remi-presence__satellite remi-presence__satellite--two" aria-hidden="true" />
    </div>
  );
}
