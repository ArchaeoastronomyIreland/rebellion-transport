(function () {
  'use strict';

  const state = {
    records: [],
    summary: null,
    filtered: [],
    sortKey: 'fullName',
    sortDir: 'asc',
    expandedId: null
  };

  const els = {
    stats: document.getElementById('stats-grid'),
    search: document.getElementById('search'),
    custody: document.getElementById('filter-custody'),
    prison: document.getElementById('filter-prison'),
    status: document.getElementById('filter-status'),
    ship: document.getElementById('filter-ship'),
    trial: document.getElementById('filter-trial'),
    spp: document.getElementById('filter-spp'),
    probable: document.getElementById('filter-probable'),
    australia: document.getElementById('filter-australia'),
    review: document.getElementById('filter-review'),
    count: document.getElementById('result-count'),
    body: document.getElementById('records-body'),
    reset: document.getElementById('reset-filters'),
    exportCsv: document.getElementById('export-csv'),
    exportXlsx: document.getElementById('export-xlsx')
  };

  const exportColumns = [
    ['Name', 'fullName'],
    ['Surname', 'surname'],
    ['First name', 'firstName'],
    ['Alias', 'alias'],
    ['Sex', 'sex'],
    ['Age', 'age'],
    ['Crime / reason', 'crimeDescription'],
    ['Sentence', 'sentence'],
    ['Trial place', 'trialPlace'],
    ['Trial date', 'trialDate'],
    ['Document date', 'documentDate'],
    ['Imprisonment place', 'imprisonmentPlace'],
    ['Custody category', 'custodyCategory'],
    ['Custody vessel', 'custodyVessel'],
    ['NAI ship', 'ship'],
    ['Native place', 'nativePlace'],
    ['Arrest place', 'arrestPlace'],
    ['Petitioner', 'petitioner'],
    ['Petitioner relationship', 'petitionerRelationship'],
    ['Reference code', 'referenceCode'],
    ['Reference code 2', 'referenceCode2'],
    ['Transportation status', 'transportationStatus'],
    ['Matched keywords', record => (record.rebelKeywords || []).join('; ')],
    ['Australian match ship', record => record.bestAustralianMatch?.ship || ''],
    ['Australian match title', record => record.bestAustralianMatch?.title || ''],
    ['Australian match confidence', record => record.bestAustralianMatch?.confidence || ''],
    ['Australian match URL', record => record.bestAustralianMatch?.detailsUrl || ''],
    ['Comments', 'comments'],
    ['Source URL', 'sourceUrl']
  ];

  function value(record, getter) {
    if (typeof getter === 'function') return getter(record);
    return record[getter] ?? '';
  }

  function escapeHtml(text) {
    return String(text ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  function csvEscape(text) {
    const s = String(text ?? '');
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  function uniqueOptions(field, records = state.records) {
    return Array.from(new Set(records.map(r => r[field]).filter(Boolean)))
      .sort((a, b) => String(a).localeCompare(String(b)));
  }

  function fillSelect(select, label, options) {
    select.innerHTML = `<option value="">${escapeHtml(label)}</option>` +
      options.map(option => `<option value="${escapeHtml(option)}">${escapeHtml(option)}</option>`).join('');
  }

  function renderStats() {
    const totals = state.summary?.totals || {};
    const cards = [
      ['NAI records parsed', totals.naiParsedRecords],
      ['Rebellion candidates', totals.rebellionCandidateRecords],
      ['SPP records', totals.sppRecords],
      ['Prison ship / hulk custody', (state.summary?.byCustodyCategory || []).find(x => x.name === 'prison ship / hulk')?.count],
      ['Australian matches', totals.withAustralianMatch]
    ];
    els.stats.innerHTML = cards.map(([label, count]) => `
      <div class="stat">
        <strong>${Number(count || 0).toLocaleString()}</strong>
        <span>${escapeHtml(label)}</span>
      </div>
    `).join('');
  }

  function recordSearchBlob(record) {
    return [
      record.fullName,
      record.alias,
      record.crimeDescription,
      record.sentence,
      record.imprisonmentPlace,
      record.custodyVessel,
      record.trialPlace,
      record.ship,
      record.nativePlace,
      record.arrestPlace,
      record.petitioner,
      record.referenceCode,
      record.referenceCode2,
      record.comments,
      (record.rebelKeywords || []).join(' '),
      record.bestAustralianMatch?.ship,
      record.bestAustralianMatch?.title
    ].filter(Boolean).join(' ').toLowerCase();
  }

  function applyFilters() {
    const q = els.search.value.trim().toLowerCase();
    state.filtered = state.records.filter(record => {
      if (q && !recordSearchBlob(record).includes(q)) return false;
      if (els.custody.value && record.custodyCategory !== els.custody.value) return false;
      if (els.prison.value && record.imprisonmentPlace !== els.prison.value) return false;
      if (els.status.value && record.transportationStatus !== els.status.value) return false;
      if (els.ship.value && record.ship !== els.ship.value) return false;
      if (els.trial.value && record.trialPlace !== els.trial.value) return false;
      if (els.spp.checked && !record.isSpp) return false;
      if (els.probable.checked && !String(record.transportationStatus || '').startsWith('probable transported')) return false;
      if (els.australia.checked && !record.bestAustralianMatch) return false;
      if (els.review.checked && !record.reviewNeeded) return false;
      return true;
    });
    sortFiltered();
    renderTable();
  }

  function sortFiltered() {
    const key = state.sortKey;
    const dir = state.sortDir === 'asc' ? 1 : -1;
    state.filtered.sort((a, b) => {
      const av = key === 'bestAustralianMatch' ? (a.bestAustralianMatch?.ship || '') : (a[key] || '');
      const bv = key === 'bestAustralianMatch' ? (b.bestAustralianMatch?.ship || '') : (b[key] || '');
      return String(av).localeCompare(String(bv), undefined, { numeric: true, sensitivity: 'base' }) * dir;
    });
  }

  function badge(text, kind = '') {
    if (!text) return '';
    return `<span class="badge ${kind}">${escapeHtml(text)}</span>`;
  }

  function renderTable() {
    const maxRows = 500;
    const rows = state.filtered.slice(0, maxRows);
    els.count.textContent = `${state.filtered.length.toLocaleString()} records shown${state.filtered.length > maxRows ? `, rendering first ${maxRows.toLocaleString()}` : ''}`;
    els.body.innerHTML = rows.map(record => {
      const match = record.bestAustralianMatch;
      const main = `
        <tr>
          <td class="name-cell">
            <strong>${escapeHtml(record.fullName)}</strong>
            <span class="muted">${escapeHtml(record.referenceCode || '')}</span>
            <div>${record.isSpp ? badge('SPP', 'good') : ''}${record.reviewNeeded ? badge('review', 'warn') : ''}</div>
            <button class="row-btn" type="button" data-expand="${escapeHtml(record.id)}">${state.expandedId === record.id ? 'Hide' : 'Details'}</button>
          </td>
          <td>${escapeHtml(record.crimeDescription || '')}<div>${(record.rebelKeywords || []).slice(0, 4).map(k => badge(k)).join('')}</div></td>
          <td>${escapeHtml(record.imprisonmentPlace || '')}<div>${badge(record.custodyCategory)}${badge(record.custodyVessel)}</div></td>
          <td>${escapeHtml(record.trialPlace || '')}<div class="muted">${escapeHtml(record.trialDate || record.documentDate || '')}</div></td>
          <td>${escapeHtml(record.ship || '')}</td>
          <td>${badge(record.transportationStatus, record.transportationStatus === 'probable transported' ? 'good' : 'warn')}</td>
          <td>${match ? `<strong>${escapeHtml(match.ship)}</strong><div class="muted">${escapeHtml(match.title)}</div>${badge(`confidence ${match.confidence}`, 'good')}` : '<span class="muted">No match yet</span>'}</td>
        </tr>
      `;
      if (state.expandedId !== record.id) return main;
      return main + renderDetailRow(record);
    }).join('');
  }

  function renderDetailRow(record) {
    const match = record.bestAustralianMatch;
    return `
      <tr class="detail-row">
        <td colspan="7">
          <div class="detail">
            <div>
              <h3>Person and Place</h3>
              <p><strong>Alias:</strong> ${escapeHtml(record.alias || '')}</p>
              <p><strong>Sex / age:</strong> ${escapeHtml([record.sex, record.age].filter(Boolean).join(', '))}</p>
              <p><strong>Native place:</strong> ${escapeHtml(record.nativePlace || '')}</p>
              <p><strong>Possible arrest place:</strong> ${escapeHtml(record.arrestPlace || '')}</p>
            </div>
            <div>
              <h3>Petition and Source</h3>
              <p><strong>Petitioner:</strong> ${escapeHtml(record.petitioner || '')}</p>
              <p><strong>Relationship:</strong> ${escapeHtml(record.petitionerRelationship || '')}</p>
              <p><strong>Reference:</strong> ${escapeHtml([record.referenceCode, record.referenceCode2].filter(Boolean).join('; '))}</p>
              <p><a href="${escapeHtml(record.sourceUrl)}" target="_blank" rel="noopener">Open NAI source</a></p>
            </div>
            <div>
              <h3>Australian Cross-reference</h3>
              ${match ? `
                <p><strong>Ship:</strong> ${escapeHtml(match.ship)}</p>
                <p><strong>Record:</strong> ${escapeHtml(match.title)}</p>
                <p><strong>Reasons:</strong> ${escapeHtml((match.reasons || []).join('; '))}</p>
                <p><a href="${escapeHtml(match.detailsUrl)}" target="_blank" rel="noopener">Open NSW index record</a></p>
              ` : '<p>No Australian arrival match was found by the current automated rules.</p>'}
            </div>
            <div>
              <h3>Comments</h3>
              <p>${escapeHtml(record.comments || '')}</p>
            </div>
          </div>
        </td>
      </tr>
    `;
  }

  function exportCsv() {
    const lines = [
      exportColumns.map(([header]) => csvEscape(header)).join(',')
    ];
    for (const record of state.filtered) {
      lines.push(exportColumns.map(([, getter]) => csvEscape(value(record, getter))).join(','));
    }
    download(new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' }), 'irish-rebel-transport-records.csv');
  }

  function exportXlsx() {
    if (!window.XLSX) {
      exportCsv();
      return;
    }
    const rows = state.filtered.map(record => {
      const row = {};
      for (const [header, getter] of exportColumns) row[header] = value(record, getter);
      return row;
    });
    const wb = window.XLSX.utils.book_new();
    const ws = window.XLSX.utils.json_to_sheet(rows);
    window.XLSX.utils.book_append_sheet(wb, ws, 'Rebel Transport Records');
    window.XLSX.writeFile(wb, 'irish-rebel-transport-records.xlsx');
  }

  function download(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function resetFilters() {
    for (const el of [els.search, els.custody, els.prison, els.status, els.ship, els.trial]) el.value = '';
    for (const el of [els.spp, els.probable, els.australia, els.review]) el.checked = false;
    state.expandedId = null;
    applyFilters();
  }

  function bindEvents() {
    for (const el of [els.search, els.custody, els.prison, els.status, els.ship, els.trial, els.spp, els.probable, els.australia, els.review]) {
      el.addEventListener('input', applyFilters);
      el.addEventListener('change', applyFilters);
    }
    els.reset.addEventListener('click', resetFilters);
    els.exportCsv.addEventListener('click', exportCsv);
    els.exportXlsx.addEventListener('click', exportXlsx);
    document.querySelectorAll('th[data-sort]').forEach(th => {
      th.addEventListener('click', () => {
        const key = th.getAttribute('data-sort');
        if (state.sortKey === key) state.sortDir = state.sortDir === 'asc' ? 'desc' : 'asc';
        else {
          state.sortKey = key;
          state.sortDir = 'asc';
        }
        sortFiltered();
        renderTable();
      });
    });
    els.body.addEventListener('click', event => {
      const btn = event.target.closest('[data-expand]');
      if (!btn) return;
      const id = btn.getAttribute('data-expand');
      state.expandedId = state.expandedId === id ? null : id;
      renderTable();
    });
  }

  async function init() {
    const response = await fetch('./data/records.json');
    if (!response.ok) throw new Error(`Could not load data: ${response.status}`);
    const payload = await response.json();
    state.records = payload.records || [];
    state.summary = payload.summary || {};
    renderStats();
    fillSelect(els.custody, 'All custody categories', uniqueOptions('custodyCategory'));
    fillSelect(els.prison, 'All imprisonment places', uniqueOptions('imprisonmentPlace'));
    fillSelect(els.status, 'All statuses', uniqueOptions('transportationStatus'));
    fillSelect(els.ship, 'All ships', uniqueOptions('ship'));
    fillSelect(els.trial, 'All trial places', uniqueOptions('trialPlace'));
    bindEvents();
    applyFilters();
  }

  init().catch(err => {
    console.error(err);
    els.count.textContent = `Failed to load records: ${err.message}`;
  });
}());
