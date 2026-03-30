/* ═══════════════════════════════════════════════════
   DATA CLEANER PRO — app.js
═══════════════════════════════════════════════════ */

// ─── State ───────────────────────────────────────────
let state = {
  meta: null,
  currentView: 'dashboard',
  currentPage: 0,
  pageSize: 100,
  selectedOp: null,
  chartInstance: null,
  tableData: [],
  filteredData: [],
  allColumns: [],
  opTab: 'general',
};

// ─── Colour Palettes ─────────────────────────────────
const PALETTES = {
  neon:   ['#6366f1','#22d3ee','#f472b6','#fbbf24','#34d399','#f97316','#a78bfa','#38bdf8','#4ade80','#fb7185'],
  cool:   ['#0ea5e9','#3b82f6','#6366f1','#8b5cf6','#a855f7','#0891b2','#0284c7','#4f46e5','#7c3aed','#9333ea'],
  warm:   ['#f97316','#ef4444','#fbbf24','#f59e0b','#fb923c','#dc2626','#eab308','#ea580c','#b45309','#d97706'],
  pastel: ['#a5b4fc','#67e8f9','#f9a8d4','#fde68a','#6ee7b7','#fdba74','#c4b5fd','#7dd3fc','#86efac','#fca5a5'],
  mono:   ['#94a3b8','#64748b','#475569','#334155','#cbd5e1','#e2e8f0','#1e293b','#0f172a','#f1f5f9','#f8fafc'],
};

function getPalette() {
  const p = document.getElementById('colorPalette');
  return PALETTES[(p ? p.value : 'neon')] || PALETTES.neon;
}

// ─── Operations catalog ──────────────────────────────
const OP_CATALOG = {
  general: [
    { id:'remove_duplicates',   icon:'fas fa-clone',            label:'Remove Duplicates (this col)' },
    { id:'fill_missing',        icon:'fas fa-fill',              label:'Fill Missing (mean/mode)' },
    { id:'fill_missing_zero',   icon:'fas fa-zero',              label:'Fill Missing with 0' },
    { id:'fill_missing_custom', icon:'fas fa-pen',               label:'Fill Missing — Custom Value',  extra:['value'] },
    { id:'drop_nulls',          icon:'fas fa-trash',             label:'Drop Rows with NaN' },
    { id:'trim_whitespace',     icon:'fas fa-scissors',          label:'Trim Whitespace' },
    { id:'rename_column',       icon:'fas fa-tag',               label:'Rename Column',                extra:['new_name'] },
    { id:'delete_column',       icon:'fas fa-trash-can',         label:'Delete Column' },
    { id:'replace_value',       icon:'fas fa-arrows-rotate',     label:'Find & Replace',               extra:['find','replace'] },
    { id:'regex_replace',       icon:'fas fa-code',              label:'Regex Replace',                extra:['pattern','replace'] },
    { id:'parse_date',          icon:'fas fa-calendar',          label:'Parse as Date/Time' },
  ],
  numeric: [
    { id:'to_numeric',          icon:'fas fa-hashtag',           label:'Convert to Numeric' },
    { id:'clean_price',         icon:'fas fa-dollar-sign',       label:'Clean Price (₹$€ → float)' },
    { id:'clean_commas',        icon:'fas fa-filter',            label:'Remove Commas → float' },
    { id:'auto_clean_currency', icon:'fas fa-coins',             label:'Auto-Clean Currency' },
    { id:'auto_clean_ratings',  icon:'fas fa-star',              label:'Auto-Clean Ratings (K/M)' },
    { id:'auto_clean_numbers',  icon:'fas fa-superscript',       label:'Auto-Detect & Clean Numbers' },
    { id:'clean_mixed_numbers', icon:'fas fa-shuffle',           label:'Clean Mixed Numbers (universal)' },
    { id:'remove_outliers_iqr', icon:'fas fa-chart-scatter-3d',  label:'Remove Outliers (IQR)' },
  ],
  text: [
    { id:'to_lower',            icon:'fas fa-font',              label:'Lowercase' },
    { id:'to_upper',            icon:'fas fa-font',              label:'UPPERCASE' },
    { id:'to_title',            icon:'fas fa-font',              label:'Title Case' },
    { id:'clean_special_chars', icon:'fas fa-broom',             label:'Remove Special Characters' },
    { id:'trim_whitespace',     icon:'fas fa-scissors',          label:'Trim Whitespace' },
  ],
  advanced: [
    { id:'custom_math',         icon:'fas fa-square-root-variable', label:'Custom Math (new column)',  extra:['formula','new_col'] },
  ],
};

const EXTRA_LABELS = {
  value:    { label: 'Fill value', placeholder: 'e.g. 0 or N/A' },
  new_name: { label: 'New column name', placeholder: 'e.g. price_usd' },
  find:     { label: 'Find', placeholder: 'text to find' },
  replace:  { label: 'Replace with', placeholder: 'replacement text' },
  pattern:  { label: 'Regex pattern', placeholder: 'e.g. \\d+' },
  formula:  { label: 'Formula', placeholder: 'e.g. Price * 1.1' },
  new_col:  { label: 'New column name', placeholder: 'e.g. Price_USD' },
};

