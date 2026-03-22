console.log('SWVERLD UI v2');
const API = '/swverld_ui';
let currentData = [];
let selectedRequests = new Set();
let selectedTokens = {}; // {request_id: Set(token_index)}

let loadAbort = null; // AbortController for in-flight session load

function setLoading(active, text) {
  const el = document.getElementById('toolbar-loading');
  const tx = document.getElementById('loading-text');
  if (active) { el.classList.add('visible'); tx.textContent = text || 'Loading...'; }
  else { el.classList.remove('visible'); }
}

async function loadSessions() {
  const list = document.getElementById('session-list');
  list.innerHTML = '<div class="loading"><div class="spinner"></div>Loading sessions...</div>';
  const resp = await fetch(API + '/api/sessions');
  const sessions = await resp.json();
  list.innerHTML = '';
  sessions.forEach(s => {
    const div = document.createElement('div');
    div.className = 'session-item';
    const sizeKB = (s.size / 1024).toFixed(1);
    div.innerHTML = `<div>${s.name}</div><div class="meta">${s.type} &middot; ${sizeKB} KB</div>`;
    div.onclick = () => loadSession(s.name, div);
    list.appendChild(div);
  });
}

async function loadSession(name, el) {
  // Abort any in-flight load
  if (loadAbort) loadAbort.abort();
  loadAbort = new AbortController();
  const signal = loadAbort.signal;

  document.querySelectorAll('.session-item').forEach(e => e.classList.remove('active'));
  if (el) el.classList.add('active');
  const content = document.getElementById('content');
  content.innerHTML = '';
  currentData = [];
  selectedRequests.clear();
  selectedTokens = {};
  updateExportPanel();
  setLoading(true, 'Loading session...');

  try {
    const resp = await fetch(API + '/api/session/' + encodeURIComponent(name), {signal});
    const reader = resp.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let lastRid = 0;

    while (true) {
      const {done, value} = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, {stream: true});
      // Process complete lines
      let nlIdx;
      while ((nlIdx = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, nlIdx).trim();
        buffer = buffer.slice(nlIdx + 1);
        if (!line) continue;
        try {
          const item = JSON.parse(line);
          const idx = currentData.length;
          currentData.push(item);

          // Insert gap placeholders
          const rid = item.request_id;
          if (lastRid > 0 && rid > lastRid + 1) {
            for (let gap = lastRid + 1; gap < rid; gap++) {
              const ph = document.createElement('div');
              ph.className = 'req-placeholder';
              ph.innerHTML = `<span class="rid">#${gap}</span><span style="color:var(--fg2);font-size:12px">(non-completion request &mdash; not logged)</span>`;
              content.appendChild(ph);
            }
          }
          lastRid = rid;

          renderOneRequest(item, idx, content);
          setLoading(true, `Loaded ${currentData.length} requests...`);
        } catch(e) { /* skip bad lines */ }
      }
    }
    // Process any remaining buffer
    if (buffer.trim()) {
      try {
        const item = JSON.parse(buffer.trim());
        const idx = currentData.length;
        currentData.push(item);
        const rid = item.request_id;
        if (lastRid > 0 && rid > lastRid + 1) {
          for (let gap = lastRid + 1; gap < rid; gap++) {
            const ph = document.createElement('div');
            ph.className = 'req-placeholder';
            ph.innerHTML = `<span class="rid">#${gap}</span><span style="color:var(--fg2);font-size:12px">(non-completion request &mdash; not logged)</span>`;
            content.appendChild(ph);
          }
        }
        renderOneRequest(item, idx, content);
      } catch(e) {}
    }
    // Catch aborted loads
  } catch(e) {
    if (e.name !== 'AbortError') {
      content.innerHTML = `<p style="color:var(--red);padding:20px">Error loading session: ${escHtml(e.message)}</p>`;
    }
  } finally {
    setLoading(false);
    loadAbort = null;
    // Populate endpoint filter dropdown
    const epSet = new Set();
    currentData.forEach(d => { if (d.endpoint) epSet.add(d.endpoint); });
    const sel = document.getElementById('endpoint-filter');
    sel.innerHTML = '<option value="">All endpoints</option>';
    [...epSet].sort().forEach(ep => {
      const o = document.createElement('option');
      o.value = ep; o.textContent = ep;
      sel.appendChild(o);
    });
  }
}

