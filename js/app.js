import { METRICS, metricByKey, unitOf, convert, decimalsOf, format } from './metrics.js';
import { getHistory, getForecast, MODELS, SOURCE } from './weather-service.js';
import { dailyAggregate, hourOfDayProfile, periodSummary, isEmpty, fromHour, localHour } from './analytics.js';
import { initSearch, placeLabel, flag } from './search.js';
import { drawChart, clearChart } from './charts.js';
import * as store from './store.js';

const $ = id => document.getElementById(id);

const STARTERS = [
  { name: 'New York', admin1: 'New York', country: 'United States', countryCode: 'US', latitude: 40.71427, longitude: -74.00597, timezone: 'America/New_York', elevation: 10 },
  { name: 'London', admin1: 'England', country: 'United Kingdom', countryCode: 'GB', latitude: 51.50853, longitude: -0.12574, timezone: 'Europe/London', elevation: 25 },
  { name: 'Tehran', admin1: 'Tehran', country: 'Iran', countryCode: 'IR', latitude: 35.69439, longitude: 51.42151, timezone: 'Asia/Tehran', elevation: 1191 },
  { name: 'Tokyo', admin1: 'Tokyo', country: 'Japan', countryCode: 'JP', latitude: 35.6895, longitude: 139.69171, timezone: 'Asia/Tokyo', elevation: 44 },
  { name: 'Sydney', admin1: 'New South Wales', country: 'Australia', countryCode: 'AU', latitude: -33.86785, longitude: 151.20732, timezone: 'Australia/Sydney', elevation: 58 },
  { name: 'São Paulo', admin1: 'São Paulo', country: 'Brazil', countryCode: 'BR', latitude: -23.5475, longitude: -46.63611, timezone: 'America/Sao_Paulo', elevation: 769 },
];

const saved = store.load();
const state = {
  place: saved.place || null,
  recents: Array.isArray(saved.recents) ? saved.recents : [],
  units: { temperature: 'metric', other: 'metric', ...(saved.units || {}) },
  model: MODELS.some(m => m.id === saved.model) ? saved.model : 'best_match',
  mode: saved.mode === 'forecast' ? 'forecast' : 'history',
  period: saved.period === 30 ? 30 : 15,
  view: saved.view === 'hourly' ? 'hourly' : 'daily',
  metric: metricByKey[saved.metric] ? saved.metric : 'temperature',
};

// Fetched data, kept apart by kind so history and forecast never mix.
const data = {
  history: { status: 'idle', value: null, error: null, key: '', at: 0 },
  forecast: { status: 'idle', value: null, error: null, key: '', at: 0 },
};
let ctrl = null;

function persist() {
  const { place, recents, units, model, mode, period, view, metric } = state;
  store.save({ place, recents, units, model, mode, period, view, metric });
}

/* ---------- Formatting ---------- */

const dayFmt = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const dayShort = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', timeZone: 'UTC' });
const dateFmt = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' });
const hourFmt = new Intl.DateTimeFormat(undefined, { hour: 'numeric', timeZone: 'UTC' });
const hmFmt = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' });

// Times from the provider are the location's local wall-clock time; parsing
// them as UTC and formatting in UTC shows them unchanged.
const asUTC = s => new Date((s.length === 10 ? s + 'T00:00' : s) + 'Z');
const fmtDay = d => dayFmt.format(asUTC(d));
const fmtDate = d => dateFmt.format(asUTC(d));
const fmtHour = h => hourFmt.format(new Date(Date.UTC(2000, 0, 1, h)));
const fmtHM = h => hmFmt.format(new Date(Date.UTC(2000, 0, 1, h)));

function coord(lat, lon) {
  const a = `${Math.abs(lat).toFixed(2)}°${lat >= 0 ? 'N' : 'S'}`;
  const b = `${Math.abs(lon).toFixed(2)}°${lon >= 0 ? 'E' : 'W'}`;
  return `${a}, ${b}`;
}

const placeKey = p => `${p.latitude.toFixed(3)},${p.longitude.toFixed(3)}`;

/* ---------- Controls ---------- */

function syncSegs() {
  document.querySelectorAll('.seg[data-state]').forEach(seg => {
    const cur = String(state[seg.dataset.state]);
    seg.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.value === cur)));
  });
  document.querySelectorAll('.seg[data-setting]').forEach(seg => {
    const cur = state.units[seg.dataset.setting];
    seg.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.value === cur)));
  });
  $('period-ctl').hidden = state.mode !== 'history';
  document.body.dataset.mode = state.mode;
  $('model').value = state.model;
  $('model-note').textContent = MODELS.find(m => m.id === state.model)?.note || '';
}

