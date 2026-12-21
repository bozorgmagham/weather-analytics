// Open-Meteo provider (https://open-meteo.com). Free, no API key.
//
// It serves the ECMWF IFS and NOAA GFS models, among others, and a global
// geocoder. Every provider returns the same normalized shapes, so another API
// can replace this file without changes elsewhere:
//
//   searchPlaces(query, {signal}) -> [{ id, name, admin1, admin2, country,
//       countryCode, latitude, longitude, elevation, timezone, population }]
//
//   getHourly(place, {kind: 'history'|'forecast', days, model, signal}) ->
//     { kind, model, timezone, tzAbbr, utcOffsetSeconds, generatedAt,
//       time: ['YYYY-MM-DDTHH:MM', ...],          // location's local time
//       series: { temperature: [...], humidity: [...], precipitation: [...] } }
//     Values are metric (°C, %, mm), null where the source has no data.
//
//   getArchiveHourly(place, {start, end, signal}) -> same shape as getHourly,
//     kind 'archive', for any past date range ('YYYY-MM-DD', inclusive).

const GEO_URL = 'https://geocoding-api.open-meteo.com/v1/search';
const WX_URL = 'https://api.open-meteo.com/v1/forecast';
const ARCHIVE_URL = 'https://archive-api.open-meteo.com/v1/archive';

// App metric key -> Open-Meteo hourly variable.
export const FIELD_MAP = {
  temperature: 'temperature_2m',
  humidity: 'relative_humidity_2m',
  precipitation: 'precipitation',
  // windSpeed: 'wind_speed_10m', pressure: 'surface_pressure', cloudCover: 'cloud_cover',
  // uvIndex: 'uv_index', dewPoint: 'dew_point_2m', feelsLike: 'apparent_temperature',
};

export const MODELS = [
  { id: 'best_match', label: 'Best match', note: 'Open-Meteo picks the best model for the place (ECMWF, NOAA, national models).' },
  { id: 'ecmwf_ifs025', label: 'ECMWF IFS', note: 'European Centre for Medium-Range Weather Forecasts, global 0.25°.' },
  { id: 'gfs_seamless', label: 'NOAA GFS', note: 'US National Oceanic and Atmospheric Administration Global Forecast System.' },
];

export class ProviderError extends Error {
  constructor(message, { status, cause } = {}) {
    super(message);
    this.name = 'ProviderError';
    this.status = status;
    this.cause = cause;
  }
}

const cache = new Map();
const TTL_MS = 10 * 60 * 1000;

async function getJSON(url, signal) {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.data;
  let res;
  try {
    res = await fetch(url, { signal });
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    throw new ProviderError('Could not reach the weather service. Check your connection and try again.', { cause: err });
  }
  let data = null;
  try { data = await res.json(); } catch { /* fall through */ }
  if (!res.ok || !data || data.error) {
    const reason = data?.reason ? ` (${data.reason})` : '';
    throw new ProviderError(`The weather service returned an error${reason}.`, { status: res.status });
  }
  cache.set(url, { at: Date.now(), data });
  return data;
}

export async function searchPlaces(query, { signal, count = 10, language = 'en' } = {}) {
  const q = query.trim();
  if (q.length < 2) return [];
  const url = `${GEO_URL}?name=${encodeURIComponent(q)}&count=${count}&language=${language}&format=json`;
  const data = await getJSON(url, signal);
  return (data.results || []).map(r => ({
    id: r.id,
    name: r.name,
    admin1: r.admin1 || '',
    admin2: r.admin2 || '',
    country: r.country || '',
    countryCode: r.country_code || '',
    latitude: r.latitude,
    longitude: r.longitude,
    elevation: r.elevation ?? null,
    timezone: r.timezone || 'auto',
    population: r.population ?? null,
  }));
}

export async function getHourly(place, { kind, days, model = 'best_match', signal }) {
  const vars = Object.values(FIELD_MAP).join(',');
  const params = new URLSearchParams({
    latitude: place.latitude.toFixed(4),
    longitude: place.longitude.toFixed(4),
    hourly: vars,
    timezone: 'auto',
    models: model,
  });
  if (kind === 'history') {
    // Previous `days` full days. forecast_days=1 brings today, which the
    // analytics layer drops, so history never includes forecast hours.
    params.set('past_days', String(days));
    params.set('forecast_days', '1');
  } else {
    params.set('past_days', '0');
    params.set('forecast_days', String(days));
  }
  const data = await getJSON(`${WX_URL}?${params}`, signal);
  const h = data.hourly;
  if (!h || !Array.isArray(h.time) || h.time.length === 0) {
    throw new ProviderError('No weather data is available for this location.');
  }
  const pick = field => {
    // With one model the field keeps its plain name; some responses suffix it.
    const arr = h[field] ?? h[`${field}_${model}`];
    return Array.isArray(arr) ? arr.map(v => (v == null ? null : Number(v))) : h.time.map(() => null);
  };
  const series = {};
  for (const [key, field] of Object.entries(FIELD_MAP)) series[key] = pick(field);

  return {
    kind,
    model,
    timezone: data.timezone,
    tzAbbr: data.timezone_abbreviation,
    utcOffsetSeconds: data.utc_offset_seconds ?? 0,
    generatedAt: new Date().toISOString(),
    time: h.time,
    series,
  };
}

// Past weather for any date range from the ERA5 reanalysis archive (ECMWF),
// which goes back to 1940 and is filled up to about yesterday.
export async function getArchiveHourly(place, { start, end, signal }) {
  const params = new URLSearchParams({
    latitude: place.latitude.toFixed(4),
    longitude: place.longitude.toFixed(4),
    start_date: start,
    end_date: end,
    hourly: Object.values(FIELD_MAP).join(','),
    timezone: 'auto',
  });
  const data = await getJSON(`${ARCHIVE_URL}?${params}`, signal);
  const h = data.hourly;
  if (!h || !Array.isArray(h.time) || h.time.length === 0) {
    throw new ProviderError('No archived weather data is available for this location and date.');
  }
  const series = {};
  for (const [key, field] of Object.entries(FIELD_MAP)) {
    series[key] = Array.isArray(h[field]) ? h[field].map(v => (v == null ? null : Number(v))) : h.time.map(() => null);
  }
  return {
    kind: 'archive',
    model: 'era5',
    timezone: data.timezone,
    tzAbbr: data.timezone_abbreviation,
    utcOffsetSeconds: data.utc_offset_seconds ?? 0,
    generatedAt: new Date().toISOString(),
    time: h.time,
    series,
  };
}