// ─── Init ─────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  renderOpTab('general');
  setupDragDrop();
  fetchMeta();
});

async function fetchMeta() {
  try {
    const r = await fetch('/api/meta');
    const m = await r.json();
    state.meta = m;
    state.allColumns = m.columns || [];
    updateMetaUI(m);
  } catch(e) {}
}

function updateMetaUI(m) {
  if (!m) return;
  const hasData = m.rows > 0;

  // Show/hide views
  document.getElementById('uploadOverlay').style.display = hasData ? 'none' : 'flex';
  document.getElementById('viewContainer').style.display = hasData ? 'block' : 'none';

  if (!hasData) return;

  // Topbar status
  setStatus(`${m.rows.toLocaleString()} rows × ${m.cols} cols`, 'success');

  // Enable export
  ['exportBtn','exportXlsBtn'].forEach(id => {
    const b = document.getElementById(id);
    if (b) b.disabled = false;
  });
  document.getElementById('undoBtn').disabled = (m.history || 0) === 0;
  document.getElementById('redoBtn').disabled = (m.redo || 0) === 0;

  // Dashboard stats
  _setEl('statRows',    m.rows.toLocaleString());
  _setEl('statCols',    m.cols);
  const totalNulls = Object.values(m.nulls || {}).reduce((a,b)=>a+b, 0);
  _setEl('statNulls',   totalNulls.toLocaleString());
  _setEl('statMem',     m.memory || '0 KB');
  _setEl('statDups',    (m.duplicates || 0).toLocaleString());
  _setEl('statHistory', (m.history || 0));

  // History label in ops panel
  const hl = document.getElementById('historyInfo');
  if (hl) hl.textContent = `History: ${m.history||0} undo | ${m.redo||0} redo`;

  // Column selects
  populateColumnSelects(m.columns);

  // Column health
  renderColumnHealth(m);
}

function _setEl(id, val) {
  const el = document.getElementById(id);
  if (el) el.textContent = val;
}

function populateColumnSelects(cols) {
  ['colSelect','vizCol'].forEach(id => {
    const sel = document.getElementById(id);
    if (!sel) return;
    const cur = sel.value;
    sel.innerHTML = cols.map(c => `<option value="${_esc(c)}">${_esc(c)}</option>`).join('');
    if (cur && cols.includes(cur)) sel.value = cur;
  });

  // vizVal — numeric cols
  const meta = state.meta;
  const numCols = meta ? meta.num_columns || [] : [];
  const vizVal = document.getElementById('vizVal');
  if (vizVal) {
    const cur = vizVal.value;
    vizVal.innerHTML = numCols.map(c => `<option value="${_esc(c)}">${_esc(c)}</option>`).join('');
    if (cur && numCols.includes(cur)) vizVal.value = cur;
  }
}

// ─── Navigation ──────────────────────────────────────
function showView(view) {
  state.currentView = view;
  document.querySelectorAll('.view').forEach(v => v.classList.add('hidden'));
  document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));

  const el = document.getElementById(`view-${view}`);
  if (el) el.classList.remove('hidden');

  const btn = document.querySelector(`[data-view="${view}"]`);
  if (btn) btn.classList.add('active');

  const titles = { dashboard:'Dashboard', clean:'Clean Data', visualize:'Visualize', info:'Data Info' };
  document.getElementById('pageTitle').textContent = titles[view] || view;

  if (view === 'clean') loadTableData();
  if (view === 'visualize') onChartTypeChange();
  if (view === 'info') loadInfoView('overview');
  if (view === 'dashboard') fetchMeta().then(() => renderColumnHealth(state.meta));
}

function toggleSidebar() {
  document.getElementById('sidebar').classList.toggle('open');
}

// ─── File Upload ──────────────────────────────────────
function triggerUpload() { document.getElementById('fileInput').click(); }

async function uploadFile(evt) {
  const file = evt.target.files[0];
  if (!file) return;
  showLoader();
  const fd = new FormData();
  fd.append('file', file);
  try {
    const r = await fetch('/api/upload', { method:'POST', body: fd });
    const m = await r.json();
    if (m.error) { toast(m.error, 'error'); return; }
    state.meta = m;
    state.allColumns = m.columns || [];
    updateMetaUI(m);
    showView('clean');
    toast(`✅ Loaded ${m.rows.toLocaleString()} rows × ${m.cols} cols`, 'success');
  } catch(e) {
    toast('Upload failed: ' + e, 'error');
  } finally {
    hideLoader();
    evt.target.value = '';
  }
}

function setupDragDrop() {
  const overlay = document.getElementById('uploadOverlay');
  document.addEventListener('dragover', e => { e.preventDefault(); overlay.querySelector('.upload-card')?.classList.add('drag-over'); });
  document.addEventListener('dragleave', e => { overlay.querySelector('.upload-card')?.classList.remove('drag-over'); });
  document.addEventListener('drop', e => {
    e.preventDefault();
    overlay.querySelector('.upload-card')?.classList.remove('drag-over');
    const file = e.dataTransfer.files[0];
    if (file) {
      const dt = new DataTransfer();
      dt.items.add(file);
      document.getElementById('fileInput').files = dt.files;
      uploadFile({ target: { files: dt.files, value:'' } });
    }
  });
}

