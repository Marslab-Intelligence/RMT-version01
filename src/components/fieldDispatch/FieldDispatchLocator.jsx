import React, { useState, useEffect, useRef, useCallback, useId } from 'react';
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
  Crosshair,
  Loader2
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { MAP_LAYERS, coordinates } from './mapLayers';
import './fieldDispatch.css';

const INDIA_VIEW = [22.5, 79];
const NO_RENEWALS = [];

export function FieldDispatchLocator({
  initialClient = null,
  renewals = NO_RENEWALS,
  onConfirmDispatch = null,
  className = '',
}) {
  const { authFetch } = useAuth();
  const searchId = useId();
  const [query, setQuery] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [isManual, setIsManual] = useState(false);
  const [isListOpen, setIsListOpen] = useState(false);
  const [suggestions, setSuggestions] = useState([]);
  const [searchMessage, setSearchMessage] = useState('');
  const [pinMessage, setPinMessage] = useState('');
  const [isLocating, setIsLocating] = useState(false);
  const [locationMessage, setLocationMessage] = useState('');
  const [tilesUnavailable, setTilesUnavailable] = useState(false);

  // Form Fields
  const [street, setStreet] = useState('');
  const [number, setNumber] = useState('');
  const [city, setCity] = useState('');
  const [pincode, setPincode] = useState('');

  // Status
  const [status, setStatus] = useState('idle'); // 'idle' | 'confirmed'
  const [currentCoords, setCurrentCoords] = useState(null);
  const [activeLocationName, setActiveLocationName] = useState('Drop a destination pin');

  // Map Tile Mode
  const isDarkDefault = typeof document !== 'undefined' && document.documentElement.classList.contains('dark');
  const [mapStyle, setMapStyle] = useState(isDarkDefault ? 'dark' : 'voyager');

  const mapContainerRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const markerRef = useRef(null);
  const circleRef = useRef(null);
  const lookupRef = useRef(null);
  const deviceLayerRef = useRef(null);
  const statusRef = useRef(status);
  statusRef.current = status;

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

  const fillAddress = ({ street = '', number = '', city = '', cp = '' } = {}) => {
    setStreet(street);
    setNumber(number);
    setCity(city);
    setPincode(cp);
  };

  const cancelLookup = () => {
    lookupRef.current?.abort();
    setIsSearching(false);
    setSearchMessage('');
    setPinMessage('');
  };

  const dropPin = async ({ lat, lng }) => {
    if (statusRef.current === 'confirmed') return;
    cancelLookup();
    setCurrentCoords({ lat, lng });
    setActiveLocationName('Dropped pin');
    setIsListOpen(false);
    setIsManual(true);
    // A new pin must never keep the previous pin's address.
    fillAddress();
    setPinMessage('Looking up the nearest address…');

    const request = new AbortController();
    lookupRef.current = request;
    try {
      const params = new URLSearchParams({ lat, lng });
      const response = await authFetch(`/api/field-map/reverse?${params}`, { signal: request.signal });
      if (!response.ok) throw new Error('Lookup unavailable');
      const [place] = await response.json();
      if (request.signal.aborted) return;
      if (place) {
        fillAddress(place);
        setActiveLocationName(place.raw);
      }
      setPinMessage(place?.street && place.city ? '' : 'Enter the address for this pin.');
    } catch {
      if (!request.signal.aborted) setPinMessage('Address lookup unavailable. Enter the address for this pin.');
    }
  };

  const pinHandlerRef = useRef(dropPin);
  pinHandlerRef.current = dropPin;

  useEffect(() => {
    const map = L.map(mapContainerRef.current, {
      center: INDIA_VIEW,
      zoom: 5,
      zoomControl: false,
    });
    mapInstanceRef.current = map;
    const observer = new ResizeObserver(() => map.invalidateSize());
    observer.observe(mapContainerRef.current);
    map.on('click', ({ latlng }) => pinHandlerRef.current(map.wrapLatLng(latlng)));

    return () => {
      lookupRef.current?.abort();
      observer.disconnect();
      map.remove();
      mapInstanceRef.current = null;
      markerRef.current = null;
      circleRef.current = null;
      deviceLayerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;
    const { url, name, ...options } = MAP_LAYERS[mapStyle];
    map.setMaxZoom(options.maxZoom);
    setTilesUnavailable(false);
    const tileLayer = L.tileLayer(url, options);
    const checkTiles = () => {
      setTilesUnavailable(!tileLayer.getContainer()?.querySelector('.leaflet-tile-loaded'));
    };
    tileLayer.on('load', checkTiles).addTo(map);
    return () => tileLayer.off('load', checkTiles).remove();
  }, [mapStyle]);

  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!currentCoords) {
      markerRef.current?.remove();
      circleRef.current?.remove();
      markerRef.current = null;
      circleRef.current = null;
      return;
    }

    if (!markerRef.current) {
      const marker = L.marker(currentCoords, { icon: createPinIcon(), draggable: true }).addTo(map);
      marker.on('dragend', () => pinHandlerRef.current(map.wrapLatLng(marker.getLatLng())));
      markerRef.current = marker;
      circleRef.current = L.circle(currentCoords, {
        radius: 50,
        color: '#6366f1',
        fillOpacity: 0.12,
        dashArray: '4, 4',
        interactive: false,
      }).addTo(map);
    }
    markerRef.current.setLatLng(currentCoords);
    circleRef.current.setLatLng(currentCoords);
    if (status === 'confirmed') markerRef.current.dragging.disable();
    else markerRef.current.dragging.enable();
  }, [currentCoords, status, createPinIcon]);

  const renewalPlace = (record) => {
    const point = coordinates(record.client_latitude, record.client_longitude);
    if (!point || !record.client_name) return null;
    return {
      id: `renewal-${record.id}`,
      name: record.client_name,
      street: record.client_address || '',
      city: record.city || '',
      cp: record.pincode || '',
      raw: record.client_address || record.client_name,
      lat: point[0],
      lng: point[1],
    };
  };

  const searchPlaces = async (event) => {
    event.preventDefault();
    const q = query.trim();
    if (q.length < 2) return;
    cancelLookup();
    const request = new AbortController();
    lookupRef.current = request;
    setIsSearching(true);
    const knownPlaces = renewals
      .filter(record => record.client_name?.toLowerCase().includes(q.toLowerCase()))
      .map(renewalPlace)
      .filter(Boolean)
      .filter((place, index, places) => places.findIndex(item => item.name === place.name && item.lat === place.lat && item.lng === place.lng) === index)
      .slice(0, 4);
    setSuggestions(knownPlaces);
    setIsListOpen(true);
    try {
      const response = await authFetch(`/api/field-map/search?${new URLSearchParams({ q })}`, { signal: request.signal });
      if (!response.ok) throw new Error('Search unavailable');
      const places = await response.json();
      if (request.signal.aborted) return;
      setSuggestions([...knownPlaces, ...places]);
      setSearchMessage(knownPlaces.length || places.length ? '' : 'No places found. Try adding the city or pincode.');
    } catch {
      if (!request.signal.aborted) setSearchMessage(knownPlaces.length ? 'Showing saved client locations. Online search is unavailable.' : 'Place search is temporarily unavailable. You can still drop a pin.');
    } finally {
      if (!request.signal.aborted) setIsSearching(false);
    }
  };

  const selectLocation = (place) => {
    cancelLookup();
    const { lat, lng } = place;
    setCurrentCoords({ lat, lng });
    setQuery(place.name);
    fillAddress(place);
    setActiveLocationName(place.raw || place.name);
    setIsListOpen(false);
    setIsManual(true);
    setStatus('idle');
    mapInstanceRef.current?.setView([lat, lng], 16);
  };

  useEffect(() => {
    if (!initialClient) return;
    const stored = renewalPlace(initialClient);
    const address = initialClient.client_address || initialClient.client_name || '';
    if (stored) {
      selectLocation(stored);
    } else {
      handleClear();
      setQuery(address);
      setActiveLocationName('Search or drop a destination pin');
      mapInstanceRef.current?.setView(INDIA_VIEW, 5);
    }
  }, [initialClient?.id]);

  const locateDevice = () => {
    if (!navigator.geolocation) {
      setLocationMessage('Device location is unavailable in this browser.');
      return;
    }
    const map = mapInstanceRef.current;
    setLocationMessage('');
    setIsLocating(true);
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      if (mapInstanceRef.current !== map) return;
      const point = [coords.latitude, coords.longitude];
      deviceLayerRef.current?.remove();
      deviceLayerRef.current = L.layerGroup([
        L.circle(point, { radius: coords.accuracy, color: '#2563eb', fillOpacity: 0.12, interactive: false }),
        L.circleMarker(point, { radius: 7, fillColor: '#2563eb', fillOpacity: 1, color: '#fff', weight: 2 })
          .bindTooltip(`Your location (±${Math.round(coords.accuracy)} m)`),
      ]).addTo(map);
      map.fitBounds(L.latLng(point).toBounds(Math.max(coords.accuracy, 30) * 2), { padding: [24, 24], maxZoom: 17 });
      setLocationMessage(`Your location · ±${Math.round(coords.accuracy)} m`);
      setIsLocating(false);
    }, (error) => {
      if (mapInstanceRef.current !== map) return;
      setLocationMessage(error.code === 1 ? 'Allow location access in your browser to see your position.' : 'Could not get your device location. Try again.');
      setIsLocating(false);
    }, { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 });
  };

  // Zoom controls
  const handleZoom = (delta) => {
    if (!mapInstanceRef.current) return;
    if (delta > 0) mapInstanceRef.current.zoomIn();
    else mapInstanceRef.current.zoomOut();
  };

  // Recenter to current pin
  const handleRecenter = () => {
    if (!mapInstanceRef.current || !currentCoords) return;
    mapInstanceRef.current.flyTo([currentCoords.lat, currentCoords.lng], 16, {
      duration: 1.0,
    });
  };

  // Reset/Clear
  const handleClear = () => {
    cancelLookup();
    setQuery('');
    fillAddress();
    setCurrentCoords(null);
    setActiveLocationName('Drop a destination pin');
    setStatus('idle');
    setSuggestions([]);
    setIsListOpen(false);
  };

  // Confirm Dispatch Destination
  const handleConfirm = () => {
    if (!currentCoords || !street.trim() || !city.trim()) return;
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
                ? 'The selected destination pin is locked.'
                : 'Search any Indian tech park, address, or click anywhere on the map.'}
            </p>
          </header>

          <div className="fd-form">
            {status !== 'confirmed' ? (
              <>
                {/* Search Box with Autocomplete */}
                <form className="fd-buscar" onSubmit={searchPlaces}>
                  <label className="fd-et" htmlFor={searchId}>
                    Client Location / Address Search
                  </label>
                  <div className="fd-caja">
                    {isSearching ? (
                      <Loader2 className="fd-lupa animate-spin text-brand-500" />
                    ) : (
                      <Search className="fd-lupa" />
                    )}
                    <input
                      id={searchId}
                      type="text"
                      value={query}
                      onChange={(e) => {
                        cancelLookup();
                        setQuery(e.target.value);
                        setSuggestions([]);
                        setIsListOpen(false);
                      }}
                      onFocus={() => setIsListOpen(true)}
                      placeholder="e.g. Koramangala, RMZ Ecoworld, BKC, Manyata..."
                      autoComplete="off"
                      maxLength={200}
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

                  <button type="submit" className="fd-mano mt-2" disabled={isSearching || query.trim().length < 2}>
                    Search map
                  </button>
                  {searchMessage && <p className="mt-2 text-xs" role="status">{searchMessage}</p>}
                  {/* Search results */}
                  {isListOpen && suggestions.length > 0 && (
                    <ul className="fd-lista">
                      {suggestions.map((sug) => (
                        <li
                          key={sug.id}
                        >
                          <button type="button" className="fd-sug w-full text-left" onClick={() => selectLocation(sug)}>
                          <span className="fd-sug-i">
                            <MapPin className="w-4 h-4" />
                          </span>
                          <div className="fd-sug-t">
                            <span className="fd-sug-1">{sug.name}</span>
                            <span className="fd-sug-2">
                              {sug.raw}
                            </span>
                          </div>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </form>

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

                {pinMessage && <p className="text-xs" role="status">{pinMessage}</p>}
                {/* Structured Address Fields */}
                <div className="fd-campos">
                  <label className="fd-campo c-calle">
                    <span className="fd-et">Street / Business Hub</span>
                    <span className="fd-in">
                      <input
                        type="text"
                        value={street}
                        onChange={(e) => { cancelLookup(); setStreet(e.target.value); }}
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
                        onChange={(e) => { cancelLookup(); setNumber(e.target.value); }}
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
                        onChange={(e) => { cancelLookup(); setCity(e.target.value); }}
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
                        onChange={(e) => { cancelLookup(); setPincode(e.target.value); }}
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
                  disabled={!currentCoords || !street.trim() || !city.trim()}
                  onClick={handleConfirm}
                  className="fd-confirma"
                >
                  <Send className="w-4 h-4" />
                  <span>Lock Dispatch Destination</span>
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
                      Destination Locked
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
                      {currentCoords?.lat.toFixed(5)}, {currentCoords?.lng.toFixed(5)}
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
          {tilesUnavailable && (
            <p role="status" className="absolute left-1/2 top-4 z-[1000] -translate-x-1/2 rounded-lg bg-surface-50 px-3 py-2 text-xs text-surface-900 shadow-md dark:bg-surface-900 dark:text-surface-100">
              Map tiles are temporarily unavailable.
            </p>
          )}
          
          {/* Top Overlays: Compass & Layer Switcher */}
          <div className="fd-norte-badge" aria-hidden="true">
            <Compass className="w-4 h-4 text-brand-500" />
            <span>N</span>
          </div>

          <div className="fd-map-controls-top">
            {/* Tile Layer Pills */}
            <div className="fd-layer-pills" role="group" aria-label="Map Style">
              {Object.entries(MAP_LAYERS).map(([key, provider]) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={mapStyle === key}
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
                disabled={!currentCoords}
                title="Recenter to Pin"
                aria-label="Recenter to pin"
              >
                <MapPin className="w-3.5 h-3.5" />
              </button>
              <button type="button" onClick={locateDevice} disabled={isLocating} title="My location" aria-label="My location">
                <Crosshair className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Location Info Label */}
          <div className="fd-rotulo-overlay animate-fade-in" role="status">
            <b title={activeLocationName}>{activeLocationName}</b>
            {currentCoords && <span className="font-mono">{currentCoords.lat.toFixed(5)}, {currentCoords.lng.toFixed(5)}</span>}
            {locationMessage && <span className="!whitespace-normal">{locationMessage}</span>}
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
