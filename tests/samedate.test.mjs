import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays, dateIn, sameDateYears, windowFor, todayIn, sameDateDaily, sameDateHourly, sameDateSummary } from '../js/analytics.js';

function make(start, days, f) {
  const time = [], t = [], h = [], p = [];
  for (let d = 0; d < days; d++) for (let hr = 0; hr < 24; hr++) {
    time.push(`${addDays(start, d)}T${String(hr).padStart(2, '0')}:00`);
    const v = f(d, hr); t.push(v.t); h.push(v.h); p.push(v.p);
  }
  return { time, series: { temperature: t, humidity: h, precipitation: p } };
}

test('years: last three in which the date is already over', () => {
  assert.deepEqual(sameDateYears(7, 15, '2026-12-21'), [2024, 2025, 2026]);
  assert.deepEqual(sameDateYears(12, 30, '2026-12-21'), [2023, 2024, 2025]);
  assert.deepEqual(sameDateYears(12, 21, '2026-12-21'), [2023, 2024, 2025]); // today is not over yet
  assert.deepEqual(sameDateYears(12, 20, '2026-12-21'), [2024, 2025, 2026]);
});

test('window ends on and includes the chosen date', () => {
  assert.deepEqual(windowFor(2025, 7, 15, 15), { start: '2025-07-01', end: '2025-07-15' });
  assert.deepEqual(windowFor(2025, 7, 15, 30), { start: '2025-06-16', end: '2025-07-15' });
  assert.deepEqual(windowFor(2024, 3, 1, 15), { start: '2024-02-16', end: '2024-03-01' });
});

test('Feb 29 falls back to Feb 28 in common years', () => {
  assert.equal(dateIn(2024, 2, 29), '2024-02-29');
  assert.equal(dateIn(2025, 2, 29), '2025-02-28');
});

test('todayIn uses the place time zone', () => {
  const now = new Date(Date.UTC(2026, 11, 21, 1, 0));
  assert.equal(todayIn('America/Los_Angeles', now), '2026-12-20');
  assert.equal(todayIn('Asia/Tehran', now), '2026-12-21');
  assert.equal(todayIn('Not/AZone', now), '2026-12-21');
});

function sd(days) {
  const years = [2024, 2025, 2026].map((year, yi) => {
    const w = windowFor(year, 7, 15, days);
    return { year, startDate: w.start, endDate: w.end,
      data: make(w.start, days, (d, hr) => ({ t: 10 * (yi + 1), h: 50, p: d === days - 1 && hr === 0 ? yi + 1 : 0 })) };
  });
  return { days, years };
}

test('daily rows align the years by date and average them', () => {
  const rows = sameDateDaily(sd(15));
  assert.equal(rows.length, 15);
  assert.equal(rows.at(-1).offset, 0);
  assert.equal(rows.at(-1).date, '2026-07-15');
  assert.equal(rows[0].date, '2026-07-01');
  assert.equal(rows.at(-1).byYear[2024].temperature, 10);
  assert.equal(rows.at(-1).avg.temperature, 20);
  assert.equal(rows.at(-1).avg.precipitation, 2); // (1+2+3)/3
  assert.equal(rows[0].avg.precipitation, 0);
});

test('hourly profile averages the three years', () => {
  const rows = sameDateHourly(sd(15));
  assert.equal(rows.length, 24);
  assert.equal(rows[5].avg.temperature, 20);
  assert.equal(rows[5].count, 45);
});

test('summary pools all days and averages per-window totals', () => {
  const s = sameDateSummary(sd(15));
  assert.equal(s.temperature.avg, 20);
  assert.equal(s.days, 45);
  assert.equal(s.precipitation.totalPerWindow, 2);
  assert.equal(s.precipitation.wetDaysPerWindow, 1);
  assert.deepEqual(s.perYear.map(p => p.s.temperature.avg), [10, 20, 30]);
});
