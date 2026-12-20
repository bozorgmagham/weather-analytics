// City search box with live suggestions (combobox pattern).

import { searchPlaces } from './weather-service.js';

export function placeLabel(p) {
  // Region and country tell apart places with the same name.
  return [p.admin1 && p.admin1 !== p.name ? p.admin1 : '', p.country].filter(Boolean).join(', ');
}

export function flag(cc) {
  if (!cc || cc.length !== 2) return '';
  return String.fromCodePoint(...[...cc.toUpperCase()].map(c => 0x1f1e6 + c.charCodeAt(0) - 65));
}

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

export function initSearch({ form, input, list, onPick }) {
  let results = [];
  let active = -1;
  let timer = 0;
  let ctrl = null;
  let seq = 0;
  let resultsFor = '';

  const close = () => {
    list.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
    active = -1;
  };

  const message = text => {
    list.replaceChildren(el('li', 's-msg', text));
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
  };

  const render = () => {
    list.replaceChildren(...results.map((p, i) => {
      const li = el('li');
      li.id = `sugg-${i}`;
      li.setAttribute('role', 'option');
      li.setAttribute('aria-selected', String(i === active));
      li.append(el('span', 's-name', `${flag(p.countryCode)} ${p.name}`.trim()));
      const extra = [placeLabel(p), p.admin2 && p.admin2 !== p.name ? p.admin2 : ''].filter(Boolean).join(' · ');
      li.append(el('span', 's-sub', extra || `${p.latitude.toFixed(2)}, ${p.longitude.toFixed(2)}`));
      li.addEventListener('pointerdown', e => { e.preventDefault(); pick(i); });
      return li;
    }));
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    if (active >= 0) {
      input.setAttribute('aria-activedescendant', `sugg-${active}`);
      list.children[active]?.scrollIntoView({ block: 'nearest' });
    }
  };

  const pick = i => {
    const p = results[i];
    if (!p) return;
    close();
    input.value = '';
    input.blur();
    onPick(p);
  };

  const run = async q => {
    ctrl?.abort();
    ctrl = new AbortController();
    const mine = ++seq;
    message('Searching…');
    try {
      const r = await searchPlaces(q, { signal: ctrl.signal });
      if (mine !== seq) return;
      results = r;
      resultsFor = q;
      active = r.length ? 0 : -1;
      if (!r.length) message(`No places match “${q}”. Check the spelling or try a nearby city.`);
      else render();
    } catch (err) {
      if (err.name === 'AbortError' || mine !== seq) return;
      results = [];
      message(err.message || 'Search failed. Try again.');
    }
  };

  input.addEventListener('input', () => {
    clearTimeout(timer);
    const q = input.value.trim();
    if (q.length < 2) { ctrl?.abort(); seq++; results = []; close(); return; }
    timer = setTimeout(() => run(q), 250);
  });

  input.addEventListener('keydown', e => {
    if (list.hidden || !results.length) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); active = (active + 1) % results.length; render(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); active = (active - 1 + results.length) % results.length; render(); }
    else if (e.key === 'Escape') { close(); }
  });

  form.addEventListener('submit', e => {
    e.preventDefault();
    if (results.length && active >= 0 && resultsFor === input.value.trim()) pick(active);
    else if (input.value.trim().length >= 2) { clearTimeout(timer); run(input.value.trim()); }
  });

  input.addEventListener('blur', () => setTimeout(close, 150));
}