// ─── Table ────────────────────────────────────────────
async function loadTableData() {
  if (!state.meta || !state.meta.rows) return;
  showLoader();
  try {
    const r = await fetch(`/api/data?page=${state.currentPage}&page_size=${state.pageSize}`);
    const d = await r.json();
    state.tableData = d.rows || [];
    state.filteredData = [...state.tableData];
    renderTable(state.filteredData);
    updatePageLabel(d.total);
    // Update table info
    const start = state.currentPage * state.pageSize + 1;
    const end = Math.min((state.currentPage+1)*state.pageSize, d.total);
    _setEl('tableInfo', `Rows ${start}–${end} of ${d.total.toLocaleString()}`);
  } catch(e) { toast('Failed to load table: '+e, 'error'); }
  finally { hideLoader(); }
}

function renderTable(rows) {
  const head = document.getElementById('tableHead');
  const body = document.getElementById('tableBody');
  if (!rows || rows.length === 0) {
    head.innerHTML = '';
    body.innerHTML = '<tr><td colspan="999" style="text-align:center;padding:40px;color:var(--text-dim)">No data</td></tr>';
    return;
  }
  const cols = Object.keys(rows[0]);
  // Detect numeric cols
  const numTypes = new Set((state.meta?.num_columns)||[]);
  head.innerHTML = `<tr>${cols.map(c=>`<th>${_esc(c)}</th>`).join('')}</tr>`;
  body.innerHTML = rows.map(row =>
    `<tr>${cols.map(c => {
      const v = row[c];
      if (v === null || v === undefined || v === '') return `<td class="null-cell">null</td>`;
      if (numTypes.has(c)) return `<td class="num-cell">${_esc(String(v))}</td>`;
      return `<td title="${_esc(String(v))}">${_esc(String(v).substring(0,60))}</td>`;
    }).join('')}</tr>`
  ).join('');
}

function filterTable() {
  const q = document.getElementById('tableSearch').value.toLowerCase();
  if (!q) {
    state.filteredData = [...state.tableData];
  } else {
    state.filteredData = state.tableData.filter(row =>
      Object.values(row).some(v => v !== null && String(v).toLowerCase().includes(q))
    );
  }
  renderTable(state.filteredData);
}

function updatePageLabel(total) {
  const maxPage = Math.max(1, Math.ceil(total / state.pageSize));
  _setEl('pageLabel', `Page ${state.currentPage+1} / ${maxPage}`);
}

function prevPage() {
  if (state.currentPage > 0) { state.currentPage--; loadTableData(); }
}
function nextPage() {
  const maxPage = Math.ceil((state.meta?.rows||0) / state.pageSize);
  if (state.currentPage < maxPage-1) { state.currentPage++; loadTableData(); }
}
function changePageSize() {
  state.pageSize = parseInt(document.getElementById('pageSizeSelect').value);
  state.currentPage = 0;
  loadTableData();
}

// ─── Op Panel ─────────────────────────────────────────
function switchOpTab(tab, btn) {
  state.opTab = tab;
  document.querySelectorAll('.op-tab').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  renderOpTab(tab);
}

function renderOpTab(tab) {
  const ops = OP_CATALOG[tab] || [];
  const content = document.getElementById('opTabContent');
  if (!content) return;

  let html = `<div class="op-list">`;
  ops.forEach(op => {
    html += `<button class="op-item" data-op="${op.id}" onclick="selectOp(this,'${op.id}')">
      <i class="${op.icon}"></i> ${op.label}
    </button>`;
  });
  html += `</div>`;

  // Extra fields (injected below list when item selected)
  html += `<div id="extraFields" class="extra-fields" style="display:none;margin-top:8px;"></div>`;

  content.innerHTML = html;

  // Re-select if same op still visible
  if (state.selectedOp) {
    const btn = content.querySelector(`[data-op="${state.selectedOp}"]`);
    if (btn) btn.classList.add('selected');
  }
}

function selectOp(btn, opId) {
  document.querySelectorAll('.op-item').forEach(b => b.classList.remove('selected'));
  btn.classList.add('selected');
  state.selectedOp = opId;

  // Find op def
  let opDef = null;
  for (const ops of Object.values(OP_CATALOG)) {
    opDef = ops.find(o => o.id === opId);
    if (opDef) break;
  }

  const extra = document.getElementById('extraFields');
  if (!extra) return;

  if (opDef && opDef.extra && opDef.extra.length) {
    extra.style.display = 'flex';
    extra.innerHTML = opDef.extra.map(key => {
      const lbl = EXTRA_LABELS[key] || { label: key, placeholder: '' };
      return `<div class="form-group">
        <label>${lbl.label}</label>
        <input id="extra_${key}" class="fancy-input" placeholder="${lbl.placeholder}"/>
      </div>`;
    }).join('');
  } else {
    extra.style.display = 'none';
    extra.innerHTML = '';
  }
}

