// Simple CSV Analytics & BI-Style Chart Builder

let rawRows = [];
let headers = [];
let columnMeta = []; // { name, type: 'numeric'|'date'|'categorical'|'unknown' }
let mainChart = null;
let filteredRows = [];
let filtersApplied = false;
let columnHints = { amount: null, rating: null, date: null, category: null };
let filterState = {
  category: "__all__",
  dateStart: "",
  dateEnd: "",
  amountMin: "",
  amountMax: "",
  ratingMin: "",
};
const presetCharts = {
  slotLine1: null,
  slotLine2: null,
  slotBar1: null,
  slotBar2: null,
  slotArea: null,
};

// Dashboard management
let dashboards = []; // [{ id, name, widgets: [{ id, title, config, note }] }]
let activeDashboardId = null;

const csvInput = document.getElementById("csvInput");
const loadSampleBtn = document.getElementById("loadSampleBtn");
const uploadMessage = document.getElementById("uploadMessage");
const previewTable = document.getElementById("previewTable");
const statsContainer = document.getElementById("statsContainer");

const chartTypeSelect = document.getElementById("chartType");
const xFieldSelect = document.getElementById("xField");
const yFieldSelect = document.getElementById("yField");
const seriesFieldSelect = document.getElementById("seriesField");
const aggregationSelect = document.getElementById("aggregation");
const generateChartBtn = document.getElementById("generateChartBtn");
const addChartToDashboardBtn = document.getElementById("addChartToDashboardBtn");
const chartMessage = document.getElementById("chartMessage");
const chartCanvas = document.getElementById("mainChart");
const dashboardChartsGrid = document.getElementById("dashboardChartsGrid");
const dashboardSection = document.querySelector(".shell");

// Dashboard picker / toolbar elements
const dashboardSelect = document.getElementById("dashboardSelect");
const addDashboardBtn = document.getElementById("addDashboardBtn");
const renameDashboardBtn = document.getElementById("renameDashboardBtn");
const deleteDashboardBtn = document.getElementById("deleteDashboardBtn");
const downloadChartImageBtn = document.getElementById("downloadChartImageBtn");
const downloadDashboardPngBtn = document.getElementById("downloadDashboardPngBtn");
const downloadDataCsvBtn = document.getElementById("downloadDataCsvBtn");
const downloadDataJsonBtn = document.getElementById("downloadDataJsonBtn");
const themeToggleBtn = document.getElementById("themeToggleBtn");

// Filter controls
const filterCategorySelect = document.getElementById("filterCategory");
const filterDateStartInput = document.getElementById("filterDateStart");
const filterDateEndInput = document.getElementById("filterDateEnd");
const filterAmountMinInput = document.getElementById("filterAmountMin");
const filterAmountMaxInput = document.getElementById("filterAmountMax");
const filterRatingMinInput = document.getElementById("filterRatingMin");
const applyFiltersBtn = document.getElementById("applyFiltersBtn");
const resetFiltersBtn = document.getElementById("resetFiltersBtn");
const filtersMessage = document.getElementById("filtersMessage");
const filtersAvailable = Boolean(applyFiltersBtn && resetFiltersBtn);

const chartPalette = ["#0b5cff", "#ff8a4c", "#06c2a8", "#9b6ef3", "#f43f5e"];
const THEME_KEY = "csv_dashboard_theme";

// --- Sample CSV for quick demo ---
const SAMPLE_CSV = `Date,Category,SubCategory,Amount,Quantity,Rating
2025-01-01,Electronics,Phones,1200.50,5,4.8
2025-01-02,Electronics,Laptops,2450.00,3,4.6
2025-01-03,Home,Kitchen,320.99,8,4.2
2025-01-03,Home,Furniture,980.00,2,4.1
2025-01-04,Clothing,Men,450.25,10,4.5
2025-01-04,Clothing,Women,680.10,7,4.7
2025-01-05,Electronics,Phones,980.00,4,4.9
2025-01-05,Home,Decor,210.75,6,4.0
2025-01-06,Clothing,Kids,320.00,9,4.3
2025-01-06,Electronics,Accessories,150.00,12,4.4`;

// --- Utilities ---

function setUploadMessage(text, type = "info") {
  uploadMessage.textContent = text || "";
  uploadMessage.classList.remove("message--error", "message--success", "message--info");
  if (text) {
    uploadMessage.classList.add(`message--${type}`);
  }
}

function setChartMessage(text, type = "") {
  chartMessage.textContent = text || "";
  chartMessage.classList.remove("message--error", "message--success", "message--info");
  if (text && type) {
    chartMessage.classList.add(`message--${type}`);
  }
}

function parseCSV(text) {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length === 0) {
    return { headers: [], rows: [] };
  }

  const headerLine = lines[0];
  const cols = headerLine.split(",").map((h) => h.trim());
  const rows = [];

  for (let i = 1; i < lines.length; i++) {
    const rowLine = lines[i];
    const values = rowLine.split(",");
    const obj = {};
    cols.forEach((col, idx) => {
      obj[col] = (values[idx] || "").trim();
    });
    rows.push(obj);
  }

  return { headers: cols, rows };
}

function detectColumnTypes(headers, rows) {
  const meta = [];
  const sampleSize = Math.min(rows.length, 50);

  headers.forEach((name) => {
    let numericCount = 0;
    let dateCount = 0;
    const uniques = new Set();

    for (let i = 0; i < sampleSize; i++) {
      const v = rows[i][name];
      if (v === null || v === undefined || v === "") continue;
      const num = Number(v);
      if (!Number.isNaN(num) && v.trim() !== "") {
        numericCount++;
      }
      const d = Date.parse(v);
      if (!Number.isNaN(d)) {
        dateCount++;
      }
      uniques.add(v);
      if (uniques.size > 80) {
        // avoid growing too large
        break;
      }
    }

    let type = "unknown";
    if (numericCount / sampleSize > 0.7 && sampleSize > 0) {
      type = "numeric";
    } else if (dateCount / sampleSize > 0.7 && sampleSize > 0) {
      type = "date";
    } else if (uniques.size > 0 && uniques.size <= Math.max(20, sampleSize * 0.6)) {
      type = "categorical";
    }

    meta.push({ name, type });
  });

  return meta;
}

function deriveColumnHints(meta) {
  const hints = { amount: null, rating: null, date: null, category: null };
  meta.forEach((m) => {
    const lower = m.name.toLowerCase();
    if (!hints.amount && lower.includes("amount")) {
      hints.amount = m.name;
    }
    if (!hints.rating && lower.includes("rating")) {
      hints.rating = m.name;
    }
    if (!hints.date && m.type === "date") {
      hints.date = m.name;
    }
    if (!hints.category && m.type === "categorical") {
      hints.category = m.name;
    }
  });
  return hints;
}

function computeMetricStats(columnName, rows) {
  if (!columnName || !rows.length) return null;
  let count = 0;
  let sum = 0;
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;

  rows.forEach((row) => {
    const raw = row[columnName];
    if (raw === null || raw === undefined || raw === "") return;
    const num = Number(raw);
    if (Number.isNaN(num)) return;
    count++;
    sum += num;
    if (num < min) min = num;
    if (num > max) max = num;
  });

  if (!count) return null;
  return {
    column: columnName,
    count,
    sum,
    avg: sum / count,
    min,
    max,
  };
}

