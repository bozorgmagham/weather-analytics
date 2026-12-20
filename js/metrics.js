// Metric registry.
//
// Every weather variable the app shows is described here once. The provider
// asks for `providerField`, the analytics layer aggregates with `dailyAgg`,
// and the UI draws with `chart`. To add a metric later (wind, pressure, cloud
// cover, UV, dew point, feels-like), add one entry below and the matching
// field name in the provider's FIELD_MAP. Nothing else needs to change.

export const METRICS = [
  {
    key: 'temperature',
    label: 'Temperature',
    short: 'Temp',
    dailyAgg: 'mean',         // daily value = average of the day's hours
    chart: 'line',
    kind: 'temperature',      // which unit converter applies
    decimals: 1,
  },
  {
    key: 'humidity',
    label: 'Relative humidity',
    short: 'Humidity',
    dailyAgg: 'mean',
    chart: 'line',
    kind: 'percent',
    decimals: 0,
  },
  {
    key: 'precipitation',
    label: 'Precipitation',
    short: 'Precip',
    dailyAgg: 'sum',          // daily value = total of the day's hours
    chart: 'bar',
    kind: 'precipitation',
    decimals: 1,
  },
  // Future metrics, ready to switch on once the provider maps them:
  // { key: 'windSpeed', label: 'Wind speed', short: 'Wind', dailyAgg: 'mean', chart: 'line', kind: 'speed', decimals: 1 },
  // { key: 'pressure', label: 'Pressure', short: 'Pressure', dailyAgg: 'mean', chart: 'line', kind: 'pressure', decimals: 0 },
  // { key: 'cloudCover', label: 'Cloud cover', short: 'Cloud', dailyAgg: 'mean', chart: 'line', kind: 'percent', decimals: 0 },
  // { key: 'uvIndex', label: 'UV index', short: 'UV', dailyAgg: 'max', chart: 'bar', kind: 'index', decimals: 1 },
  // { key: 'dewPoint', label: 'Dew point', short: 'Dew pt', dailyAgg: 'mean', chart: 'line', kind: 'temperature', decimals: 1 },
  // { key: 'feelsLike', label: 'Feels like', short: 'Feels', dailyAgg: 'mean', chart: 'line', kind: 'temperature', decimals: 1 },
];

export const metricByKey = Object.fromEntries(METRICS.map(m => [m.key, m]));

// Unit systems. Data is always stored in metric (°C, %, mm) and converted for
// display, so switching units never refetches.
const CONVERTERS = {
  temperature: {
    metric: { unit: '°C', f: v => v },
    imperial: { unit: '°F', f: v => v * 9 / 5 + 32 },
  },
  percent: {
    metric: { unit: '%', f: v => v },
    imperial: { unit: '%', f: v => v },
  },
  precipitation: {
    metric: { unit: 'mm', f: v => v, decimals: 1 },
    imperial: { unit: 'in', f: v => v / 25.4, decimals: 2 },
  },
  speed: {
    metric: { unit: 'km/h', f: v => v },
    imperial: { unit: 'mph', f: v => v / 1.609344 },
  },
  pressure: {
    metric: { unit: 'hPa', f: v => v },
    imperial: { unit: 'inHg', f: v => v * 0.0295300, decimals: 2 },
  },
  index: {
    metric: { unit: '', f: v => v },
    imperial: { unit: '', f: v => v },
  },
};

// units = { temperature: 'metric'|'imperial', precipitation: 'metric'|'imperial' }
function systemFor(metric, units) {
  if (metric.kind === 'temperature') return units.temperature;
  return units.other;
}

export function unitOf(metric, units) {
  return CONVERTERS[metric.kind][systemFor(metric, units)].unit;
}

export function convert(metric, value, units) {
  if (value == null || Number.isNaN(value)) return null;
  return CONVERTERS[metric.kind][systemFor(metric, units)].f(value);
}

export function decimalsOf(metric, units) {
  const c = CONVERTERS[metric.kind][systemFor(metric, units)];
  return c.decimals ?? metric.decimals;
}

export function format(metric, value, units, withUnit = true) {
  const v = convert(metric, value, units);
  if (v == null) return '–';
  const u = unitOf(metric, units);
  const s = v.toFixed(decimalsOf(metric, units));
  if (!withUnit || !u) return s;
  return u === '%' || u.startsWith('°') ? `${s}${u}` : `${s} ${u}`;
}
