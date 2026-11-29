(() => {
  const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  const shortDay = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const escape = value => String(value).replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[character]));
  const dateLabel = (date, formatter = day) => formatter.format(new Date(date));
  const areaLabel = value => value.toFixed(2);
  const changeLabel = value => {
    const magnitude = areaLabel(Math.abs(value));
    return `${magnitude === '0.00' ? '' : value < 0 ? '−' : '+'}${magnitude}`;
  };

  function heading(id, title, closeId) {
    return `<h3><span>${escape(title)}</span>${closeId ? `
      <button type="button" class="x" id="${escape(closeId)}" aria-label="Close site" title="Close site">×</button>` : ''}
      <button type="button" class="x" data-hide="${escape(id)}" aria-label="Hide this board" title="Hide this board">–</button></h3>`;
  }

  function endpoints(selected) {
    return selected.length ? [Math.min(...selected), Math.max(...selected)] : [];
  }

  function comparison(areas, dates, selected) {
    const [first, last] = endpoints(selected);
    if (first === undefined) return 'Select an acquisition in the site chart.';
    if (first !== last) {
      return `Comparing ${dates[first]} with ${dates[last]}: ${changeLabel(areas[last] - areas[first])} km² of water.`;
    }
    const previous = first > 0 ? `, ${changeLabel(areas[first] - areas[first - 1])} km² since ${dates[first - 1]}` : '';
    return `${dates[first]}: ${areaLabel(areas[first])} km² of water${previous}.`;
  }

  function areaChart(id, label, dates, areas, selected, colors, interactive) {
    if (!areas.length) return '';
    const width = 320;
    const height = 110;
    const minimum = Math.min(...areas);
    const maximum = Math.max(...areas);
    const x = index => 8 + index / Math.max(1, areas.length - 1) * (width - 16);
    const y = value => maximum === minimum ? height / 2 : height - 16 - (value - minimum) / (maximum - minimum) * (height - 32);
    const path = areas.map((value, index) => `${index ? 'L' : 'M'}${x(index).toFixed(1)} ${y(value).toFixed(1)}`).join('');
    const tabIndex = selected.at(-1) ?? 0;
    const dots = areas.map((value, index) => {
      const pressed = selected.includes(index);
      const pointLabel = `${dateLabel(dates[index])} · ${areaLabel(value)} km²`;
      const keyboard = interactive ? ` role="button" tabindex="${index === tabIndex ? 0 : -1}" aria-pressed="${pressed}" aria-label="${escape(pointLabel)}"` : '';
      const color = colors?.[index] ?? (pressed ? '#c9f562' : '#e9eef6');
      return `<circle data-i="${index}" cx="${x(index).toFixed(1)}" cy="${y(value).toFixed(1)}" r="${pressed ? 4.5 : 2.6}" fill="${escape(color)}"${keyboard}><title>${escape(pointLabel)}</title></circle>`;
    }).join('');
    return `<svg class="case-water-chart" id="${escape(id)}" viewBox="0 0 ${width} ${height}" role="${interactive ? 'group' : 'img'}" aria-label="${escape(label)}">
      <path d="${path}" fill="none" stroke="#33d6c2" stroke-width="1.6"/>
      ${dots}<text x="8" y="11" font-size="10" fill="#8d96a5">${maximum.toFixed(1)} km²</text>
      <text x="8" y="${height - 3}" font-size="10" fill="#8d96a5">${minimum.toFixed(1)} km² · ${escape(dates[0].slice(5))} to ${escape(dates.at(-1).slice(5))}</text></svg>`;
  }

  function bindChart(chart, onDate) {
    const choose = (point, event) => onDate(Number(point.dataset.i), event.shiftKey || event.ctrlKey || event.metaKey);
    chart.addEventListener('click', event => {
      const point = event.target.closest('[data-i]');
      if (point) choose(point, event);
    });
    chart.addEventListener('keydown', event => {
      const point = event.target.closest('[data-i]');
      if (!point) return;
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        choose(point, event);
        return;
      }
      const direction = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
      if (!direction) return;
      event.preventDefault();
      const next = chart.querySelector(`[data-i="${Number(point.dataset.i) + direction}"]`);
      if (next) {
        chart.querySelector('[tabindex="0"]')?.setAttribute('tabindex', '-1');
        next.setAttribute('tabindex', '0');
        next.focus();
      }
    });
  }

  function renderSite(host, {
    id, title, name, chartLabel, dates, areas, selected = [], colors, onDate, onClose,
    chartId = `${id}-chart`, closeId = `${id}-close`, nameHeading = false, controls = [], legend = [], note, extra = '',
  }) {
    const active = host.contains(document.activeElement) ? document.activeElement : null;
    const nameTag = nameHeading ? 'h1' : 'span';
    host.innerHTML = heading(id, title, onClose ? closeId : '') + `<${nameTag} class="big case-water-name">${escape(name)}</${nameTag}>
      ${areaChart(chartId, chartLabel, dates, areas, selected, colors, Boolean(onDate))}
      <p class="case-water-note">${escape(note ?? comparison(areas, dates, selected))}</p>
      ${controls.length ? `<div class="ctl">${controls.map(({ id: control, label, pressed }) =>
        `<button type="button" id="${escape(control)}"${pressed === undefined ? '' : ` aria-pressed="${Boolean(pressed)}"`}>${escape(label)}</button>`).join('')}</div>` : ''}
      ${legend.length ? `<div class="lg case-water-legend">${legend.map(([label, color]) =>
        `<div><i class="dot" style="background:${escape(color)}"></i>${escape(label)}</div>`).join('')}</div>` : ''}${extra}`;

    const chart = host.querySelector('.case-water-chart');
    if (onClose) host.querySelector(`#${CSS.escape(closeId)}`).onclick = onClose;
    if (chart && onDate) bindChart(chart, onDate);
    for (const control of controls) host.querySelector(`#${CSS.escape(control.id)}`).onclick = control.onClick;
    if (active?.dataset.i !== undefined) {
      const point = chart?.querySelector(`[data-i="${Number(active.dataset.i)}"]`);
      if (point) {
        chart.querySelector('[tabindex="0"]')?.setAttribute('tabindex', '-1');
        point.setAttribute('tabindex', '0');
        point.focus({ preventScroll: true });
      }
    } else if (active?.id) {
      host.querySelector(`#${CSS.escape(active.id)}`)?.focus({ preventScroll: true });
    }
  }

  function kpi(value, label) {
    return `<div><b>${escape(value)}</b><span>${escape(label)}</span></div>`;
  }

  function renderChanges(host, { id, title, dates, areas, selected = [], sensor = 'satellite', note, extra = '' }) {
    const [first, last] = endpoints(selected);
    const header = heading(id, title);
    if (first === undefined) {
      host.innerHTML = header + `<p class="note">${escape(note ?? 'Select an acquisition in the site chart.')}</p>${extra}`;
      return;
    }
    if (first === last) {
      host.innerHTML = header + `<div class="kpis">${kpi(areaLabel(areas[last]), 'Water area (km²)')}</div>
        <div class="row"><span>Scene</span><b>${escape(dateLabel(dates[last]))}</b></div>
        <div class="note">${escape(note ?? 'Select two dates to compare water area.')}</div>${extra}`;
      return;
    }
    host.innerHTML = header + `<div class="kpis">${kpi(areaLabel(areas[first]), 'First area (km²)')}${kpi(areaLabel(areas[last]), 'Last area (km²)')}${kpi(changeLabel(areas[last] - areas[first]), 'Net change (km²)')}</div>
      <div class="row"><span>Compared scenes</span><b>${escape(dateLabel(dates[first], shortDay))} to ${escape(dateLabel(dates[last]))}</b></div>
      <div class="note">${escape(note ?? `First and last of ${selected.length} selected ${sensor} scenes.`)}</div>${extra}`;
  }

  function renderSources(host, { id, title, credit = 'Copernicus', sensor, product, description, dates, selected = [], details = '', extra = '' }) {
    const [first, last] = endpoints(selected);
    const detailsOpen = host.querySelector('details')?.open ? ' open' : '';
    const range = first !== last ? [[first, 'First selected'], [last, 'Last selected']] : [[first, 'Selected scene']];
    host.innerHTML = heading(id, title) + `<div class="srcm">
      <div class="sl">${escape(credit)} <b>${escape(sensor)}</b> ${escape(product)}</div>
      <div class="note">${escape(description)}</div>
      <div class="pass">${range.map(([index, label]) => `<div><span>${label}</span><b>${index === undefined ? 'None' : escape(dateLabel(dates[index]))}</b></div>`).join('')}</div></div>
      ${details ? `<details${detailsOpen}><summary>Other sources</summary>${details}</details>` : ''}${extra}`;
  }

  window.caseWaterBoards = { renderSite, renderChanges, renderSources };
})();
