# Weather analytics

A web app (installable on iPhone as a Home Screen app) for exploring the past 15 or 30 days and the next 7 days of temperature, relative humidity and precipitation for any city in the world.

- Data: [Open-Meteo](https://open-meteo.com/) (free, no key), with a choice of model: best match, ECMWF IFS or NOAA GFS.
- History: the previous 15 or 30 complete days in the city's own time zone (hourly model analysis). Daily view and 24-hour average profile.
- Forecast: today plus 6 days, daily or hourly. Always drawn in the forecast colour with a dashed line.
- Same date, past 3 years: pick a month and day; see the 15 or 30 days ending on that date in each of the last three years (ERA5 archive), each year and the 3-year average, daily or by hour of day.
- °C/°F and mm/in, remembered on the device.

## Layout

| File | Role |
| --- | --- |
| `js/metrics.js` | Metric registry and unit conversion. Add new metrics here. |
| `js/providers/openmeteo.js` | Open-Meteo calls, normalized output. Replace this to change API. |
| `js/weather-service.js` | The only data entry point the UI uses. |
| `js/analytics.js` | Pure aggregation (daily, hour-of-day, summaries). Unit tested. |
| `js/app.js`, `js/search.js`, `js/charts.js` | UI, city autocomplete, Chart.js wrapper. |
| `sw.js`, `manifest.webmanifest`, `icons/` | Home Screen app and offline support. |

## Run

No build step. Serve the folder over HTTP: `npm start` then open http://localhost:8080. Tests: `npm test`.

## Adding a metric

Uncomment (or add) its entry in `METRICS` in `js/metrics.js` and the matching Open-Meteo variable in `FIELD_MAP` in `js/providers/openmeteo.js`.