function bindControls() {
  document.querySelectorAll('.seg[data-state]').forEach(seg => {
    seg.addEventListener('click', e => {
      const b = e.target.closest('button');
      if (!b) return;
      const k = seg.dataset.state;
      const v = k === 'period' ? Number(b.dataset.value) : b.dataset.value;
      if (state[k] === v) return;
      state[k] = v;
      persist();
      if (k === 'period') load(); else render();
    });
  });
  document.querySelectorAll('.seg[data-setting]').forEach(seg => {
    seg.addEventListener('click', e => {
      const b = e.target.closest('button');
      if (!b) return;
      state.units[seg.dataset.setting] = b.dataset.value;
      persist();
      render();
    });
  });
  $('model').replaceChildren(...MODELS.map(m => new Option(m.label, m.id)));
  $('model').addEventListener('change', e => {
    state.model = e.target.value;
    persist();
    load();
  });
  $('settings-btn').addEventListener('click', () => {
    const open = $('settings').hidden;
    $('settings').hidden = !open;
    $('settings-btn').setAttribute('aria-expanded', String(open));
  });
  $('retry').addEventListener('click', () => load(true));
  $('starters').replaceChildren(...STARTERS.map(p => chip(p, 'chip')));
}

function chip(p, cls) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = cls;
  b.textContent = `${flag(p.countryCode)} ${p.name}`.trim();
  b.title = [p.name, placeLabel(p)].filter(Boolean).join(', ');
  b.addEventListener('click', () => choosePlace(p));
  return b;
}

function choosePlace(p) {
  const clean = {
    name: p.name, admin1: p.admin1 || '', admin2: p.admin2 || '', country: p.country || '',
    countryCode: p.countryCode || '', latitude: p.latitude, longitude: p.longitude,
    timezone: p.timezone || '', elevation: p.elevation ?? null,
  };
  state.place = clean;
  state.recents = [clean, ...state.recents.filter(r => placeKey(r) !== placeKey(clean))].slice(0, 6);
  persist();
  load();
}

/* ---------- Data ---------- */

async function load(force = false) {
  if (!state.place) { render(); return; }
  ctrl?.abort();
  ctrl = new AbortController();
  const { signal } = ctrl;
  const p = state.place;
  const hKey = `${placeKey(p)}|${state.model}|${state.period}`;
  const fKey = `${placeKey(p)}|${state.model}`;
  const stale = s => force || s.key !== '' && Date.now() - s.at > 30 * 60 * 1000;

  const jobs = [];
  if (data.history.key !== hKey || stale(data.history) || data.history.status === 'error') {
    data.history = { status: 'loading', value: data.history.key === hKey ? data.history.value : null, error: null, key: hKey, at: 0 };
    jobs.push(getHistory(p, { days: state.period, model: state.model, signal })
      .then(v => { data.history = { status: 'ready', value: v, error: null, key: hKey, at: Date.now() }; })
      .catch(err => { if (err.name !== 'AbortError') data.history = { status: 'error', value: null, error: err, key: hKey, at: 0 }; }));
  }
  if (data.forecast.key !== fKey || stale(data.forecast) || data.forecast.status === 'error') {
    data.forecast = { status: 'loading', value: data.forecast.key === fKey ? data.forecast.value : null, error: null, key: fKey, at: 0 };
    jobs.push(getForecast(p, { model: state.model, signal })
      .then(v => { data.forecast = { status: 'ready', value: v, error: null, key: fKey, at: Date.now() }; })
      .catch(err => { if (err.name !== 'AbortError') data.forecast = { status: 'error', value: null, error: err, key: fKey, at: 0 }; }));
  }
  render();
  await Promise.all(jobs);
  if (!signal.aborted) render();
}

/* ---------- Rendering ---------- */

function renderHeader() {
  const p = state.place;
  $('recents').replaceChildren(...state.recents.filter(r => !p || placeKey(r) !== placeKey(p)).map(r => chip(r, 'chip')));
  if (!p) {
    $('place-name').textContent = 'Pick a city';
    $('place-meta').textContent = 'Search above to see its past month and next week.';
    document.title = 'Weather analytics';
    return;
  }
  $('place-name').textContent = p.name;
  const tz = data[state.mode].value?.timezone || p.timezone;
  const bits = [placeLabel(p), coord(p.latitude, p.longitude)];
  if (p.elevation != null) bits.push(`${Math.round(p.elevation)} m`);
  if (tz && tz !== 'auto') bits.push(tz.replace(/_/g, ' '));
  $('place-meta').textContent = `${flag(p.countryCode)} ${bits.filter(Boolean).join(' · ')}`.trim();
  document.title = `${p.name} · Weather analytics`;
}

