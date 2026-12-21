// The only module the UI talks to for data. Swap the provider import to move
// to another weather API; the rest of the app depends on the shapes
// documented in providers/openmeteo.js.

import * as provider from './providers/openmeteo.js';
import { localToday, trimHistory, trimForecast, sameDateYears, windowFor, todayIn } from './analytics.js';

export const MODELS = provider.MODELS;
export const ProviderError = provider.ProviderError;
export const SOURCE = { name: 'Open-Meteo', url: 'https://open-meteo.com/' };

export function searchPlaces(query, opts) {
  return provider.searchPlaces(query, opts);
}

// History: the previous `days` complete days, ending yesterday in the
// location's own time zone. Always fetched as 30 days and trimmed, so the
// 15/30 toggle is instant.
export async function getHistory(place, { days, model, signal }) {
  const raw = await provider.getHourly(place, { kind: 'history', days: 30, model, signal });
  const today = localToday(raw.utcOffsetSeconds);
  return trimHistory(raw, today, days);
}

// Forecast: today plus the next six days (rolling 7 days), from the current
// hour onward for the hourly view.
export async function getForecast(place, { model, signal }) {
  const raw = await provider.getHourly(place, { kind: 'forecast', days: 7, model, signal });
  const today = localToday(raw.utcOffsetSeconds);
  return trimForecast(raw, today);
}

export const ARCHIVE_SOURCE = 'ERA5 reanalysis (ECMWF), via Open-Meteo';

// Same date, past 3 years: for a month and day, the `days` days ending on
// that date in each of the last three years where the date is already past.
// Each year's 30-day window is fetched once and trimmed, so the 15/30 toggle
// is instant. Years stay separate; analytics.js averages them.
export async function getSameDate(place, { month, day, days, signal }) {
  const today = todayIn(place.timezone);
  const years = sameDateYears(month, day, today);
  const results = await Promise.all(years.map(async year => {
    const w30 = windowFor(year, month, day, 30);
    const raw = await provider.getArchiveHourly(place, { start: w30.start, end: w30.end, signal });
    const w = windowFor(year, month, day, days);
    const keep = t => t.slice(0, 10) >= w.start && t.slice(0, 10) <= w.end;
    const idx = [];
    raw.time.forEach((t, i) => { if (keep(t)) idx.push(i); });
    const series = {};
    for (const [k, arr] of Object.entries(raw.series)) series[k] = idx.map(i => arr[i]);
    return { year, startDate: w.start, endDate: w.end, data: { ...raw, time: idx.map(i => raw.time[i]), series } };
  }));
  const first = results[0].data;
  return {
    kind: 'samedate', month, day, days, years: results,
    timezone: first.timezone, tzAbbr: first.tzAbbr, utcOffsetSeconds: first.utcOffsetSeconds,
  };
}
