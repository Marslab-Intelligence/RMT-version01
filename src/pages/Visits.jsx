import React, { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from '../context/AuthContext';
import toast from 'react-hot-toast';
import { 
  Play, 
  MapPin, 
  UserCheck, 
  LogOut, 
  FileText, 
  Camera, 
  Wifi, 
  WifiOff, 
  ShieldAlert, 
  RefreshCw, 
  History, 
  Clock, 
  CheckCircle, 
  XCircle, 
  Users, 
  Activity, 
  Calendar,
  Download,
  Map,
  FileSpreadsheet,
  Globe,
  LogIn,
  Navigation,
  Route
} from 'lucide-react';
import { formatCurrency, formatDateTime } from '../utils/formatters';
import IndianDateInput from '../components/IndianDateInput';
import GlassSelect from '../components/GlassSelect';
import { FieldDispatchLocator } from '../components/fieldDispatch';

// Escapes HTML-significant characters before interpolating untrusted values
// into Leaflet popup HTML strings (prevents stored/reflected XSS).
const escapeHtml = (value) => {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
};

import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import RollingNumber from '../components/common/RollingNumber';

// Local self-hosted Leaflet loader (fixes D-22 runtime CDN dependency)
const loadLeaflet = () => Promise.resolve(L);

export default function Visits() {
  const { user, token } = useAuth();

  useEffect(() => {
    const handleGlobalError = (event) => {
      const msg = event.message || event.reason?.message || String(event.reason || event);
      const stack = event.error?.stack || event.reason?.stack || '';
      fetch('/api/log-error', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: 'Global: ' + msg, stack })
      }).catch(() => {});
    };
    window.addEventListener('error', handleGlobalError);
    window.addEventListener('unhandledrejection', handleGlobalError);
    return () => {
      window.removeEventListener('error', handleGlobalError);
      window.removeEventListener('unhandledrejection', handleGlobalError);
    };
  }, []);

  const isAdmin = (user?.role === 'super_admin' || user?.role === 'dept_admin');
  const isCST = user?.role === 'user';

  return (
    <div className="space-y-6">
      {isCST && <CSTVisitModule token={token} user={user} />}
      {isAdmin && <AdminVisitModule token={token} user={user} />}
    </div>
  );
}

