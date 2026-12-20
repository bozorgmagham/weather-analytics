import { test } from 'node:test';
import assert from 'node:assert/strict';
import { localToday, addDays, trimHistory, trimForecast, dailyAggregate, hourOfDayProfile, periodSummary, isEmpty, fromHour } from '../js/analytics.js';
import { metricByKey, convert, format } from '../js/metrics.js';

// Build N days of hourly data starting at `start`, value(dayIndex, hour).
function make(start, days, f) {
  const time = [], t = [], h = [], p = [];
  for (let d = 0; d < days; d++) for (let hr = 0; hr < 24; hr++) {
    time.push(`${addDays(start, d)}T${String(hr).padStart(2, '0')}:00`);
    const v = f(d, hr);
    t.push(v.t); h.push(v.h); p.push(v.p);
  }
  return { time, series: { temperature: t, humidity: h, precipitation: p }, utcOffsetSeconds: 0 };
}

test('localToday uses the location offset', () => {
  const now = Date.UTC(2026, 11, 20, 23, 0);
  assert.equal(localToday(0, now), '2026-12-20');
  assert.equal(localToday(3.5 * 3600, now), '2026-12-21');
  assert.equal(localToday(-8 * 3600, now), '2026-12-20');
});

test('trimHistory keeps exactly the previous N full days, never today', () => {
  const raw = make('2026-11-20', 31, () => ({ t: 1, h: 50, p: 0 }));
  const h15 = trimHistory(raw, '2026-12-20', 15);
  const days = new Set(h15.time.map(s => s.slice(0, 10)));
  assert.equal(days.size, 15);
  assert.equal(h15.startDate, '2026-12-05');
  assert.equal(h15.endDate, '2026-12-19');
  assert.ok(!days.has('2026-12-20'));
  assert.equal(h15.time.length, 15 * 24);
  const h30 = trimHistory(raw, '2026-12-20', 30);
  assert.equal(new Set(h30.time.map(s => s.slice(0, 10))).size, 30);
});

test('trimForecast keeps today plus six days', () => {
  const raw = make('2026-12-20', 8, () => ({ t: 1, h: 50, p: 0 }));
  const f = trimForecast(raw, '2026-12-20');
  assert.equal(new Set(f.time.map(s => s.slice(0, 10))).size, 7);
  assert.equal(f.endDate, '2026-12-26');
});

test('dailyAggregate averages temperature and humidity, sums precipitation', () => {
  const raw = make('2026-12-01', 2, (d, hr) => ({ t: d * 10 + (hr < 12 ? 0 : 2), h: 40 + d, p: hr === 5 ? 1.5 : hr === 6 ? 0.5 : 0 }));
  const rows = dailyAggregate(raw);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].temperature, 1);
  assert.equal(rows[1].temperature, 11);
  assert.equal(rows[1].humidity, 41);
  assert.equal(rows[0].precipitation, 2);
});

test('dailyAggregate ignores nulls and blanks days with too little data', () => {
  const raw = make('2026-12-01', 2, (d, hr) => ({ t: d === 1 && hr > 5 ? null : 4, h: 50, p: null }));
  const rows = dailyAggregate(raw);
  assert.equal(rows[0].temperature, 4);
  assert.equal(rows[1].temperature, null);
  assert.equal(rows[0].precipitation, null);
});

test('hourOfDayProfile averages each clock hour across the period', () => {
  const raw = make('2026-12-01', 3, (d, hr) => ({ t: hr === 9 ? [3, 6, 9][d] : 0, h: 50, p: hr === 9 ? 0.3 : 0 }));
  const prof = hourOfDayProfile(raw);
  assert.equal(prof.length, 24);
  assert.equal(prof[9].temperature, 6);
  assert.equal(prof[9].count, 3);
  assert.ok(Math.abs(prof[9].precipitation - 0.3) < 1e-9);
  assert.equal(prof[10].temperature, 0);
});

test('periodSummary gives mean of daily values and precipitation totals', () => {
  const s = periodSummary([
    { date: 'a', temperature: 10, humidity: 60, precipitation: 0 },
    { date: 'b', temperature: 20, humidity: 80, precipitation: 3 },
  ]);
  assert.equal(s.temperature.avg, 15);
  assert.equal(s.humidity.avg, 70);
  assert.equal(s.precipitation.avg, 1.5);
  assert.equal(s.precipitation.total, 3);
  assert.equal(s.precipitation.wetDays, 1);
});

test('fromHour drops past hours; isEmpty detects all-null data', () => {
  const raw = make('2026-12-20', 1, () => ({ t: null, h: null, p: null }));
  assert.ok(isEmpty(raw));
  assert.equal(fromHour(raw, '2026-12-20T15:00').time.length, 9);
});

test('unit conversion', () => {
  const u = { temperature: 'imperial', other: 'imperial' };
  assert.equal(convert(metricByKey.temperature, 0, u), 32);
  assert.equal(format(metricByKey.temperature, 100, u), '212.0°F');
  assert.equal(format(metricByKey.precipitation, 25.4, u), '1.00 in');
  assert.equal(format(metricByKey.humidity, 55.4, u), '55%');
  assert.equal(format(metricByKey.temperature, null, u), '–');
});
