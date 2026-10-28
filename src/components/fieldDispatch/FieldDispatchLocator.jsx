import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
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
  CheckCircle2,
  Layers,
  Crosshair,
  Loader2
} from 'lucide-react';
import './fieldDispatch.css';

/**
 * Domicilio · Moxen
 * FieldDispatchLocator: Real-world high-resolution interactive map with
 * kinetic drop-pin squash physics, radar shockwaves, and intelligent address geocoding.
 */

const PRESET_DESTINATIONS = [
  { id: 'bkc', name: 'Bandra Kurla Complex (BKC)', lat: 19.0657, lng: 72.8687, city: 'Mumbai', cp: '400051', state: 'Maharashtra', street: 'G Block, BKC' },
  { id: 'koramangala', name: '100ft Road, Koramangala', lat: 12.9352, lng: 77.6245, city: 'Bengaluru', cp: '560034', state: 'Karnataka', street: '100 Feet Rd, 4th Block' },
  { id: 'cybercity', name: 'DLF Cyber City, Sector 24', lat: 28.4950, lng: 77.0895, city: 'Gurugram', cp: '122002', state: 'Haryana', street: 'DLF Phase 2' },
  { id: 'hitec', name: 'HITEC City, Madhapur', lat: 17.4474, lng: 78.3762, city: 'Hyderabad', cp: '500081', state: 'Telangana', street: 'Cyber Towers Road' },
  { id: 'omr', name: 'Old Mahabalipuram Road (OMR)', lat: 12.9158, lng: 80.2290, city: 'Chennai', cp: '600096', state: 'Tamil Nadu', street: 'Rajiv Gandhi Salai' },
  { id: 'hinjewadi', name: 'Rajiv Gandhi Infotech Park', lat: 18.5913, lng: 73.7389, city: 'Pune', cp: '411057', state: 'Maharashtra', street: 'Phase 1, Hinjewadi' },
  { id: 'ecoworld', name: 'RMZ Ecoworld, Bellandur', lat: 12.9237, lng: 77.6835, city: 'Bengaluru', cp: '560103', state: 'Karnataka', street: 'Outer Ring Road, Bellandur' },
  { id: 'cp_delhi', name: 'Connaught Place', lat: 28.6315, lng: 77.2167, city: 'New Delhi', cp: '110001', state: 'Delhi', street: 'Inner Circle' }
];

const TILE_PROVIDERS = {
  voyager: {
    name: 'Street',
    url: 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png',
    attribution: '&copy; CartoDB &copy; OpenStreetMap',
    maxZoom: 20,
  },
  dark: {
    name: 'Dark',
    url: 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png',
    attribution: '&copy; CartoDB &copy; OpenStreetMap',
    maxZoom: 20,
  },
  satellite: {
    name: 'Satellite',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: '&copy; Esri World Imagery',
    maxZoom: 19,
  },
};