function renderOneRequest(item, idx, container) {
    const prompt = item.prompt || '';
    const genText = item.generated_text || '';
    const isTok = item.is_tokenization;

    const group = document.createElement('div');
    group.className = 'req-group';
    group.dataset.rid = item.request_id;
    group.dataset.idx = idx;

    const promptPreview = prompt.slice(-80).replace(/\n/g, ' ');
    const genPreview = genText.slice(0, 60).replace(/\n/g, ' ');
    const hasResponse = item.generated_text != null && item.generated_text !== '';
    const hasRequest = item.prompt != null && item.prompt !== '';
    let statusBadge = '';
    if (isTok) statusBadge = '<span class="badge-pending" style="background:var(--teal);color:var(--bg)">tokenize</span>';
    else if (!hasResponse) statusBadge = '<span class="badge-pending">no response</span>';
    else if (!hasRequest) statusBadge = '<span class="badge-no-req">no request</span>';

    if (isTok) {
      // Tokenization entry: simpler layout
      const reqJson = JSON.stringify(item.request_full || {}, null, 2);
      const respJson = JSON.stringify(item.response_full || {}, null, 2);
      group.innerHTML = `
        <div class="req-header">
          <input type="checkbox" class="req-check" data-idx="${idx}" ${selectedRequests.has(idx) ? 'checked' : ''}>
          <span class="rid">#${item.request_id}</span>
          ${statusBadge}
          <span class="endpoint">${item.endpoint || ''}</span>
          <span class="preview">${escHtml(promptPreview)}</span>
        </div>
        <div class="req-body" id="body-${idx}">
          <div class="tab-bar">
            <button class="active" data-tab="tok-req-${idx}">Request</button>
            <button data-tab="tok-resp-${idx}">Response</button>
          </div>
          <div class="tab-content">
            <div class="tab-pane active" id="tok-req-${idx}">
              <div class="json-view">${escHtml(reqJson)}</div>
            </div>
            <div class="tab-pane" id="tok-resp-${idx}">
              <div class="json-view">${escHtml(respJson)}</div>
            </div>
          </div>
        </div>
      `;
    } else {
      group.innerHTML = `
      <div class="req-header">
        <input type="checkbox" class="req-check" data-idx="${idx}" ${selectedRequests.has(idx) ? 'checked' : ''}>
        <span class="rid">#${item.request_id}</span>
        ${statusBadge}
        <span class="endpoint">${item.endpoint || ''}</span>
        <span class="model">${item.model || ''}</span>
        <span class="preview">${escHtml(promptPreview)}${hasResponse ? ' \u2192 ' + escHtml(genPreview) : ''}</span>
        <span style="font-size:11px;color:var(--fg2)">${hasResponse ? (item.token_count || 0) + ' tok' : ''}</span>
      </div>
      <div class="req-body" id="body-${idx}">
        <div class="tab-bar">
          <button class="active" data-tab="simple-${idx}">Simple</button>
          <button data-tab="tokens-${idx}">Tokens</button>
          <button data-tab="params-${idx}">Parameters</button>
          <button data-tab="json-req-${idx}">Request JSON</button>
          <button data-tab="json-resp-${idx}">Response JSON</button>
        </div>
        <div class="tab-content">
          <div class="tab-pane active" id="simple-${idx}">
            ${renderSimple(item, idx)}
          </div>
          <div class="tab-pane" id="tokens-${idx}">
            ${renderTokens(item, idx)}
          </div>
          <div class="tab-pane" id="params-${idx}">
            ${renderParams(item)}
          </div>
          <div class="tab-pane" id="json-req-${idx}">
            <div class="json-view">${escHtml(JSON.stringify(item.request_full || {}, null, 2))}</div>
          </div>
          <div class="tab-pane" id="json-resp-${idx}">
            <div class="json-view">${escHtml(JSON.stringify(item.response_full || {}, null, 2))}</div>
          </div>
        </div>
      </div>
    `;
    }
    container.appendChild(group);
    wireUpGroup(group, idx);
    // If diff mode is default, render it now that the element is in the DOM
    if (!isTok && findPrevPromptIdx(idx) >= 0) {
      switchPromptMode(idx, 'differences');
    }
    // Scroll prompt box to bottom so the completion point is visible
    const pb = group.querySelector('.prompt-box');
    if (pb) pb.scrollTop = pb.scrollHeight;
}

