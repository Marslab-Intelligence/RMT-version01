const SHARING_KEY = 'rmt.session-location-sharing';

export function setSessionLocationSharing(userId) {
  try {
    if (userId != null) sessionStorage.setItem(SHARING_KEY, String(userId));
    else sessionStorage.removeItem(SHARING_KEY);
  } catch {
    // The location choice is optional when browser storage is unavailable.
  }
}

export function takeSessionLocationSharing(userId) {
  try {
    const enabled = userId != null && sessionStorage.getItem(SHARING_KEY) === String(userId);
    setSessionLocationSharing(null);
    return enabled;
  } catch {
    return false;
  }
}

export function readBrowserLocation({ timeout = 7000 } = {}) {
  if (!window.isSecureContext || !navigator.geolocation) {
    return Promise.resolve({ status: 'unavailable' });
  }

  return new Promise(resolve => {
    // The browser's timeout does not include time waiting for permission.
    const timer = setTimeout(() => resolve({ status: 'timeout' }), timeout);
    const finish = (location) => {
      clearTimeout(timer);
      resolve(location);
    };

    navigator.geolocation.getCurrentPosition(
      ({ coords: { latitude, longitude, accuracy } }) => finish({ status: 'browser', latitude, longitude, accuracy }),
      ({ code }) => finish({ status: code === 1 ? 'denied' : code === 3 ? 'timeout' : 'unavailable' }),
      { enableHighAccuracy: true, maximumAge: 0, timeout },
    );
  });
}

export async function readSharedLogoutLocation(userId) {
  if (!takeSessionLocationSharing(userId)) return { status: 'not_shared' };
  const permission = await navigator.permissions?.query({ name: 'geolocation' }).catch(() => null);
  if (permission?.state === 'denied') return { status: 'denied' };
  if (permission?.state === 'prompt') return { status: 'not_shared' };
  return readBrowserLocation({ timeout: 3000 });
}
