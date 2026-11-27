const STREET_TILES = {
  url: '/api/tiles/osm/{z}/{x}/{y}.png',
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  referrerPolicy: 'origin',
  maxNativeZoom: 19,
  maxZoom: 20,
};

export const MAP_LAYERS = {
  voyager: {
    ...STREET_TILES,
    name: 'Street',
  },
  dark: {
    ...STREET_TILES,
    name: 'Dark',
    className: 'fd-dark-tiles',
  },
  satellite: {
    name: 'Satellite',
    url: '/api/tiles/satellite/{z}/{x}/{y}.png',
    attribution: '&copy; Esri World Imagery',
    maxZoom: 19,
  },
};

export function coordinates(latitude, longitude) {
  if (latitude == null || longitude == null || String(latitude).trim() === '' || String(longitude).trim() === '') return null;
  const lat = Number(latitude);
  const lng = Number(longitude);
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180
    ? [lat, lng]
    : null;
}