function wireUpGroup(group, idx) {
    // Toggle body on header click
    const header = group.querySelector('.req-header');
    header.addEventListener('click', (e) => {
      if (e.target.tagName === 'INPUT') return;
      const body = document.getElementById('body-' + idx);
      body.classList.toggle('open');
    });
    // Checkbox
    const cb = group.querySelector('.req-check');
    cb.addEventListener('change', () => {
      if (cb.checked) selectedRequests.add(idx);
      else selectedRequests.delete(idx);
      updateExportPanel();
    });
    // Tab switching
    group.querySelectorAll('.tab-bar button').forEach(btn => {
      btn.addEventListener('click', () => {
        const tabId = btn.dataset.tab;
        const parent = btn.closest('.req-body');
        parent.querySelectorAll('.tab-bar button').forEach(b => b.classList.remove('active'));
        parent.querySelectorAll('.tab-pane').forEach(p => p.classList.remove('active'));
        btn.classList.add('active');
        document.getElementById(tabId).classList.add('active');
      });
    });
    // Token selection
    group.querySelectorAll('.token[data-ridx]').forEach(el => {
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        const ridx = parseInt(el.dataset.ridx);
        const tidx = parseInt(el.dataset.tidx);
        if (!selectedTokens[ridx]) selectedTokens[ridx] = new Set();
        if (selectedTokens[ridx].has(tidx)) {
          selectedTokens[ridx].delete(tidx);
          el.classList.remove('selected');
        } else {
          selectedTokens[ridx].add(tidx);
          el.classList.add('selected');
        }
        updateExportPanel();
      });
    });

    // Prompt diff mode buttons
    group.querySelectorAll('.prompt-mode-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const mode = btn.dataset.mode;
        const bidx = parseInt(btn.dataset.idx);
        btn.closest('.prompt-mode-btns').querySelectorAll('.prompt-mode-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        switchPromptMode(bidx, mode);
      });
    });

    // Logprob inspector: click response tokens to inspect alternatives
    group.querySelectorAll('.resp-tok.has-logprob').forEach(el => {
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        const ri = parseInt(el.dataset.ridx);
        const ti = parseInt(el.dataset.tidx);
        const tok = currentData[ri].tokens[ti];
        const insp = document.getElementById('logprob-insp-' + ri);
        // Remove previous highlight
        const stream = document.getElementById('resp-stream-' + ri);
        stream.querySelectorAll('.resp-tok.inspected').forEach(s => s.classList.remove('inspected'));
        el.classList.add('inspected');

        // Build list of alternatives to display
        const alts = (tok.alternatives || []).map(a => ({
          id: a.id,
          token: a.token,
          logprob: a.logprob,
          prob: a.logprob != null ? Math.exp(a.logprob) * 100 : 0,
          isChosen: a.id != null && tok.id != null ? a.id === tok.id : a.token === tok.text
        }));
        // Sort by probability descending
        alts.sort((a, b) => b.prob - a.prob);
        // Find the chosen token's probability
        const chosenAlt = alts.find(a => a.isChosen);
        const chosenProb = chosenAlt ? chosenAlt.prob : (tok.logprob != null ? Math.exp(tok.logprob) * 100 : 0);
        // If chosen is not in list, create an entry for it
        if (!chosenAlt && tok.logprob != null) {
          alts.push({ id: tok.id, token: tok.text, logprob: tok.logprob, prob: Math.exp(tok.logprob) * 100, isChosen: true });
          alts.sort((a, b) => b.prob - a.prob);
        }
        // Rules: include all with prob >= chosenProb, all with prob >= 1%, fill to min 10
        const MIN_SHOW = 10;
        let shown = [];
        let chosenAdded = false;
        for (const a of alts) {
          if (a.isChosen || a.prob >= chosenProb || a.prob >= 1 || shown.length < MIN_SHOW) {
            shown.push(a);
            if (a.isChosen) chosenAdded = true;
          }
        }
        if (!chosenAdded) {
          const ch = alts.find(a => a.isChosen);
          if (ch) shown.push(ch);
          shown.sort((a, b) => b.prob - a.prob);
        }

        let html = `<div class="logprob-inspector">`;
        html += `<div class="insp-header">Token #${ti}</div>`;
        const gridCls = shown.length > 5 ? 'insp-grid insp-tall' : 'insp-grid';
        html += `<div class="${gridCls}">`;
        shown.forEach(a => {
          const cls = a.isChosen ? 'insp-entry chosen' : 'insp-entry';
          const probStr = a.prob >= 0.01 ? a.prob.toFixed(2) + '%' : '<0.01%';
          const lpStr = a.logprob != null ? a.logprob.toFixed(3) : '?';
          html += `<div class="${cls}"><span class="prob">${probStr}</span> ${escHtml(visTok(a.token))} <span class="logp-dim">(${lpStr})</span></div>`;
        });
        html += `</div></div>`;
        insp.innerHTML = html;
      });
    });
}