function tileSub(m, s, scope) {
  const st = s[m.key];
  if (st.avg == null) return 'No data';
  if (m.dailyAgg === 'sum') {
    return `Total ${format(m, st.total, state.units)} · ${s.precipitation.wetDays} wet day${s.precipitation.wetDays === 1 ? '' : 's'}`;
  }
  return `Daily ${format(m, st.min, state.units, false)} to ${format(m, st.max, state.units)}`;
}

function renderTiles(summary, loading) {
  const scope = state.mode === 'history' ? `past ${state.period} days` : 'next 7 days';
  $('tiles').replaceChildren(...METRICS.map(m => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'tile' + (loading && !summary ? ' skeleton' : '');
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-selected', String(state.metric === m.key));
    const label = document.createElement('span');
    label.className = 't-label';
    label.textContent = m.dailyAgg === 'sum' ? `${m.short}, avg per day` : `${m.short}, average`;
    const val = document.createElement('span');
    val.className = 't-value';
    const sub = document.createElement('span');
    sub.className = 't-sub';
    if (summary) {
      val.textContent = format(m, summary[m.key].avg, state.units);
      sub.textContent = tileSub(m, summary, scope);
    } else {
      val.textContent = loading ? '00.0' : '–';
      sub.textContent = loading ? 'Loading…' : '';
    }
    b.append(label, val, sub);
    b.addEventListener('click', () => { state.metric = m.key; persist(); render(); });
    return b;
  }));
}

function buildView(d) {
  const m = metricByKey[state.metric];
  const u = state.units;
  const unit = unitOf(m, u);
  const dec = decimalsOf(m, u);
  const conv = v => (v == null ? null : convert(m, v, u));
  const base = {
    type: m.chart, unit, decimals: dec, forecast: state.mode === 'forecast', seriesLabel: m.short,
    beginAtZero: m.kind === 'precipitation',
    yDecimals: m.kind === 'precipitation' && u.other === 'imperial' ? 2 : (m.kind === 'precipitation' ? 1 : 0),
  };
  const range = `${fmtDate(d.startDate)} to ${fmtDate(d.endDate)}`;
  const what = m.dailyAgg === 'sum' ? `total ${m.label.toLowerCase()}` : `average ${m.label.toLowerCase()}`;

  if (state.view === 'daily') {
    const rows = dailyAggregate(d);
    return {
      ...base,
      title: `Daily ${what}`,
      sub: state.mode === 'history' ? `Past ${state.period} days, ${range}` : `Forecast, ${range}`,
      labels: rows.map(r => r.date),
      values: rows.map(r => conv(r[m.key])),
      tickLabel: i => dayShort.format(asUTC(rows[i].date)),
      tooltipTitle: i => fmtDay(rows[i].date) + (state.mode === 'forecast' && i === 0 ? ' (today)' : ''),
      extraTooltip: i => (rows[i].hours < 24 ? `Based on ${rows[i].hours} hours` : ''),
      table: {
        head: ['Date', ...METRICS.map(x => `${x.short} (${x.dailyAgg === 'sum' ? 'total, ' : 'avg, '}${unitOf(x, u)})`)],
        rows: rows.map(r => [fmtDay(r.date), ...METRICS.map(x => format(x, r[x.key], u, false))]),
      },
    };
  }

  if (state.mode === 'history') {
    const rows = hourOfDayProfile(d);
    return {
      ...base,
      title: `Average ${m.label.toLowerCase()} by hour of day`,
      sub: `Each hour averages that hour across the past ${state.period} days, ${range}`,
      labels: rows.map(r => r.hour),
      values: rows.map(r => conv(r[m.key])),
      tickLabel: i => fmtHour(rows[i].hour),
      tooltipTitle: i => `${fmtHM(rows[i].hour)}, ${state.period}-day average`,
      extraTooltip: i => `${rows[i].count} readings`,
      table: {
        head: ['Hour', ...METRICS.map(x => `${x.short} (avg, ${unitOf(x, u)})`)],
        rows: rows.map(r => [fmtHM(r.hour), ...METRICS.map(x => format(x, r[x.key], u, false))]),
      },
    };
  }

  // Forecast, hourly: from the current local hour onward.
  const fd = fromHour(d, localHour(d.utcOffsetSeconds));
  const t = fd.time;
  const series = fd.series[m.key];
  return {
    ...base,
    title: `Hourly ${m.label.toLowerCase()} forecast`,
    sub: `From now to ${fmtDate(d.endDate)}, local time`,
    labels: t,
    values: series.map(conv),
    tickLabel: i => {
      const h = Number(t[i].slice(11, 13));
      return h === 0 || i === 0 ? dayShort.format(asUTC(t[i])) : fmtHour(h);
    },
    tooltipTitle: i => `${fmtDay(t[i].slice(0, 10))}, ${fmtHM(Number(t[i].slice(11, 13)))}`,
    table: {
      head: ['Time', ...METRICS.map(x => `${x.short} (${unitOf(x, u)})`)],
      rows: t.map((s, i) => [`${dayShort.format(asUTC(s))} ${fmtHM(Number(s.slice(11, 13)))}`,
        ...METRICS.map(x => format(x, fd.series[x.key][i], u, false))]),
    },
  };
}