async function applyClean() {
  if (!state.selectedOp) { toast('Please select an operation', 'info'); return; }
  const col = document.getElementById('colSelect')?.value;
  if (!col && !['remove_all_duplicates','drop_all_nulls','reset_index'].includes(state.selectedOp)) {
    toast('Please select a column', 'info'); return;
  }

  // Gather extra fields
  const extra = {};
  document.querySelectorAll('[id^="extra_"]').forEach(inp => {
    const key = inp.id.replace('extra_', '');
    extra[key] = inp.value;
  });

  // Custom math needs modal for now — if formula is empty open a mini helper
  if (state.selectedOp === 'custom_math' && !extra.formula) {
    toast('Please enter a formula in the Formula field above', 'info');
    return;
  }

  showLoader();
  try {
    const r = await fetch('/api/clean', {
      method: 'POST',
      headers: {'Content-Type':'application/json'},
      body: JSON.stringify({ op: state.selectedOp, col, extra })
    });
    const d = await r.json();
    if (d.error) { toast(d.error, 'error'); return; }
    state.meta = d.meta;
    state.allColumns = d.meta.columns || [];
    updateMetaUI(d.meta);
    state.tableData = d.preview || [];
    state.filteredData = [...state.tableData];
    renderTable(state.filteredData);
    toast(`✅ "${state.selectedOp}" applied on "${col}"`, 'success');
    state.currentPage = 0;
  } catch(e) { toast('Error: '+e, 'error'); }
  finally { hideLoader(); }
}

async function quickClean(op) {
  showLoader();
  try {
    const r = await fetch('/api/clean', {
      method: 'POST',
      headers: {'Content-Type':'application/json'},
      body: JSON.stringify({ op, col: '', extra: {} })
    });
    const d = await r.json();
    if (d.error) { toast(d.error, 'error'); return; }
    state.meta = d.meta;
    state.allColumns = d.meta.columns || [];
    updateMetaUI(d.meta);
    if (state.currentView === 'clean') {
      state.tableData = d.preview || [];
      state.filteredData = [...state.tableData];
      renderTable(state.filteredData);
    }
    toast(`✅ "${op}" applied`, 'success');
  } catch(e) { toast('Error: '+e, 'error'); }
  finally { hideLoader(); }
}

// ─── Undo / Redo ──────────────────────────────────────
async function doUndo() {
  showLoader();
  try {
    const r = await fetch('/api/undo', { method:'POST' });
    const d = await r.json();
    if (d.error) { toast(d.error, 'error'); return; }
    state.meta = d.meta;
    state.allColumns = d.meta.columns || [];
    updateMetaUI(d.meta);
    state.tableData = d.preview || [];
    state.filteredData = [...state.tableData];
    if (state.currentView === 'clean') renderTable(state.filteredData);
    toast('↩ Undo successful', 'info');
  } catch(e) { toast('Undo error: '+e, 'error'); }
  finally { hideLoader(); }
}

async function doRedo() {
  showLoader();
  try {
    const r = await fetch('/api/redo', { method:'POST' });
    const d = await r.json();
    if (d.error) { toast(d.error, 'error'); return; }
    state.meta = d.meta;
    state.allColumns = d.meta.columns || [];
    updateMetaUI(d.meta);
    state.tableData = d.preview || [];
    state.filteredData = [...state.tableData];
    if (state.currentView === 'clean') renderTable(state.filteredData);
    toast('↪ Redo successful', 'info');
  } catch(e) { toast('Redo error: '+e, 'error'); }
  finally { hideLoader(); }
}

// ─── Visualize ────────────────────────────────────────
function onChartTypeChange() {
  const ct = document.getElementById('chartType')?.value;
  const valGrp = document.getElementById('vizValGroup');
  const colGrp = document.getElementById('vizColGroup');
  if (!valGrp || !colGrp) return;

  const needsVal = ['groupby_bar','groupby_line','scatter'].includes(ct);
  const noCol    = ['correlation','null_heatmap'].includes(ct);

  valGrp.style.display = needsVal ? 'flex' : 'none';
  colGrp.style.display = noCol   ? 'none'  : 'flex';
}

async function generateChart() {
  if (!state.meta || !state.meta.rows) { toast('No data loaded', 'info'); return; }

  const col       = document.getElementById('vizCol')?.value || '';
  const valCol    = document.getElementById('vizVal')?.value || '';
  const chartType = document.getElementById('chartType')?.value || 'histogram';

  showLoader();
  try {
    const r = await fetch('/api/chart', {
      method: 'POST',
      headers: {'Content-Type':'application/json'},
      body: JSON.stringify({ col, val_col: valCol, chart_type: chartType })
    });
    const d = await r.json();
    if (d.error) { toast(d.error, 'error'); return; }
    renderChart(d, chartType, col, valCol);
  } catch(e) { toast('Chart error: '+e, 'error'); }
  finally { hideLoader(); }
}

