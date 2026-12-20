// The only module the UI talks to for data. Swap the provider import to move
// to another weather API; the rest of the app depends on the shapes
// documented in providers/openmeteo.js.

import * as provider from './providers/openmeteo.js';
import { localToday, trimHistory, trimForecast } from './analytics.js';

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