export function FieldDispatchLocator({
  initialClient = null,
  renewals = [],
  onConfirmDispatch = null,
  className = '',
}) {
  const [query, setQuery] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [isManual, setIsManual] = useState(false);
  const [isListOpen, setIsListOpen] = useState(false);
  const [suggestions, setSuggestions] = useState([]);

  // Form Fields
  const [street, setStreet] = useState('');
  const [number, setNumber] = useState('');
  const [city, setCity] = useState('');
  const [pincode, setPincode] = useState('');

  // Status
  const [status, setStatus] = useState('idle'); // 'idle' | 'confirmed'
  const [currentCoords, setCurrentCoords] = useState({ lat: 12.9352, lng: 77.6245 });
  const [activeLocationName, setActiveLocationName] = useState('Koramangala, Bengaluru');

  // Map Tile Mode
  const isDarkDefault = typeof document !== 'undefined' && document.documentElement.classList.contains('dark');
  const [mapStyle, setMapStyle] = useState(isDarkDefault ? 'dark' : 'voyager');

  const mapContainerRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const tileLayerRef = useRef(null);
  const markerRef = useRef(null);
  const circleRef = useRef(null);
  const searchTimeoutRef = useRef(null);

  // Sync dark mode changes automatically if user hasn't explicitly chosen satellite
  useEffect(() => {
    const observer = new MutationObserver(() => {
      const isDark = document.documentElement.classList.contains('dark');
      if (mapStyle !== 'satellite') {
        setMapStyle(isDark ? 'dark' : 'voyager');
      }
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, [mapStyle]);

  // Create Custom Moxen Pin HTML
  const createPinIcon = useCallback(() => {
    return L.divIcon({
      className: 'fd-custom-pin-container',
      html: `
        <div class="fd-marker-wrapper">
          <i class="fd-onda"></i>
          <i class="fd-onda dos"></i>
          <div class="fd-pin-icon">
            <svg viewBox="0 0 24 30">
              <path d="M12 28C12 28 4 18.6 4 12.2a8 8 0 0 1 16 0C20 18.6 12 28 12 28z"/>
              <circle cx="12" cy="12" r="3.2"/>
            </svg>
          </div>
          <div class="fd-marker-shadow"></div>
        </div>
      `,
      iconSize: [44, 52],
      iconAnchor: [22, 50],
    });
  }, []);

  // Initialize Leaflet Map
  useEffect(() => {
    if (!mapContainerRef.current) return;
    if (mapInstanceRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: [currentCoords.lat, currentCoords.lng],
      zoom: 15,
      zoomControl: false,
      attributionControl: false,
    });

    const activeProvider = TILE_PROVIDERS[mapStyle] || TILE_PROVIDERS.voyager;
    const tileLayer = L.tileLayer(activeProvider.url, {
      maxZoom: activeProvider.maxZoom,
      subdomains: 'abcd',
    }).addTo(map);

    tileLayerRef.current = tileLayer;

    // Pin Marker
    const marker = L.marker([currentCoords.lat, currentCoords.lng], {
      icon: createPinIcon(),
      draggable: true,
    }).addTo(map);

    // Geofence Circle (50m)
    const circle = L.circle([currentCoords.lat, currentCoords.lng], {
      radius: 50,
      color: '#6366f1',
      fillColor: '#818cf8',
      fillOpacity: 0.16,
      weight: 1.8,
      dashArray: '4, 4',
    }).addTo(map);

    markerRef.current = marker;
    circleRef.current = circle;
    mapInstanceRef.current = map;

    // Handle marker drag
    marker.on('dragend', async (e) => {
      const pos = e.target.getLatLng();
      circle.setLatLng(pos);
      setCurrentCoords({ lat: pos.lat, lng: pos.lng });
      reverseGeocode(pos.lat, pos.lng);
    });

    // Handle map click to reposition pin
    map.on('click', async (e) => {
      const { lat, lng } = e.latlng;
      marker.setLatLng([lat, lng]);
      circle.setLatLng([lat, lng]);
      setCurrentCoords({ lat, lng });
      reverseGeocode(lat, lng);
    });

    // Invalidate size once DOM layout stabilizes
    setTimeout(() => {
      try {
        map.invalidateSize();
      } catch (err) {}
    }, 250);

    return () => {
      map.remove();
      mapInstanceRef.current = null;
    };
  }, []);

  // Update Tile Layer when style changes
  useEffect(() => {
    if (!mapInstanceRef.current || !tileLayerRef.current) return;
    const activeProvider = TILE_PROVIDERS[mapStyle] || TILE_PROVIDERS.voyager;
    tileLayerRef.current.setUrl(activeProvider.url);
  }, [mapStyle]);

  // Reverse geocoding (Nominatim)
  const reverseGeocode = async (lat, lng) => {
    try {
      const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}`);
      if (res.ok) {
        const data = await res.json();
        if (data && data.address) {
          const addr = data.address;
          const st = addr.road || addr.suburb || addr.neighbourhood || addr.amenity || 'Selected Point';
          const ct = addr.city || addr.town || addr.county || addr.state_district || 'City';
          const pin = addr.postcode || '';
          const bld = addr.house_number || addr.building || '';

          setStreet(st);
          setCity(ct);
          setPincode(pin);
          if (bld) setNumber(bld);
          setActiveLocationName(`${st}, ${ct}`);
        }
      }
    } catch (e) {
      // Offline fallback: keep coordinates intact
    }
  };

  // Search Geocoding Query (with debounce)
  useEffect(() => {
    if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);
    const q = query.trim();

    if (!q || q.length < 2) {
      setSuggestions([]);
      setIsSearching(false);
      return;
    }

    setIsSearching(true);
    searchTimeoutRef.current = setTimeout(async () => {
      const localMatches = PRESET_DESTINATIONS.filter(
        p => p.name.toLowerCase().includes(q.toLowerCase()) || p.city.toLowerCase().includes(q.toLowerCase())
      );

      // Search matching customer renewals if available
      const renewalMatches = (renewals || [])
        .filter(r => r.client_name?.toLowerCase().includes(q.toLowerCase()))
        .slice(0, 3)
        .map(r => ({
          id: `renewal-${r.id}`,
          name: `${r.client_name} Office`,
          street: r.service || 'Corporate Office',
          city: r.city || 'Bengaluru',
          cp: r.pincode || '560001',
          lat: 12.9716 + (r.id % 5) * 0.015,
          lng: 77.5946 + (r.id % 5) * 0.015,
          isRenewal: true,
        }));

      try {
        const res = await fetch(
          `https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&limit=4&countrycodes=in&q=${encodeURIComponent(q)}`
        );
        if (res.ok) {
          const onlineData = await res.json();
          const onlineFormatted = onlineData.map(item => ({
            id: `osm-${item.place_id}`,
            name: item.display_name.split(',')[0],
            street: item.address?.road || item.address?.suburb || item.display_name.split(',')[0],
            city: item.address?.city || item.address?.town || item.address?.state_district || '',
            cp: item.address?.postcode || '',
            lat: parseFloat(item.lat),
            lng: parseFloat(item.lon),
            raw: item.display_name,
          }));

          const combined = [...renewalMatches, ...localMatches, ...onlineFormatted];
          // Deduplicate by name
          const unique = [];
          const seen = new Set();
          combined.forEach(item => {
            const key = `${item.name.toLowerCase()}-${item.city.toLowerCase()}`;
            if (!seen.has(key)) {
              seen.add(key);
              unique.push(item);
            }
          });

          setSuggestions(unique.slice(0, 5));
        } else {
          setSuggestions([...renewalMatches, ...localMatches].slice(0, 5));
        }
      } catch (err) {
        setSuggestions([...renewalMatches, ...localMatches].slice(0, 5));
      } finally {
        setIsSearching(false);
      }
    }, 280);

    return () => {
      if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);
    };
  }, [query, renewals]);

  // Handle Initial Client Prop
  useEffect(() => {
    if (initialClient) {
      const match = PRESET_DESTINATIONS.find(
        (l) => l.name.toLowerCase().includes(initialClient.client_name?.toLowerCase() || '')
      ) || PRESET_DESTINATIONS[1];

      selectLocation(match);
    }
  }, [initialClient]);

  // Select Location Action
  const selectLocation = (loc) => {
    const lat = loc.lat;
    const lng = loc.lng;

    setCurrentCoords({ lat, lng });
    setQuery(loc.name);
    setStreet(loc.street || loc.name);
    setNumber(loc.number || '12');
    setCity(loc.city);
    setPincode(loc.cp || '');
    setActiveLocationName(`${loc.name}, ${loc.city}`);
    setIsListOpen(false);
    setIsManual(true);

    if (mapInstanceRef.current && markerRef.current && circleRef.current) {
      markerRef.current.setLatLng([lat, lng]);
      circleRef.current.setLatLng([lat, lng]);
      mapInstanceRef.current.flyTo([lat, lng], 16, {
        duration: 1.4,
        easeLinearity: 0.25,
      });
    }
  };

  // Zoom controls
  const handleZoom = (delta) => {
    if (!mapInstanceRef.current) return;
    if (delta > 0) mapInstanceRef.current.zoomIn();
    else mapInstanceRef.current.zoomOut();
  };

  // Recenter to current pin
  const handleRecenter = () => {
    if (!mapInstanceRef.current) return;
    mapInstanceRef.current.flyTo([currentCoords.lat, currentCoords.lng], 16, {
      duration: 1.0,
    });
  };

  // Reset/Clear
  const handleClear = () => {
    setQuery('');
    setStreet('');
    setNumber('');
    setCity('');
    setPincode('');
    setStatus('idle');
    setSuggestions([]);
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
        lat: currentCoords.lat,
        lng: currentCoords.lng,
        formattedCoordinates: `${currentCoords.lat.toFixed(5)}, ${currentCoords.lng.toFixed(5)}`,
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
                ? 'Target site coordinates verified and locked for field deployment.'
                : 'Search any Indian tech park, address, or click anywhere on the map.'}
            </p>
          </header>

          <div className="fd-form">
            {status !== 'confirmed' ? (
              <>
                {/* Search Box with Autocomplete */}
                <div className="fd-buscar">
                  <label className="fd-et" htmlFor="fd-search-input">
                    Client Location / Address Search
                  </label>
                  <div className="fd-caja">
                    {isSearching ? (
                      <Loader2 className="fd-lupa animate-spin text-brand-500" />
                    ) : (
                      <Search className="fd-lupa" />
                    )}
                    <input
                      id="fd-search-input"
                      type="text"
                      value={query}
                      onChange={(e) => {
                        setQuery(e.target.value);
                        setIsListOpen(true);
                      }}
                      onFocus={() => setIsListOpen(true)}
                      placeholder="e.g. Koramangala, RMZ Ecoworld, BKC, Manyata..."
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
                      {suggestions.map((sug) => (
                        <li
                          key={sug.id}
                          className="fd-sug"
                          onClick={() => selectLocation(sug)}
                        >
                          <span className="fd-sug-i">
                            <MapPin className="w-4 h-4" />
                          </span>
                          <div className="fd-sug-t">
                            <span className="fd-sug-1">{sug.name}</span>
                            <span className="fd-sug-2">
                              {sug.city ? `${sug.city} · ` : ''}{sug.cp || 'India'}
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
                  <span className="text-[11px] text-surface-400">
                    💡 Click or drag pin on map
                  </span>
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
                      <span className={`fd-ok ${street ? 'opacity-100' : ''}`}>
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
                      <span className={`fd-ok ${number ? 'opacity-100' : ''}`}>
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
                      <span className={`fd-ok ${city ? 'opacity-100' : ''}`}>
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
                      <span className={`fd-ok ${pincode ? 'opacity-100' : ''}`}>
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
                    <b>{street} {number ? `, Suite ${number}` : ''}</b>
                    <span>{city} {pincode ? ` - ${pincode}` : ''}</span>
                    <em className="fd-ficha-ubi">
                      <Check className="w-3.5 h-3.5" />
                      Geofence Verified • Destination Locked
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

                <div className="p-4 rounded-xl bg-surface-100 dark:bg-surface-800 text-xs text-surface-600 dark:text-surface-300 space-y-2 border border-surface-200/50 dark:border-surface-700/50">
                  <div className="flex justify-between items-center">
                    <span className="text-surface-400">GPS Coordinates:</span>
                    <span className="font-mono font-bold text-surface-900 dark:text-surface-100">
                      {currentCoords.lat.toFixed(5)}° N, {currentCoords.lng.toFixed(5)}° E
                    </span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-surface-400">Target Geofence:</span>
                    <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                      50m Radius Geofence Active
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right Column: High-Resolution Real Leaflet Map */}
        <div className="fd-mapa relative" role="region" aria-label="Interactive Field Dispatch Map">
          
          {/* Top Overlays: Compass & Layer Switcher */}
          <div className="fd-norte-badge" aria-hidden="true">
            <Compass className="w-4 h-4 text-brand-500" />
            <span>N</span>
          </div>

          <div className="fd-map-controls-top">
            {/* Tile Layer Pills */}
            <div className="fd-layer-pills" role="radiogroup" aria-label="Map Style">
              {Object.entries(TILE_PROVIDERS).map(([key, provider]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setMapStyle(key)}
                  className={`fd-layer-btn ${mapStyle === key ? 'is-active' : ''}`}
                >
                  {provider.name}
                </button>
              ))}
            </div>

            {/* Zoom Controls */}
            <div className="fd-ctl-zoom" aria-label="Map Zoom">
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
              <button
                type="button"
                onClick={handleRecenter}
                title="Recenter to Pin"
                aria-label="Recenter to pin"
              >
                <Crosshair className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Location Info Label */}
          <div className="fd-rotulo-overlay animate-fade-in" aria-hidden="true">
            <b>{activeLocationName}</b>
            <span className="font-mono">
              {currentCoords.lat.toFixed(4)}° N, {currentCoords.lng.toFixed(4)}° E
            </span>
          </div>

          {/* Real Leaflet Map Container */}
          <div
            ref={mapContainerRef}
            className="fd-leaflet-container"
          />
        </div>
      </div>
    </div>
  );
}

export default FieldDispatchLocator;