function renderRequests() {
  const content = document.getElementById('content');
  const filterText = document.getElementById('filter-input').value.toLowerCase();
  const endpointFilter = document.getElementById('endpoint-filter').value;
  content.innerHTML = '';

  let lastRid = 0;
  currentData.forEach((item, idx) => {
    const prompt = item.prompt || '';
    const genText = item.generated_text || '';
    if (filterText && !prompt.toLowerCase().includes(filterText) && !genText.toLowerCase().includes(filterText)) return;
    if (endpointFilter && (item.endpoint || '') !== endpointFilter) return;

    // Insert grayed-out placeholders for gaps in request_id
    const rid = item.request_id;
    if (lastRid > 0 && rid > lastRid + 1) {
      for (let gap = lastRid + 1; gap < rid; gap++) {
        const ph = document.createElement('div');
        ph.className = 'req-placeholder';
        ph.innerHTML = `<span class="rid">#${gap}</span><span style="color:var(--fg2);font-size:12px">(non-completion request &mdash; not logged)</span>`;
        content.appendChild(ph);
      }
    }
    lastRid = rid;
    renderOneRequest(item, idx, content);
  });
}

// --- Prompt diff integration ---

function findPrevPromptIdx(idx) {
  for (let i = idx - 1; i >= 0; i--) {
    if (!currentData[i].is_tokenization && currentData[i].prompt) return i;
  }
  return -1;
}

function getStoppingStrings(item) {
  const p = item.params || {};
  let stops = [];
  if (Array.isArray(p.stop)) stops = stops.concat(p.stop);
  else if (typeof p.stop === 'string') stops.push(p.stop);
  if (Array.isArray(p.stopping_strings)) stops = stops.concat(p.stopping_strings);
  else if (typeof p.stopping_strings === 'string') stops.push(p.stopping_strings);
  return stops.filter(s => s && s.length > 0);
}

function switchPromptMode(idx, mode) {
  const box = document.getElementById('prompt-box-' + idx);
  if (!box) return;
  const item = currentData[idx];

  if (mode === 'all') {
    box.className = 'prompt-box';
    box.textContent = item.prompt || '(no prompt)';
    box.scrollTop = box.scrollHeight;
    return;
  }

  const prevIdx = findPrevPromptIdx(idx);
  if (prevIdx < 0) return;

  const prevPrompt = currentData[prevIdx].prompt || '';
  const curPrompt = item.prompt || '';
  const diffResult = PromptDiff.computePromptDiff(prevPrompt, curPrompt);
  const stopStrings = getStoppingStrings(item);

  box.className = 'prompt-box diff-view';
  if (mode === 'comparison') {
    box.innerHTML = DiffDisplay.renderComparison(diffResult, stopStrings);
  } else {
    box.innerHTML = DiffDisplay.renderDifferences(diffResult, stopStrings);
  }
}

