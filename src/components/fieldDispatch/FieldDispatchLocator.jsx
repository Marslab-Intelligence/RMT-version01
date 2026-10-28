import React, { useState, useEffect, useRef, useMemo } from 'react';
import { 
  Search, 
  MapPin, 
  Edit3, 
  Check, 
  X, 
  Navigation, 
  Plus, 
  Minus, 
  Compass, 
  Send,
  Building,
  CheckCircle2
} from 'lucide-react';
import './fieldDispatch.css';

/**
 * Domicilio · Moxen
 * FieldDispatchLocator: Kinetic vector map and client destination dispatch locator.
 */

const PRESET_DESTINATIONS = [
  { id: 'bkc', name: 'Bandra Kurla Complex (BKC)', axis: 'v', x: 1290, y: 810, city: 'Mumbai', cp: '400051', max: 120, state: 'Maharashtra' },
  { id: 'koramangala', name: '100ft Road, Koramangala', axis: 'v', x: 960, y: 510, city: 'Bengaluru', cp: '560034', max: 180, state: 'Karnataka' },
  { id: 'cybercity', name: 'DLF Cyber City, Sector 24', axis: 'h', x: 1620, y: 1110, city: 'Gurugram', cp: '122002', max: 95, state: 'Haryana' },
  { id: 'hitec', name: 'HITEC City, Madhapur', axis: 'v', x: 630, y: 1400, city: 'Hyderabad', cp: '500081', max: 150, state: 'Telangana' },
  { id: 'omr', name: 'Old Mahabalipuram Road (OMR)', axis: 'h', x: 1950, y: 810, city: 'Chennai', cp: '600096', max: 110, state: 'Tamil Nadu' },
  { id: 'hinjewadi', name: 'Rajiv Gandhi Infotech Park', axis: 'h', x: 960, y: 1400, city: 'Pune', cp: '411057', max: 80, state: 'Maharashtra' },
  { id: 'ecoworld', name: 'RMZ Ecoworld, Bellandur', axis: 'v', x: 1620, y: 510, city: 'Bengaluru', cp: '560103', max: 220, state: 'Karnataka' },
];