function computeTopCategory(rows) {
  if (!columnHints.category || !columnHints.amount) return null;
  const totals = new Map();
  rows.forEach((row) => {
    const key = row[columnHints.category];
    if (!key) return;
    const amt = Number(row[columnHints.amount]);
    if (Number.isNaN(amt)) return;
    totals.set(key, (totals.get(key) || 0) + amt);
  });
  if (!totals.size) return null;
  const [name, total] = Array.from(totals.entries()).sort((a, b) => b[1] - a[1])[0];
  return { name, total };
}

function findNumericColumn(keyword) {
  if (!keyword) return null;
  const lower = keyword.toLowerCase();
  const match = columnMeta.find((col) => col.type === "numeric" && col.name.toLowerCase().includes(lower));
  if (match) return match.name;
  const numericCols = columnMeta.filter((col) => col.type === "numeric");
  if (!numericCols.length) return null;
  const fallback = numericCols.find((col) => col.name !== columnHints.amount);
  return (fallback || numericCols[0]).name;
}

function parseDateValue(value) {
  const parsed = Date.parse(value);
  if (Number.isNaN(parsed)) return null;
  const date = new Date(parsed);
  return {
    iso: date.toISOString().split("T")[0],
    label: date.toLocaleDateString(undefined, { month: "short", day: "numeric" }),
    weekDay: date.getDay(),
    monthKey: `${date.getFullYear()}-${date.getMonth()}`,
    monthLabel: date.toLocaleDateString(undefined, { month: "short" }),
  };
}