function renderSimple(item, idx) {
  const prompt = item.prompt || '(no prompt)';
  const gen = item.generated_text || '';
  const prevIdx = findPrevPromptIdx(idx);
  const modeButtons = prevIdx >= 0 ? '<span class="prompt-mode-btns">' +
    '<button class="prompt-mode-btn active" data-mode="differences" data-idx="' + idx + '">Differences</button>' +
    '<button class="prompt-mode-btn" data-mode="comparison" data-idx="' + idx + '">Comparison</button>' +
    '<button class="prompt-mode-btn" data-mode="all" data-idx="' + idx + '">All</button>' +
    '</span>' : '';

  let responseHtml;
  if (item.tokens && item.tokens.length > 0) {
    // Render each token as a colored span
    const colors = ['rgba(137,180,250,0.25)','rgba(166,227,161,0.25)','rgba(249,226,175,0.25)','rgba(243,139,168,0.25)','rgba(203,166,247,0.25)','rgba(148,226,213,0.25)'];
    let tokHtml = '';
    item.tokens.forEach((tok, ti) => {
      const bg = colors[ti % colors.length];
      const hasLp = tok.logprob != null;
      const cls = hasLp ? 'resp-tok has-logprob' : 'resp-tok';
      const d = hasLp ? ` data-ridx="${idx}" data-tidx="${ti}"` : '';
      const display = escHtml(visTok(tok.text));
      tokHtml += `<span class="${cls}" style="background:${bg}"${d}>${display}</span>`;
      if (tok.text.includes('\n')) tokHtml += '<br>';
    });
    responseHtml = `<div class="section-label">Generated Response (${item.token_count || 0} tokens) &mdash; click tokens with logprobs to inspect</div>
    <div class="resp-token-stream" id="resp-stream-${idx}">${tokHtml}</div>
    <div id="logprob-insp-${idx}"></div>`;
  } else if (gen) {
    responseHtml = `<div class="section-label">Generated Response (${item.token_count || 0} tokens)</div>
    <div class="response-box">${escHtml(gen)}</div>`;
  } else {
    responseHtml = `<div class="section-label">Response</div>
    <div class="pending-box">Response not logged &mdash; the request may still be in progress, or the response was not captured.</div>`;
  }
  let promptBoxHtml;
  if (prevIdx >= 0) {
    promptBoxHtml = `<div class="prompt-box diff-view" id="prompt-box-${idx}"></div>`;
  } else {
    promptBoxHtml = `<div class="prompt-box" id="prompt-box-${idx}">${escHtml(prompt)}</div>`;
  }
  return `
    <div class="section-label">Prompt ${modeButtons}</div>
    ${promptBoxHtml}
    ${responseHtml}
  `;
}

function renderTokens(item, idx) {
  if (!item.tokens || item.tokens.length === 0) return '<p style="color:var(--fg2)">No token data</p>';
  let html = '<div class="section-label">Click tokens to select for export</div><div class="token-stream">';
  item.tokens.forEach((tok, ti) => {
    const lp = tok.logprob != null ? tok.logprob.toFixed(3) : '?';
    const bgOpacity = tok.logprob != null ? Math.min(0.5, Math.max(0.08, (1 + tok.logprob / 5) * 0.5)) : 0.15;
    const bg = `rgba(166, 227, 161, ${bgOpacity.toFixed(2)})`;
    let tipHtml = `<b>${escHtml(visTok(tok.text))}</b> logp: ${lp}`;
    if (tok.alternatives) {
      tipHtml += '<br>---';
      tok.alternatives.forEach(a => {
        tipHtml += `<br><span class="alt-row">${escHtml(visTok(a.token))} <span class="logp">${a.logprob != null ? a.logprob.toFixed(3) : '?'}</span></span>`;
      });
    }
    const sel = selectedTokens[idx] && selectedTokens[idx].has(ti) ? ' selected' : '';
    // Show whitespace explicitly
    const display = visTok(tok.text);
    html += `<span class="token${sel}" data-ridx="${idx}" data-tidx="${ti}" style="background:${bg}"><span class="tip">${tipHtml}</span>${escHtml(display)}</span>`;
    // Close and reopen flex row on each newline in the token
    const nlCount = (tok.text.match(/\n/g) || []).length;
    for (let n = 0; n < nlCount; n++) html += '</div><div class="token-stream">';
  });
  html += '</div>';
  return html;
}