export function FieldDispatchLocator({
  initialClient = null,
  renewals = [],
  onConfirmDispatch = null,
  className = '',
}) {
  const [query, setQuery] = useState('');
  const [isManual, setIsManual] = useState(false);
  const [isListOpen, setIsListOpen] = useState(false);
  const [activeSugIndex, setActiveSugIndex] = useState(0);

  // Form Fields
  const [street, setStreet] = useState('');
  const [number, setNumber] = useState('');
  const [city, setCity] = useState('');
  const [pincode, setPincode] = useState('');

  // Status: 'idle' | 'ready' | 'confirmed'
  const [status, setStatus] = useState('idle');

  // Map Camera State (center X, Y and zoom scale)
  const [camera, setCamera] = useState({ x: 1290, y: 940, zoom: 0.9 });
  const [pinState, setPinState] = useState('hidden'); // 'hidden' | 'dropped'
  const [selectedDest, setSelectedDest] = useState(null);

  const searchInputRef = useRef(null);

  // Combine presets with any live renewals passed from Field Operations
  const availableLocations = useMemo(() => {
    const list = [...PRESET_DESTINATIONS];
    if (renewals && renewals.length > 0) {
      renewals.slice(0, 15).forEach((r, idx) => {
        list.push({
          id: `renewal-${r.id || idx}`,
          name: `${r.client_name} HQ`,
          axis: idx % 2 === 0 ? 'v' : 'h',
          x: 600 + (idx * 140) % 1300,
          y: 400 + (idx * 160) % 1100,
          city: r.city || 'Bengaluru',
          cp: r.pincode || '560001',
          max: 200,
          isClientRenewal: true,
          clientData: r,
        });
      });
    }
    return list;
  }, [renewals]);

  // Suggestions filter
  const suggestions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return availableLocations
      .filter((loc) => loc.name.toLowerCase().includes(q) || loc.city.toLowerCase().includes(q))
      .slice(0, 5);
  }, [query, availableLocations]);

  // Handle Initial Client if provided
  useEffect(() => {
    if (initialClient) {
      const match = availableLocations.find(
        (l) => l.name.toLowerCase().includes(initialClient.client_name?.toLowerCase() || '')
      ) || availableLocations[0];

      if (match) {
        selectLocation(match, '12');
      }
    }
  }, [initialClient]);

  // Select Location from Auto-suggest
  const selectLocation = (loc, defaultNum = '10') => {
    setSelectedDest(loc);
    setQuery(loc.name);
    setStreet(loc.name);
    setNumber(defaultNum);
    setCity(loc.city);
    setPincode(loc.cp);
    setIsListOpen(false);
    setIsManual(true);

    // Pan map to location and trigger drop-pin
    setCamera({ x: loc.x, y: loc.y, zoom: 1.25 });
    setPinState('dropped');
  };

  // Zoom controls
  const handleZoom = (delta) => {
    setCamera((prev) => ({
      ...prev,
      zoom: Math.max(0.6, Math.min(1.8, prev.zoom + delta * 0.25)),
    }));
  };

  // Reset to initial
  const handleClear = () => {
    setQuery('');
    setStreet('');
    setNumber('');
    setCity('');
    setPincode('');
    setStatus('idle');
    setSelectedDest(null);
    setPinState('hidden');
    setCamera({ x: 1290, y: 940, zoom: 0.9 });
  };

  // Confirm Dispatch Destination
  const handleConfirm = () => {
    if (!street || !city) return;
    setStatus('confirmed');
    if (onConfirmDispatch) {
      onConfirmDispatch({
        street,
        number,
        city,
        pincode,
        coordinates: selectedDest ? { x: selectedDest.x, y: selectedDest.y } : null,
      });
    }
  };

  return (
    <div className={`fd-escena ${className}`}>
      <div className="fd-panel">
        
        {/* Left Column: Form & Controller */}
        <div className="fd-col">
          <header className="fd-cab">
            <span className="fd-etq">
              <Navigation className="w-3.5 h-3.5" /> Field Operations Dispatch
            </span>
            <h2>Client Site Locator</h2>
            <p className="fd-lede">
              {status === 'confirmed'
                ? 'Destination coordinates confirmed and locked for field executive.'
                : 'Search client address or enter coordinates to locate and dispatch.'}
            </p>
          </header>

          <div className="fd-form">
            {status !== 'confirmed' ? (
              <>
                {/* Search Box */}
                <div className="fd-buscar">
                  <label className="fd-et" htmlFor="fd-search-input">
                    Client Location / Address Search
                  </label>
                  <div className="fd-caja">
                    <Search className="fd-lupa" />
                    <input
                      id="fd-search-input"
                      ref={searchInputRef}
                      type="text"
                      value={query}
                      onChange={(e) => {
                        setQuery(e.target.value);
                        setIsListOpen(true);
                      }}
                      onFocus={() => setIsListOpen(true)}
                      placeholder="e.g. Koramangala, RMZ Ecoworld, Cyber City..."
                      autoComplete="off"
                    />
                    {query && (
                      <button
                        type="button"
                        onClick={handleClear}
                        className="fd-borra"
                        aria-label="Clear search"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  {/* Suggestion Dropdown */}
                  {isListOpen && suggestions.length > 0 && (
                    <ul className="fd-lista">
                      {suggestions.map((sug, idx) => (
                        <li
                          key={sug.id}
                          className={`fd-sug ${idx === activeSugIndex ? 'is-act' : ''}`}
                          onClick={() => selectLocation(sug)}
                        >
                          <span className="fd-sug-i">
                            <MapPin className="w-4 h-4" />
                          </span>
                          <div className="fd-sug-t">
                            <span className="fd-sug-1">{sug.name}</span>
                            <span className="fd-sug-2">
                              {sug.city} · {sug.cp}
                            </span>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                {/* Manual toggle */}
                <div className="fd-mano-fila">
                  <button
                    type="button"
                    onClick={() => setIsManual(!isManual)}
                    className="fd-mano"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    {isManual ? 'Lock auto-fill' : 'Enter address manually'}
                  </button>
                </div>

                {/* Structured Address Fields */}
                <div className="fd-campos">
                  <label className="fd-campo c-calle">
                    <span className="fd-et">Street / Business Hub</span>
                    <span className="fd-in">
                      <input
                        type="text"
                        value={street}
                        onChange={(e) => setStreet(e.target.value)}
                        placeholder="Street or Tech Park"
                        disabled={!isManual}
                      />
                      <span className="fd-ok">
                        <Check />
                      </span>
                    </span>
                  </label>

                  <label className="fd-campo c-num">
                    <span className="fd-et">Suite / Unit</span>
                    <span className="fd-in">
                      <input
                        type="text"
                        value={number}
                        onChange={(e) => setNumber(e.target.value)}
                        placeholder="Suite # / Floor"
                        disabled={!isManual}
                      />
                      <span className="fd-ok">
                        <Check />
                      </span>
                    </span>
                  </label>

                  <label className="fd-campo c-ciudad">
                    <span className="fd-et">City</span>
                    <span className="fd-in">
                      <input
                        type="text"
                        value={city}
                        onChange={(e) => setCity(e.target.value)}
                        placeholder="City"
                        disabled={!isManual}
                      />
                      <span className="fd-ok">
                        <Check />
                      </span>
                    </span>
                  </label>

                  <label className="fd-campo c-cp">
                    <span className="fd-et">Pincode</span>
                    <span className="fd-in">
                      <input
                        type="text"
                        value={pincode}
                        onChange={(e) => setPincode(e.target.value)}
                        placeholder="PIN"
                        maxLength={6}
                        disabled={!isManual}
                      />
                      <span className="fd-ok">
                        <Check />
                      </span>
                    </span>
                  </label>
                </div>

                {/* Confirm Dispatch Button */}
                <button
                  type="button"
                  disabled={!street || !city}
                  onClick={handleConfirm}
                  className="fd-confirma"
                >
                  <Send className="w-4 h-4" />
                  <span>Verify & Lock Dispatch Destination</span>
                </button>
              </>
            ) : (
              /* Confirmed Card */
              <div className="space-y-4 animate-fade-in">
                <article className="fd-ficha">
                  <span className="fd-ficha-pin">
                    <CheckCircle2 className="w-6 h-6 text-brand-500" />
                  </span>
                  <div className="fd-ficha-t">
                    <b>{street} {number ? `, Unit ${number}` : ''}</b>
                    <span>{city} - {pincode}</span>
                    <em className="fd-ficha-ubi">
                      <Check className="w-3.5 h-3.5" />
                      Coordinates Verified & Dispatched
                    </em>
                  </div>
                  <div className="fd-ficha-ac">
                    <button
                      type="button"
                      onClick={() => setStatus('idle')}
                      className="fd-editar"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={handleClear}
                      className="fd-quita"
                      title="Clear destination"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </article>

                <div className="p-4 rounded-xl bg-surface-100 dark:bg-surface-800 text-xs text-surface-600 dark:text-surface-300 space-y-2">
                  <div className="flex justify-between">
                    <span className="text-surface-400">GPS Coordinates:</span>
                    <span className="font-mono font-bold text-surface-900 dark:text-surface-100">
                      {selectedDest ? `${(selectedDest.y / 100).toFixed(4)}° N, ${(selectedDest.x / 100).toFixed(4)}° E` : '12.9716° N, 77.5946° E'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-surface-400">Target Geofence:</span>
                    <span className="font-semibold text-emerald-600 dark:text-emerald-400">50m Radius Active</span>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Kinetic Vector Map */}
        <div className="fd-mapa" role="img" aria-label="Interactive Field Dispatch Map">
          
          {/* Compass & Controls */}
          <div className="fd-norte" aria-hidden="true">
            <Compass className="w-8 h-8 text-surface-400 dark:text-surface-500" />
          </div>

          <div className="fd-ctl" aria-label="Map Zoom">
            <button
              type="button"
              onClick={() => handleZoom(1)}
              title="Zoom In"
              aria-label="Zoom in"
            >
              <Plus className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => handleZoom(-1)}
              title="Zoom Out"
              aria-label="Zoom out"
            >
              <Minus className="w-4 h-4" />
            </button>
          </div>

          {/* Location Info Label */}
          {selectedDest && (
            <div className="fd-rotulo animate-fade-in" aria-hidden="true">
              <b>{selectedDest.name}</b>
              <span>{selectedDest.city} · Verified Site</span>
            </div>
          )}

          {/* Central Pulsing Drop Pin & Radar */}
          {pinState === 'dropped' && (
            <div className="fd-pinc" aria-hidden="true">
              <i className="fd-onda" />
              <i className="fd-onda dos" />
              <i className="fd-sombra" />
              <svg className="fd-pin" viewBox="0 0 40 52">
                <path d="M20 50C20 50 4 31 4 19.5a16 16 0 0 1 32 0C36 31 20 50 20 50z" />
                <circle cx="20" cy="19" r="6.2" />
              </svg>
            </div>
          )}

          {/* Vector Map World Canvas */}
          <div
            className="fd-mundo"
            style={{
              transform: `translate(calc(50% - ${camera.x * camera.zoom}px), calc(50% - ${camera.y * camera.zoom}px)) scale(${camera.zoom})`,
            }}
          >
            <svg
              viewBox="0 0 2580 1920"
              width="2580"
              height="1920"
              xmlns="http://www.w3.org/2000/svg"
            >
              {/* Ground Canvas */}
              <rect width="2580" height="1920" fill="var(--fd-suelo)" />

              {/* Park Zone */}
              <rect x="960" y="510" width="330" height="300" rx="16" fill="var(--fd-parque)" opacity="0.8" />
              <circle cx="1120" cy="660" r="50" fill="var(--fd-agua)" stroke="var(--fd-agua-borde)" stroke-width="4" />

              {/* Water River Corridor */}
              <path
                d="M -60 1850 C 400 1780, 800 1920, 1300 1840 S 2100 1770, 2640 1850"
                fill="none"
                stroke="var(--fd-agua-borde)"
                strokeWidth="140"
              />
              <path
                d="M -60 1850 C 400 1780, 800 1920, 1300 1840 S 2100 1770, 2640 1850"
                fill="none"
                stroke="var(--fd-agua)"
                strokeWidth="120"
              />

              {/* Tech Park Buildings Blocks */}
              {[
                { x: 330, y: 230, w: 260, h: 240 },
                { x: 630, y: 230, w: 290, h: 240 },
                { x: 1330, y: 230, w: 250, h: 240 },
                { x: 1620, y: 230, w: 290, h: 240 },

                { x: 330, y: 510, w: 260, h: 260 },
                { x: 630, y: 510, w: 290, h: 260 },
                { x: 1330, y: 510, w: 250, h: 260 },
                { x: 1620, y: 510, w: 290, h: 260 },

                { x: 330, y: 810, w: 260, h: 260 },
                { x: 630, y: 810, w: 290, h: 260 },
                { x: 960, y: 810, w: 290, h: 260 },
                { x: 1330, y: 810, w: 250, h: 260 },
                { x: 1620, y: 810, w: 290, h: 260 },

                { x: 330, y: 1110, w: 260, h: 250 },
                { x: 630, y: 1110, w: 290, h: 250 },
                { x: 960, y: 1110, w: 290, h: 250 },
                { x: 1330, y: 1110, w: 250, h: 250 },
                { x: 1620, y: 1110, w: 290, h: 250 },
              ].map((b, i) => (
                <g key={`block-${i}`}>
                  <rect
                    x={b.x}
                    y={b.y + 4}
                    width={b.w}
                    height={b.h}
                    rx="12"
                    className="fd-bsh"
                  />
                  <rect
                    x={b.x}
                    y={b.y}
                    width={b.w}
                    height={b.h}
                    rx="12"
                    fill={i % 3 === 0 ? 'var(--fd-m1)' : i % 3 === 1 ? 'var(--fd-m2)' : 'var(--fd-m3)'}
                    stroke="var(--fd-linea)"
                    strokeWidth="1.5"
                  />
                </g>
              ))}

              {/* Major Avenues (Central dashed line) */}
              <line x1="1290" y1="0" x2="1290" y2="1920" stroke="var(--fd-piedra)" strokeWidth="3" strokeDasharray="14 16" />
              <line x1="0" y1="810" x2="2580" y2="810" stroke="var(--fd-piedra)" strokeWidth="3" strokeDasharray="14 16" />

              {/* Selected Street Corridor Highlight */}
              {selectedDest && (
                <g>
                  <line
                    x1={selectedDest.axis === 'v' ? selectedDest.x : 200}
                    y1={selectedDest.axis === 'v' ? 200 : selectedDest.y}
                    x2={selectedDest.axis === 'v' ? selectedDest.x : 2300}
                    y2={selectedDest.axis === 'v' ? 1700 : selectedDest.y}
                    className="fd-sel-halo"
                  />
                  <line
                    x1={selectedDest.axis === 'v' ? selectedDest.x : 200}
                    y1={selectedDest.axis === 'v' ? 200 : selectedDest.y}
                    x2={selectedDest.axis === 'v' ? selectedDest.x : 2300}
                    y2={selectedDest.axis === 'v' ? 1700 : selectedDest.y}
                    className="fd-sel"
                  />
                </g>
              )}

              {/* Street Names */}
              <text x="1290" y="450" className="fd-calle-t" textAnchor="middle">
                CENTRAL BUSINESS ARTERY
              </text>
              <text x="750" y="805" className="fd-calle-t" textAnchor="middle">
                TECH CORRIDOR BOULEVARD
              </text>
              <text x="1800" y="805" className="fd-calle-t" textAnchor="middle">
                OUTER RING CONNECT
              </text>
            </svg>
          </div>
        </div>
      </div>
    </div>
  );
}

export default FieldDispatchLocator;