function renderTable(tbl) {
  const t = $('table');
  t.replaceChildren();
  if (!tbl) return;
  const thead = t.createTHead().insertRow();
  tbl.head.forEach(h => { const th = document.createElement('th'); th.textContent = h; thead.append(th); });
  const body = t.createTBody();
  tbl.rows.forEach(r => {
    const tr = body.insertRow();
    r.forEach(c => { tr.insertCell().textContent = c; });
  });
}

function render() {
  syncSegs();
  renderHeader();
  const hasPlace = !!state.place;
  $('welcome').hidden = hasPlace;
  $('dash').hidden = !hasPlace;
  if (!hasPlace) return;

  const s = data[state.mode];
  const d = s.value;
  const loading = s.status === 'loading';
  const m = metricByKey[state.metric];

  $('badge').textContent = state.mode === 'history' ? 'History' : 'Forecast';
  $('chart-loading').hidden = !loading;
  $('error').hidden = s.status !== 'error';
  if (s.status === 'error') $('error-text').textContent = s.error?.message || 'Something went wrong loading the weather.';

  const modelLabel = MODELS.find(x => x.id === state.model)?.label || state.model;
  $('source-line').replaceChildren(
    'Data: ',
    Object.assign(document.createElement('a'), { href: SOURCE.url, textContent: SOURCE.name, rel: 'noopener' }),
    `, model: ${modelLabel}. Times are local to the selected city.`,
  );

  if (!d) {
    renderTiles(null, loading);
    $('period-line').textContent = loading ? 'Loading weather data…' : '';
    $('chart-title').textContent = m.label;
    $('chart-sub').textContent = '';
    $('chart-empty').hidden = loading;
    $('chart-empty').textContent = s.status === 'error' ? 'No chart until the data loads.' : '';
    clearChart();
    renderTable(null);
    return;
  }

  const summary = periodSummary(dailyAggregate(d));
  renderTiles(summary, loading);
  $('period-line').textContent = state.mode === 'history'
    ? `History: ${fmtDay(d.startDate)} to ${fmtDay(d.endDate)} (${d.timezone}${d.tzAbbr ? `, ${d.tzAbbr}` : ''})`
    : `Forecast: ${fmtDay(d.startDate)} to ${fmtDay(d.endDate)} (${d.timezone}${d.tzAbbr ? `, ${d.tzAbbr}` : ''})`;

  const view = buildView(d);
  $('chart-title').textContent = view.title;
  $('chart-sub').textContent = view.sub;
  renderTable(view.table);

  const empty = isEmpty(d) || view.values.every(v => v == null);
  $('chart-empty').hidden = !empty;
  if (empty) {
    $('chart-empty').textContent = `No ${m.label.toLowerCase()} data is available for this place and period. Try another weather model under Units and model.`;
    clearChart();
    return;
  }
  try {
    drawChart($('chart'), view);
  } catch (err) {
    $('chart-empty').hidden = false;
    $('chart-empty').textContent = 'The chart could not be drawn. The values are in the table below.';
  }
}

/* ---------- Start ---------- */

bindControls();
initSearch({ form: $('search-form'), input: $('search'), list: $('suggestions'), onPick: choosePlace });
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', render);
new MutationObserver(render).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
document.addEventListener('visibilitychange', () => { if (!document.hidden && state.place) load(); });
load();

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
