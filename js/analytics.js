// Pure functions that turn normalized hourly data into the views the app
// shows. No DOM and no network here, so this file is unit tested.

import { METRICS } from './metrics.js';

// The location's current local date as 'YYYY-MM-DD'.
export function localToday(utcOffsetSeconds, now = Date.now()) {
  return new Date(now + utcOffsetSeconds * 1000).toISOString().slice(0, 10);
}

// The location's current local time as 'YYYY-MM-DDTHH:00'.
export function localHour(utcOffsetSeconds, now = Date.now()) {
  return new Date(now + utcOffsetSeconds * 1000).toISOString().slice(0, 13) + ':00';
}

export function addDays(isoDate, n) {
  const d = new Date(isoDate + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function filterRows(data, keep) {
  const idx = [];
  data.time.forEach((t, i) => { if (keep(t)) idx.push(i); });
  const series = {};
  for (const [k, arr] of Object.entries(data.series)) series[k] = idx.map(i => arr[i]);
  return { ...data, time: idx.map(i => data.time[i]), series };
}

// Keep hours from (today - days) up to the end of yesterday.
export function trimHistory(data, today, days) {
  const start = addDays(today, -days);
  const out = filterRows(data, t => t.slice(0, 10) >= start && t.slice(0, 10) < today);
  return { ...out, startDate: start, endDate: addDays(today, -1), days };
}

// Keep today and the six days after it.
export function trimForecast(data, today) {
  const end = addDays(today, 6);
  const out = filterRows(data, t => t.slice(0, 10) >= today && t.slice(0, 10) <= end);
  return { ...out, startDate: today, endDate: end, days: 7 };
}

// Hours of a forecast from the current local hour onward.
export function fromHour(data, hourIso) {
  return filterRows(data, t => t >= hourIso);
}

function mean(values) {
  let s = 0, n = 0;
  for (const v of values) if (v != null && !Number.isNaN(v)) { s += v; n++; }
  return n ? s / n : null;
}

function sum(values) {
  let s = 0, n = 0;
  for (const v of values) if (v != null && !Number.isNaN(v)) { s += v; n++; }
  return n ? s : null;
}

function max(values) {
  let m = null;
  for (const v of values) if (v != null && !Number.isNaN(v) && (m == null || v > m)) m = v;
  return m;
}

const AGG = { mean, sum, max };

// One row per local date: { date, hours, temperature, humidity, precipitation }.
// A day with fewer than `minHours` valid hours for a metric gets null for it,
// so a half day never passes for a full one.
export function dailyAggregate(data, { minHours = 18 } = {}) {
  const byDate = new Map();
  data.time.forEach((t, i) => {
    const d = t.slice(0, 10);
    if (!byDate.has(d)) byDate.set(d, []);
    byDate.get(d).push(i);
  });
  const rows = [];
  for (const [date, idx] of byDate) {
    const row = { date, hours: idx.length };
    for (const m of METRICS) {
      const vals = idx.map(i => data.series[m.key]?.[i]).filter(v => v != null);
      row[m.key] = vals.length >= Math.min(minHours, idx.length) && vals.length > 0 ? AGG[m.dailyAgg](vals) : null;
    }
    rows.push(row);
  }
  return rows;
}

// 24 rows, one per hour of day: { hour, count, temperature, humidity, precipitation }.
// Each value is the mean of that hour's observations across the whole period.
export function hourOfDayProfile(data) {
  const buckets = Array.from({ length: 24 }, () => ({}));
  data.time.forEach((t, i) => {
    const h = Number(t.slice(11, 13));
    for (const m of METRICS) {
      (buckets[h][m.key] ||= []).push(data.series[m.key]?.[i]);
    }
  });
  return buckets.map((b, hour) => {
    const row = { hour, count: 0 };
    for (const m of METRICS) {
      const vals = (b[m.key] || []).filter(v => v != null);
      row[m.key] = mean(vals);
      row.count = Math.max(row.count, vals.length);
    }
    return row;
  });
}

// Headline figures for a period, from its daily rows:
// temperature and humidity = mean of daily means, precipitation = mean daily
// total, plus the period's total precipitation and wettest day.
export function periodSummary(daily) {
  const out = { days: daily.length };
  for (const m of METRICS) {
    const vals = daily.map(r => r[m.key]).filter(v => v != null);
    out[m.key] = { avg: mean(vals), min: vals.length ? Math.min(...vals) : null, max: max(vals), n: vals.length };
    if (m.dailyAgg === 'sum') out[m.key].total = sum(vals);
  }
  const wet = daily.filter(r => r.precipitation != null && r.precipitation >= 0.1);
  out.precipitation.wetDays = wet.length;
  return out;
}

// True when every value of every metric is missing.
export function isEmpty(data) {
  return !data.time.length || METRICS.every(m => (data.series[m.key] || []).every(v => v == null));
}