function renderChart(data, chartType, col, valCol) {
  const body = document.getElementById('chartBody');
  const statsPanel = document.getElementById('statsPanel');
  const statsPanelBody = document.getElementById('statsPanelBody');
  const pal = getPalette();

  if (!body) return;

  // Special types
  if (chartType === 'boxplot') {
    renderBoxplot(data, col, body, statsPanel, statsPanelBody);
    return;
  }
  if (chartType === 'correlation') {
    renderCorrelation(data, body);
    statsPanel.style.display = 'none';
    return;
  }
  if (chartType === 'null_heatmap') {
    renderNullHeatmap(data, body);
    statsPanel.style.display = 'none';
    return;
  }

  // Standard chart.js
  statsPanel.style.display = data.stats ? 'block' : 'none';
  if (data.stats) {
    statsPanelBody.innerHTML = `<div class="stats-grid-sm">
      ${Object.entries(data.stats).map(([k,v])=>`
        <div class="stats-sm-item">
          <div class="stats-sm-label">${k}</div>
          <div class="stats-sm-val">${typeof v === 'number' ? v.toLocaleString(undefined,{maximumFractionDigits:2}) : v}</div>
        </div>`).join('')}
    </div>`;
  }

  body.innerHTML = `<canvas id="mainChart" class="chart-canvas"></canvas>`;
  const ctx = document.getElementById('mainChart').getContext('2d');

  if (state.chartInstance) { try { state.chartInstance.destroy(); } catch(e){} }

  const bgColors = pal;
  const borderColors = pal.map(c => c + 'cc');

  const datasets = data.datasets.map((ds, i) => ({
    label: ds.label || col,
    data: ds.data,
    backgroundColor: data.type === 'line'
      ? 'rgba(99,102,241,0.12)'
      : (data.type === 'pie' ? bgColors : bgColors[i % bgColors.length]),
    borderColor: data.type === 'pie'
      ? bgColors.map(c=>c+'bb')
      : (data.type === 'line' ? '#6366f1' : bgColors[i % bgColors.length]),
    borderWidth: data.type === 'line' ? 2 : 1,
    fill: data.type === 'line',
    tension: 0.4,
    pointRadius: data.type === 'line' ? 2 : 4,
    pointHoverRadius: 6,
  }));

  const chartCfg = {
    type: data.type === 'scatter' ? 'scatter' : (data.type || 'bar'),
    data: { labels: data.labels, datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          display: data.type !== 'bar',
          labels: { color: '#94a3b8', font: { size: 12 }, padding: 14 }
        },
        tooltip: {
          backgroundColor: '#1e2130',
          titleColor: '#e2e8f0',
          bodyColor: '#94a3b8',
          borderColor: '#2a2f45',
          borderWidth: 1,
          padding: 10,
        },
        datalabels: { display: false },
      },
      scales: data.type === 'pie' ? {} : {
        x: {
          ticks: { color: '#94a3b8', maxTicksLimit: 12, font: { size: 11 } },
          grid: { color: 'rgba(255,255,255,0.04)' },
        },
        y: {
          ticks: { color: '#94a3b8', font: { size: 11 } },
          grid: { color: 'rgba(255,255,255,0.06)' },
        }
      },
      animation: { duration: 600, easing: 'easeInOutQuart' },
    }
  };

  // For pie — add nice offset
  if (data.type === 'pie') {
    chartCfg.options.layout = { padding: 10 };
  }

  // Index axis for bar_top10 and groupby_bar (horizontal)
  if (chartType === 'bar_top10' || chartType === 'groupby_bar') {
    chartCfg.options.indexAxis = 'y';
  }

  state.chartInstance = new Chart(ctx, chartCfg);

  // Update title
  const titleMap = {
    histogram: `Histogram — ${col}`,
    bar_top10: `Top 10 Values — ${col}`,
    pie: `Distribution — ${col}`,
    groupby_bar: `${col} by Sum of ${valCol}`,
    groupby_line: `${col} Trend — ${valCol}`,
    scatter: `Scatter: ${col} vs ${valCol}`,
  };
  _setEl('chartTitle', titleMap[chartType] || `Chart — ${col}`);
}