// ────────────────────────────────────────────────────────
// 1. CST VISIT TRACKING MODULE
// ────────────────────────────────────────────────────────
function CSTVisitModule({ token, user }) {
  const [renewals, setRenewals] = useState([]);
  const [selectedRenewalId, setSelectedRenewalId] = useState('');
  const [activeVisit, setActiveVisit] = useState(null);
  const [showSiteLocator, setShowSiteLocator] = useState(false);
  
  // Forms & Captures
  const [notes, setNotes] = useState('');
  const [photoData, setPhotoData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  
  // Tracking
  const [currentCoords, setCurrentCoords] = useState(null);
  const [gpsAccuracy, setGpsAccuracy] = useState(null);
  const [distanceToClient, setDistanceToClient] = useState(null);
  const [clientReached, setClientReached] = useState(false);
  const [refreshingGps, setRefreshingGps] = useState(false);
  const [gpsError, setGpsError] = useState(null); // user-facing error/retry message when real GPS is unavailable

  const watchIdRef = useRef(null);
  const syncIntervalRef = useRef(null);
  const autoSaveTimerRef = useRef(null);

  // Monitor connectivity
  useEffect(() => {
    const goOnline = () => {
      setIsOnline(true);
      toast.success('System Online — Syncing coordinates');
      syncOfflineQueue();
    };
    const goOffline = () => {
      setIsOnline(false);
      toast.error('System Offline — Saving coordinates locally');
    };

    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);

  const fetchRenewals = useCallback(async () => {
    if (!token) return;
    try {
      const res = await fetch('/api/renewals?limit=100', {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        // CST only tracks active or pending renewals
        const filtered = data.data.filter(r => r.status === 'Active' || r.status === 'Pending Renewal');
        setRenewals(filtered);
      }
    } catch (err) {
      console.error(err);
    }
  }, [token]);

  const fetchActiveVisit = useCallback(async () => {
    if (!token) return;
    try {
      const res = await fetch('/api/visits/active', {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        setActiveVisit(data);
        if (data) {
          setNotes(data.notes || '');
          setPhotoData(data.photo_data || null);
        }
      }
    } catch (err) {
      console.error(err);
    }
  }, [token]);

  // Fetch initial data
  useEffect(() => {
    fetchRenewals();
    fetchActiveVisit();

    const handleVisitEvent = (e) => {
      if (e.detail?.data?.cst_id === user?.id) {
        fetchActiveVisit();
      }
    };

    window.addEventListener('rmt_visit_event', handleVisitEvent);

    return () => {
      stopGpsTracking();
      if (syncIntervalRef.current) clearInterval(syncIntervalRef.current);
      window.removeEventListener('rmt_visit_event', handleVisitEvent);
    };
  }, [user, token, fetchRenewals, fetchActiveVisit]);

  // Sync details whenever active visit loads
  useEffect(() => {
    if (activeVisit) {
      startGpsTracking(activeVisit.id);
    } else {
      stopGpsTracking();
    }
  }, [activeVisit]);

  // Offline queue syncing
  const syncOfflineQueue = async () => {
    const queue = JSON.parse(localStorage.getItem('offline_coords_queue') || '[]');
    const visit = JSON.parse(localStorage.getItem('offline_active_visit'));
    
    if (queue.length === 0 || !visit) return;

    let failed = [];

    for (const coord of queue) {
      try {
        const res = await fetch(`/api/visits/${visit.id}/location`, {
          method: 'POST',
          headers: { 
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify(coord)
        });
        if (!res.ok) failed.push(coord);
      } catch (err) {
        failed.push(coord);
      }
    }

    if (failed.length === 0) {
      localStorage.removeItem('offline_coords_queue');
    } else {
      localStorage.setItem('offline_coords_queue', JSON.stringify(failed));
    }
  };

  // Live GPS tracking
  const startGpsTracking = (visitId) => {
    if (watchIdRef.current) return;

    if (!navigator.geolocation) {
      const msg = 'Geolocation is not supported by this browser. Unable to verify your location — check-in is unavailable.';
      toast.error(msg);
      setGpsError(msg);
      return;
    }

    localStorage.setItem('offline_active_visit', JSON.stringify({ id: visitId }));

    // If real GPS doesn't respond within a few seconds, surface a clear error
    // instead of silently spoofing the client's coordinates. Check-in stays
    // disabled (currentCoords remains null) until a genuine GPS fix arrives.
    const gpsTimeoutTimer = setTimeout(() => {
      if (!currentCoords) {
        const msg = 'Unable to get your location. Please enable GPS and try again.';
        setGpsError(msg);
        toast.error('Device GPS timed out. Please enable location services and retry.');
      }
    }, 4000);

    // Request permissions and watch location
    const startWatch = (highAccuracy) => {
      watchIdRef.current = navigator.geolocation.watchPosition(
        (pos) => {
          clearTimeout(gpsTimeoutTimer);
          setGpsError(null);
          const lat = pos.coords.latitude;
          const lon = pos.coords.longitude;
          const acc = pos.coords.accuracy;

          setCurrentCoords({ latitude: lat, longitude: lon });
          setGpsAccuracy(acc);

          // Calculate proximity to client location
          if (activeVisit) {
            const clientLat = parseFloat(activeVisit.client_latitude || 12.9716);
            const clientLon = parseFloat(activeVisit.client_longitude || 77.5946);
            
            // Haversine
            const R = 6371000;
            const dLat = (clientLat - lat) * Math.PI / 180;
            const dLon = (clientLon - lon) * Math.PI / 180;
            const a = 
              Math.sin(dLat / 2) * Math.sin(dLat / 2) +
              Math.cos(lat * Math.PI / 180) * Math.cos(clientLat * Math.PI / 180) * 
              Math.sin(dLon / 2) * Math.sin(dLon / 2);
            const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
            const dist = R * c;

            setDistanceToClient(dist);
            setClientReached(dist <= 100);
          }

          // Send coordinates to server (or queue offline)
          sendTrackingCoordinates(visitId, lat, lon, acc);
        },
        (err) => {
          console.error(`GPS Watch error (highAccuracy=${highAccuracy}):`, err);
          if (highAccuracy) {
            // Clear watch and retry with standard accuracy
            navigator.geolocation.clearWatch(watchIdRef.current);
            watchIdRef.current = null;
            startWatch(false);
          } else {
            clearTimeout(gpsTimeoutTimer);
            let errMsg = 'Unable to retrieve GPS coordinates.';
            if (err.code === 1) {
              errMsg = 'Location permission denied. Please allow location access in your browser settings (click lock icon next to URL).';
            } else if (err.code === 2) {
              errMsg = 'Location unavailable. Device GPS signal is weak or turned off.';
            } else if (err.code === 3) {
              errMsg = 'Location tracking request timed out.';
            }
            toast.error(`${errMsg} (Code ${err.code})`);
            setGpsError('Unable to get your location. Please enable GPS and try again.');
          }
        },
        { 
          enableHighAccuracy: highAccuracy, 
          timeout: highAccuracy ? 15000 : 25000, 
          maximumAge: highAccuracy ? 0 : 30000 
        }
      );
    };

    startWatch(true);
  };

  const stopGpsTracking = () => {
    if (watchIdRef.current) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    localStorage.removeItem('offline_active_visit');
  };

  const handleRefreshGps = () => {
    if (!navigator.geolocation) {
      toast.error('Geolocation is not supported by your browser.');
      return;
    }
    setRefreshingGps(true);
    const tryGetPosition = (highAccuracy) => {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          setGpsError(null);
          const lat = pos.coords.latitude;
          const lon = pos.coords.longitude;
          const acc = pos.coords.accuracy;

          setCurrentCoords({ latitude: lat, longitude: lon });
          setGpsAccuracy(acc);

          if (activeVisit) {
            const clientLat = parseFloat(activeVisit.client_latitude || 12.9716);
            const clientLon = parseFloat(activeVisit.client_longitude || 77.5946);
            
            // Haversine distance calculation
            const R = 6371000;
            const dLat = (clientLat - lat) * Math.PI / 180;
            const dLon = (clientLon - lon) * Math.PI / 180;
            const a = 
              Math.sin(dLat / 2) * Math.sin(dLat / 2) +
              Math.cos(lat * Math.PI / 180) * Math.cos(clientLat * Math.PI / 180) * 
              Math.sin(dLon / 2) * Math.sin(dLon / 2);
            const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
            const dist = R * c;

            setDistanceToClient(dist);
            setClientReached(dist <= 100);

            // Only send to server if accuracy is under 50m to avoid anti-spoofing rejection
            if (acc <= 50) {
              sendTrackingCoordinates(activeVisit.id, lat, lon, acc);
            }
          }
          setRefreshingGps(false);
          if (acc > 50) {
            toast.warn(`Location refreshed, but accuracy is weak (±${Math.round(acc)}m). Try stepping outside.`);
          } else {
            toast.success('GPS location refreshed successfully.');
          }
        },
        (err) => {
          console.error(`GPS manual refresh error (highAccuracy=${highAccuracy}):`, err);
          if (highAccuracy) {
            // Fallback to standard accuracy
            tryGetPosition(false);
          } else {
            setRefreshingGps(false);
            let errMsg = 'Failed to refresh GPS location.';
            if (err.code === 1) {
              errMsg = 'Location permission denied. Please allow location access in your browser settings (click lock icon next to URL).';
            } else if (err.code === 2) {
              errMsg = 'Location unavailable. Device GPS signal is weak or turned off.';
            } else if (err.code === 3) {
              errMsg = 'Location request timed out. Please try again.';
            }
            toast.error(`${errMsg} (Code ${err.code})`);
            setGpsError('Unable to get your location. Please enable GPS and try again.');
          }
        },
        {
          enableHighAccuracy: highAccuracy,
          timeout: highAccuracy ? 8000 : 15000,
          maximumAge: highAccuracy ? 0 : 30000
        }
      );
    };

    tryGetPosition(true);
  };

  const sendTrackingCoordinates = async (visitId, latitude, longitude, accuracy) => {
    const payload = { latitude, longitude, accuracy };

    if (!navigator.onLine) {
      // Queue locally
      const queue = JSON.parse(localStorage.getItem('offline_coords_queue') || '[]');
      queue.push(payload);
      localStorage.setItem('offline_coords_queue', JSON.stringify(queue));
      return;
    }

    try {
      await fetch(`/api/visits/${visitId}/location`, {
        method: 'POST',
        headers: { 
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(payload)
      });
    } catch (err) {
      // If request failed due to offline/network issue, queue it
      const queue = JSON.parse(localStorage.getItem('offline_coords_queue') || '[]');
      queue.push(payload);
      localStorage.setItem('offline_coords_queue', JSON.stringify(queue));
    }
  };

  // Actions
  const handleStartVisit = async () => {
    if (!selectedRenewalId) {
      toast.error('Please select a client from the renewals list.');
      return;
    }

    setLoading(true);

    const startVisitWithCoords = async (lat, lon) => {
      try {
        const res = await fetch('/api/visits/start', {
          method: 'POST',
          headers: { 
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            renewal_id: selectedRenewalId,
            latitude: lat,
            longitude: lon
          })
        });

        if (res.ok) {
          toast.success('Client visit session started!');
          fetchActiveVisit();
        } else {
          const data = await res.json();
          toast.error(data.error || 'Failed to start visit.');
        }
      } catch (err) {
        console.error('Start visit network error:', err);
        toast.error('Network error starting visit.');
      } finally {
        setLoading(false);
      }
    };

    // Request immediate geolocation coordinates
    const tryGetPositionForStart = (highAccuracy) => {
      navigator.geolocation.getCurrentPosition(
        async (pos) => {
          const lat = pos.coords.latitude;
          const lon = pos.coords.longitude;
          await startVisitWithCoords(lat, lon);
        },
        async (err) => {
          console.error(`Start visit GPS error (highAccuracy=${highAccuracy}):`, err);
          if (highAccuracy) {
            tryGetPositionForStart(false);
          } else {
            setLoading(false);
            let errMsg = 'Location permission is required to start a client visit.';
            if (err.code === 1) {
              errMsg = 'Location permission denied. Please allow location access in your browser settings (click lock icon next to URL).';
            } else if (err.code === 2) {
              errMsg = 'Location unavailable. Please make sure GPS/location services are enabled.';
            } else if (err.code === 3) {
              errMsg = 'Location request timed out. Please try again.';
            }
            toast.error(`${errMsg} (Code ${err.code})`);
          }
        },
        { 
          enableHighAccuracy: highAccuracy,
          timeout: highAccuracy ? 8000 : 15000,
          maximumAge: highAccuracy ? 0 : 30000
        }
      );
    };

    tryGetPositionForStart(true);
  };

  const handleCheckIn = async () => {
    if (!currentCoords) {
      toast.error('Waiting for GPS coordinates signal...');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch(`/api/visits/${activeVisit.id}/check-in`, {
        method: 'POST',
        headers: { 
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          latitude: currentCoords.latitude,
          longitude: currentCoords.longitude,
          notes,
          photo_data: photoData
        })
      });

      if (res.ok) {
        const data = await res.json();
        if (data.client_reached) {
          toast.success('Successfully checked in! Client location verified.');
        } else {
          toast(`Checked in, but client verification failed (you are ${Math.round(data.distance_meters)}m away).`, { icon: '⚠️' });
        }
        fetchActiveVisit();
      } else {
        const data = await res.json();
        toast.error(data.error || 'Check-in failed.');
      }
    } catch (err) {
      console.error('Check-in network error:', err);
      fetch('/api/log-error', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: 'Check-in: ' + (err.message || String(err)), stack: err.stack })
      }).catch(() => {});
      toast.error('Network error during check-in.');
    } finally {
      setLoading(false);
    }
  };

  const handleCheckOut = async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/visits/${activeVisit.id}/check-out`, {
        method: 'POST',
        headers: { 
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          notes,
          photo_data: photoData
        })
      });
      if (res.ok) {
        toast.success('Visit completed and saved successfully.');
        setActiveVisit(null);
        setSelectedRenewalId('');
        setNotes('');
        setPhotoData(null);
        setCurrentCoords(null);
        setDistanceToClient(null);
        setClientReached(false);
        setGpsError(null);
        stopGpsTracking();
      } else {
        toast.error('Failed to check out.');
      }
    } catch (err) {
      console.error('Checkout network error:', err);
      toast.error('Network error checking out.');
    } finally {
      setLoading(false);
    }
  };

  const saveDraftData = async (updatedNotes, updatedPhoto) => {
    if (!activeVisit) return;
    try {
      await fetch(`/api/visits/${activeVisit.id}/notes`, {
        method: 'POST',
        headers: { 
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          notes: updatedNotes !== undefined ? updatedNotes : notes,
          photo_data: updatedPhoto !== undefined ? updatedPhoto : photoData
        })
      });
    } catch (err) {
      console.error('Error saving draft data:', err);
    }
  };

  const handleNotesChange = (val) => {
    setNotes(val);
    if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
    autoSaveTimerRef.current = setTimeout(() => {
      saveDraftData(val, photoData);
    }, 1500);
  };

  const handlePhotoUpload = (e) => {
    const file = e.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onloadend = () => {
      const photoResult = reader.result;
      setPhotoData(photoResult);
      toast.success('Verification photo uploaded.');
      saveDraftData(notes, photoResult);
    };
    reader.readAsDataURL(file);
  };

  return (
    <>
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      
      {/* Selection / Controller Card */}
      <div className="lg:col-span-2 space-y-6">
        
        {/* Visit Setup Box */}
        <div className="card p-6 border-t-2 border-brand-500">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-lg font-bold text-surface-900 dark:text-white flex items-center gap-2">
              <MapPin className="w-5 h-5 text-brand-500" /> {user?.role === 'super_admin' ? 'Field Operations' : 'Field Visits'}
            </h2>
            <div className="flex items-center gap-2">
              <span className={`flex items-center gap-1 text-xs px-2 py-0.5 rounded-full font-semibold ${
                isOnline ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/20 dark:text-emerald-400' : 'bg-rose-50 text-rose-700 dark:bg-rose-950/20 dark:text-rose-400'
              }`}>
                {isOnline ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
                {isOnline ? 'Online' : 'Offline Mode'}
              </span>
            </div>
          </div>

          {!activeVisit ? (
            <div className="space-y-4">
              <p className="text-sm text-surface-500">
                To begin a client visit, select a customer from your pending or active renewals list. Starting a visit records your departure coordinate and timestamp.
              </p>
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-surface-500 dark:text-surface-400 mb-1.5">
                  Select Customer Renewal
                </label>
                <GlassSelect
                  value={selectedRenewalId}
                  onChange={(e, val) => setSelectedRenewalId(val !== undefined ? val : e.target.value)}
                  placeholder="-- Choose Client --"
                  options={[
                    { value: '', label: '-- Choose Client --' },
                    ...renewals.map(r => ({
                      value: r.id,
                      label: `${r.client_name} - ${r.service} (${r.unique_id})`,
                    }))
                  ]}
                  className="w-full text-sm"
                />

                {selectedRenewalId && (
                  <div className="pt-2">
                    <button
                      type="button"
                      onClick={() => setShowSiteLocator(!showSiteLocator)}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-600 dark:text-brand-400 hover:text-brand-700 transition-colors"
                    >
                      <Navigation className="w-3.5 h-3.5" />
                      {showSiteLocator ? 'Hide Client Site Map' : 'Locate & Verify Client Site Map'}
                    </button>

                    {showSiteLocator && (
                      <div className="mt-3 mb-2 animate-fade-in">
                        <FieldDispatchLocator
                          initialClient={renewals.find(r => r.id === selectedRenewalId)}
                          renewals={renewals}
                          onConfirmDispatch={(dest) => {
                            toast.success(`Client destination confirmed: ${dest.street}, ${dest.city}`);
                          }}
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>

              <button
                onClick={handleStartVisit}
                disabled={loading || !selectedRenewalId}
                className="w-full py-3 bg-brand-600 hover:bg-brand-700 active:bg-brand-800 disabled:opacity-50 text-white font-bold rounded-xl transition-all shadow-md shadow-brand-500/10 flex items-center justify-center gap-2 text-sm"
              >
                <Play className="w-4 h-4 fill-white" /> Start Visit Session
              </button>
            </div>
          ) : (
            <div className="space-y-6">
              
              {/* Active Client Details */}
              <div className="p-4 bg-brand-50/50 dark:bg-brand-950/10 border border-brand-200 dark:border-brand-900/30 rounded-xl space-y-2">
                <div className="flex justify-between items-start">
                  <div>
                    <h3 className="font-bold text-surface-900 dark:text-white text-base">
                      {activeVisit.client_name}
                    </h3>
                    <p className="text-xs text-brand-600 dark:text-brand-400 font-semibold uppercase tracking-wider mt-0.5">
                      {activeVisit.service}
                    </p>
                  </div>
                  <span className="bg-brand-600 text-white px-2 py-0.5 rounded text-[10px] font-bold">
                    Active Session
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-4 pt-2 border-t border-brand-200/50 dark:border-brand-900/10 text-xs">
                  <div>
                    <span className="text-surface-400 block uppercase tracking-wider font-semibold text-[10px]">Start Time</span>
                    <span className="font-medium text-surface-700 dark:text-surface-200">
                      {formatDateTime(activeVisit.start_time)}
                    </span>
                  </div>
                  <div>
                    <span className="text-surface-400 block uppercase tracking-wider font-semibold text-[10px]">Check-In Status</span>
                    <span className={`font-semibold ${activeVisit.status === 'checked_in' ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
                      {activeVisit.status === 'checked_in' ? 'Checked In' : 'Pending Check-In'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Progress Stepper & Inputs */}
              <div className="space-y-4">
                
                {/* Notes Input */}
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-surface-500 dark:text-surface-400 mb-1">
                    Visit Notes / Discussion Summary
                  </label>
                  <textarea
                    value={notes}
                    onChange={(e) => handleNotesChange(e.target.value)}
                    placeholder="Enter what was discussed, client feedback, next steps..."
                    rows={4}
                    className="w-full px-3 py-2 border border-surface-300 dark:border-surface-700 rounded-lg bg-white dark:bg-surface-800 text-surface-900 dark:text-white text-sm outline-none focus:ring-2 focus:ring-brand-500/20"
                  />
                </div>

                {/* Controls */}
                <div className="flex flex-col sm:flex-row gap-3 pt-4">
                  {activeVisit.status !== 'checked_in' ? (
                    <div className="flex-1 space-y-2">
                      <button
                        onClick={handleCheckIn}
                        disabled={loading || !currentCoords || (gpsAccuracy !== null && gpsAccuracy >= 50)}
                        className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 disabled:opacity-50 text-white font-bold rounded-xl transition-all shadow-md shadow-emerald-500/10 flex items-center justify-center gap-2 text-sm"
                      >
                        <UserCheck className="w-4 h-4" /> Check In (Verify Coordinates)
                      </button>
                      {gpsAccuracy !== null && gpsAccuracy >= 50 && (
                        <p className="text-xs text-rose-500 text-center font-semibold animate-pulse">
                          ⚠️ Check-in disabled: Signal accuracy is ±{Math.round(gpsAccuracy)}m (must be under 50m).
                        </p>
                      )}
                    </div>
                  ) : (
                    <button
                      onClick={handleCheckOut}
                      disabled={loading}
                      className="flex-1 py-3 bg-brand-600 hover:bg-brand-700 active:bg-brand-800 disabled:opacity-50 text-white font-bold rounded-xl transition-all shadow-md shadow-brand-500/10 flex items-center justify-center gap-2 text-sm"
                    >
                      <LogOut className="w-4 h-4" /> Check Out & Complete Visit
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* GPS Status Indicator Sidebar */}
      {activeVisit && (
        <div className="card p-6 border-t-2 border-brand-500 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-bold text-surface-900 dark:text-white flex items-center gap-2">
                <Activity className="w-4 h-4 text-brand-500 animate-pulse" /> Live Tracking Status
              </h2>
              <button
                onClick={handleRefreshGps}
                disabled={refreshingGps}
                title="Refresh GPS Location"
                className={`p-1.5 rounded-lg border border-surface-200 dark:border-surface-700 hover:bg-surface-50 dark:hover:bg-surface-800 transition-colors text-surface-500 hover:text-surface-700 dark:hover:text-surface-300 ${refreshingGps ? 'animate-spin' : ''}`}
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="space-y-6">
              
              {/* Coordinates Indicator */}
              <div className="space-y-1">
                <span className="text-surface-400 text-[10px] uppercase font-bold tracking-wider">CST Location GPS</span>
                {currentCoords ? (
                  <p className="text-sm font-semibold text-surface-850 dark:text-surface-100">
                    {currentCoords.latitude.toFixed(6)}, {currentCoords.longitude.toFixed(6)}
                  </p>
                ) : (
                  <p className="text-sm text-surface-400 italic">Waiting for GPS signal...</p>
                )}
              </div>

              {/* Accuracy */}
              <div className="space-y-1">
                <span className="text-surface-400 text-[10px] uppercase font-bold tracking-wider">Signal Accuracy</span>
                {gpsAccuracy !== null ? (
                  <div>
                    <p className={`text-sm font-semibold ${gpsAccuracy < 50 ? 'text-emerald-600' : 'text-rose-600 font-bold'}`}>
                      ±{Math.round(gpsAccuracy)} meters {gpsAccuracy < 50 ? '(Good)' : '(Weak Signal)'}
                    </p>
                    {gpsAccuracy >= 50 && (
                      <p className="text-[10px] text-rose-500 mt-1 font-medium leading-normal animate-pulse">
                        ⚠️ Accuracy must be under 50m to check in. Step outdoors or click the Refresh button.
                      </p>
                    )}
                  </div>
                ) : (
                  <p className="text-sm text-surface-400 italic">N/A</p>
                )}
              </div>

              {gpsError && (
                <div className="pt-2 space-y-2">
                  <p className="text-xs text-rose-600 dark:text-rose-400 font-semibold leading-normal">
                    ⚠️ {gpsError}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setGpsError(null);
                      handleRefreshGps();
                    }}
                    disabled={refreshingGps}
                    className="w-full py-1.5 px-3 border border-surface-300 dark:border-surface-600 hover:bg-surface-50 dark:hover:bg-surface-700 text-surface-700 dark:text-surface-300 text-xs font-semibold rounded-lg transition-all text-center flex items-center justify-center gap-1.5 disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${refreshingGps ? 'animate-spin' : ''}`} /> Retry GPS Location
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="text-[10px] text-surface-400 border-t border-surface-200 dark:border-surface-700 pt-4 mt-6">
            GPS locations are recorded periodically to track the route and capture coordinates when checking in.
          </div>
        </div>
      )}
    </div>

    </>
  );
}

