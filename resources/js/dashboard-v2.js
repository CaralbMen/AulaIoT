import './bootstrap';
import * as XLSX from '@e965/xlsx';
import { calculateTankFillPercent } from './water-level';

const $ = (id) => {
    const element = document.getElementById(id);
    if (!element) throw new Error(`No se encontró el elemento del dashboard #${id}.`);
    return element;
};
const locationFilter = $('location-filter');
const deviceFilter = $('device-filter');
const dateFromFilter = $('date-from');
const dateToFilter = $('date-to');
const exportButton = $('global-export');
const exportFilterCard = $('export-filter-card');
const PAGE_SIZE = 10;
const dashboard3 = document.documentElement.dataset.dashboard === '3';
const fontScaleLimits = { min: 0.9, max: 1.3, step: 0.1 };
let dashboardFontScale = 1;
const chartPalette = () => {
    if (!dashboard3) return ['#62d6d5', '#71bcec', '#67d6a0', '#ba9bea', '#f3a978', '#f07492', '#b9cc70'];
    return document.documentElement.dataset.theme === 'dark'
        ? ['#71c6cc', '#8bb673', '#c2d185', '#e0a970', '#a8b7ef']
        : ['#1B5964', '#3E969C', '#526F30', '#244329', '#829B74'];
};
function loadGoogleCharts() {
    return new Promise((resolve, reject) => {
        const initialize = () => {
            if (!window.google?.charts) {
                reject(new Error('Google Charts no está disponible.'));
                return;
            }
            window.google.charts.load('current', { packages: ['corechart'] });
            window.google.charts.setOnLoadCallback(resolve);
        };
        if (window.google?.charts) {
            initialize();
            return;
        }
        const script = document.createElement('script');
        script.src = 'https://www.gstatic.com/charts/loader.js';
        script.async = true;
        script.onload = initialize;
        script.onerror = () => reject(new Error('No se pudo cargar Google Charts.'));
        document.head.append(script);
    });
}
const googleChartsReady = loadGoogleCharts();
const state = {
    data: null,
    filteredDevices: [],
    alerts: [],
    readings: [],
    pages: { alerts: 1, readings: 1 },
    activeDevice: '',
    busy: false,
    queued: false,
    appliedFilterKey: null,
    chartZoomOffset: { temperature: 0, humidity: 0, gas: 0, distance: 0, severity: 0 },
    timer: null,
    toast: null,
};
if (dashboard3) {
    const themeToggle = $('theme-toggle');
    const themeIcon = $('theme-icon');
    const fontSmaller = $('font-smaller');
    const fontLarger = $('font-larger');
    const fontSizeValue = $('font-size-value');
    const setTheme = (theme, persist = false) => {
        document.documentElement.dataset.theme = theme;
        themeIcon.textContent = theme === 'dark' ? '☼' : '☾';
        themeToggle.setAttribute('aria-label', `Cambiar al tema ${theme === 'dark' ? 'claro' : 'oscuro'}`);
        themeToggle.querySelector('.theme-toggle-label').textContent = theme === 'dark' ? 'Claro' : 'Oscuro';
        document.querySelector('meta[name="theme-color"]').content = theme === 'dark' ? '#102427' : '#1B5964';
        if (persist) localStorage.setItem('iot-theme', theme);
        if (state.data) renderCharts();
    };
    const applyFontScale = (value, persist = false) => {
        dashboardFontScale = Math.min(fontScaleLimits.max, Math.max(fontScaleLimits.min, Math.round(value * 10) / 10));
        document.documentElement.style.setProperty('--font-scale', String(dashboardFontScale));
        fontSizeValue.textContent = `${Math.round(dashboardFontScale * 100)}%`;
        fontSmaller.disabled = dashboardFontScale <= fontScaleLimits.min;
        fontLarger.disabled = dashboardFontScale >= fontScaleLimits.max;
        if (persist) localStorage.setItem('iot-font-scale', String(dashboardFontScale));
        if (state.data) renderCharts();
    };
    const savedTheme = localStorage.getItem('iot-theme');
    setTheme(savedTheme === 'dark' ? 'dark' : 'light');
    const savedFontScale = Number.parseFloat(localStorage.getItem('iot-font-scale') || '1');
    applyFontScale(Number.isFinite(savedFontScale) ? savedFontScale : 1);
    fontSmaller.addEventListener('click', () => applyFontScale(dashboardFontScale - fontScaleLimits.step, true));
    fontLarger.addEventListener('click', () => applyFontScale(dashboardFontScale + fontScaleLimits.step, true));
    themeToggle.addEventListener('click', () => {
        setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark', true);
    });
}
const chartConfigs = {
    temperature: { container: 'temperature-chart', summary: 'chart-temperature', state: 'temperature-chart-state', seriesLabel: 'temperature-series-label', min: 18, max: 30, zoomStep: 5, unit: ' °C', thresholds: [{ value: 20, label: 'Límite 20 °C' }, { value: 28, label: 'Límite 28 °C' }] },
    humidity: { container: 'humidity-chart', summary: 'chart-humidity', state: 'humidity-chart-state', seriesLabel: 'humidity-series-label', min: 20, max: 75, zoomStep: 5, unit: '%', thresholds: [{ value: 30, label: 'Límite 30 %' }, { value: 65, label: 'Límite 65 %' }] },
    gas: { container: 'gas-chart', summary: 'chart-gas', state: 'gas-chart-state', seriesLabel: 'gas-series-label', min: 0, max: 4095, zoomStep: 500, unit: ' ADC', thresholds: [{ value: 2755, label: 'Alerta 2755 ADC', danger: true }] },
    distance: { container: 'distance-chart', summary: 'chart-distance', state: 'distance-chart-state', seriesLabel: 'distance-series-label', min: 0, max: 100, zoomStep: 10, unit: '%', thresholds: [] },
};

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;',
}[char]));
const normalize = (value) => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const number = (value) => value === null || value === undefined || value === '' || !Number.isFinite(Number(value)) ? null : Number(value);
const fmt = (value, digits = 1) => number(value) === null ? '—' : number(value).toFixed(digits);
const whole = (value) => number(value) === null ? '—' : Math.round(number(value)).toLocaleString('es-MX');
const date = (value) => {
    if (!value) return null;
    const parsed = new Date(String(value).replace(' ', 'T'));
    return Number.isNaN(parsed.getTime()) ? null : parsed;
};
const timeLabel = (value) => {
    const parsed = value instanceof Date ? value : date(value);
    return parsed ? new Intl.DateTimeFormat('es-MX', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(parsed) : 'Hora no disponible';
};
const dateLabel = (value) => {
    const parsed = date(value);
    return parsed ? new Intl.DateTimeFormat('es-MX', { dateStyle: 'medium', timeStyle: 'short' }).format(parsed) : 'Sin fecha';
};
const relativeTime = (value) => {
    const parsed = date(value);
    if (!parsed) return 'Sin lecturas';
    const seconds = Math.max(0, Math.floor((Date.now() - parsed.getTime()) / 1000));
    if (seconds < 60) return `Hace ${seconds} s`;
    if (seconds < 3600) return `Hace ${Math.floor(seconds / 60)} min`;
    if (seconds < 86400) return `Hace ${Math.floor(seconds / 3600)} h`;
    return `Hace ${Math.floor(seconds / 86400)} d`;
};

function datum(data, ...keys) {
    for (const key of keys) {
        if (Object.prototype.hasOwnProperty.call(data || {}, key)) return data[key];
    }
    return null;
}
const metrics = {
    temperature: { keys: ['temperatura_c', 'Temperatura'], unit: '°C', decimals: 1, label: 'Temp. Bombas' },
    humidity: { keys: ['humedad_pct', 'Humedad'], unit: '%', decimals: 1, label: 'Humedad' },
    gas: { keys: ['gas_adc', 'Gas ADC'], unit: 'ADC', decimals: 0, label: 'Gases Pozo' },
    distance: { keys: ['distancia_cm', 'Distancia'], unit: '%', decimals: 1, label: 'Nivel de agua' },
};
function ultrasonicDistance(data) {
    return number(datum(data, ...metrics.distance.keys));
}
function waterLevelPercent(distanceCm) {
    return calculateTankFillPercent(distanceCm);
}
function sensorValue(data, metric) {
    const spec = metrics[metric];
    const value = number(datum(data, ...spec.keys));
    return metric === 'distance' ? waterLevelPercent(value) : value;
}
function motionValue(value) {
    return value === true || value === 1 || ['si', 'sí', 'true', '1', 'detectado'].includes(normalize(value));
}
function metricAlert(metric, value) {
    if (value === null) return false;
    if (metric === 'temperature') return value < 20 || value > 28;
    if (metric === 'humidity') return value < 30 || value > 65;
    if (metric === 'gas') return value > 2755;
    return false;
}
function readingAlert(reading) {
    const values = Object.keys(metrics).map((metric) => sensorValue(reading?.datos, metric));
    const thresholdAlert = Object.keys(metrics)
        .some((metric) => metricAlert(metric, sensorValue(reading?.datos, metric)));
    const backendAlert = Number(reading?.id_status) === 5 || normalize(reading?.status) === 'alerta';
    return thresholdAlert || backendAlert;
}
function formatMetric(value, metric) {
    return value === null ? '—' : `${fmt(value, metrics[metric].decimals)} ${metrics[metric].unit}`;
}
function fillOptions(select, items, allLabel, selectedValue) {
    const selected = selectedValue ?? select.value;
    select.innerHTML = `<option value="">${escapeHtml(allLabel)}</option>${items.map((item) =>
        `<option value="${escapeHtml(item.id)}">${escapeHtml(item.nombre || item.codigo)}</option>`).join('')}`;
    if ([...select.options].some((option) => option.value === selected)) select.value = selected;
}
function updateFilterOptions(filters) {
    const oldLocation = locationFilter.value;
    const oldDevice = deviceFilter.value;
    fillOptions(locationFilter, filters.ubicaciones || [], 'Todas las estaciones', oldLocation);
    fillOptions(deviceFilter, filters.dispositivos || [], 'Todos los nodos', oldDevice);
}
function activeFilterKey() {
    return JSON.stringify([
        locationFilter.value,
        deviceFilter.value,
        dateFromFilter.value,
        dateToFilter.value,
    ]);
}
function toast(message, error = false) {
    const node = $('toast');
    node.textContent = message;
    node.classList.toggle('error', error);
    node.classList.add('show');
    window.clearTimeout(state.toast);
    state.toast = window.setTimeout(() => node.classList.remove('show'), 3200);
}
function renderOverview(data) {
    const { kpis } = data;
    const active = Number(kpis.activos || 0);
    const total = Number(kpis.dispositivos || 0);
    const alerts = Number(kpis.alertas_activas || 0);
    $('active-count').textContent = active;
    $('inactive-count').textContent = Number(kpis.inactivos || 0);
    $('fleet-count').textContent = total;
    $('fleet-progress').style.width = `${total ? Math.min(100, active / total * 100) : 0}%`;
    $('alert-count').textContent = alerts;
    $('nav-alert-count').textContent = alerts;
    $('nav-alert-count').hidden = !alerts;
    $('alert-foot').textContent = alerts ? `${alerts} requieren revisión en campo` : 'Sin eventos pendientes';
    $('alerts-kpi').classList.toggle('has-alerts', alerts > 0);
    const severityCounts = kpis.alertas_por_severidad || {};
    $('alert-total-low').textContent = whole(severityCounts.baja || 0);
    $('alert-total-medium').textContent = whole(severityCounts.media || 0);
    $('alert-total-high').textContent = whole(severityCounts.alta || 0);
    $('alert-total-pending').textContent = whole(alerts);
    $('alert-total-attended').textContent = whole(kpis.alertas_atendidas || 0);
    for (const [metric, value, target, stateTarget] of [
        ['temperature', kpis.temperatura_promedio, 'average-temperature', 'temperature-state'],
        ['humidity', kpis.humedad_promedio, 'average-humidity', 'humidity-state'],
    ]) {
        const parsed = number(value);
        $(target).textContent = parsed === null ? '—' : parsed.toFixed(1);
        const chip = $(stateTarget);
        chip.textContent = parsed === null ? 'Sin lecturas' : metricAlert(metric, parsed) ? 'Fuera de rango' : 'En rango';
        chip.classList.toggle('alert', parsed !== null && metricAlert(metric, parsed));
        chip.classList.toggle('neutral', parsed === null);
    }
    $('last-refresh').textContent = timeLabel(new Date());
}

function selectedSeries() {
    return (state.data?.grafica?.series || []).filter((item) => item.lecturas?.length);
}
function readingsForMetric(metric) {
    return selectedSeries().flatMap((series, seriesIndex) => (series.lecturas || []).map((reading) => ({
        reading,
        series,
        seriesIndex,
        value: sensorValue(reading.datos, metric),
        time: date(reading.fecha)?.getTime(),
    }))).filter((item) => item.value !== null && Number.isFinite(item.time))
        .sort((a, b) => a.time - b.time);
}
function chartAxisBounds(readings, config) {
    const bounds = readings.reduce((current, item) => ({
        min: Math.min(current.min, item.value),
        max: Math.max(current.max, item.value),
    }), { min: Number.POSITIVE_INFINITY, max: Number.NEGATIVE_INFINITY });
    const observedRange = bounds.max - bounds.min;
    const padding = Math.max(1, observedRange * 0.1);

    return {
        min: bounds.min < config.min ? Math.min(config.min, bounds.min - padding) : config.min,
        max: bounds.max > config.max
            ? Math.max(config.max, Math.ceil((bounds.max + padding) / config.zoomStep) * config.zoomStep)
            : config.max,
    };
}
function chartZoomBounds(metric, readings, config) {
    const bounds = chartAxisBounds(readings, config);

    return {
        min: bounds.min,
        max: chartMaximum(bounds, config, state.chartZoomOffset[metric]),
    };
}
function chartMaximum(bounds, config, offset) {
    return Math.max(bounds.min + config.zoomStep, bounds.max + offset * config.zoomStep);
}
function makeChart(metric, readings, config) {
    const container = $(config.container);
    const signature = JSON.stringify({
        zoom: state.chartZoomOffset[metric],
        theme: document.documentElement.dataset.theme || 'light',
        fontScale: dashboardFontScale,
        readings: readings.map(({ series, value, time }) =>
            [series.id, series.codigo, series.ubicacion, time, value]),
    });
    if (container.dataset.chartSignature === signature) return;
    if (!readings.length) {
        container.innerHTML = '<div class="chart-empty">Sin lecturas para mostrar con estos filtros</div>';
        container.scrollLeft = 0;
        container.dataset.chartSignature = signature;
        $(config.summary).textContent = '—';
        $(config.state).textContent = 'Sin dato';
        $(config.state).className = 'state-chip neutral';
        $(config.seriesLabel).textContent = 'Sin series';
        return;
    }
    const previousScroll = container.scrollLeft;
    const wasAtEnd = container.scrollWidth - container.clientWidth - previousScroll < 12;
    const latest = readings[readings.length - 1];
    const latestAlert = metricAlert(metric, latest.value);
    $(config.summary).textContent = formatMetric(latest.value, metric);
    $(config.state).textContent = latestAlert ? 'ALERTA' : 'OK';
    $(config.state).className = `state-chip${latestAlert ? ' alert' : ''}`;
    $(config.seriesLabel).textContent = `${new Set(readings.map((item) => item.series.codigo)).size} nodos · ${readings.length} lecturas`;
    const google = window.google.visualization;
    const series = [...new Map(readings.map(({ series }) => [series.id, series])).values()];
    const columns = new Map(series.map((item, index) => [item.id, index + 1]));
    const data = new google.DataTable();
    data.addColumn('datetime', 'Fecha');
    series.forEach((item) => data.addColumn('number', `${item.codigo} · ${item.ubicacion}`));
    config.thresholds.forEach((threshold) => data.addColumn('number', threshold.label));
    const rowsByTime = new Map();
    readings.forEach((item) => {
        if (!rowsByTime.has(item.time)) {
            rowsByTime.set(item.time, [new Date(item.time), ...Array(series.length + config.thresholds.length).fill(null)]);
        }
        rowsByTime.get(item.time)[columns.get(item.series.id)] = item.value;
    });
    const rows = [...rowsByTime.values()].sort((left, right) => left[0] - right[0]);
    rows.forEach((row) => config.thresholds.forEach((threshold, index) => {
        row[series.length + index + 1] = threshold.value;
    }));
    data.addRows(rows);
    container.innerHTML = '<div class="chart-canvas"></div>';
    const canvas = container.firstElementChild;
    const baseWidth = Math.max(container.clientWidth, Math.min(1500, rows.length * 5 + 160));
    canvas.style.width = `${baseWidth}px`;
    canvas.style.height = '100%';
    const chartSeries = {};
    const palette = chartPalette();
    config.thresholds.forEach((threshold, index) => {
        chartSeries[series.length + index] = {
            color: threshold.danger ? (document.documentElement.dataset.theme === 'dark' ? '#e2eee8' : '#244329') : '#829B74',
            lineDashStyle: [4, 4],
            lineWidth: 1,
            pointSize: 0,
            visibleInLegend: false,
        };
    });
    const timespan = readings[readings.length - 1].time - readings[0].time;
    const axisBounds = chartZoomBounds(metric, readings, config);
    const options = {
        accessibility: { enabled: true },
        backgroundColor: 'transparent',
        chartArea: { left: 58, top: 12, width: '88%', height: '65%' },
        colors: [...series.map((item, index) => palette[index % palette.length]), ...config.thresholds.map(() => '#829B74')],
        hAxis: {
            format: timespan >= 86400000 ? 'dd/MM HH:mm' : 'HH:mm',
            textStyle: { color: document.documentElement.dataset.theme === 'dark' ? '#b7cbc5' : '#66746B', fontSize: Math.round(9 * dashboardFontScale) },
            gridlines: { color: 'transparent' },
        },
        interpolateNulls: false,
        legend: { position: 'bottom', textStyle: { color: document.documentElement.dataset.theme === 'dark' ? '#d2e0db' : '#526157', fontSize: Math.round(9 * dashboardFontScale) } },
        lineWidth: 2,
        pointSize: series.length > 8 ? 0 : 3,
        series: chartSeries,
        tooltip: { textStyle: { fontSize: Math.round(10 * dashboardFontScale) } },
        vAxis: {
            viewWindowMode: 'explicit',
            viewWindow: axisBounds,
            textStyle: { color: document.documentElement.dataset.theme === 'dark' ? '#b7cbc5' : '#66746B', fontSize: Math.round(9 * dashboardFontScale) },
            gridlines: { color: document.documentElement.dataset.theme === 'dark' ? '#355256' : '#E4E6DD', count: 5 },
        },
    };
    new google.LineChart(canvas).draw(data, options);
    container.dataset.chartSignature = signature;
    container.scrollLeft = wasAtEnd
        ? container.scrollWidth - container.clientWidth
        : Math.min(previousScroll, container.scrollWidth - container.clientWidth);
}
function renderCharts() {
    Object.keys(chartConfigs).forEach((metric) => {
        makeChart(metric, readingsForMetric(metric), chartConfigs[metric]);
        updateChartZoomControls(metric);
    });
    if (state.data) {
        renderSeverityChart(state.data.kpis.alertas_por_severidad || {});
        renderDeviceStatusChart(state.data.dispositivos || []);
    }
}
function renderSeverityChart(counts = {}) {
    const container = $('severity-chart');
    const scale = severityScale(counts);
    const signature = JSON.stringify([counts, scale.max, container.clientWidth, document.documentElement.dataset.theme, dashboardFontScale]);
    if (container.dataset.chartSignature === signature) return;
    const dark = document.documentElement.dataset.theme === 'dark';
    $('severity-zoom-level').textContent = `${whole(scale.max)} alertas`;
    document.querySelectorAll('[data-chart-zoom="severity"]').forEach((button) => {
        const direction = Number(button.dataset.direction);
        button.disabled = direction > 0 ? scale.max <= 1 : scale.max >= 10000;
    });
    const data = new window.google.visualization.DataTable();
    data.addColumn('string', 'Severidad');
    data.addColumn('number', 'Cantidad');
    data.addColumn({ type: 'string', role: 'style' });
    data.addColumn({ type: 'string', role: 'annotation' });
    const total = ['baja', 'media', 'alta']
        .reduce((sum, level) => sum + Number(counts[level] || 0), 0);
    data.addRows([
        [`Baja (${whole(counts.baja || 0)})`, Number(counts.baja || 0), 'color: #67a96b', total ? `${(Number(counts.baja || 0) / total * 100).toFixed(1)}%` : ''],
        [`Media (${whole(counts.media || 0)})`, Number(counts.media || 0), 'color: #e6b842', total ? `${(Number(counts.media || 0) / total * 100).toFixed(1)}%` : ''],
        [`Alta (${whole(counts.alta || 0)})`, Number(counts.alta || 0), 'color: #c94f59', total ? `${(Number(counts.alta || 0) / total * 100).toFixed(1)}%` : ''],
    ]);
    new window.google.visualization.ColumnChart(container).draw(data, {
        accessibility: { enabled: true },
        annotations: {
            alwaysOutside: false,
            textStyle: { color: '#28342e', fontSize: Math.round(10 * dashboardFontScale), bold: true },
        },
        backgroundColor: 'transparent',
        chartArea: { left: 64, top: 16, width: '86%', height: '68%' },
        fontName: 'Manrope',
        hAxis: {
            title: 'Severidad (total de alertas)',
            textStyle: { color: dark ? '#d2e0db' : '#697363', fontSize: Math.round(10 * dashboardFontScale) },
            titleTextStyle: { color: dark ? '#d2e0db' : '#697363', fontSize: Math.round(10 * dashboardFontScale) },
        },
        legend: { position: 'none' },
        tooltip: { textStyle: { fontSize: Math.round(10 * dashboardFontScale) } },
        vAxis: {
            title: 'Cantidad de alertas',
            format: '0',
            viewWindowMode: 'explicit',
            viewWindow: { min: 0, max: scale.max },
            textStyle: { color: dark ? '#d2e0db' : '#697363', fontSize: Math.round(9 * dashboardFontScale) },
            titleTextStyle: { color: dark ? '#d2e0db' : '#697363', fontSize: Math.round(10 * dashboardFontScale) },
            gridlines: { color: dark ? '#355256' : '#eceee8', count: 5 },
        },
    });
    container.dataset.chartSignature = signature;
}
function severityScale(counts, offset = state.chartZoomOffset.severity) {
    const maximumCount = Math.max(0, ...['baja', 'media', 'alta'].map((level) => Number(counts[level] || 0)));
    const step = Math.max(1, Math.ceil(Math.max(maximumCount, 5) / 10));
    const baseMaximum = Math.max(5, Math.ceil((maximumCount * 1.1) / step) * step);

    return {
        max: Math.max(1, Math.min(10000, baseMaximum + offset * step)),
        step,
    };
}
function changeSeverityScale(direction) {
    const counts = state.data?.kpis.alertas_por_severidad || {};
    const currentScale = severityScale(counts);
    const nextOffset = state.chartZoomOffset.severity + (direction < 0 ? 1 : -1);
    const nextScale = severityScale(counts, nextOffset);
    if (nextScale.max === currentScale.max) return;
    state.chartZoomOffset.severity = nextOffset;
    renderCharts();
}
function renderDeviceStatusChart(devices) {
    const container = $('device-status-chart');
    const signature = JSON.stringify([
        devices.map((device) => [device.id, device.id_status, device.status]),
        container.clientWidth,
        document.documentElement.dataset.theme,
        dashboardFontScale,
    ]);
    if (container.dataset.chartSignature === signature) return;
    if (!devices.length) {
        container.innerHTML = '<div class="chart-empty">No hay sensores para mostrar</div>';
        container.dataset.chartSignature = signature;
        return;
    }

    const counts = new Map([['Activo', 0], ['Inactivo', 0]]);
    devices.forEach((device) => {
        const status = normalize(device.status);
        const label = status === 'activo' || status === 'active'
            ? 'Activo'
            : status === 'inactivo' || status === 'inactive'
                ? 'Inactivo'
                : device.status || 'Otro estado';
        counts.set(label, (counts.get(label) || 0) + 1);
    });
    const colors = { Activo: '#67a96b', Inactivo: '#c94f59' };
    const data = new window.google.visualization.DataTable();
    data.addColumn('string', 'Estado');
    data.addColumn('number', 'Sensores');
    [...counts].forEach(([status, count]) => data.addRow([`${status} (${count})`, count]));
    new window.google.visualization.PieChart(container).draw(data, {
        accessibility: { enabled: true },
        backgroundColor: 'transparent',
        chartArea: { left: 8, top: 8, width: '96%', height: '82%' },
        colors: [...counts.keys()].map((status) => colors[status] || '#e6b842'),
        fontName: 'Manrope',
        legend: {
            alignment: 'center',
            position: 'bottom',
            textStyle: { color: document.documentElement.dataset.theme === 'dark' ? '#d2e0db' : '#697363', fontSize: Math.round(9 * dashboardFontScale) },
        },
        pieSliceText: 'percentage',
        tooltip: { textStyle: { fontSize: Math.round(10 * dashboardFontScale) } },
    });
    container.dataset.chartSignature = signature;
}
function updateChartZoomControls(metric) {
    const offset = state.chartZoomOffset[metric];
    const readings = readingsForMetric(metric);
    const config = chartConfigs[metric];
    const baseBounds = readings.length ? chartAxisBounds(readings, config) : { min: config.min, max: config.max };
    const max = chartMaximum(baseBounds, config, offset);
    $(`${metric}-zoom-level`).textContent = `${Math.ceil(max)}${config.unit}`;
    document.querySelectorAll(`[data-chart-zoom="${metric}"]`).forEach((button) => {
        button.disabled = Number(button.dataset.direction) > 0 && max <= baseBounds.min + config.zoomStep;
    });
}
function changeChartScale(metric, direction) {
    const readings = readingsForMetric(metric);
    const config = chartConfigs[metric];
    const bounds = readings.length ? chartAxisBounds(readings, config) : { min: config.min, max: config.max };
    const currentOffset = state.chartZoomOffset[metric];
    const nextOffset = direction < 0 ? currentOffset + 1 : currentOffset - 1;
    const currentMax = chartMaximum(bounds, config, currentOffset);
    const nextMax = chartMaximum(bounds, config, nextOffset);
    if (nextOffset === currentOffset || direction > 0 && nextMax >= currentMax) return;
    state.chartZoomOffset[metric] = nextOffset;
    renderCharts();
}

function renderDevices(devices) {
    const query = normalize($('device-search').value.trim());
    state.filteredDevices = devices.filter((device) =>
        !query || normalize(`${device.codigo} ${device.ubicacion}`).includes(query));
    const container = $('device-grid');
    $('device-total').textContent = `${state.filteredDevices.length} de ${devices.length} nodos`;
    if (!state.filteredDevices.length) {
        state.activeDevice = '';
        container.innerHTML = `<div class="glass empty-card">${devices.length ? 'No hay coincidencias para esta búsqueda.' : 'No hay nodos con los filtros seleccionados.'}</div>`;
        updateCarousel();
        return;
    }
    const keep = state.filteredDevices.some((device) => device.codigo === state.activeDevice) ? state.activeDevice : state.filteredDevices[0].codigo;
    state.activeDevice = keep;
    container.innerHTML = state.filteredDevices.map((device, index) => {
        const reading = device.lectura;
        const data = reading?.datos || {};
        const temp = sensorValue(data, 'temperature'), humidity = sensorValue(data, 'humidity');
        const gas = sensorValue(data, 'gas'), distance = ultrasonicDistance(data);
        const level = waterLevelPercent(distance);
        const water = datum(data, 'movimiento', 'Movimiento');
        const tempAlert = metricAlert('temperature', temp), humidityAlert = metricAlert('humidity', humidity);
        const gasAlert = metricAlert('gas', gas);
        const flow = motionValue(water);
        const online = Number(device.id_status) === 1;
        const values = [
            ['Temp. Bombas (°C)', formatMetric(temp, 'temperature'), tempAlert],
            ['Humedad Sala (%)', formatMetric(humidity, 'humidity'), humidityAlert],
            ['Gases / Agua Estancada (ADC)', formatMetric(gas, 'gas'), gasAlert],
            ['Nivel estimado del tanque', formatMetric(level, 'distance'), false, distance === null ? 'Sin lectura ultrasónica' : `Distancia medida: ${fmt(distance)} cm`],
        ];
        return `<article class="glass device-card ${device.codigo === keep ? 'carousel-active' : ''}" data-device-code="${escapeHtml(device.codigo)}">
            <div class="device-head"><div class="device-name"><span class="device-glyph">◈</span><span><strong>${escapeHtml(device.codigo)}</strong><small>${escapeHtml(device.ubicacion || 'Estación sin nombre')}</small></span></div><span class="device-status ${online ? '' : 'offline'}">${online ? 'En línea' : 'Sin conexión'}</span></div>
            <div class="device-metrics">${values.map(([label, value, alert, detail]) => `<div class="device-metric"><span>${escapeHtml(label)}</span><strong class="${alert ? 'alert-value' : ''}">${escapeHtml(value)}</strong>${detail ? `<small class="device-metric-note">${escapeHtml(detail)}</small>` : ''}</div>`).join('')}</div>
            <div class="device-bottom"><span class="flow-badge ${flow ? 'flowing' : ''}">${water === null ? 'Agua sin dato' : flow ? 'Flujo / agua detectada' : 'Sin flujo · estático'}</span><span class="distance-value">${distance === null ? 'Ultrasónico: —' : `Ultrasónico: ${fmt(distance)} cm`}</span></div>
            <div class="device-time">${reading ? `Última lectura ${escapeHtml(relativeTime(reading.fecha))}` : 'Sin lecturas recibidas'}</div>
        </article>`;
    }).join('');
    const scrollLeft = container.scrollLeft;
    requestAnimationFrame(() => {
        container.scrollLeft = scrollLeft;
        updateCarousel();
    });
}
function updateCarousel() {
    const cards = [...$('device-grid').querySelectorAll('.device-card')];
    if (!cards.length) {
        $('device-previous').disabled = true;
        $('device-next').disabled = true;
        return;
    }
    const active = cards.find((card) => card.dataset.deviceCode === state.activeDevice) || cards[0];
    state.activeDevice = active.dataset.deviceCode;
    cards.forEach((card) => card.classList.toggle('carousel-active', card === active));
    const index = cards.indexOf(active);
    $('device-previous').disabled = index === 0;
    $('device-next').disabled = index === cards.length - 1;
}
function moveCarousel(offset) {
    const cards = [...$('device-grid').querySelectorAll('.device-card')];
    const index = cards.findIndex((card) => card.dataset.deviceCode === state.activeDevice);
    const next = cards[Math.max(0, Math.min(cards.length - 1, index + offset))];
    if (!next) return;
    state.activeDevice = next.dataset.deviceCode;
    const carousel = $('device-grid');
    const cardRect = next.getBoundingClientRect();
    const carouselRect = carousel.getBoundingClientRect();
    const nextScrollLeft = carousel.scrollLeft + cardRect.left - carouselRect.left
        - (carousel.clientWidth - cardRect.width) / 2;
    carousel.scrollTo({ left: nextScrollLeft, behavior: 'smooth' });
    updateCarousel();
}

function updatePager(kind, count) {
    const pages = Math.max(1, Math.ceil(count / PAGE_SIZE));
    state.pages[kind] = Math.min(state.pages[kind], pages);
    const page = state.pages[kind];
    const start = count ? (page - 1) * PAGE_SIZE + 1 : 0;
    const end = Math.min(page * PAGE_SIZE, count);
    $(`${kind}-range`).textContent = `Mostrando ${start}-${end} de ${count} registros`;
    const container = $(`${kind}-pages`);
    const buttons = [];
    buttons.push(`<button type="button" data-page="${page - 1}" aria-label="Página anterior" ${page <= 1 ? 'disabled' : ''}>‹</button>`);
    const pageNumbers = new Set([1, pages, page - 1, page, page + 1].filter((number) => number >= 1 && number <= pages));
    let previous = 0;
    [...pageNumbers].sort((a, b) => a - b).forEach((number) => {
        if (number - previous > 1) buttons.push('<span class="ellipsis">…</span>');
        buttons.push(`<button type="button" data-page="${number}" class="${number === page ? 'current' : ''}" aria-current="${number === page ? 'page' : 'false'}">${number}</button>`);
        previous = number;
    });
    buttons.push(`<button type="button" data-page="${page + 1}" aria-label="Página siguiente" ${page >= pages ? 'disabled' : ''}>›</button>`);
    container.innerHTML = buttons.join('');
    return (page - 1) * PAGE_SIZE;
}
function filterAlerts() {
    const query = normalize($('alert-search').value.trim());
    const status = $('alert-status-filter').value;
    return state.alerts.filter((alert) => {
        const searchFields = [alert.codigo, alert.ubicacion, alert.descripcion, alert.severidad, dateLabel(alert.fecha)];
        return (!query || searchFields.some((value) => normalize(value).includes(query)))
            && (!status || (alert.atendida ? 'atendida' : 'pendiente') === status);
    });
}
function renderAlerts(alerts) {
    state.alerts = alerts;
    const filtered = filterAlerts();
    const offset = updatePager('alerts', filtered.length);
    const rows = filtered.slice(offset, offset + PAGE_SIZE);
    const pending = Number(state.data?.kpis.alertas_activas ?? alerts.filter((alert) => !alert.atendida).length);
    $('alert-summary').textContent = `${pending} alerta${pending === 1 ? '' : 's'} pendiente${pending === 1 ? '' : 's'}`;
    if (!rows.length) {
        $('alerts-body').innerHTML = `<tr><td class="table-empty" colspan="5">${alerts.length ? 'No hay coincidencias con estos filtros.' : 'No hay alertas registradas en las estaciones seleccionadas.'}</td></tr>`;
        return;
    }
    $('alerts-body').innerHTML = rows.map((alert) => {
        const severity = normalize(alert.severidad || '');
        const high = severity.includes('crit') || severity.includes('alta') || severity.includes('high');
        return `<tr>
            <td><span class="table-device">${escapeHtml(alert.codigo)}</span><span class="table-location">${escapeHtml(alert.ubicacion)}</span></td>
            <td class="alert-description">${escapeHtml(alert.descripcion || 'Condición fuera de umbral hídrico')}</td>
            <td><span class="severity-pill ${high ? 'critical' : ''}">${escapeHtml(alert.severidad || 'Alerta')}</span></td>
            <td>${escapeHtml(dateLabel(alert.fecha))}</td>
            <td>${alert.atendida ? '<span class="attended-state">Atendida</span>' : `<button class="action-button" type="button" data-attend="${escapeHtml(alert.id)}">Marcar como atendida</button>`}</td>
        </tr>`;
    }).join('');
}
function filterReadings() {
    const query = normalize($('reading-search').value.trim());
    const status = $('reading-status-filter').value;
    return state.readings.filter((reading) => {
        const alert = readingAlert(reading);
        return (!query || [reading.codigo, reading.ubicacion, reading.id, dateLabel(reading.fecha)].some((value) => normalize(value).includes(query)))
            && (!status || (alert ? 'alerta' : 'normal') === status);
    });
}
function renderReadings(readings) {
    state.readings = readings;
    const filtered = filterReadings();
    const offset = updatePager('readings', filtered.length);
    const rows = filtered.slice(offset, offset + PAGE_SIZE);
    const alertCount = readings.filter(readingAlert).length;
    $('readings-total').textContent = `${filtered.length} de ${readings.length} registros`;
    $('readings-alert-count').textContent = whole(alertCount);
    $('readings-normal-count').textContent = whole(readings.length - alertCount);
    if (!rows.length) {
        $('readings-body').innerHTML = `<tr><td class="table-empty" colspan="10">${readings.length ? 'No hay lecturas para los filtros seleccionados.' : 'Aún no se reciben lecturas.'}</td></tr>`;
        return;
    }
    $('readings-body').innerHTML = rows.map((reading) => {
        const data = reading.datos || {};
        const temp = sensorValue(data, 'temperature'), humidity = sensorValue(data, 'humidity');
        const gas = sensorValue(data, 'gas'), distance = ultrasonicDistance(data);
        const level = waterLevelPercent(distance);
        const water = datum(data, 'movimiento', 'Movimiento');
        const alert = readingAlert(reading);
        return `<tr>
            <td><span class="table-device">#${escapeHtml(reading.id)} · ${escapeHtml(reading.codigo)}</span></td>
            <td><span class="table-location">${escapeHtml(reading.ubicacion)}</span></td>
            <td>${escapeHtml(dateLabel(reading.fecha))}</td>
            <td>${escapeHtml(formatMetric(temp, 'temperature'))}</td>
            <td>${escapeHtml(formatMetric(humidity, 'humidity'))}</td>
            <td>${gas === null ? '—' : escapeHtml(whole(gas))}</td>
            <td>${escapeHtml(formatMetric(level, 'distance'))}</td>
            <td>${distance === null ? '—' : `${escapeHtml(fmt(distance))} cm`}</td>
            <td><span class="flow-badge ${motionValue(water) ? 'flowing' : ''}">${water === null ? '—' : motionValue(water) ? 'Sí · flujo' : 'No · estático'}</span></td>
            <td><span class="reading-state ${alert ? 'alert' : 'normal'}">${alert ? 'ALERTA' : 'OPERACIÓN NORMAL'}</span></td>
        </tr>`;
    }).join('');
}

function workbookDownload(filename, headers, rows, sheetName) {
    if (!rows.length) {
        toast('No hay registros con los filtros activos para exportar.', true);
        return false;
    }
    const sheet = XLSX.utils.aoa_to_sheet([headers, ...rows]);
    sheet['!cols'] = headers.map((header) => ({ wch: Math.max(13, Math.min(32, String(header).length + 4)) }));
    sheet['!autofilter'] = { ref: sheet['!ref'] };
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, sheetName);
    XLSX.writeFile(book, filename, { bookType: 'xlsx', compression: true });
    toast(`Reporte Excel descargado: ${rows.length} registros.`);
    return true;
}
function readingExportRows() {
    return filterReadings().map((reading) => {
        const data = reading.datos || {};
        const water = datum(data, 'movimiento', 'Movimiento');
        return [
            reading.id, reading.codigo, reading.ubicacion, dateLabel(reading.fecha),
            sensorValue(data, 'temperature'), sensorValue(data, 'humidity'),
            sensorValue(data, 'gas'), sensorValue(data, 'distance'), ultrasonicDistance(data),
            water === null ? 'Sin dato' : motionValue(water) ? 'Sí · flujo detectado' : 'No · sin flujo',
            readingAlert(reading) ? 'ALERTA' : 'OPERACIÓN NORMAL',
        ];
    });
}
const readingHeaders = ['ID', 'Nodo ESP32', 'Estación / Ubicación', 'Fecha y Hora', 'Temp. Bombas (°C)', 'Humedad (%)', 'Gases Pozo (ADC)', 'Nivel de agua (%)', 'Distancia ultrasónica (cm)', 'Presencia de Agua', 'Estado Operacional'];
function exportReadings() {
    return workbookDownload('aquanode-bitacora-hidrica.xlsx', readingHeaders, readingExportRows(), 'Telemetría');
}
function exportAlerts() {
    const rows = filterAlerts().map((alert) => [
        alert.id, alert.codigo, alert.ubicacion, alert.descripcion, alert.severidad || 'Alerta',
        dateLabel(alert.fecha), alert.atendida ? 'Atendida' : 'Pendiente',
    ]);
    workbookDownload('aquanode-alertas-hidricas.xlsx', ['ID', 'Nodo ESP32', 'Estación / Ubicación', 'Condición hídrica', 'Severidad', 'Fecha y Hora', 'Estado'], rows, 'Alertas');
}