function hexToRgba(hex, alpha) {
  const sanitized = hex.replace("#", "");
  const bigint = parseInt(sanitized, 16);
  const r = (bigint >> 16) & 255;
  const g = (bigint >> 8) & 255;
  const b = bigint & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function buildAmountTrendConfig(rows) {
  if (!columnHints.date || !columnHints.amount) return null;
  const map = new Map();
  rows.forEach((row) => {
    const info = parseDateValue(row[columnHints.date]);
    if (!info) return;
    const amount = Number(row[columnHints.amount]);
    if (Number.isNaN(amount)) return;
    const bucket = map.get(info.iso) || { label: info.label, value: 0 };
    bucket.value += amount;
    map.set(info.iso, bucket);
  });
  const entries = Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  if (!entries.length) return null;
  const labels = entries.map(([, bucket]) => bucket.label);
  const values = entries.map(([, bucket]) => bucket.value);
  return buildChartConfig(
    "line",
    {
      labels,
      datasets: [
        {
          label: "Amount",
          data: values,
          borderColor: "#0b5cff",
          backgroundColor: "rgba(11, 92, 255, 0.2)",
          fill: true,
          tension: 0.35,
          pointRadius: 0,
        },
      ],
    },
    {
      scales: {
        x: { ticks: { color: "#94a3b8" }, grid: { color: "rgba(148,163,184,0.2)" } },
        y: { ticks: { color: "#94a3b8" }, grid: { color: "rgba(148,163,184,0.2)" } },
      },
    }
  );
}

function buildQuantityTrendConfig(rows) {
  if (!columnHints.date) return null;
  const quantityColumn = findNumericColumn("quantity");
  if (!quantityColumn) return null;
  const map = new Map();
  rows.forEach((row) => {
    const info = parseDateValue(row[columnHints.date]);
    if (!info) return;
    const qty = Number(row[quantityColumn]);
    if (Number.isNaN(qty)) return;
    const bucket = map.get(info.iso) || { label: info.label, value: 0 };
    bucket.value += qty;
    map.set(info.iso, bucket);
  });
  const entries = Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  if (!entries.length) return null;
  const labels = entries.map(([, bucket]) => bucket.label);
  const values = entries.map(([, bucket]) => bucket.value);
  return buildChartConfig(
    "line",
    {
      labels,
      datasets: [
        {
          label: quantityColumn,
          data: values,
          borderColor: "#ff8a4c",
          backgroundColor: "rgba(255,138,76,0.2)",
          fill: true,
          tension: 0.35,
          pointRadius: 0,
        },
      ],
    },
    {
      scales: {
        x: { ticks: { color: "#94a3b8" }, grid: { color: "rgba(148,163,184,0.2)" } },
        y: { ticks: { color: "#94a3b8" }, grid: { color: "rgba(148,163,184,0.2)" } },
      },
    }
  );
}

function buildWeeklyTotalsConfig(rows) {
  if (!columnHints.date || !columnHints.amount) return null;
  const totals = Array(7).fill(0);
  rows.forEach((row) => {
    const info = parseDateValue(row[columnHints.date]);
    if (!info) return;
    const amount = Number(row[columnHints.amount]);
    if (Number.isNaN(amount)) return;
    totals[info.weekDay] += amount;
  });
  if (!totals.some((value) => value !== 0)) return null;
  const weekdayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  return buildChartConfig(
    "bar",
    {
      labels: weekdayNames,
      datasets: [
        {
          label: "Amount",
          data: totals,
          backgroundColor: "#5b8ff9",
          borderRadius: 6,
        },
      ],
    },
    {
      scales: {
        x: { ticks: { color: "#94a3b8" }, grid: { display: false } },
        y: { ticks: { color: "#94a3b8" }, grid: { color: "rgba(148,163,184,0.2)" } },
      },
    }
  );
}

function buildMonthlyTotalsConfig(rows) {
  if (!columnHints.date || !columnHints.amount) return null;
  const map = new Map();
  rows.forEach((row) => {
    const info = parseDateValue(row[columnHints.date]);
    if (!info) return;
    const amount = Number(row[columnHints.amount]);
    if (Number.isNaN(amount)) return;
    const bucket = map.get(info.monthKey) || { label: info.monthLabel, value: 0 };
    bucket.value += amount;
    map.set(info.monthKey, bucket);
  });
  const entries = Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  if (!entries.length) return null;
  const labels = entries.map(([, bucket]) => bucket.label);
  const values = entries.map(([, bucket]) => bucket.value);
  return buildChartConfig(
    "bar",
    {
      labels,
      datasets: [
        {
          label: "Amount",
          data: values,
          backgroundColor: "#9b6ef3",
          borderRadius: 6,
        },
      ],
    },
    {
      scales: {
        x: { ticks: { color: "#94a3b8" }, grid: { display: false } },
        y: { ticks: { color: "#94a3b8" }, grid: { color: "rgba(148,163,184,0.2)" } },
      },
    }
  );
}

function buildStackedAreaConfig(rows) {
  if (!columnHints.date || !columnHints.category || !columnHints.amount) return null;
  const dateMap = new Map();
  rows.forEach((row) => {
    const info = parseDateValue(row[columnHints.date]);
    if (!info) return;
    dateMap.set(info.iso, info.label);
  });
  const sortedDates = Array.from(dateMap.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  if (!sortedDates.length) return null;
  const topCategories = getTopCategoriesByAmount(rows, 3);
  if (!topCategories.length) return null;
  const valueMap = new Map();
  rows.forEach((row) => {
    const info = parseDateValue(row[columnHints.date]);
    if (!info) return;
    const category = row[columnHints.category];
    if (!category) return;
    const amount = Number(row[columnHints.amount]);
    if (Number.isNaN(amount)) return;
    const key = `${info.iso}|${category}`;
    valueMap.set(key, (valueMap.get(key) || 0) + amount);
  });
  const datasets = topCategories.map((cat, idx) => {
    const values = sortedDates.map(([iso]) => valueMap.get(`${iso}|${cat}`) || 0);
    return {
      label: cat,
      data: values,
      borderColor: chartPalette[idx % chartPalette.length],
      backgroundColor: hexToRgba(chartPalette[idx % chartPalette.length], 0.25),
      fill: idx === 0 ? "origin" : "-1",
      tension: 0.35,
      pointRadius: 0,
    };
  });

  return buildChartConfig(
    "line",
    {
      labels: sortedDates.map(([, label]) => label),
      datasets,
    },
    {
      scales: {
        x: { stacked: true, ticks: { color: "#94a3b8" }, grid: { color: "rgba(148,163,184,0.15)" } },
        y: { stacked: true, ticks: { color: "#94a3b8" }, grid: { color: "rgba(148,163,184,0.15)" } },
      },
    }
  );
}

function getTopCategoriesByAmount(rows, limit) {
  if (!columnHints.category || !columnHints.amount) return [];
  const totals = new Map();
  rows.forEach((row) => {
    const key = row[columnHints.category];
    if (!key) return;
    const amt = Number(row[columnHints.amount]);
    if (Number.isNaN(amt)) return;
    totals.set(key, (totals.get(key) || 0) + amt);
  });
  return Array.from(totals.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([key]) => key);
}

function renderPresetCharts(rows = getActiveRows()) {
  if (typeof Chart === "undefined") return;
  const slots = [
    { id: "slotLine1", builder: buildAmountTrendConfig, fallback: "Amount vs Date unavailable" },
    { id: "slotLine2", builder: buildQuantityTrendConfig, fallback: "Need quantity/date columns" },
    { id: "slotBar1", builder: buildWeeklyTotalsConfig, fallback: "Need date + amount columns" },
    { id: "slotBar2", builder: buildMonthlyTotalsConfig, fallback: "Need date + amount columns" },
    { id: "slotArea", builder: buildStackedAreaConfig, fallback: "Need date, category, and amount" },
  ];

  slots.forEach((slot) => {
    const canvas = document.getElementById(slot.id);
    if (!canvas) return;
    if (!rows.length) {
      if (presetChartRefs[slot.id]) {
        presetChartRefs[slot.id].destroy();
        presetChartRefs[slot.id] = null;
      }
      drawCanvasMessage(canvas, "Upload data to view this chart");
      return;
    }
    const config = slot.builder(rows);
    if (!config) {
      if (presetChartRefs[slot.id]) {
        presetChartRefs[slot.id].destroy();
        presetChartRefs[slot.id] = null;
      }
      drawCanvasMessage(canvas, slot.fallback);
      return;
    }
    if (presetChartRefs[slot.id]) {
      presetChartRefs[slot.id].destroy();
    }
    presetChartRefs[slot.id] = new Chart(canvas, config);
  });
}

function formatNumber(value, decimals = 2) {
  return Number(value).toLocaleString(undefined, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function renderStats(rows) {
  statsContainer.innerHTML = "";
  if (!rows.length) {
    const msg = document.createElement("div");
    msg.className = "message message--info";
    msg.textContent = "No rows available. Upload data to populate the dashboard.";
    statsContainer.appendChild(msg);
    return;
  }

  const amountStats = computeMetricStats(columnHints.amount, rows);
  const ratingStats = computeMetricStats(columnHints.rating, rows);

  const cards = [];
  if (amountStats) {
    cards.push({
      label: "Revenue (total)",
      value: formatNumber(amountStats.sum, 2),
      meta: `Avg ${formatNumber(amountStats.avg, 2)} • Min ${formatNumber(amountStats.min, 2)} • Max ${formatNumber(
        amountStats.max,
        2
      )}`,
    });
  }

  if (ratingStats) {
    cards.push({
      label: "Review rating (avg)",
      value: formatNumber(ratingStats.avg, 2),
      meta: `Count ${ratingStats.count} • Min ${formatNumber(ratingStats.min, 2)} • Max ${formatNumber(
        ratingStats.max,
        2
      )}`,
    });
  }

  cards.push({
    label: "Rows in view",
    value: rows.length.toLocaleString(),
    meta: filtersApplied ? `Filtered from ${rawRows.length}` : "Showing all records",
  });

  if (columnHints.category) {
    const top = computeTopCategory(rows);
    if (top) {
      cards.push({
        label: "Top category",
        value: top.name,
        meta: `Total ${formatNumber(top.total, 2)}`,
      });
    }
    const uniqueCategories = new Set(rows.map((row) => row[columnHints.category]).filter(Boolean));
    cards.push({
      label: "Unique categories",
      value: uniqueCategories.size.toLocaleString(),
      meta: "Detected from dataset",
    });
  }

  cards.slice(0, 4).forEach((cardInfo) => {
    const card = document.createElement("div");
    card.className = "kpi-card";
    const label = document.createElement("div");
    label.className = "kpi-card__label";
    label.textContent = cardInfo.label;

    const value = document.createElement("div");
    value.className = "kpi-card__value";
    value.textContent = cardInfo.value;

    const meta = document.createElement("div");
    meta.className = "kpi-card__meta";
    meta.textContent = cardInfo.meta;

    card.appendChild(label);
    card.appendChild(value);
    card.appendChild(meta);
    statsContainer.appendChild(card);
  });
}

function getActiveRows() {
  if (!rawRows.length) return [];
  return filtersApplied ? filteredRows : rawRows;
}

function resetFilterState() {
  if (!filtersAvailable) {
    filtersApplied = false;
    filteredRows = rawRows.slice();
    return;
  }
  filtersApplied = false;
  filterState = {
    category: "__all__",
    dateStart: "",
    dateEnd: "",
    amountMin: "",
    amountMax: "",
    ratingMin: "",
  };
  filteredRows = rawRows.slice();
  syncFilterControls();
  updateFiltersMessage(getActiveRows().length);
}

function syncFilterControls() {
  if (!filtersAvailable) return;
  filterCategorySelect.value = filterState.category;
  filterDateStartInput.value = filterState.dateStart;
  filterDateEndInput.value = filterState.dateEnd;
  filterAmountMinInput.value = filterState.amountMin;
  filterAmountMaxInput.value = filterState.amountMax;
  filterRatingMinInput.value = filterState.ratingMin;
}

function populateFilterControls() {
  if (!filtersAvailable) return;
  filterCategorySelect.innerHTML = "";
  const defaultOpt = document.createElement("option");
  defaultOpt.value = "__all__";
  defaultOpt.textContent = "All categories";
  filterCategorySelect.appendChild(defaultOpt);

  if (!columnHints.category) {
    filterCategorySelect.disabled = true;
  } else {
    const unique = Array.from(
      new Set(rawRows.map((row) => row[columnHints.category]).filter((v) => v !== undefined && v !== ""))
    ).sort();
    unique.forEach((value) => {
      const opt = document.createElement("option");
      opt.value = value;
      opt.textContent = value;
      filterCategorySelect.appendChild(opt);
    });
    filterCategorySelect.disabled = false;
  }

  const hasDate = Boolean(columnHints.date);
  filterDateStartInput.disabled = !hasDate;
  filterDateEndInput.disabled = !hasDate;

  const hasAmount = Boolean(columnHints.amount);
  filterAmountMinInput.disabled = !hasAmount;
  filterAmountMaxInput.disabled = !hasAmount;

  const hasRating = Boolean(columnHints.rating);
  filterRatingMinInput.disabled = !hasRating;

  applyFiltersBtn.disabled = !rawRows.length;
  resetFiltersBtn.disabled = !rawRows.length;

  syncFilterControls();
  updateFiltersMessage(getActiveRows().length);
}

function isFilterActive(state) {
  return (
    (state.category && state.category !== "__all__") ||
    state.dateStart ||
    state.dateEnd ||
    state.amountMin ||
    state.amountMax ||
    state.ratingMin
  );
}

function rowMatchesFilters(row) {
  // Category
  if (filterState.category !== "__all__" && columnHints.category) {
    if ((row[columnHints.category] || "").toString() !== filterState.category) {
      return false;
    }
  }

  // Date range
  if (columnHints.date && (filterState.dateStart || filterState.dateEnd)) {
    const rawValue = row[columnHints.date];
    const dateValue = Date.parse(rawValue);
    if (Number.isNaN(dateValue)) {
      return false;
    }
    if (filterState.dateStart) {
      const start = Date.parse(filterState.dateStart);
      if (dateValue < start) return false;
    }
    if (filterState.dateEnd) {
      const end = Date.parse(filterState.dateEnd);
      if (dateValue > end) return false;
    }
  }

  // Amount range
  if (columnHints.amount) {
    const amount = Number(row[columnHints.amount]);
    if (filterState.amountMin && !Number.isNaN(amount) && amount < Number(filterState.amountMin)) {
      return false;
    }
    if (filterState.amountMax && !Number.isNaN(amount) && amount > Number(filterState.amountMax)) {
      return false;
    }
  }

  // Rating minimum
  if (columnHints.rating && filterState.ratingMin) {
    const rating = Number(row[columnHints.rating]);
    if (Number.isNaN(rating) || rating < Number(filterState.ratingMin)) {
      return false;
    }
  }

  return true;
}

function applyFiltersFromControls() {
  if (!filtersAvailable) return;
  if (!rawRows.length) return;
  filterState = {
    category: filterCategorySelect.value || "__all__",
    dateStart: filterDateStartInput.value,
    dateEnd: filterDateEndInput.value,
    amountMin: filterAmountMinInput.value,
    amountMax: filterAmountMaxInput.value,
    ratingMin: filterRatingMinInput.value,
  };

  filtersApplied = isFilterActive(filterState);
  filteredRows = filtersApplied ? rawRows.filter((row) => rowMatchesFilters(row)) : rawRows.slice();
  refreshDataViews();
}

function resetFilters() {
  if (!filtersAvailable) return;
  if (!rawRows.length) return;
  resetFilterState();
  refreshDataViews();
}

function updateFiltersMessage(rowsCount) {
  if (!filtersAvailable || !filtersMessage) return;
  filtersMessage.classList.remove("message--info", "message--error", "message--success");
  if (!rawRows.length) {
    filtersMessage.textContent = "Upload a CSV to enable filters.";
    filtersMessage.classList.add("message--info");
    return;
  }
  if (!filtersApplied) {
    filtersMessage.textContent = `${rowsCount} rows (no filters applied).`;
    filtersMessage.classList.add("message--info");
  } else if (!rowsCount) {
    filtersMessage.textContent = "No rows match the current filters.";
    filtersMessage.classList.add("message--error");
  } else {
    filtersMessage.textContent = `${rowsCount} rows after filters.`;
    filtersMessage.classList.add("message--success");
  }
}

function refreshDataViews() {
  const rows = getActiveRows();
  renderPreview(headers, rows);
  renderStats(rows);
  updateFiltersMessage(rows.length);
  updatePresetCharts(rows);
}

function getFilterSuffix() {
  if (!rawRows.length) return "no-data";
  return filtersApplied ? "filtered" : "all";
}

function renderPreview(headers, rows) {
  const thead = previewTable.querySelector("thead");
  const tbody = previewTable.querySelector("tbody");
  thead.innerHTML = "";
  tbody.innerHTML = "";

  if (!headers.length) {
    return;
  }

  const headerRow = document.createElement("tr");
  headers.forEach((h) => {
    const th = document.createElement("th");
    th.textContent = h;
    headerRow.appendChild(th);
  });
  thead.appendChild(headerRow);

  const maxRows = 40;
  rows.slice(0, maxRows).forEach((row) => {
    const tr = document.createElement("tr");
    headers.forEach((h) => {
      const td = document.createElement("td");
      td.textContent = row[h];
      tr.appendChild(td);
    });
    tbody.appendChild(tr);
  });
}

function populateFieldSelectors(meta) {
  xFieldSelect.innerHTML = "";
  yFieldSelect.innerHTML = "";
  seriesFieldSelect.innerHTML = "";

  const categoricalOrDate = meta.filter((m) => m.type === "categorical" || m.type === "date");
  const numericCols = meta.filter((m) => m.type === "numeric");

  // X field
  categoricalOrDate.forEach((m) => {
    const opt = document.createElement("option");
    opt.value = m.name;
    opt.textContent = `${m.name} (${m.type})`;
    xFieldSelect.appendChild(opt);
  });
  // If no categorical/date, allow numeric as fallback
  if (!categoricalOrDate.length) {
    numericCols.forEach((m) => {
      const opt = document.createElement("option");
      opt.value = m.name;
      opt.textContent = `${m.name} (numeric)`;
      xFieldSelect.appendChild(opt);
    });
  }

  // Y field (numeric only)
  numericCols.forEach((m) => {
    const opt = document.createElement("option");
    opt.value = m.name;
    opt.textContent = m.name;
    yFieldSelect.appendChild(opt);
  });

  // Series / group field
  const emptyOpt = document.createElement("option");
  emptyOpt.value = "";
  emptyOpt.textContent = "(none)";
  seriesFieldSelect.appendChild(emptyOpt);

  meta.forEach((m) => {
    const opt = document.createElement("option");
    opt.value = m.name;
    opt.textContent = m.name;
    seriesFieldSelect.appendChild(opt);
  });

  const hasNumeric = numericCols.length > 0;
  generateChartBtn.disabled = !hasNumeric;
  if (!hasNumeric) {
    setChartMessage("No numeric columns detected. Charts require at least one numeric field.", "info");
  } else {
    setChartMessage("Choose a chart type and fields, then click Generate Chart.", "info");
  }
}

// --- Aggregation helpers ---

function aggregateByKey(rows, keyField, valueField, agg, filterFn) {
  const map = new Map();
  rows.forEach((row) => {
    if (filterFn && !filterFn(row)) return;
    const key = row[keyField];
    if (key === null || key === undefined || key === "") return;
    let bucket = map.get(key);
    if (!bucket) {
      bucket = { sum: 0, count: 0 };
      map.set(key, bucket);
    }
    if (agg === "count") {
      bucket.count += 1;
    } else {
      const v = Number(row[valueField]);
      if (Number.isNaN(v)) return;
      bucket.sum += v;
      bucket.count += 1;
    }
  });

  const labels = [];
  const values = [];
  map.forEach((bucket, key) => {
    labels.push(key);
    if (agg === "count") {
      values.push(bucket.count);
    } else if (agg === "avg") {
      values.push(bucket.count ? bucket.sum / bucket.count : 0);
    } else {
      values.push(bucket.sum);
    }
  });

  return { labels, values };
}

function aggregateByTwoKeys(rows, xField, seriesField, yField, agg) {
  const outerMap = new Map(); // series -> inner map
  const xValuesSet = new Set();

  rows.forEach((row) => {
    const seriesKey = row[seriesField] || "(missing)";
    const xKey = row[xField];
    if (xKey === null || xKey === undefined || xKey === "") return;
    xValuesSet.add(xKey);
    let inner = outerMap.get(seriesKey);
    if (!inner) {
      inner = new Map();
      outerMap.set(seriesKey, inner);
    }
    let bucket = inner.get(xKey);
    if (!bucket) {
      bucket = { sum: 0, count: 0 };
      inner.set(xKey, bucket);
    }
    if (agg === "count") {
      bucket.count += 1;
    } else {
      const v = Number(row[yField]);
      if (Number.isNaN(v)) return;
      bucket.sum += v;
      bucket.count += 1;
    }
  });

  const xLabels = Array.from(xValuesSet);

  const seriesData = [];
  outerMap.forEach((inner, seriesKey) => {
    const values = xLabels.map((x) => {
      const b = inner.get(x);
      if (!b) return 0;
      if (agg === "count") return b.count;
      if (agg === "avg") return b.count ? b.sum / b.count : 0;
      return b.sum;
    });
    seriesData.push({ label: seriesKey, values });
  });

  return { xLabels, seriesData };
}

function getNumericColumn(preferred = []) {
  if (!columnMeta.length) return null;
  for (const fragment of preferred) {
    const found = columnMeta.find(
      (m) => m.type === "numeric" && m.name.toLowerCase().includes(fragment.toLowerCase())
    );
    if (found) return found.name;
  }
  const fallback = columnMeta.find((m) => m.type === "numeric");
  return fallback ? fallback.name : null;
}

function aggregateSeriesByDate(rows, valueCol, mode = "sum") {
  if (!columnHints.date || !valueCol) return null;
  const buckets = new Map();
  rows.forEach((row) => {
    const rawDate = row[columnHints.date];
    if (!rawDate) return;
    const millis = Date.parse(rawDate);
    if (Number.isNaN(millis)) return;
    const label = new Date(millis).toISOString().split("T")[0];
    const value = Number(row[valueCol]);
    if (Number.isNaN(value)) return;
    let bucket = buckets.get(label);
    if (!bucket) {
      bucket = { sum: 0, count: 0 };
      buckets.set(label, bucket);
    }
    bucket.sum += value;
    bucket.count += 1;
  });
  const labels = Array.from(buckets.keys()).sort();
  if (!labels.length) return null;
  const data = labels.map((label) => {
    const bucket = buckets.get(label);
    return mode === "avg" ? bucket.sum / bucket.count : bucket.sum;
  });
  return { labels, data };
}

function aggregateSeriesByWeekday(rows, valueCol) {
  if (!columnHints.date || !valueCol) return null;
  const names = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const totals = Array(7).fill(0);
  rows.forEach((row) => {
    const rawDate = row[columnHints.date];
    const millis = Date.parse(rawDate);
    if (Number.isNaN(millis)) return;
    const weekday = new Date(millis).getDay();
    const value = Number(row[valueCol]);
    if (Number.isNaN(value)) return;
    totals[weekday] += value;
  });
  const labels = names.slice(1).concat(names[0]); // start week on Mon
  const data = labels.map((name) => {
    const idx = names.indexOf(name);
    return totals[idx];
  });
  if (data.every((v) => v === 0)) return null;
  return { labels, data };
}

function aggregateSeriesByMonth(rows, valueCol) {
  if (!columnHints.date || !valueCol) return null;
  const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const buckets = new Map();
  rows.forEach((row) => {
    const millis = Date.parse(row[columnHints.date]);
    if (Number.isNaN(millis)) return;
    const date = new Date(millis);
    const key = `${date.getFullYear()}-${String(date.getMonth()).padStart(2, "0")}`;
    const value = Number(row[valueCol]);
    if (Number.isNaN(value)) return;
    buckets.set(key, (buckets.get(key) || 0) + value);
  });
  const labels = Array.from(buckets.keys()).sort();
  if (!labels.length) return null;
  const displayLabels = labels.map((key) => {
    const [, month] = key.split("-");
    return monthNames[Number(month)];
  });
  const data = labels.map((key) => buckets.get(key));
  return { labels: displayLabels, data };
}

function buildStackedCategorySeries(rows, valueCol) {
  if (!columnHints.date || !columnHints.category || !valueCol) return null;
  const dateSet = new Set();
  const totalsByCategory = new Map();
  const matrix = new Map(); // date -> Map(category -> sum)

  rows.forEach((row) => {
    const rawDate = row[columnHints.date];
    const category = row[columnHints.category];
    if (!rawDate || !category) return;
    const millis = Date.parse(rawDate);
    if (Number.isNaN(millis)) return;
    const dateKey = new Date(millis).toISOString().split("T")[0];
    const value = Number(row[valueCol]);
    if (Number.isNaN(value)) return;

    dateSet.add(dateKey);
    totalsByCategory.set(category, (totalsByCategory.get(category) || 0) + value);

    let perDate = matrix.get(dateKey);
    if (!perDate) {
      perDate = new Map();
      matrix.set(dateKey, perDate);
    }
    perDate.set(category, (perDate.get(category) || 0) + value);
  });

  const labels = Array.from(dateSet).sort();
  if (!labels.length) return null;

  const topCategories = Array.from(totalsByCategory.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([cat]) => cat);

  const palette = ["rgba(11,92,255,1)", "rgba(6,194,168,1)", "rgba(255,138,76,1)", "rgba(236,72,153,1)"];
  const datasets = topCategories.map((cat, idx) => ({
    label: cat,
    data: labels.map((date) => {
      const perDate = matrix.get(date);
      return perDate ? perDate.get(cat) || 0 : 0;
    }),
    borderColor: palette[idx],
    backgroundColor: palette[idx].replace("1)", "0.25)"),
    fill: true,
    tension: 0.4,
    borderWidth: 1.5,
    stack: "stackedArea",
  }));

  return { labels, datasets };
}
// --- Chart building ---

function buildChartConfig(type, data, options = {}) {
  return {
    type,
    data,
    options: {
      responsive: true,
      maintainAspectRatio: false,
      scales: options.scales || {},
      plugins: {
        legend: {
          display: options.displayLegend !== false,
          labels: {
            color: "#4b5563",
          },
        },
        tooltip: {
          callbacks: options.tooltipCallbacks || {},
        },
      },
    },
  };
}

function updatePresetChart(canvasId, config) {
  if (presetCharts[canvasId]) {
    presetCharts[canvasId].destroy();
    presetCharts[canvasId] = null;
  }
  const canvas = document.getElementById(canvasId);
  if (!canvas || !config) return;
  presetCharts[canvasId] = new Chart(canvas, config);
}

function buildLineChartConfig(labels, data, label, color, fill = false) {
  return buildChartConfig("line", {
    labels,
    datasets: [
      {
        label,
        data,
        borderColor: color,
        backgroundColor: fill ? color.replace("1)", "0.15)") : color,
        fill,
        tension: 0.35,
        pointRadius: 0,
      },
    ],
  }, {
    scales: {
      x: {
        ticks: { color: "#6b7280" },
        grid: { color: "rgba(226, 232, 240, 0.6)" },
      },
      y: {
        ticks: { color: "#6b7280" },
        grid: { color: "rgba(226, 232, 240, 0.6)" },
      },
    },
    plugins: {
      legend: { display: false },
    },
  });
}

function buildBarChartConfig(labels, data, label, color) {
  return buildChartConfig("bar", {
    labels,
    datasets: [
      {
        label,
        data,
        backgroundColor: color,
        borderRadius: 6,
      },
    ],
  }, {
    scales: {
      x: {
        ticks: { color: "#6b7280" },
        grid: { display: false },
      },
      y: {
        ticks: { color: "#6b7280" },
        grid: { color: "rgba(226, 232, 240, 0.6)" },
      },
    },
    plugins: {
      legend: { display: false },
    },
  });
}

function buildStackedAreaConfig(labels, datasets) {
  return buildChartConfig("line", { labels, datasets }, {
    scales: {
      x: {
        stacked: true,
        ticks: { color: "#6b7280" },
        grid: { color: "rgba(226, 232, 240, 0.4)" },
      },
      y: {
        stacked: true,
        ticks: { color: "#6b7280" },
        grid: { color: "rgba(226, 232, 240, 0.4)" },
      },
    },
  });
}

function updatePresetCharts(rows) {
  const amountCol = columnHints.amount || getNumericColumn(["amount", "total", "revenue"]);
  const quantityCol = getNumericColumn(["quantity", "qty", "purchases"]);
  const ratingCol = columnHints.rating || getNumericColumn(["rating", "score"]);

  if (!rows.length) {
    Object.keys(presetCharts).forEach((key) => updatePresetChart(key, null));
    return;
  }

  const lineAmount = aggregateSeriesByDate(rows, amountCol, "sum");
  updatePresetChart(
    "slotLine1",
    lineAmount ? buildLineChartConfig(lineAmount.labels, lineAmount.data, "Amount", "rgba(11,92,255,1)") : null
  );

  const lineSecondarySource = ratingCol || quantityCol;
  const lineSecondary = aggregateSeriesByDate(rows, lineSecondarySource, ratingCol ? "avg" : "sum");
  updatePresetChart(
    "slotLine2",
    lineSecondary
      ? buildLineChartConfig(
          lineSecondary.labels,
          lineSecondary.data,
          ratingCol ? "Rating" : "Quantity",
          "rgba(6,194,168,1)"
        )
      : null
  );

  const weekly = aggregateSeriesByWeekday(rows, amountCol);
  updatePresetChart(
    "slotBar1",
    weekly ? buildBarChartConfig(weekly.labels, weekly.data, "Weekly totals", "rgba(11,92,255,0.85)") : null
  );

  const monthly = aggregateSeriesByMonth(rows, amountCol);
  updatePresetChart(
    "slotBar2",
    monthly ? buildBarChartConfig(monthly.labels, monthly.data, "Monthly totals", "rgba(11,92,255,0.85)") : null
  );

  const areaDataset = buildStackedCategorySeries(rows, amountCol);
  updatePresetChart("slotArea", areaDataset ? buildStackedAreaConfig(areaDataset.labels, areaDataset.datasets) : null);
}

// --- Theme helpers ---

function applyTheme(theme) {
  const isDark = theme === "dark";
  document.documentElement.classList.toggle("dark-theme", isDark);
  if (themeToggleBtn) {
    themeToggleBtn.textContent = isDark ? "Light mode" : "Dark mode";
  }
}

function loadTheme() {
  const saved = window.localStorage.getItem(THEME_KEY) || "light";
  applyTheme(saved);
}
// --- Dashboard management ---

const DASHBOARD_STORAGE_KEY = "csv_dashboards_v1";

function loadDashboardsFromStorage() {
  try {
    const raw = window.localStorage.getItem(DASHBOARD_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed;
  } catch {
    return [];
  }
}

function saveDashboardsToStorage() {
  try {
    window.localStorage.setItem(DASHBOARD_STORAGE_KEY, JSON.stringify(dashboards));
  } catch {
    // ignore
  }
}

function ensureDefaultDashboard() {
  dashboards = loadDashboardsFromStorage();
  if (!dashboards.length) {
    dashboards = [
      {
        id: "dashboard-1",
        name: "My first dashboard",
        widgets: [],
      },
    ];
  }
  activeDashboardId = dashboards[0].id;
  renderDashboardSelect();
  renderDashboardWidgets();
}

function renderDashboardSelect() {
  dashboardSelect.innerHTML = "";
  dashboards.forEach((d) => {
    const opt = document.createElement("option");
    opt.value = d.id;
    opt.textContent = d.name;
    if (d.id === activeDashboardId) {
      opt.selected = true;
    }
    dashboardSelect.appendChild(opt);
  });
}

function getActiveDashboard() {
  return dashboards.find((d) => d.id === activeDashboardId) || null;
}

function handleDashboardChange(e) {
  activeDashboardId = e.target.value;
  renderDashboardWidgets();
}

function handleAddDashboard() {
  const name = window.prompt("Dashboard name:", "New dashboard");
  if (!name) return;
  const id = `dashboard-${Date.now()}`;
  dashboards.push({ id, name, widgets: [] });
  activeDashboardId = id;
  renderDashboardSelect();
  renderDashboardWidgets();
  saveDashboardsToStorage();
}

function handleRenameDashboard() {
  const dash = getActiveDashboard();
  if (!dash) return;
  const name = window.prompt("New name for dashboard:", dash.name);
  if (!name) return;
  dash.name = name;
  renderDashboardSelect();
  saveDashboardsToStorage();
}

function handleDeleteDashboard() {
  if (dashboards.length <= 1) {
    window.alert("At least one dashboard must exist.");
    return;
  }
  const dash = getActiveDashboard();
  if (!dash) return;
  const ok = window.confirm(`Delete dashboard "${dash.name}"? This cannot be undone.`);
  if (!ok) return;
  dashboards = dashboards.filter((d) => d.id !== dash.id);
  activeDashboardId = dashboards[0].id;
  renderDashboardSelect();
  renderDashboardWidgets();
  saveDashboardsToStorage();
}

function renderDashboardWidgets() {
  const dash = getActiveDashboard();
  dashboardChartsGrid.innerHTML = "";
  if (!dash || !dash.widgets.length) {
    const empty = document.createElement("div");
    empty.className = "message message--info";
    empty.textContent = "No charts yet. Use the Chart Builder to add charts to this dashboard.";
    dashboardChartsGrid.appendChild(empty);
    return;
  }

  dash.widgets.forEach((widget) => {
    const card = document.createElement("div");
    card.className = "chart-card";
    card.dataset.widgetId = widget.id;

    const header = document.createElement("div");
    header.className = "chart-card__header";

    const titleWrap = document.createElement("div");
    const title = document.createElement("div");
    title.className = "chart-card__title";
    title.textContent = widget.title || widget.config?.data?.datasets?.[0]?.label || "Chart";
    const meta = document.createElement("div");
    meta.className = "chart-card__meta";
    meta.textContent = widget.meta || "";
    titleWrap.appendChild(title);
    if (meta.textContent) titleWrap.appendChild(meta);

    const actions = document.createElement("div");
    actions.className = "chart-card__actions";
    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "btn btn--ghost btn--sm";
    removeBtn.textContent = "Remove";
    removeBtn.addEventListener("click", () => removeWidget(widget.id));
    actions.appendChild(removeBtn);

    header.appendChild(titleWrap);
    header.appendChild(actions);

    const body = document.createElement("div");
    body.className = "chart-card__body";
    const canvas = document.createElement("canvas");
    body.appendChild(canvas);

    const note = document.createElement("div");
    note.className = "chart-card__note";
    note.textContent = widget.note || "";

    card.appendChild(header);
    card.appendChild(body);
    if (note.textContent) card.appendChild(note);

    dashboardChartsGrid.appendChild(card);

    // Render chart into this canvas from stored config
    if (widget.config) {
      new Chart(canvas, widget.config);
    }
  });
}

function removeWidget(widgetId) {
  const dash = getActiveDashboard();
  if (!dash) return;
  dash.widgets = dash.widgets.filter((w) => w.id !== widgetId);
  renderDashboardWidgets();
  saveDashboardsToStorage();
}

function generateChart() {
  setChartMessage("");
  if (!headers.length || !rawRows.length) {
    setChartMessage("Upload a CSV file first.", "error");
    return;
  }

  const chartType = chartTypeSelect.value;
  const xField = xFieldSelect.value;
  const yField = yFieldSelect.value;
  const agg = aggregationSelect.value;
  const seriesField = seriesFieldSelect.value || "";
  const workingRows = getActiveRows();

  if (!workingRows.length) {
    setChartMessage("No data available. Adjust filters or upload a CSV.", "error");
    return;
  }

  if (!xField) {
    setChartMessage("Please select an X-axis / category field.", "error");
    return;
  }

  const numericCols = columnMeta.filter((m) => m.type === "numeric").map((m) => m.name);
  if ((chartType !== "pie" && chartType !== "doughnut") && chartType !== "scatter" && !yField) {
    setChartMessage("Please select a numeric Y-axis field.", "error");
    return;
  }
  if (yField && !numericCols.includes(yField) && chartType !== "scatter") {
    setChartMessage("Selected Y field is not numeric.", "error");
    return;
  }

  // scatter: require two numeric fields
  if (chartType === "scatter") {
    if (!numericCols.includes(xField) || !numericCols.includes(yField)) {
      setChartMessage("Scatter chart requires both X and Y to be numeric fields.", "error");
      return;
    }
    const points = [];
    workingRows.forEach((row) => {
      const xv = Number(row[xField]);
      const yv = Number(row[yField]);
      if (Number.isNaN(xv) || Number.isNaN(yv)) return;
      points.push({ x: xv, y: yv });
    });

    if (!points.length) {
      setChartMessage("No valid numeric data for scatter chart.", "error");
      return;
    }

    const data = {
      datasets: [
        {
          label: `${yField} vs ${xField}`,
          data: points,
          backgroundColor: "rgba(37, 99, 235, 0.75)",
        },
      ],
    };
    const config = buildChartConfig("scatter", data, {
      scales: {
        x: {
          ticks: { color: "#4b5563" },
          grid: { color: "rgba(209, 213, 219, 0.7)" },
        },
        y: {
          ticks: { color: "#4b5563" },
          grid: { color: "rgba(209, 213, 219, 0.7)" },
        },
      },
    });
    if (mainChart) mainChart.destroy();
    mainChart = new Chart(chartCanvas, config);
    setChartMessage("Scatter chart preview generated.", "success");
    return;
  }

  // Pie/doughnut: aggregate by xField
  if (chartType === "pie" || chartType === "doughnut") {
    if (!yField && agg !== "count") {
      setChartMessage("Pie/Donut requires a numeric field or use Count aggregation.", "error");
      return;
    }

    const aggField = agg === "count" ? null : yField;
    const { labels, values } = aggregateByKey(
      workingRows,
      xField,
      aggField || "",
      agg,
      () => true
    );

    if (!labels.length) {
      setChartMessage("No data available for the selected fields.", "error");
      return;
    }

    const baseColors = [
      "#60a5fa",
      "#a855f7",
      "#f97316",
      "#22c55e",
      "#eab308",
      "#ec4899",
      "#38bdf8",
      "#f97373",
      "#34d399",
      "#facc15",
    ];
    const bgColors = labels.map((_, i) => baseColors[i % baseColors.length]);

    const data = {
      labels,
      datasets: [
        {
          label: `${agg.toUpperCase()} of ${yField || "rows"}`,
          data: values,
          backgroundColor: bgColors,
        },
      ],
    };
    const config = buildChartConfig(chartType === "pie" ? "pie" : "doughnut", data, {
      displayLegend: true,
    });
    if (mainChart) mainChart.destroy();
    mainChart = new Chart(chartCanvas, config);
    setChartMessage("Pie/Donut chart preview generated.", "success");
    return;
  }

  // Bar / horizontalBar / line / area
  if (!yField) {
    setChartMessage("Please select a numeric Y-axis field.", "error");
    return;
  }

  let labels = [];
  let datasets = [];

  if (seriesField) {
    const aggResult = aggregateByTwoKeys(workingRows, xField, seriesField, yField, agg);
    labels = aggResult.xLabels;
    datasets = aggResult.seriesData.map((s, idx) => {
      const baseColors = [
        "rgba(37, 99, 235, 0.8)",   // blue
        "rgba(234, 88, 12, 0.8)",   // orange
        "rgba(16, 185, 129, 0.8)",  // teal
        "rgba(139, 92, 246, 0.8)",  // purple
        "rgba(245, 158, 11, 0.8)",  // amber
      ];
      const fillColor = baseColors[idx % baseColors.length];
      const borderColor = fillColor.replace("0.8", "1");
      return {
        label: s.label,
        data: s.values,
        backgroundColor:
          chartType === "line" || chartType === "area"
            ? "transparent"
            : fillColor,
        borderColor,
        fill: chartType === "area",
        tension: 0.3,
      };
    });
  } else {
    const aggResult = aggregateByKey(workingRows, xField, yField, agg);
    labels = aggResult.labels;
    datasets = [
      {
        label: `${agg.toUpperCase()} of ${yField}`,
        data: aggResult.values,
        backgroundColor:
          chartType === "line" || chartType === "area"
            ? "rgba(37, 99, 235, 0.7)"
            : "rgba(37, 99, 235, 0.8)",
        borderColor: "rgba(37, 99, 235, 1)",
        fill: chartType === "area",
        tension: 0.3,
      },
    ];
  }

  if (!labels.length) {
    setChartMessage("No data available for the selected fields.", "error");
    return;
  }

  const data = {
    labels,
    datasets,
  };

  let baseType = "bar";
  const scales = {};

  if (chartType === "line" || chartType === "area") {
    baseType = "line";
    scales.x = {
      ticks: { color: "#4b5563" },
      grid: { color: "rgba(209, 213, 219, 0.7)" },
    };
    scales.y = {
      ticks: { color: "#4b5563" },
      grid: { color: "rgba(209, 213, 219, 0.7)" },
    };
  } else {
    baseType = "bar";
    const isHorizontal = chartType === "horizontalBar";
    scales[isHorizontal ? "y" : "x"] = {
      ticks: { color: "#4b5563" },
      grid: { color: "rgba(209, 213, 219, 0.7)" },
    };
    scales[isHorizontal ? "x" : "y"] = {
      ticks: { color: "#4b5563" },
      grid: { color: "rgba(229, 231, 235, 0.9)" },
    };
    data.datasets.forEach((ds) => {
      ds.borderWidth = 1;
    });
  }

  const config = buildChartConfig(baseType, data, {
    scales,
  });

  // For horizontal bar charts, adjust indexAxis
  if (chartType === "horizontalBar") {
    config.options.indexAxis = "y";
  }

  if (mainChart) mainChart.destroy();
  mainChart = new Chart(chartCanvas, config);
  setChartMessage("Chart preview generated.", "success");
}

// Add current preview chart to active dashboard as a widget
function addChartToDashboard() {
  const dash = getActiveDashboard();
  if (!dash) return;
  if (!mainChart) {
    setChartMessage("Generate a chart preview before adding it to the dashboard.", "error");
    return;
  }

  const title = window.prompt("Chart title:", mainChart.config.data?.datasets?.[0]?.label || "New chart") || "New chart";
  const note = window.prompt("Optional note for this chart (e.g., KPI, comments):", "") || "";

  // Clone config to avoid Chart.js mutation issues
  const storedConfig = JSON.parse(JSON.stringify(mainChart.config));

  const widget = {
    id: `widget-${Date.now()}`,
    title,
    meta: `${storedConfig.type.toUpperCase()} • ${new Date().toLocaleDateString()}`,
    config: storedConfig,
    note,
  };

  dash.widgets.push(widget);
  saveDashboardsToStorage();
  renderDashboardWidgets();
}

// --- Download & export helpers ---

function downloadChartImage() {
  if (!mainChart) {
    window.alert("Generate a chart preview first.");
    return;
  }
  const link = document.createElement("a");
  link.href = mainChart.toBase64Image("image/jpeg", 0.92);
  const dash = getActiveDashboard();
  const name = dash ? dash.name.replace(/\s+/g, "_") : "dashboard";
  link.download = `${name}_chart_${getFilterSuffix()}_${Date.now()}.jpg`;
  link.click();
}

function downloadProcessedCsv() {
  if (!headers.length || !rawRows.length) {
    window.alert("Load a CSV file first.");
    return;
  }
  const rows = getActiveRows();
  if (!rows.length) {
    window.alert("No rows available to export. Adjust filters and try again.");
    return;
  }
  const lines = [];
  lines.push(headers.join(","));
  rows.forEach((row) => {
    const values = headers.map((h) => {
      const v = row[h] ?? "";
      if (typeof v === "string" && v.includes(",")) {
        return `"${v.replace(/"/g, '""')}"`;
      }
      return v;
    });
    lines.push(values.join(","));
  });
  const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `processed_data_${getFilterSuffix()}_${Date.now()}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

function downloadProcessedJson() {
  if (!headers.length || !rawRows.length) {
    window.alert("Load a CSV file first.");
    return;
  }
  const rows = getActiveRows();
  if (!rows.length) {
    window.alert("No rows available to export. Adjust filters and try again.");
    return;
  }
  const blob = new Blob([JSON.stringify(rows, null, 2)], {
    type: "application/json;charset=utf-8;",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `processed_data_${getFilterSuffix()}_${Date.now()}.json`;
  link.click();
  URL.revokeObjectURL(url);
}

function downloadDashboardJpg() {
  const target = dashboardSection || document.body;
  if (!target || !target.querySelector("canvas")) {
    window.alert("Add at least one chart to the dashboard first.");
    return;
  }
  downloadDashboardPngBtn.disabled = true;
  const dash = getActiveDashboard();
  const name = dash ? dash.name.replace(/\s+/g, "_") : "dashboard";
  window
    .html2canvas(target, { backgroundColor: "#eef3fb" })
    .then((canvas) => {
      const link = document.createElement("a");
      link.href = canvas.toDataURL("image/jpeg", 0.92);
      link.download = `${name}_dashboard_${getFilterSuffix()}_${Date.now()}.jpg`;
      link.click();
    })
    .catch(() => {
      window.alert("Unable to capture the dashboard right now. Please try again.");
    })
    .finally(() => {
      downloadDashboardPngBtn.disabled = false;
    });
}

// --- Event wiring & initialization ---

function handleFileChange(e) {
  const file = e.target.files[0];
  if (!file) {
    setUploadMessage("No file selected.", "error");
    return;
  }
  if (!file.name.toLowerCase().endsWith(".csv")) {
    setUploadMessage("Please upload a .csv file.", "error");
    return;
  }

  const reader = new FileReader();
  reader.onload = (event) => {
    const text = event.target.result;
    applyCSV(text, `Loaded file: ${file.name}`);
  };
  reader.onerror = () => {
    setUploadMessage("Failed to read file.", "error");
  };
  reader.readAsText(file);
}

function applyCSV(text, successMessage) {
  const { headers: h, rows } = parseCSV(text);
  if (!h.length || !rows.length) {
    setUploadMessage("CSV appears to be empty or invalid.", "error");
    return;
  }

  headers = h;
  rawRows = rows;
  columnMeta = detectColumnTypes(headers, rawRows);
  columnHints = deriveColumnHints(columnMeta);
  filteredRows = rawRows.slice();
  filtersApplied = false;
  filterState = {
    category: "__all__",
    dateStart: "",
    dateEnd: "",
    amountMin: "",
    amountMax: "",
    ratingMin: "",
  };

  populateFieldSelectors(columnMeta);
  populateFilterControls();
  refreshDataViews();

  setUploadMessage(successMessage || "CSV loaded successfully.", "success");
  // Enable add-to-dashboard after data is ready
  addChartToDashboardBtn.disabled = false;
}

function init() {
  ensureDefaultDashboard();

  csvInput.addEventListener("change", handleFileChange);
  loadSampleBtn.addEventListener("click", () => {
    applyCSV(SAMPLE_CSV, "Loaded built-in sample CSV data.");
  });
  generateChartBtn.addEventListener("click", generateChart);

  addChartToDashboardBtn.addEventListener("click", addChartToDashboard);

  dashboardSelect.addEventListener("change", handleDashboardChange);
  addDashboardBtn.addEventListener("click", handleAddDashboard);
  renameDashboardBtn.addEventListener("click", handleRenameDashboard);
  deleteDashboardBtn.addEventListener("click", handleDeleteDashboard);

  downloadChartImageBtn.addEventListener("click", downloadChartImage);
  downloadDataCsvBtn.addEventListener("click", downloadProcessedCsv);
  downloadDataJsonBtn.addEventListener("click", downloadProcessedJson);
  downloadDashboardPngBtn.addEventListener("click", downloadDashboardJpg);

  if (filtersAvailable) {
    applyFiltersBtn.addEventListener("click", applyFiltersFromControls);
    resetFiltersBtn.addEventListener("click", resetFilters);
  }

  loadTheme();
  if (themeToggleBtn) {
    themeToggleBtn.addEventListener("click", () => {
      const next = document.documentElement.classList.contains("dark-theme") ? "light" : "dark";
      window.localStorage.setItem(THEME_KEY, next);
      applyTheme(next);
    });
  }
}

document.addEventListener("DOMContentLoaded", init);


