// Thin wrapper over Chart.js (loaded as a global from vendor/).

let chart = null;

// Resolve a CSS custom property (which may use light-dark()) to rgb().
function cssVar(name) {
  const probe = document.createElement('span');
  probe.style.color = `var(${name})`;
  probe.style.display = 'none';
  document.body.append(probe);
  const c = getComputedStyle(probe).color;
  probe.remove();
  return c;
}

function alpha(color, a) {
  const m = /rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/.exec(color);
  return m ? `rgba(${m[1]},${m[2]},${m[3]},${a})` : color;
}

// spec: { type: 'line'|'bar', labels, values, seriesLabel, unit, decimals,
//         forecast: bool, tickLabel(i), tooltipTitle(i), beginAtZero, extraTooltip(i) }
export function drawChart(canvas, spec) {
  const Chart = window.Chart;
  if (!Chart) throw new Error('Chart library failed to load.');
  const color = cssVar(spec.forecast ? '--fc' : '--hist') || (spec.forecast ? '#d9541e' : '#0b6e75');
  const ink = cssVar('--dim') || '#5a6b77';
  const grid = cssVar('--line') || '#dde5ea';
  const many = spec.values.length > 60;

  const dataset = {
    label: spec.seriesLabel,
    data: spec.values,
    borderColor: color,
    backgroundColor: spec.type === 'bar' ? alpha(color, 0.75) : alpha(color, 0.12),
    hoverBackgroundColor: color,
    borderWidth: spec.type === 'bar' ? 0 : 2.5,
    borderDash: spec.forecast && spec.type === 'line' ? [7, 4] : [],
    pointRadius: spec.type === 'line' ? (many ? 0 : 3) : 0,
    pointHoverRadius: 5,
    pointBackgroundColor: color,
    tension: 0.3,
    fill: spec.type === 'line',
    spanGaps: false,
    borderRadius: 3,
    maxBarThickness: 28,
  };

  const options = {
    responsive: true,
    maintainAspectRatio: false,
    animation: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? false : { duration: 250 },
    interaction: { mode: 'index', intersect: false },
    plugins: {
      legend: { display: false },
      tooltip: {
        displayColors: false,
        padding: 10,
        titleFont: { weight: '600' },
        callbacks: {
          title: items => (items.length ? spec.tooltipTitle(items[0].dataIndex) : ''),
          label: item => {
            const v = item.raw;
            if (v == null) return 'No data';
            return `${spec.seriesLabel}: ${v.toFixed(spec.decimals)}${spec.unit === '%' || spec.unit.startsWith('°') ? '' : ' '}${spec.unit}`;
          },
          afterLabel: item => (spec.extraTooltip ? spec.extraTooltip(item.dataIndex) : ''),
        },
      },
    },
    scales: {
      x: {
        grid: { display: false },
        ticks: {
          color: ink,
          autoSkip: true,
          maxRotation: 0,
          autoSkipPadding: 10,
          callback: (_, i) => spec.tickLabel(i),
        },
      },
      y: {
        beginAtZero: !!spec.beginAtZero,
        suggestedMax: spec.suggestedMax,
        grid: { color: grid },
        border: { display: false },
        ticks: { color: ink, callback: v => `${Number(Number(v).toFixed(3))}${spec.unit === '%' || spec.unit.startsWith('°') ? spec.unit : ''}` },
        title: { display: !(spec.unit === '%' || spec.unit.startsWith('°')), text: spec.unit, color: ink },
      },
    },
  };

  if (chart) chart.destroy();
  chart = new Chart(canvas, { type: spec.type, data: { labels: spec.labels, datasets: [dataset] }, options });
  return chart;
}

export function clearChart() {
  if (chart) { chart.destroy(); chart = null; }
}