function renderParams(item) {
  if (!item.params) return '<p style="color:var(--fg2)">No parameters</p>';
  // Filter out noisy/large fields
  const skip = new Set(['stop', 'stopping_strings', 'samplers', 'dry_sequence_breakers', 'logit_bias', 'banned_strings']);
  let html = '<table class="params-table"><tbody>';
  const entries = Object.entries(item.params).filter(([k]) => !skip.has(k)).sort((a, b) => a[0].localeCompare(b[0]));
  entries.forEach(([k, v]) => {
    let display = typeof v === 'object' ? JSON.stringify(v) : String(v);
    if (display.length > 120) display = display.slice(0, 120) + '...';
    html += `<tr><th>${escHtml(k)}</th><td>${escHtml(display)}</td></tr>`;
  });
  html += '</tbody></table>';

  // Show the skipped array fields in a collapsible
  const skippedEntries = Object.entries(item.params).filter(([k]) => skip.has(k));
  if (skippedEntries.length > 0) {
    html += '<details><summary style="cursor:pointer;color:var(--fg2);font-size:12px;margin-top:8px">Array fields (stop words, samplers, etc.)</summary>';
    html += '<table class="params-table"><tbody>';
    skippedEntries.forEach(([k, v]) => {
      html += `<tr><th>${escHtml(k)}</th><td>${escHtml(JSON.stringify(v))}</td></tr>`;
    });
    html += '</tbody></table></details>';
  }
  return html;
}

function updateExportPanel() {
  const panel = document.getElementById('export-panel');
  const tokenCount = Object.values(selectedTokens).reduce((sum, s) => sum + s.size, 0);
  const total = selectedRequests.size + tokenCount;
  document.getElementById('sel-count').textContent = total;
  if (total > 0) panel.classList.add('visible');
  else panel.classList.remove('visible');
}

function escHtml(s) {
  const d = document.createElement('div');
  d.textContent = s;
  return d.innerHTML;
}
function visTok(s) {
  return s.replace(/ /g, '\u00B7').replace(/\n/g, '\u21B5');
}

// --- Export ---
document.getElementById('btn-export').addEventListener('click', async () => {
  const type = document.getElementById('export-type').value;
  const path = document.getElementById('export-path').value || 'dpo_export.jsonl';
  const items = [];

  if (type === 'tokens') {
    // Export selected tokens
    for (const [ridxStr, tset] of Object.entries(selectedTokens)) {
      const ridx = parseInt(ridxStr);
      const item = currentData[ridx];
      if (!item || tset.size === 0) continue;
      const tokenList = [...tset].sort((a,b)=>a-b).map(ti => item.tokens[ti]);
      items.push({
        request_id: item.request_id,
        prompt: item.prompt,
        selected_tokens: tokenList,
      });
    }
  } else {
    for (const idx of selectedRequests) {
      const item = currentData[idx];
      if (!item) continue;
      if (type === 'request') {
        items.push(item.request_full || {});
      } else if (type === 'response') {
        items.push(item.response_full || {});
      } else if (type === 'pair') {
        items.push({
          request_id: item.request_id,
          prompt: item.prompt,
          generated_text: item.generated_text,
          request: item.request_full,
          response: item.response_full,
        });
      }
    }
  }

  if (items.length === 0) { alert('Nothing selected'); return; }

  const resp = await fetch(API + '/api/export', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({path: path, items: items}),
  });
  const result = await resp.json();
  const status = document.getElementById('export-status');
  if (result.status === 'ok') {
    status.textContent = `Appended ${result.appended} items to ${result.path}`;
    status.style.color = 'var(--green)';
  } else {
    status.textContent = result.error || 'Export failed';
    status.style.color = 'var(--red)';
  }
  setTimeout(() => { status.textContent = ''; }, 4000);
});

// --- Toolbar ---
document.getElementById('btn-select-all').addEventListener('click', () => {
  currentData.forEach((_, idx) => selectedRequests.add(idx));
  document.querySelectorAll('.req-check').forEach(cb => cb.checked = true);
  updateExportPanel();
});
document.getElementById('btn-deselect-all').addEventListener('click', () => {
  selectedRequests.clear();
  selectedTokens = {};
  document.querySelectorAll('.req-check').forEach(cb => cb.checked = false);
  document.querySelectorAll('.token.selected').forEach(el => el.classList.remove('selected'));
  updateExportPanel();
});
document.getElementById('btn-collapse-all').addEventListener('click', () => {
  document.querySelectorAll('.req-body').forEach(b => b.classList.remove('open'));
});
document.getElementById('btn-expand-all').addEventListener('click', () => {
  document.querySelectorAll('.req-body').forEach(b => b.classList.add('open'));
});
document.getElementById('filter-input').addEventListener('input', () => renderRequests());
document.getElementById('endpoint-filter').addEventListener('change', () => renderRequests());
document.getElementById('toggle-gaps').addEventListener('change', (e) => {
  document.getElementById('content').classList.toggle('hide-gaps', !e.target.checked);
});

// Init
loadSessions();