function renderBoxplot(data, col, body, statsPanel, statsPanelBody) {
  statsPanel.style.display = 'block';
  statsPanelBody.innerHTML = `<div class="stats-grid-sm">
    <div class="stats-sm-item"><div class="stats-sm-label">Min</div><div class="stats-sm-val">${fNum(data.min)}</div></div>
    <div class="stats-sm-item"><div class="stats-sm-label">Q1</div><div class="stats-sm-val">${fNum(data.q1)}</div></div>
    <div class="stats-sm-item"><div class="stats-sm-label">Median</div><div class="stats-sm-val">${fNum(data.q2)}</div></div>
    <div class="stats-sm-item"><div class="stats-sm-label">Mean</div><div class="stats-sm-val">${fNum(data.mean)}</div></div>
    <div class="stats-sm-item"><div class="stats-sm-label">Q3</div><div class="stats-sm-val">${fNum(data.q3)}</div></div>
    <div class="stats-sm-item"><div class="stats-sm-label">Max</div><div class="stats-sm-val">${fNum(data.max)}</div></div>
    <div class="stats-sm-item"><div class="stats-sm-label">Std Dev</div><div class="stats-sm-val">${fNum(data.std)}</div></div>
    <div class="stats-sm-item"><div class="stats-sm-label">Outliers</div><div class="stats-sm-val" style="color:var(--red)">${data.outlier_count}</div></div>
  </div>`;

  // SVG Boxplot
  const range = data.upper_fence - data.lower_fence || 1;
  const toX = v => 60 + ((v - data.lower_fence) / range) * 480;

  const q1x = toX(data.q1);
  const q2x = toX(data.q2);
  const q3x = toX(data.q3);
  const minX = toX(Math.max(data.min, data.lower_fence));
  const maxX = toX(Math.min(data.max, data.upper_fence));
  const meanX = toX(data.mean);
  const CY = 100; const BH = 50;

  body.innerHTML = `
    <div class="boxplot-wrap">
      <h4 style="color:var(--text-dim);font-size:13px;margin-bottom:12px;">Box Plot — ${_esc(col)}</h4>
      <svg class="boxplot-svg" viewBox="0 0 600 200">
        <!-- Grid lines -->
        ${[0.25,0.5,0.75,1].map(f=>{
          const x = 60 + f*480;
          return `<line x1="${x}" y1="20" x2="${x}" y2="180" stroke="#2a2f45" stroke-width="1" stroke-dasharray="4"/>`;
        }).join('')}
        <!-- Whiskers -->
        <line x1="${minX}" y1="${CY}" x2="${q1x}" y2="${CY}" stroke="#94a3b8" stroke-width="2"/>
        <line x1="${q3x}" y1="${CY}" x2="${maxX}" y2="${CY}" stroke="#94a3b8" stroke-width="2"/>
        <!-- Whisker caps -->
        <line x1="${minX}" y1="${CY-BH/2}" x2="${minX}" y2="${CY+BH/2}" stroke="#94a3b8" stroke-width="2"/>
        <line x1="${maxX}" y1="${CY-BH/2}" x2="${maxX}" y2="${CY+BH/2}" stroke="#94a3b8" stroke-width="2"/>
        <!-- Box -->
        <rect x="${q1x}" y="${CY-BH/2}" width="${q3x-q1x}" height="${BH}"
              fill="rgba(99,102,241,0.25)" stroke="#6366f1" stroke-width="2" rx="3"/>
        <!-- Median -->
        <line x1="${q2x}" y1="${CY-BH/2}" x2="${q2x}" y2="${CY+BH/2}" stroke="#f472b6" stroke-width="3"/>
        <!-- Mean diamond -->
        <polygon points="${meanX},${CY-10} ${meanX+8},${CY} ${meanX},${CY+10} ${meanX-8},${CY}"
                 fill="#fbbf24" opacity="0.9"/>
        <!-- Labels -->
        <text x="${minX}" y="${CY+BH/2+16}" text-anchor="middle" fill="#94a3b8" font-size="10">${fNum(data.min)}</text>
        <text x="${q1x}" y="${CY-BH/2-6}" text-anchor="middle" fill="#94a3b8" font-size="10">Q1</text>
        <text x="${q2x}" y="${CY-BH/2-6}" text-anchor="middle" fill="#f472b6" font-size="10">Med</text>
        <text x="${q3x}" y="${CY-BH/2-6}" text-anchor="middle" fill="#94a3b8" font-size="10">Q3</text>
        <text x="${maxX}" y="${CY+BH/2+16}" text-anchor="middle" fill="#94a3b8" font-size="10">${fNum(data.max)}</text>
        <text x="${meanX}" y="${CY+BH/2+16}" text-anchor="middle" fill="#fbbf24" font-size="10">Mean</text>
        <!-- Legend -->
        <rect x="10" y="175" width="10" height="10" fill="#f472b6"/>
        <text x="24" y="184" fill="#94a3b8" font-size="10">Median</text>
        <polygon points="80,180 88,175 96,180 88,185" fill="#fbbf24"/>
        <text x="100" y="184" fill="#94a3b8" font-size="10">Mean</text>
      </svg>
    </div>`;
  _setEl('chartTitle', `Box Plot — ${col}`);
}