async function refreshDashboard(queue = false) {
    if (state.busy) { state.queued = state.queued || queue; return; }
    state.busy = true;
    const params = new URLSearchParams({ atendidas: '1' });
    if (locationFilter.value) params.set('ubicacion_id', locationFilter.value);
    if (deviceFilter.value) params.set('dispositivo_id', deviceFilter.value);
    if (dateFromFilter.value) params.set('fecha_inicio', dateFromFilter.value);
    if (dateToFilter.value) params.set('fecha_fin', dateToFilter.value);
    const requestFilterKey = activeFilterKey();
    try {
        const response = await fetch(`/api/dashboard?${params}`, { headers: { Accept: 'application/json' } });
        if (!response.ok) throw new Error(`La API respondió con error (${response.status}).`);
        const data = await response.json();
        await googleChartsReady;
        state.data = data;
        state.appliedFilterKey = requestFilterKey;
        updateFilterOptions(data.filtros || {});
        renderDevices(data.dispositivos || []);
        renderOverview(data);
        renderCharts();
        renderAlerts(data.alertas || []);
        renderReadings(data.lecturas || []);
        $('connection-label').textContent = 'API conectada';
        $('connection-label').classList.remove('offline');
    } catch (error) {
        console.error('Error al renderizar o consultar el dashboard hídrico:', error);
        $('connection-label').textContent = 'API sin conexión';
        $('connection-label').classList.add('offline');
        toast(error.message || 'No se pudo actualizar el panel hídrico.', true);
    } finally {
        state.busy = false;
        if (state.queued) { state.queued = false; refreshDashboard(); }
    }
}
async function attendAlert(id, button) {
    button.disabled = true;
    try {
        const response = await fetch(`/api/alertas/${encodeURIComponent(id)}/atender`, {
            method: 'PATCH',
            headers: { Accept: 'application/json', 'X-CSRF-TOKEN': document.querySelector('meta[name="csrf-token"]')?.content || '' },
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.mensaje || `No se pudo atender la alerta (${response.status}).`);
        toast('Alerta hídrica marcada como atendida.');
        await refreshDashboard(true);
    } catch (error) {
        button.disabled = false;
        toast(error.message || 'No se pudo marcar la alerta como atendida.', true);
    }
}
function pageClick(event, kind) {
    const button = event.target.closest('[data-page]');
    if (!button || button.disabled) return;
    state.pages[kind] = Number(button.dataset.page);
    if (kind === 'alerts') renderAlerts(state.alerts);
    else renderReadings(state.readings);
}
function updateActiveNav(section) {
    document.querySelectorAll('.nav-tab').forEach((tab) => tab.classList.toggle('active', tab.dataset.section === section));
}
function setExportFilterCard(open) {
    exportFilterCard.hidden = !open;
    exportButton.setAttribute('aria-expanded', String(open));
}

function localDateToday() {
    const now = new Date();
    now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
    return now.toISOString().slice(0, 10);
}
function updateDateLimits() {
    const today = localDateToday();
    dateFromFilter.max = today;
    dateToFilter.max = today;
    return today;
}
updateDateLimits();
locationFilter.addEventListener('change', () => {
    deviceFilter.value = '';
    state.pages = { alerts: 1, readings: 1 };
    refreshDashboard(true);
});
deviceFilter.addEventListener('change', () => {
    state.pages = { alerts: 1, readings: 1 };
    refreshDashboard(true);
});
function refreshForPeriod() {
    const today = updateDateLimits();
    const futureDateSelected = [dateFromFilter, dateToFilter]
        .some((filter) => filter.value && filter.value > today);
    if (futureDateSelected) {
        if (dateFromFilter.value > today) dateFromFilter.value = '';
        if (dateToFilter.value > today) dateToFilter.value = '';
        toast('No se pueden seleccionar fechas posteriores a hoy.', true);
        return;
    }
    if (dateFromFilter.value && dateToFilter.value && dateFromFilter.value > dateToFilter.value) {
        toast('La fecha inicial debe ser anterior o igual a la fecha final.', true);
        return;
    }
    state.pages = { alerts: 1, readings: 1 };
    refreshDashboard(true);
}
function clearDashboardFilters() {
    locationFilter.value = '';
    deviceFilter.value = '';
    dateFromFilter.value = '';
    dateToFilter.value = '';
    $('device-search').value = '';
    $('alert-search').value = '';
    $('alert-status-filter').value = '';
    $('reading-search').value = '';
    $('reading-status-filter').value = '';
    state.pages = { alerts: 1, readings: 1 };
    state.activeDevice = '';
    $('device-grid').scrollLeft = 0;
    setExportFilterCard(false);
    renderDevices(state.data?.dispositivos || []);
    renderAlerts(state.alerts);
    renderReadings(state.readings);
    refreshForPeriod();
}
dateFromFilter.addEventListener('change', refreshForPeriod);
dateToFilter.addEventListener('change', refreshForPeriod);
$('clear-date-filter').addEventListener('click', () => {
    dateFromFilter.value = '';
    dateToFilter.value = '';
    refreshForPeriod();
});
exportButton.addEventListener('click', () => setExportFilterCard(exportFilterCard.hidden));
$('close-export-filter').addEventListener('click', () => setExportFilterCard(false));
$('download-export').addEventListener('click', () => {
    if (state.appliedFilterKey !== activeFilterKey()) {
        toast('Espera a que se apliquen los filtros antes de exportar.', true);
        return;
    }
    if (exportReadings()) setExportFilterCard(false);
});
document.addEventListener('click', (event) => {
    if (!event.target.closest('.export-menu')) setExportFilterCard(false);
});
$('device-search').addEventListener('input', () => {
    $('device-grid').scrollLeft = 0;
    state.activeDevice = '';
    renderDevices(state.data?.dispositivos || []);
});
$('device-grid').addEventListener('scroll', () => requestAnimationFrame(updateCarousel), { passive: true });
$('device-previous').addEventListener('click', () => moveCarousel(-1));
$('device-next').addEventListener('click', () => moveCarousel(1));
$('clear-filters').addEventListener('click', clearDashboardFilters);
document.querySelectorAll('[data-chart-zoom]').forEach((button) => {
    button.addEventListener('click', () => {
        const direction = Number(button.dataset.direction);
        if (button.dataset.chartZoom === 'severity') changeSeverityScale(direction);
        else changeChartScale(button.dataset.chartZoom, direction);
    });
});
$('alert-search').addEventListener('input', () => { state.pages.alerts = 1; renderAlerts(state.alerts); });
$('alert-status-filter').addEventListener('change', () => { state.pages.alerts = 1; renderAlerts(state.alerts); });
$('reading-search').addEventListener('input', () => { state.pages.readings = 1; renderReadings(state.readings); });
$('reading-status-filter').addEventListener('change', () => { state.pages.readings = 1; renderReadings(state.readings); });
$('alerts-pages').addEventListener('click', (event) => pageClick(event, 'alerts'));
$('readings-pages').addEventListener('click', (event) => pageClick(event, 'readings'));
$('alerts-body').addEventListener('click', (event) => {
    const button = event.target.closest('[data-attend]');
    if (button) attendAlert(button.dataset.attend, button);
});
$('alert-export').addEventListener('click', exportAlerts);
$('reading-export').addEventListener('click', exportReadings);
document.querySelectorAll('.nav-tab').forEach((tab) => tab.addEventListener('click', () => updateActiveNav(tab.dataset.section)));
if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver((entries) => {
        const visible = entries.filter((entry) => entry.isIntersecting).sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
        if (visible) updateActiveNav(visible.target.id);
    }, { rootMargin: '-18% 0px -70% 0px', threshold: [0, .1, .3, .6] });
    document.querySelectorAll('.nav-tab').forEach((tab) => {
        const section = document.querySelector(tab.getAttribute('href'));
        if (section) observer.observe(section);
    });
}
document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !exportFilterCard.hidden) {
        setExportFilterCard(false);
        exportButton.focus();
        return;
    }
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        $('device-search').focus();
    }
});
let chartResizeTimer;
window.addEventListener('resize', () => {
    window.clearTimeout(chartResizeTimer);
    chartResizeTimer = window.setTimeout(() => {
        if (!state.data) return;
        document.querySelectorAll('.chart-plot').forEach((container) => {
            delete container.dataset.chartSignature;
        });
        renderCharts();
    }, 150);
});
refreshDashboard();
state.timer = window.setInterval(() => refreshDashboard(), 5000);
window.addEventListener('beforeunload', () => window.clearInterval(state.timer));
