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

/* ---------- Same date, past 3 years ---------- */

const isLeap = y => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
const pad = n => String(n).padStart(2, '0');

// Today's date in an IANA time zone, 'YYYY-MM-DD' (falls back to UTC).
export function todayIn(timeZone, now = new Date()) {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

// The date for month/day in a year; Feb 29 becomes Feb 28 in common years.
export function dateIn(year, month, day) {
  const d = month === 2 && day === 29 && !isLeap(year) ? 28 : day;
  return `${year}-${pad(month)}-${pad(d)}`;
}

// The last three years in which month/day is already over (before `today`).
export function sameDateYears(month, day, today) {
  const y = Number(today.slice(0, 4));
  const last = dateIn(y, month, day) < today ? y : y - 1;
  return [last - 2, last - 1, last];
}

// The `days` days ending on (and including) month/day of `year`.
export function windowFor(year, month, day, days) {
  const end = dateIn(year, month, day);
  return { start: addDays(end, -(days - 1)), end };
}

// Daily rows per year, aligned by position from the chosen date, plus their
// average: { rows: [{ offset, label (MM-DD of the latest year), byYear: {year: row}, avg: {metric: v} }] }
export function sameDateDaily(sd) {
  const perYear = sd.years.map(y => ({ year: y.year, rows: dailyAggregate(y.data) }));
  const n = sd.days;
  const latest = sd.years[sd.years.length - 1];
  const rows = [];
  for (let k = 0; k < n; k++) {
    const offset = k - (n - 1);  // -(n-1) .. 0, 0 = the chosen date
    const byYear = {};
    for (const py of perYear) {
      const end = sd.years.find(y => y.year === py.year).endDate;
      const date = addDays(end, offset);
      byYear[py.year] = py.rows.find(r => r.date === date) || null;
    }
    const avg = {};
    for (const m of METRICS) avg[m.key] = mean(Object.values(byYear).map(r => r?.[m.key] ?? null));
    rows.push({ offset, date: addDays(latest.endDate, offset), byYear, avg });
  }
  return rows;
}

// Hour-of-day profile per year, and the 3-year average of each hour.
export function sameDateHourly(sd) {
  const perYear = Object.fromEntries(sd.years.map(y => [y.year, hourOfDayProfile(y.data)]));
  return Array.from({ length: 24 }, (_, hour) => {
    const byYear = Object.fromEntries(sd.years.map(y => [y.year, perYear[y.year][hour]]));
    const avg = {};
    for (const m of METRICS) avg[m.key] = mean(Object.values(byYear).map(r => r[m.key]));
    const count = Object.values(byYear).reduce((a, r) => a + r.count, 0);
    return { hour, byYear, avg, count };
  });
}

// Headline figures: every day of every year pooled (so temperature and
// humidity are 3-year means and precipitation is the mean daily total),
// plus each year's own summary and the average total per window.
export function sameDateSummary(sd) {
  const perYear = sd.years.map(y => ({ year: y.year, s: periodSummary(dailyAggregate(y.data)) }));
  const all = periodSummary(sd.years.flatMap(y => dailyAggregate(y.data)));
  const totals = perYear.map(p => p.s.precipitation.total).filter(v => v != null);
  all.precipitation.totalPerWindow = totals.length ? totals.reduce((a, b) => a + b, 0) / totals.length : null;
  all.precipitation.wetDaysPerWindow = perYear.length ? perYear.reduce((a, p) => a + p.s.precipitation.wetDays, 0) / perYear.length : 0;
  all.perYear = perYear;
  return all;
}