// ────────────────────────────────────────────────────────
// 2. ADMIN TRACKING & MONITORING MODULE
// ────────────────────────────────────────────────────────
function AdminVisitModule({ token, user }) {
  const [adminTab, setAdminTab] = useState('road_trajectory'); // 'road_trajectory' | 'login_geo'
  const [activeVisits, setActiveVisits] = useState([]);
  const [historyVisits, setHistoryVisits] = useState([]);
  const [metrics, setMetrics] = useState(null);

  // Login & Logout Geo-tracking state
  const [loginLogs, setLoginLogs] = useState([]);
  const [loadingLogins, setLoadingLogins] = useState(false);
  const [filterLoginUser, setFilterLoginUser] = useState('');
  const [filterLoginAction, setFilterLoginAction] = useState('all');
  const [selectedLoginGeo, setSelectedLoginGeo] = useState(null);
  const [loginMapInstance, setLoginMapInstance] = useState(null);
  const loginModalMapRef = useRef(null);

  // Filters
  const [filterCST, setFilterCST] = useState('');
  const [filterCustomer, setFilterCustomer] = useState('');
  const [filterDate, setFilterDate] = useState('');
  const [filterStatus, setFilterStatus] = useState('all');

  // Modal / Detail View
  const [selectedVisitId, setSelectedVisitId] = useState(null);
  const [selectedVisitDetails, setSelectedVisitDetails] = useState(null);
  const [leafletMapInstance, setLeafletMapInstance] = useState(null);

  const mapContainerRef = useRef(null);
  const detailMapRef = useRef(null);

  const fetchLoginLogs = async () => {
    if (!token) return;
    setLoadingLogins(true);
    try {
      const res = await fetch('/api/visits/user-logins', {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        setLoginLogs(await res.json());
      }
    } catch (err) {
      console.error('Error fetching login logs:', err);
    } finally {
      setLoadingLogins(false);
    }
  };

  useEffect(() => {
    if (!token) return;
    fetchActiveVisits();
    fetchHistoryVisits();
    fetchMetrics();
    fetchLoginLogs();

    // Set auto-polling interval to keep live field monitoring synced seamlessly
    const pollInterval = setInterval(() => {
      fetchActiveVisits();
      fetchMetrics();
      fetchLoginLogs();
    }, 5000);

    // Listen to real-time events broadcasted from backend
    const handleRealTimeEvent = () => {
      fetchActiveVisits();
      fetchMetrics();
      fetchLoginLogs();
    };

    const handleVisitEvent = (e) => {
      fetchActiveVisits();
      fetchMetrics();
      if (e.detail?.type === 'visit_completed') {
        fetchHistoryVisits();
      }
    };

    window.addEventListener('rmt_renewals_updated', handleRealTimeEvent);
    window.addEventListener('rmt_visit_event', handleVisitEvent);
    return () => {
      clearInterval(pollInterval);
      window.removeEventListener('rmt_renewals_updated', handleRealTimeEvent);
      window.removeEventListener('rmt_visit_event', handleVisitEvent);
    };
  }, [token]);

  // Update history list when filters change
  useEffect(() => {
    if (!token) return;
    fetchHistoryVisits();
  }, [filterCST, filterCustomer, filterDate, filterStatus, token]);

  const fetchActiveVisits = async () => {
    if (!token) return;
    try {
      const res = await fetch('/api/visits/admin/active', {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        setActiveVisits(await res.json());
      }
    } catch (err) {
      console.error(err);
    }
  };

  const fetchHistoryVisits = async () => {
    if (!token) return;
    try {
      let url = `/api/visits/admin/history?1=1`;
      if (filterCST) url += `&cst_id=${filterCST}`;
      if (filterStatus !== 'all') url += `&status=${filterStatus}`;
      if (filterDate) {
        url += `&start_date=${filterDate}&end_date=${filterDate}`;
      }

      const res = await fetch(url, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        let data = await res.json();
        // Client side search matching for customer name
        if (filterCustomer) {
          data = data.filter(v => v.client_name?.toLowerCase().includes(filterCustomer.toLowerCase()));
        }
        setHistoryVisits(data);
      }
    } catch (err) {
      console.error(err);
    }
  };

  const fetchMetrics = async () => {
    if (!token) return;
    try {
      const res = await fetch('/api/visits/admin/metrics', {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        setMetrics(await res.json());
      }
    } catch (err) {
      console.error(err);
    }
  };

  const closeDetailsModal = () => {
    try {
      if (leafletMapInstance) {
        leafletMapInstance.remove();
      }
    } catch (e) {
      console.warn('Map remove error:', e);
    }
    setLeafletMapInstance(null);
    setSelectedVisitId(null);
    setSelectedVisitDetails(null);
  };

  // Open details view and load Leaflet map for route trail
  const viewVisitDetails = async (id) => {
    setSelectedVisitId(id);
    try {
      const res = await fetch(`/api/visits/admin/history/${id}`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        const details = await res.json();
        setSelectedVisitDetails(details);
      }
    } catch (err) {
      toast.error('Failed to load visit details.');
    }
  };

  // Re-render Leaflet map as soon as selectedVisitDetails modal is attached to DOM
  useEffect(() => {
    if (selectedVisitDetails) {
      const timer = setTimeout(() => {
        renderDetailsMap(selectedVisitDetails);
      }, 150);
      return () => clearTimeout(timer);
    }
  }, [selectedVisitDetails]);

  // Clean up and close login geo modal
  const closeLoginGeoModal = () => {
    try {
      if (loginMapInstance) {
        loginMapInstance.remove();
      }
    } catch (e) {
      console.warn('Login map remove error:', e);
    }
    setLoginMapInstance(null);
    setSelectedLoginGeo(null);
  };

  // Render Leaflet map for IP Geolocation tracking modal
  const renderLoginGeoMap = async (log) => {
    if (!log) return;
    if (loginMapInstance) {
      try {
        loginMapInstance.remove();
      } catch (e) {}
    }

    const mapEl = loginModalMapRef.current;
    if (!mapEl) return;

    const L = await loadLeaflet();
    const lat = parseFloat(log.latitude) || 13.0827;
    const lon = parseFloat(log.longitude) || 80.2707;

    const map = L.map(mapEl).setView([lat, lon], 14);
    setLoginMapInstance(map);

    // Clean, unwatermarked OpenStreetMap France tiles with rich street & road names
    L.tileLayer('https://{s}.tile.openstreetmap.fr/osmfr/{z}/{x}/{y}.png', {
      maxZoom: 20,
      subdomains: 'abc',
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors, &copy; <a href="https://openstreetmap.fr" target="_blank" rel="noopener noreferrer">OSM France</a>'
    }).addTo(map);

    [100, 300, 600].forEach(delay => {
      setTimeout(() => {
        try { map.invalidateSize(); } catch (e) {}
      }, delay);
    });

    const isLogin = log.action === 'login';
    const pinColor = isLogin ? 'bg-emerald-600' : 'bg-amber-600';
    const pinSymbol = isLogin ? '🔑' : '🚪';

    const geoIcon = L.divIcon({
      className: 'custom-login-geo-marker',
      html: `<div class="w-10 h-10 ${pinColor} border-2 border-white rounded-full flex items-center justify-center shadow-xl text-white font-bold text-sm cursor-pointer hover:scale-110 transition-transform ring-4 ${isLogin ? 'ring-emerald-400/30' : 'ring-amber-400/30'}">${pinSymbol}</div>`,
      iconSize: [40, 40],
      iconAnchor: [20, 20],
    });

    L.marker([lat, lon], { icon: geoIcon })
      .addTo(map)
      .bindPopup(`
        <div class="text-xs p-1">
          <p class="font-bold text-sm text-slate-800">${escapeHtml(log.full_name)} (${escapeHtml(log.role)})</p>
          <p class="text-slate-600 mt-1"><b>Action:</b> <span class="capitalize font-semibold ${isLogin ? 'text-emerald-600' : 'text-amber-600'}">${escapeHtml(log.action)}</span></p>
          <p class="text-slate-600"><b>IP Address:</b> <code class="bg-slate-100 px-1 py-0.5 rounded text-[11px]">${escapeHtml(log.ip_address)}</code></p>
          <p class="text-slate-600"><b>Location:</b> ${escapeHtml(log.city || 'Unknown')}, ${escapeHtml(log.region || '')}, ${escapeHtml(log.country || '')}</p>
          <p class="text-slate-600"><b>Network / ISP:</b> ${escapeHtml(log.isp || 'N/A')}</p>
          <p class="text-slate-400 mt-1 text-[10px]">Logged: ${formatDateTime(log.created_at)}</p>
        </div>
      `)
      .openPopup();

    // IP Geolocation coverage circle
    L.circle([lat, lon], {
      radius: 1200,
      color: isLogin ? '#10b981' : '#f59e0b',
      fillColor: isLogin ? '#10b981' : '#f59e0b',
      fillOpacity: 0.12,
      weight: 1.5,
      dashArray: '5, 5'
    }).addTo(map);
  };

  // Re-render Login Geo modal Leaflet map when selected
  useEffect(() => {
    if (selectedLoginGeo) {
      const timer = setTimeout(() => {
        renderLoginGeoMap(selectedLoginGeo);
      }, 150);
      return () => clearTimeout(timer);
    }
  }, [selectedLoginGeo]);

  // Render Field Road Trajectory map for Executive Visit details
  const renderDetailsMap = async (details) => {
    if (!details || !details.visit) return;
    
    // Clear previous Leaflet elements
    if (leafletMapInstance) {
      try {
        leafletMapInstance.remove();
      } catch (e) {
        console.warn('Leaflet cleanup error:', e);
      }
    }

    const mapEl = detailMapRef.current;
    if (!mapEl) {
      console.warn('detailMapRef element not found in DOM.');
      return;
    }

    const L = await loadLeaflet();
    const hasRoute = details.route && Array.isArray(details.route) && details.route.length > 0;
    
    // Determine start departure location
    let startLat = parseFloat(details.visit.start_latitude);
    let startLon = parseFloat(details.visit.start_longitude);

    if (hasRoute) {
      const firstPt = details.route[0];
      if (!isNaN(parseFloat(firstPt.latitude))) startLat = parseFloat(firstPt.latitude);
      if (!isNaN(parseFloat(firstPt.longitude))) startLon = parseFloat(firstPt.longitude);
    }

    let currentLat = parseFloat(details.visit.arrival_latitude) || startLat || 13.0827;
    let currentLon = parseFloat(details.visit.arrival_longitude) || startLon || 80.2707;
    let popupTime = details.visit.start_time;

    if (hasRoute) {
      const lastPoint = details.route[details.route.length - 1];
      const pLat = parseFloat(lastPoint.latitude);
      const pLon = parseFloat(lastPoint.longitude);
      if (!isNaN(pLat) && !isNaN(pLon)) {
        currentLat = pLat;
        currentLon = pLon;
        popupTime = lastPoint.captured_at;
      }
    }

    const map = L.map(mapEl).setView([currentLat, currentLon], 15);
    setLeafletMapInstance(map);

    // High-resolution, zero-watermark OpenStreetMap France tile server (Clean road network & labels)
    L.tileLayer('https://{s}.tile.openstreetmap.fr/osmfr/{z}/{x}/{y}.png', {
      maxZoom: 20,
      subdomains: 'abc',
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors, &copy; <a href="https://openstreetmap.fr" target="_blank" rel="noopener noreferrer">OSM France</a>'
    }).addTo(map);

    // Recalculate bounds multiple times as modal finishes mounting
    [100, 300, 600].forEach(delay => {
      setTimeout(() => {
        try {
          map.invalidateSize();
        } catch (e) {}
      }, delay);
    });

    const boundsPoints = [];

    // 1. Departure Start Point Marker
    if (!isNaN(startLat) && !isNaN(startLon)) {
      boundsPoints.push([startLat, startLon]);
      const startIcon = L.divIcon({
        className: 'custom-start-marker',
        html: `<div class="w-8 h-8 bg-emerald-600 border-2 border-white rounded-full flex items-center justify-center shadow-lg text-white font-bold text-xs cursor-pointer hover:scale-110 transition-transform">🏁</div>`,
        iconSize: [32, 32],
        iconAnchor: [16, 16],
      });
      L.marker([startLat, startLon], { icon: startIcon })
        .addTo(map)
        .bindPopup(`<b>🏁 Journey Departure Point</b><br/>Executive: ${escapeHtml(details.visit.cst_name || 'Field Executive')}<br/><small class="text-slate-500">Departure: ${formatDateTime(details.visit.start_time)}</small>`);
    }

    // 2. Real Road Route Trail & Waypoint Checkpoints (NO fake client pin)
    if (hasRoute) {
      const latlngs = details.route
        .map(r => [parseFloat(r.latitude), parseFloat(r.longitude)])
        .filter(pt => !isNaN(pt[0]) && !isNaN(pt[1]));

      if (latlngs.length > 0) {
        latlngs.forEach((pt, idx) => {
          boundsPoints.push(pt);
          if (idx > 0 && idx < latlngs.length - 1) {
            const item = details.route[idx];
            const circle = L.circleMarker(pt, {
              radius: 5,
              fillColor: '#6366f1',
              color: '#312e81',
              weight: 2,
              opacity: 1,
              fillOpacity: 0.9
            }).addTo(map);
            circle.bindPopup(`<b>📍 Road Checkpoint #${idx + 1}</b><br/>Time: ${formatDateTime(item.captured_at)}<br/>GPS: ${pt[0].toFixed(5)}, ${pt[1].toFixed(5)}<br/>Accuracy: ${item.accuracy ? Math.round(item.accuracy) + 'm' : 'High'}`);
          }
        });

        // Solid vivid road corridor polyline
        L.polyline(latlngs, { 
          color: '#4f46e5', 
          weight: 5, 
          opacity: 0.9, 
          lineJoin: 'round',
          lineCap: 'round'
        }).addTo(map);
      }
    }

    // 3. Executive Current Position / Arrival Marker
    if (!isNaN(currentLat) && !isNaN(currentLon)) {
      boundsPoints.push([currentLat, currentLon]);
      const execIcon = L.divIcon({
        className: 'custom-exec-marker',
        html: `<div class="w-9 h-9 bg-indigo-600 border-2 border-white rounded-full flex items-center justify-center shadow-xl text-white font-bold text-xs cursor-pointer hover:scale-110 transition-transform ring-4 ring-indigo-400/40">E</div>`,
        iconSize: [36, 36],
        iconAnchor: [18, 18],
      });
      L.marker([currentLat, currentLon], { icon: execIcon })
        .addTo(map)
        .bindPopup(`<b>${details.visit.status === 'completed' ? '🏁 Journey Destination / Check-Out' : '📍 Current Road Location'}</b><br/>Executive: ${escapeHtml(details.visit.cst_name || 'Field Executive')}<br/>Status: <span class="capitalize font-semibold">${escapeHtml(details.visit.status)}</span><br/><small class="text-slate-500">Updated: ${formatDateTime(popupTime)}</small>`)
        .openPopup();
    }

    // Fit map bounds strictly around the actual travel road checkpoints
    if (boundsPoints.length > 1) {
      const bounds = L.latLngBounds(boundsPoints);
      map.fitBounds(bounds, { padding: [40, 40], maxZoom: 16 });
    } else {
      map.setView([currentLat, currentLon], 15);
    }
  };

  // Export to CSV
  const handleExportCSV = () => {
    if (historyVisits.length === 0) {
      toast.error('No tracking records available to export.');
      return;
    }

    const headers = ['Visit ID', 'Client Name', 'Service', 'CST Name', 'Status', 'Start Time', 'Check-In Time', 'Check-Out Time', 'Client Reached', 'Distance (m)', 'Visit Notes'];
    const rows = historyVisits.map(v => [
      v.id,
      v.client_name,
      v.service,
      v.cst_name,
      v.status,
      v.start_time,
      v.check_in_time || 'N/A',
      v.check_out_time || 'N/A',
      v.client_reached ? 'Yes' : 'No',
      v.arrival_distance_meters || 'N/A',
      v.notes ? v.notes.replace(/"/g, '""') : ''
    ]);

    const csvContent = "data:text/csv;charset=utf-8," 
      + [headers.join(','), ...rows.map(r => r.map(cell => `"${cell}"`).join(','))].join('\n');

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `client_visits_export_${new Date().toISOString().substring(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    toast.success('Visit tracking report exported successfully.');
  };

  const filteredLoginLogs = loginLogs.filter(log => {
    if (filterLoginAction !== 'all' && log.action !== filterLoginAction) return false;
    if (filterLoginUser) {
      const q = filterLoginUser.toLowerCase();
      const matchName = log.full_name?.toLowerCase().includes(q);
      const matchEmail = log.email?.toLowerCase().includes(q);
      const matchIp = log.ip_address?.toLowerCase().includes(q);
      const matchCity = log.city?.toLowerCase().includes(q);
      if (!matchName && !matchEmail && !matchIp && !matchCity) return false;
    }
    return true;
  });

  return (
    <div className="space-y-6">
      
      {/* Top Module Header & Tab Navigation */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-surface-250 dark:border-surface-700 pb-4">
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          <button
            onClick={() => setAdminTab('road_trajectory')}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl font-bold text-xs transition-all ${
              adminTab === 'road_trajectory'
                ? 'bg-brand-500 text-white shadow-md shadow-brand-500/20'
                : 'bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-750 text-surface-600 dark:text-surface-300'
            }`}
          >
            <Route className="w-4 h-4" />
            Field Road Trajectory Tracking
          </button>
          <button
            onClick={() => setAdminTab('login_geo')}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl font-bold text-xs transition-all ${
              adminTab === 'login_geo'
                ? 'bg-brand-500 text-white shadow-md shadow-brand-500/20'
                : 'bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-750 text-surface-600 dark:text-surface-300'
            }`}
          >
            <Globe className="w-4 h-4 text-emerald-400" />
            User Login & Logout Geo-Tracking
            {loginLogs.length > 0 && (
              <span className={`ml-1 px-2 py-0.5 rounded-full text-[10px] ${adminTab === 'login_geo' ? 'bg-white/25 text-white' : 'bg-surface-200 dark:bg-surface-700 text-surface-600 dark:text-surface-300'}`}>
                {loginLogs.length}
              </span>
            )}
          </button>
          <button
            onClick={() => setAdminTab('dispatch_locator')}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl font-bold text-xs transition-all ${
              adminTab === 'dispatch_locator'
                ? 'bg-brand-500 text-white shadow-md shadow-brand-500/20'
                : 'bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-750 text-surface-600 dark:text-surface-300'
            }`}
          >
            <Navigation className="w-4 h-4 text-brand-400" />
            Field Dispatch & Site Locator
          </button>
        </div>

        <button
          onClick={() => {
            if (adminTab === 'login_geo') fetchLoginLogs();
            else { fetchActiveVisits(); fetchHistoryVisits(); fetchMetrics(); }
            toast.success('Live records refreshed');
          }}
          className="p-2 rounded-lg bg-surface-100 dark:bg-surface-800 hover:bg-surface-200 dark:hover:bg-surface-700 text-surface-600 dark:text-surface-300 transition-colors flex items-center gap-1.5 text-xs font-semibold self-start sm:self-auto"
          title="Refresh Data"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Refresh</span>
        </button>
      </div>

      {/* TAB 1: FIELD ROAD TRAJECTORY TRACKING */}
      {adminTab === 'road_trajectory' && (
        <>
          {/* Overview Analytics Dashboard */}
          {metrics && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
              <div className="card p-6 border-t-2 border-brand-500">
                <h3 className="text-surface-500 text-xs font-semibold uppercase tracking-wider mb-2">Total Visits Initiated</h3>
                <p className="text-3xl font-black text-surface-900 dark:text-white"><RollingNumber value={metrics.summary.total} /></p>
                <div className="flex items-center gap-1.5 mt-2 text-xs text-brand-650 font-medium">
                  <Activity className="w-3.5 h-3.5" /> Ongoing visits: {metrics.summary.ongoing}
                </div>
              </div>

              <div className="card p-6 border-t-2 border-emerald-500">
                <h3 className="text-surface-500 text-xs font-semibold uppercase tracking-wider mb-2">Completed Visits</h3>
                <p className="text-3xl font-black text-emerald-600 dark:text-emerald-400"><RollingNumber value={metrics.summary.success} /></p>
                <div className="flex items-center gap-1.5 mt-2 text-xs text-emerald-700 font-medium">
                  <CheckCircle className="w-3.5 h-3.5" /> Visits completed successfully
                </div>
              </div>

              <div className="card p-6 border-t-2 border-amber-500">
                <h3 className="text-surface-500 text-xs font-semibold uppercase tracking-wider mb-2">Ongoing Visits</h3>
                <p className="text-3xl font-black text-amber-600 dark:text-amber-400"><RollingNumber value={metrics.summary.ongoing} /></p>
                <div className="flex items-center gap-1.5 mt-2 text-xs text-amber-700 font-medium">
                  <Clock className="w-3.5 h-3.5" /> Sessions currently active
                </div>
              </div>

              <div className="card p-6 border-t-2 border-purple-500">
                <h3 className="text-surface-500 text-xs font-semibold uppercase tracking-wider mb-2">Active CST Tracking</h3>
                <p className="text-3xl font-black text-purple-600 dark:text-purple-400"><RollingNumber value={activeVisits.length} /></p>
                <div className="flex items-center gap-1.5 mt-2 text-xs text-purple-700 font-medium">
                  <Users className="w-3.5 h-3.5" /> Executives currently in field
                </div>
              </div>
            </div>
          )}

          {/* Ongoing Live CST Monitoring Panel */}
          <div className="card p-6 border-t-2 border-brand-500">
            <h2 className="text-lg font-bold text-surface-900 dark:text-white mb-4 flex items-center gap-2">
              <Activity className="w-5 h-5 text-brand-500 animate-pulse" /> Live Field Monitoring
            </h2>

            {activeVisits.length === 0 ? (
              <p className="text-sm text-surface-500 italic">No CST Executives currently on client visits.</p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {activeVisits.map(visit => (
                  <div 
                    key={visit.id} 
                    onClick={() => viewVisitDetails(visit.id)}
                    className="p-4 rounded-xl border border-surface-200 dark:border-surface-700 hover:border-brand-500 transition-all cursor-pointer bg-surface-50 dark:bg-surface-900/30 flex flex-col justify-between"
                  >
                    <div>
                      <div className="flex justify-between items-start mb-2">
                        <div>
                          <h4 className="font-bold text-surface-900 dark:text-white text-sm">{visit.cst_name}</h4>
                          <p className="text-[10px] text-surface-500">{visit.cst_email}</p>
                        </div>
                        <span className="bg-brand-100 text-brand-800 text-[10px] font-bold px-2 py-0.5 rounded-full dark:bg-brand-900/30 dark:text-brand-400">
                          {visit.status === 'checked_in' ? 'Checked In' : 'En Route'}
                        </span>
                      </div>
                      <div className="text-xs space-y-1 mt-3 pt-3 border-t border-surface-200 dark:border-surface-750">
                        <p><b className="text-surface-500">Client:</b> {visit.client_name}</p>
                        <p><b className="text-surface-500">Service:</b> {visit.service}</p>
                        <p><b className="text-surface-500">Started:</b> {formatDateTime(visit.start_time)}</p>
                      </div>
                    </div>
                    <div className="mt-4 text-[10px] text-brand-500 font-semibold flex items-center justify-between">
                      <span>Click to view road trail map</span>
                      <Map className="w-3.5 h-3.5" />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Historical Visits Log & Filters */}
          <div className="card p-6 border-t-2 border-brand-500 space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div>
                <h2 className="text-lg font-bold text-surface-900 dark:text-white">Historical Visit Road Logs</h2>
                <p className="text-xs text-surface-500 mt-1">Review complete road audit trails and travel trajectories of field executives</p>
              </div>
              <div className="flex items-center gap-3">
                <button
                  onClick={handleExportCSV}
                  className="px-4 py-2 bg-surface-100 hover:bg-surface-200 dark:bg-surface-700 dark:hover:bg-surface-650 text-surface-700 dark:text-white font-semibold rounded-lg text-xs transition-colors flex items-center gap-1.5 border border-surface-300 dark:border-surface-600"
                >
                  <FileSpreadsheet className="w-4 h-4 text-emerald-600" /> Export CSV Report
                </button>
              </div>
            </div>

            {/* Filter Bar */}
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4 p-4 bg-surface-50 dark:bg-surface-900/50 rounded-xl border border-surface-200/50 dark:border-surface-700">
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-surface-450 mb-1">CST Executive / ID</label>
                <input 
                  type="text" 
                  placeholder="e.g. Mustafa or 14" 
                  value={filterCST}
                  onChange={(e) => setFilterCST(e.target.value)}
                  className="w-full px-3 py-1.5 border border-surface-300 dark:border-surface-700 rounded-lg bg-white dark:bg-surface-800 text-surface-900 dark:text-white text-xs outline-none"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-surface-450 mb-1">Customer Name</label>
                <input 
                  type="text" 
                  placeholder="Search..." 
                  value={filterCustomer}
                  onChange={(e) => setFilterCustomer(e.target.value)}
                  className="w-full px-3 py-1.5 border border-surface-300 dark:border-surface-700 rounded-lg bg-white dark:bg-surface-800 text-surface-900 dark:text-white text-xs outline-none"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-surface-450 mb-1">Date</label>
                <IndianDateInput 
                  value={filterDate}
                  onChange={(e) => setFilterDate(e.target.value)}
                  className="w-full px-3 py-1.5 border border-surface-300 dark:border-surface-700 rounded-lg bg-white dark:bg-surface-800 text-surface-900 dark:text-white text-xs outline-none"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-surface-450 mb-1">Visit Status</label>
                <GlassSelect 
                  value={filterStatus}
                  onChange={(e, val) => setFilterStatus(val !== undefined ? val : e.target.value)}
                  size="sm"
                  options={[
                    { value: 'all', label: 'All Statuses' },
                    { value: 'active', label: 'Started (Ongoing)' },
                    { value: 'checked_in', label: 'Checked In' },
                    { value: 'completed', label: 'Completed' },
                    { value: 'cancelled', label: 'Cancelled' },
                  ]}
                  className="w-full"
                />
              </div>
            </div>

            {/* History Table */}
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-surface-200 dark:border-surface-700 text-surface-450 uppercase font-bold tracking-wider">
                    <th className="py-3 px-4">Visit ID</th>
                    <th className="py-3 px-4">CST Executive</th>
                    <th className="py-3 px-4">Customer Client</th>
                    <th className="py-3 px-4">Start Visit</th>
                    <th className="py-3 px-4">Duration</th>
                    <th className="py-3 px-4 text-center">Status</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-surface-200/60 dark:divide-surface-700/50">
                  {historyVisits.map(v => {
                    const durationMinutes = v.check_out_time
                      ? Math.round((new Date(v.check_out_time) - new Date(v.start_time)) / (1000 * 60))
                      : null;

                    return (
                      <tr key={v.id} className="hover:bg-surface-50/50 dark:hover:bg-surface-800/20 transition-colors">
                        <td className="py-3 px-4 font-semibold text-brand-600">VT-{v.id}</td>
                        <td className="py-3 px-4">
                          <div>
                            <p className="font-bold text-surface-900 dark:text-white">{v.cst_name}</p>
                            <p className="text-[10px] text-surface-500">{v.cst_email}</p>
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <div>
                            <p className="font-bold text-surface-900 dark:text-white">{v.client_name}</p>
                            <p className="text-[10px] text-surface-500">{v.service}</p>
                          </div>
                        </td>
                        <td className="py-3 px-4">{formatDateTime(v.start_time)}</td>
                        <td className="py-3 px-4">
                          {durationMinutes !== null ? `${durationMinutes} mins` : 'Ongoing'}
                        </td>
                        <td className="py-3 px-4 text-center">
                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            v.status === 'completed' ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/20 dark:text-emerald-400' :
                            v.status === 'checked_in' ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/20 dark:text-indigo-400' :
                            v.status === 'active' ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/20 dark:text-amber-400' :
                            'bg-surface-100 text-surface-600 dark:bg-surface-800 dark:text-surface-400'
                          }`}>
                            {v.status === 'completed' ? 'Completed' :
                             v.status === 'checked_in' ? 'Checked In' :
                             v.status === 'active' ? 'Ongoing' : 'Cancelled'}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button 
                            onClick={() => viewVisitDetails(v.id)}
                            className="text-brand-600 dark:text-brand-400 font-bold hover:underline flex items-center gap-1 ml-auto"
                          >
                            <Route className="w-3.5 h-3.5" />
                            <span>View Road Trail</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* TAB 2: USER LOGIN & LOGOUT GEO-TRACKING (VIA APPLICATION IP) */}
      {adminTab === 'login_geo' && (
        <div className="space-y-6">
          {/* Geo-tracking summary cards */}
          <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
            <div className="card p-6 border-t-2 border-emerald-500">
              <h3 className="text-surface-500 text-xs font-semibold uppercase tracking-wider mb-2">Total Sessions Logged</h3>
              <p className="text-3xl font-black text-surface-900 dark:text-white"><RollingNumber value={loginLogs.length} /></p>
              <div className="flex items-center gap-1.5 mt-2 text-xs text-emerald-600 font-medium">
                <Globe className="w-3.5 h-3.5" /> Verified IP Geolocation logs
              </div>
            </div>

            <div className="card p-6 border-t-2 border-blue-500">
              <h3 className="text-surface-500 text-xs font-semibold uppercase tracking-wider mb-2">Login Events</h3>
              <p className="text-3xl font-black text-blue-600 dark:text-blue-400">
                <RollingNumber value={loginLogs.filter(l => l.action === 'login').length} />
              </p>
              <div className="flex items-center gap-1.5 mt-2 text-xs text-blue-600 font-medium">
                <LogIn className="w-3.5 h-3.5" /> Authenticated logins
              </div>
            </div>

            <div className="card p-6 border-t-2 border-amber-500">
              <h3 className="text-surface-500 text-xs font-semibold uppercase tracking-wider mb-2">Logout Events</h3>
              <p className="text-3xl font-black text-amber-600 dark:text-amber-400">
                <RollingNumber value={loginLogs.filter(l => l.action === 'logout').length} />
              </p>
              <div className="flex items-center gap-1.5 mt-2 text-xs text-amber-600 font-medium">
                <LogOut className="w-3.5 h-3.5" /> Closed session signouts
              </div>
            </div>

            <div className="card p-6 border-t-2 border-purple-500">
              <h3 className="text-surface-500 text-xs font-semibold uppercase tracking-wider mb-2">Distinct IP Cities</h3>
              <p className="text-3xl font-black text-purple-600 dark:text-purple-400">
                <RollingNumber value={new Set(loginLogs.map(l => l.city).filter(Boolean)).size} />
              </p>
              <div className="flex items-center gap-1.5 mt-2 text-xs text-purple-600 font-medium">
                <MapPin className="w-3.5 h-3.5" /> Geographically mapped
              </div>
            </div>
          </div>

          {/* Login Geo Table and Filters */}
          <div className="card p-6 border-t-2 border-emerald-500 space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div>
                <h2 className="text-lg font-bold text-surface-900 dark:text-white flex items-center gap-2">
                  <Globe className="w-5 h-5 text-emerald-500" />
                  User Authentication IP Geolocation Audit
                </h2>
                <p className="text-xs text-surface-500 mt-1">
                  Tracks actual user physical locations upon Login and Logout using application IP geolocation
                </p>
              </div>
            </div>

            {/* Filter Bar */}
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4 p-4 bg-surface-50 dark:bg-surface-900/50 rounded-xl border border-surface-200/50 dark:border-surface-700">
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-surface-450 mb-1">Search User / IP / City</label>
                <input 
                  type="text" 
                  placeholder="e.g. Sameer, Chennai, 103.117..." 
                  value={filterLoginUser}
                  onChange={(e) => setFilterLoginUser(e.target.value)}
                  className="w-full px-3 py-1.5 border border-surface-300 dark:border-surface-700 rounded-lg bg-white dark:bg-surface-800 text-surface-900 dark:text-white text-xs outline-none"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-surface-450 mb-1">Action Type</label>
                <GlassSelect 
                  value={filterLoginAction}
                  onChange={(e, val) => setFilterLoginAction(val !== undefined ? val : e.target.value)}
                  size="sm"
                  options={[
                    { value: 'all', label: 'All Sessions' },
                    { value: 'login', label: 'Login Only' },
                    { value: 'logout', label: 'Logout Only' },
                  ]}
                  className="w-full"
                />
              </div>
            </div>

            {/* Table */}
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-surface-200 dark:border-surface-700 text-surface-450 uppercase font-bold tracking-wider">
                    <th className="py-3 px-4">User</th>
                    <th className="py-3 px-4">Action</th>
                    <th className="py-3 px-4">IP Address & Network</th>
                    <th className="py-3 px-4">Resolved Location</th>
                    <th className="py-3 px-4">GPS Coordinates</th>
                    <th className="py-3 px-4">Timestamp</th>
                    <th className="py-3 px-4 text-right">Map Audit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-surface-200/60 dark:divide-surface-700/50">
                  {filteredLoginLogs.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-6 text-center text-surface-450 italic">
                        No login/logout records found.
                      </td>
                    </tr>
                  ) : (
                    filteredLoginLogs.map(log => {
                      const isLogin = log.action === 'login';
                      return (
                        <tr key={log.id} className="hover:bg-surface-50/50 dark:hover:bg-surface-800/20 transition-colors">
                          <td className="py-3 px-4">
                            <div>
                              <p className="font-bold text-surface-900 dark:text-white">{log.full_name}</p>
                              <p className="text-[10px] text-surface-500">{log.email} • <span className="capitalize">{log.role}</span></p>
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                              isLogin 
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800'
                                : 'bg-amber-100 text-amber-800 dark:bg-amber-950/30 dark:text-amber-400 border border-amber-200 dark:border-amber-800'
                            }`}>
                              {isLogin ? <LogIn className="w-3 h-3" /> : <LogOut className="w-3 h-3" />}
                              <span className="capitalize">{log.action}</span>
                            </span>
                          </td>
                          <td className="py-3 px-4">
                            <div>
                              <code className="text-brand-600 dark:text-brand-400 font-mono text-[11px] font-bold">{log.ip_address}</code>
                              <p className="text-[10px] text-surface-450 truncate max-w-[180px]" title={log.isp}>{log.isp || 'Broadband / Cellular'}</p>
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            <div>
                              <p className="font-semibold text-surface-900 dark:text-white">{log.city || 'Unknown City'}</p>
                              <p className="text-[10px] text-surface-500">{log.region ? `${log.region}, ` : ''}{log.country || 'India'}</p>
                            </div>
                          </td>
                          <td className="py-3 px-4 font-mono text-[11px] text-surface-600 dark:text-surface-350">
                            {log.latitude && log.longitude ? (
                              <span>{parseFloat(log.latitude).toFixed(4)}, {parseFloat(log.longitude).toFixed(4)}</span>
                            ) : (
                              <span className="text-surface-400 italic">N/A</span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-surface-600 dark:text-surface-350">
                            {formatDateTime(log.created_at)}
                          </td>
                          <td className="py-3 px-4 text-right">
                            <button
                              onClick={() => setSelectedLoginGeo(log)}
                              className="px-3 py-1 bg-brand-50 hover:bg-brand-100 dark:bg-brand-950/40 dark:hover:bg-brand-900/50 text-brand-600 dark:text-brand-400 rounded-lg text-xs font-bold transition-colors inline-flex items-center gap-1 border border-brand-200 dark:border-brand-800"
                            >
                              <MapPin className="w-3 h-3 text-brand-500" />
                              <span>View Map</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: FIELD DISPATCH & DESTINATION LOCATOR (Domicilio · Moxen) */}
      {adminTab === 'dispatch_locator' && (
        <div className="space-y-6 animate-fade-in">
          <FieldDispatchLocator
            renewals={historyVisits.concat(activeVisits)}
            onConfirmDispatch={(dest) => {
              toast.success(`Client dispatch destination locked: ${dest.street}, ${dest.city} (${dest.pincode})`);
            }}
          />
        </div>
      )}

      {/* Details & Map Modal for Field Road Trajectory */}
      {selectedVisitId && selectedVisitDetails && createPortal(
        <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="bg-white dark:bg-surface-800 border border-surface-200 dark:border-surface-700 rounded-2xl shadow-2xl max-w-4xl w-full overflow-hidden flex flex-col h-[85vh]">
            
            {/* Header */}
            <div className="px-6 py-4 border-b border-surface-200 dark:border-surface-700 flex justify-between items-center bg-surface-50 dark:bg-surface-900/50">
              <div>
                <h3 className="text-base font-bold text-surface-900 dark:text-white flex items-center gap-2">
                  <Route className="w-5 h-5 text-brand-500" />
                  Executive Road Trajectory & Route Audit: VT-{selectedVisitDetails.visit.id}
                </h3>
                <p className="text-xs text-surface-500">
                  Traveled by {selectedVisitDetails.visit.cst_name} • Real Road Network Audit
                </p>
              </div>
              <button 
                onClick={closeDetailsModal}
                className="p-1.5 hover:bg-surface-200 dark:hover:bg-surface-700 rounded-full transition-colors text-surface-500"
              >
                <XCircle className="w-6 h-6" />
              </button>
            </div>

            {/* Scrollable details & Map */}
            <div className="flex-1 overflow-y-auto p-6 space-y-6">
              
              {/* Top details cards */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                
                <div className="p-4 rounded-xl bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-xs space-y-1.5">
                  <span className="text-[10px] font-bold text-surface-450 block uppercase tracking-wider">Executive & Client</span>
                  <p><b className="text-surface-500">Executive:</b> {selectedVisitDetails.visit.cst_name}</p>
                  <p><b className="text-surface-500">Client:</b> {selectedVisitDetails.visit.client_name} <span className="text-[10px] text-amber-600 dark:text-amber-400 font-semibold">(Destination)</span></p>
                  <p><b className="text-surface-500">Service:</b> {selectedVisitDetails.visit.service}</p>
                </div>

                <div className="p-4 rounded-xl bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-xs space-y-1.5">
                  <span className="text-[10px] font-bold text-surface-450 block uppercase tracking-wider">Visit Timestamps</span>
                  <p><b className="text-surface-500">Started:</b> {formatDateTime(selectedVisitDetails.visit.start_time)}</p>
                  <p><b className="text-surface-500">Checked In:</b> {selectedVisitDetails.visit.check_in_time ? formatDateTime(selectedVisitDetails.visit.check_in_time) : 'N/A'}</p>
                  <p><b className="text-surface-500">Completed:</b> {selectedVisitDetails.visit.check_out_time ? formatDateTime(selectedVisitDetails.visit.check_out_time) : 'Ongoing'}</p>
                </div>

                <div className="p-4 rounded-xl bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-xs space-y-1.5">
                  <span className="text-[10px] font-bold text-surface-450 block uppercase tracking-wider">Road GPS Points</span>
                  <p><b className="text-surface-500">Departure Point:</b> {selectedVisitDetails.visit.start_latitude ? `${parseFloat(selectedVisitDetails.visit.start_latitude).toFixed(5)}, ${parseFloat(selectedVisitDetails.visit.start_longitude).toFixed(5)}` : 'Logged on map'}</p>
                  <p><b className="text-surface-500">Current / Arrival:</b> {selectedVisitDetails.visit.arrival_latitude ? `${parseFloat(selectedVisitDetails.visit.arrival_latitude).toFixed(5)}, ${parseFloat(selectedVisitDetails.visit.arrival_longitude).toFixed(5)}` : 'In transit'}</p>
                  <p><b className="text-surface-500">Road Waypoints:</b> <span className="font-bold text-brand-600">{selectedVisitDetails.route ? selectedVisitDetails.route.length : 0} road checkpoints</span></p>
                </div>

              </div>

              {/* Notes */}
              <div className="p-4 rounded-xl border border-surface-200 dark:border-surface-700 bg-surface-50/50 dark:bg-surface-900/30">
                <span className="text-[10px] font-bold text-surface-450 block uppercase tracking-wider mb-1">Executive Field Notes</span>
                <p className="text-xs text-surface-700 dark:text-surface-300 whitespace-pre-wrap leading-relaxed">
                  {selectedVisitDetails.visit.notes || 'No notes submitted for this visit.'}
                </p>
              </div>

              {/* Leaflet Map Trail */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[10px] font-bold text-surface-450 block uppercase tracking-wider">
                    Executive Road Trajectory (OpenStreetMap Road Network)
                  </span>
                  <span className="text-[10px] text-brand-600 dark:text-brand-400 font-semibold">
                    🏁 Departure • 📍 Waypoints • 🏢 Arrival Destination
                  </span>
                </div>
                <div 
                  ref={detailMapRef} 
                  className="w-full h-[360px] rounded-xl border border-surface-250 dark:border-surface-700 bg-surface-100 z-10 shadow-inner"
                />
              </div>

            </div>

            {/* Footer */}
            <div className="bg-surface-50 dark:bg-surface-900/50 px-6 py-4 border-t border-surface-250 dark:border-surface-700 flex justify-end">
              <button
                onClick={closeDetailsModal}
                className="px-4 py-2 border border-surface-300 dark:border-surface-700 text-xs font-bold text-surface-700 dark:text-surface-350 rounded-lg hover:bg-surface-100 dark:hover:bg-surface-700 transition-colors"
              >
                Close Audit
              </button>
            </div>

          </div>
        </div>,
        document.body
      )}

      {/* Login & Logout IP Geolocation Modal */}
      {selectedLoginGeo && createPortal(
        <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="bg-white dark:bg-surface-800 border border-surface-200 dark:border-surface-700 rounded-2xl shadow-2xl max-w-3xl w-full overflow-hidden flex flex-col h-[78vh]">
            <div className="px-6 py-4 border-b border-surface-200 dark:border-surface-700 flex justify-between items-center bg-surface-50 dark:bg-surface-900/50">
              <div className="flex items-center gap-3">
                <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${selectedLoginGeo.action === 'login' ? 'bg-emerald-500/10 text-emerald-600' : 'bg-amber-500/10 text-amber-600'}`}>
                  {selectedLoginGeo.action === 'login' ? <LogIn className="w-5 h-5" /> : <LogOut className="w-5 h-5" />}
                </div>
                <div>
                  <h3 className="text-base font-bold text-surface-900 dark:text-white">
                    {selectedLoginGeo.full_name} — {selectedLoginGeo.action === 'login' ? 'Login Session' : 'Logout Session'}
                  </h3>
                  <p className="text-xs text-surface-500">
                    {selectedLoginGeo.city || 'Unknown'}, {selectedLoginGeo.region || ''}, {selectedLoginGeo.country || ''} • IP: {selectedLoginGeo.ip_address}
                  </p>
                </div>
              </div>
              <button 
                onClick={closeLoginGeoModal}
                className="p-1.5 hover:bg-surface-200 dark:hover:bg-surface-700 rounded-full transition-colors text-surface-500"
              >
                <XCircle className="w-6 h-6" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
                <div className="p-3 rounded-lg bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700">
                  <span className="text-[10px] text-surface-450 uppercase font-bold block">IP Address</span>
                  <p className="font-mono font-bold text-surface-900 dark:text-white mt-0.5">{selectedLoginGeo.ip_address}</p>
                </div>
                <div className="p-3 rounded-lg bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700">
                  <span className="text-[10px] text-surface-450 uppercase font-bold block">Resolved City</span>
                  <p className="font-bold text-surface-900 dark:text-white mt-0.5">{selectedLoginGeo.city || 'N/A'}</p>
                </div>
                <div className="p-3 rounded-lg bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700">
                  <span className="text-[10px] text-surface-450 uppercase font-bold block">Network / ISP</span>
                  <p className="font-bold text-surface-900 dark:text-white mt-0.5 truncate" title={selectedLoginGeo.isp}>{selectedLoginGeo.isp || 'N/A'}</p>
                </div>
                <div className="p-3 rounded-lg bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700">
                  <span className="text-[10px] text-surface-450 uppercase font-bold block">Logged At</span>
                  <p className="font-bold text-surface-900 dark:text-white mt-0.5">{formatDateTime(selectedLoginGeo.created_at)}</p>
                </div>
              </div>

              <div>
                <span className="text-[10px] font-bold text-surface-450 block uppercase tracking-wider mb-2">Application IP Geolocation Map</span>
                <div 
                  ref={loginModalMapRef} 
                  className="w-full h-[320px] rounded-xl border border-surface-250 dark:border-surface-700 bg-surface-100 z-10"
                />
              </div>
            </div>

            <div className="bg-surface-50 dark:bg-surface-900/50 px-6 py-4 border-t border-surface-250 dark:border-surface-700 flex justify-end">
              <button
                onClick={closeLoginGeoModal}
                className="px-4 py-2 border border-surface-300 dark:border-surface-700 text-xs font-bold text-surface-700 dark:text-surface-350 rounded-lg hover:bg-surface-100 transition-colors"
              >
                Close Map
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

    </div>
  );
}