function renderCorrelation(data, body) {
  const cols = data.columns;
  const matrix = data.matrix;
  if (!cols || !matrix) { body.innerHTML = '<p style="color:var(--red);padding:20px">No data</p>'; return; }

  function corrColor(v) {
    if (v === null || isNaN(v)) return 'rgba(30,33,48,1)';
    const r = v >= 0 ? Math.round(99 + (99-30)*v) : 30;
    const g = v >= 0 ? Math.round(102 + (102-33)*v) : 33;
    const b = v >= 0 ? Math.round(241 + (241-48)*v) : 48;
    const alpha = Math.abs(v) * 0.85 + 0.15;
    if (v >= 0) {
      const intensity = v;
      return `rgba(${Math.round(30 + 69*intensity)}, ${Math.round(33 + 69*intensity)}, ${Math.round(48 + 193*intensity)}, 0.9)`;
    } else {
      const intensity = Math.abs(v);
      return `rgba(${Math.round(30 + 209*intensity)}, ${Math.round(33), Math.round(48)}, 0.9)`;
    }
  }

  function corrBgColor(v) {
    if (v === null || isNaN(v)) return '#1e2130';
    if (v >= 0.7)  return 'rgba(99,102,241,0.6)';
    if (v >= 0.4)  return 'rgba(99,102,241,0.3)';
    if (v >= 0.1)  return 'rgba(99,102,241,0.1)';
    if (v <= -0.7) return 'rgba(239,68,68,0.6)';
    if (v <= -0.4) return 'rgba(239,68,68,0.3)';
    if (v <= -0.1) return 'rgba(239,68,68,0.1)';
    return 'rgba(30,33,48,0.4)';
  }

  body.innerHTML = `<div class="corr-wrap">
    <table class="corr-table">
      <thead><tr><th></th>${cols.map(c=>`<th>${_esc(c.substring(0,12))}</th>`).join('')}</tr></thead>
      <tbody>
        ${matrix.map((row,i) => `<tr>
          <th>${_esc(cols[i].substring(0,12))}</th>
          ${row.map((v,j) => {
            const bg = corrBgColor(v);
            const txt = (v===null||isNaN(v)) ? '—' : v.toFixed(2);
            const color = i===j ? '#fff' : (Math.abs(v||0)>0.4 ? '#fff' : '#94a3b8');
            return `<td style="background:${bg};color:${color};font-weight:${i===j?700:400}">${txt}</td>`;
          }).join('')}
        </tr>`).join('')}
      </tbody>
    </table>
    <div style="display:flex;gap:20px;margin-top:12px;font-size:11px;color:var(--text-dim)">
      <span><span style="background:rgba(99,102,241,0.6);padding:2px 6px;border-radius:3px">■</span> Positive correlation</span>
      <span><span style="background:rgba(239,68,68,0.6);padding:2px 6px;border-radius:3px">■</span> Negative correlation</span>
    </div>
  </div>`;
  _setEl('chartTitle', '🔥 Correlation Matrix');
}

function renderNullHeatmap(data, body) {
  const cols = data.columns;
  const pct  = data.pct;
  const nulls = data.nulls;

  body.innerHTML = `<div class="null-grid">
    ${cols.map(c => {
      const p = pct[c] || 0;
      const n = nulls[c] || 0;
      const color = p > 50 ? '#ef4444' : p > 20 ? '#f59e0b' : p > 0 ? '#6366f1' : '#10b981';
      return `<div class="null-col-card">
        <div class="null-col-name" title="${_esc(c)}">${_esc(c)}</div>
        <div class="null-bar-bg">
          <div class="null-bar-fill" style="width:${Math.max(p,1)}%;background:${color}"></div>
        </div>
        <div class="null-pct-label">${n.toLocaleString()} nulls (${p}%)</div>
      </div>`;
    }).join('')}
  </div>`;
  _setEl('chartTitle', '🌡️ Missing Values Map');
}

function downloadChart() {
  const c = document.getElementById('mainChart');
  if (c) {
    const a = document.createElement('a');
    a.download = 'chart.png';
    a.href = c.toDataURL('image/png');
    a.click();
  } else {
    toast('No chart to download', 'info');
  }
}

// ─── Data Info ────────────────────────────────────────
function switchInfoTab(tab, btn) {
  document.querySelectorAll('.info-tab').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  loadInfoView(tab);
}

async function loadInfoView(tab) {
  const content = document.getElementById('infoContent');
  if (!state.meta) { content.innerHTML = '<p style="color:var(--text-dim);padding:20px">No data loaded</p>'; return; }
  showLoader();
  try {
    if (tab === 'overview') {
      const m = state.meta;
      const cols = m.columns || [];
      content.innerHTML = `
        <div class="info-table-wrap">
          <table class="info-table">
            <thead><tr>
              <th>#</th><th>Column</th><th>Type</th>
              <th>Nulls</th><th>% Null</th><th>Unique</th><th>Health</th>
            </tr></thead>
            <tbody>
              ${cols.map((c,i) => {
                const dt = m.dtypes[c] || '';
                const nu = (m.nulls[c]||0).toLocaleString();
                const np = m.null_pct[c] || 0;
                const uq = (m.uniques[c]||0).toLocaleString();
                const health = np === 0 ? '#10b981' : np < 10 ? '#f59e0b' : '#ef4444';
                const dtClass = dt.includes('int') ? 'dtype-int64' : dt.includes('float') ? 'dtype-float64' : dt.includes('object') ? 'dtype-object' : dt.includes('date') ? 'dtype-datetime' : dt.includes('bool') ? 'dtype-bool' : 'dtype-other';
                return `<tr>
                  <td style="color:var(--text-dim)">${i+1}</td>
                  <td style="font-weight:600">${_esc(c)}</td>
                  <td><span class="dtype-badge ${dtClass}">${dt}</span></td>
                  <td>${nu}</td>
                  <td style="color:${health}">${np}%</td>
                  <td>${uq}</td>
                  <td>
                    <div style="width:80px;height:6px;background:var(--bg3);border-radius:3px;overflow:hidden">
                      <div style="width:${100-np}%;height:100%;background:${health};border-radius:3px"></div>
                    </div>
                  </td>
                </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>`;
    } else if (tab === 'stats') {
      const r = await fetch('/api/stats');
      const d = await r.json();
      if (d.error) { content.innerHTML = `<p style="color:var(--red);padding:20px">${d.error}</p>`; return; }
      const cols = Object.keys(d);
      const metrics = ['count','mean','std','min','25%','50%','75%','max'];
      content.innerHTML = `
        <div class="info-table-wrap">
          <table class="stats-table">
            <thead><tr>
              <th>Metric</th>
              ${cols.map(c=>`<th>${_esc(c)}</th>`).join('')}
            </tr></thead>
            <tbody>
              ${metrics.map(m => `<tr>
                <td>${m}</td>
                ${cols.map(c => {
                  const v = d[c][m];
                  return `<td>${v !== null && v !== undefined ? v.toLocaleString(undefined, {maximumFractionDigits:4}) : '—'}</td>`;
                }).join('')}
              </tr>`).join('')}
            </tbody>
          </table>
        </div>`;
    } else if (tab === 'nullmap') {
      const r = await fetch('/api/chart', {
        method:'POST',
        headers:{'Content-Type':'application/json'},
        body: JSON.stringify({ chart_type:'null_heatmap', col:'', val_col:'' })
      });
      const d = await r.json();
      content.innerHTML = `<div style="padding-bottom:20px">`;
      const tmp = document.createElement('div');
      renderNullHeatmap(d, tmp);
      content.innerHTML = tmp.innerHTML;
    }
  } catch(e) { content.innerHTML = `<p style="color:var(--red);padding:20px">Error: ${e}</p>`; }
  finally { hideLoader(); }
}

// ─── Column Health Dashboard ──────────────────────────
function renderColumnHealth(m) {
  const grid = document.getElementById('columnHealthGrid');
  if (!grid || !m || !m.columns) return;
  const cols = m.columns.slice(0, 20); // top 20
  grid.innerHTML = cols.map(c => {
    const pct = m.null_pct[c] || 0;
    const health = 100 - pct;
    const color = pct === 0 ? '#10b981' : pct < 10 ? '#f59e0b' : '#ef4444';
    const badgeText = pct === 0 ? '✓ Clean' : `${pct}% null`;
    const badgeColor = pct === 0 ? 'rgba(16,185,129,.15);color:#34d399' : pct < 10 ? 'rgba(245,158,11,.15);color:#fbbf24' : 'rgba(239,68,68,.15);color:#f87171';
    return `<div class="col-health-row">
      <span class="col-health-name" title="${_esc(c)}">${_esc(c)}</span>
      <div class="col-health-bar-wrap">
        <div class="col-health-bar" style="width:${health}%;background:${color}"></div>
      </div>
      <span class="col-health-pct">${health.toFixed(0)}%</span>
      <span class="col-health-badge" style="background:${badgeColor}">${badgeText}</span>
    </div>`;
  }).join('');
}

// ─── Export ───────────────────────────────────────────
function exportData(fmt) {
  window.location.href = `/api/export?fmt=${fmt}`;
}

// ─── Modal ────────────────────────────────────────────
let _modalCb = null;
function openModal(title, bodyHtml, confirmCb) {
  _modalCb = confirmCb;
  document.getElementById('modalTitle').textContent = title;
  document.getElementById('modalBody').innerHTML = bodyHtml;
  document.getElementById('modal').classList.remove('hidden');
}
function closeModal() { document.getElementById('modal').classList.add('hidden'); _modalCb = null; }
function modalConfirmAction() { if (_modalCb) _modalCb(); closeModal(); }

// ─── Toast ────────────────────────────────────────────
let _toastTimer = null;
function toast(msg, type = 'info') {
  const t = document.getElementById('toast');
  const icons = { success:'fa-circle-check', error:'fa-circle-xmark', info:'fa-circle-info' };
  t.className = `toast ${type}`;
  t.innerHTML = `<i class="fas ${icons[type]||'fa-info'}"></i> ${msg}`;
  t.classList.remove('hidden');
  clearTimeout(_toastTimer);
  _toastTimer = setTimeout(() => t.classList.add('hidden'), 4000);
}

function setStatus(msg, type='info') {
  const colors = { success:'var(--green)', error:'var(--red)', info:'var(--accent2)' };
  const el = document.getElementById('statusText');
  if (el) el.textContent = msg;
  const pill = document.getElementById('statusPill');
  if (pill) pill.style.borderColor = colors[type] || 'transparent';
}

// ─── Loader ───────────────────────────────────────────
function showLoader() { document.getElementById('loader').classList.remove('hidden'); }
function hideLoader() { document.getElementById('loader').classList.add('hidden'); }

// ─── Helpers ──────────────────────────────────────────
function _esc(str) {
  return String(str)
    .replace(/&/g,'&amp;')
    .replace(/</g,'&lt;')
    .replace(/>/g,'&gt;')
    .replace(/"/g,'&quot;');
}
function fNum(n) {
  if (n === null || n === undefined) return '—';
  return typeof n === 'number' ? n.toLocaleString(undefined, {maximumFractionDigits:2}) : n;
}
