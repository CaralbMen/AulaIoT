import './bootstrap';

const byId = (id) => document.getElementById(id);
const locationFilter = byId('location-filter');
const deviceFilter = byId('device-filter');
const showAttended = byId('show-attended');
let requestInFlight = false;
let refreshQueued = false;
let refreshTimer;
let toastTimer;
let latestGraph = null;
const hiddenChartDevices = new Set();
const chartColors = ['#4fc3a1', '#69a8ff', '#e49b55', '#bd8bea', '#e17878', '#d2bd5e', '#53b8c5'];
const tablePageSize = 10;
const tablePages = { alerts: 1, readings: 1 };
let latestAlerts = [];
let latestReadings = [];
let activeDeviceCode = '';

function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, (character) => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;',
    })[character]);
}

function sensorValue(data, ...keys) {
    for (const key of keys) {
        if (Object.prototype.hasOwnProperty.call(data || {}, key)) return data[key];
    }
    return null;
}

function numberValue(value) {
    if (value === null || value === undefined || value === '' || !Number.isFinite(Number(value))) return null;
    return Number(value);
}

function formatNumber(value, decimals = 1) {
    const number = numberValue(value);
    return number === null ? '—' : number.toFixed(decimals);
}

function dateValue(value) {
    if (!value) return null;
    const parsed = new Date(String(value).replace(' ', 'T'));
    return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function formatDate(value) {
    const date = dateValue(value);
    return date ? new Intl.DateTimeFormat('es-MX', { dateStyle: 'medium', timeStyle: 'short' }).format(date) : 'Sin lecturas';
}

function relativeTime(value) {
    const date = dateValue(value);
    if (!date) return 'Sin datos';
    const seconds = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
    if (seconds < 10) return 'Hace unos segundos';
    if (seconds < 60) return `Hace ${seconds} s`;
    if (seconds < 3600) return `Hace ${Math.floor(seconds / 60)} min`;
    if (seconds < 86400) return `Hace ${Math.floor(seconds / 3600)} h`;
    return `Hace ${Math.floor(seconds / 86400)} d`;
}

function setOptions(select, items, label, selected) {
    const previous = selected ?? select.value;
    select.innerHTML = `<option value="">${label}</option>${items.map((item) =>
        `<option value="${escapeHtml(item.id)}">${escapeHtml(item.nombre || item.codigo)}</option>`).join('')}`;
    if ([...select.options].some((option) => option.value === previous)) select.value = previous;
}

function updateFilters(filters) {
    const selectedLocation = locationFilter.value;
    const selectedDevice = deviceFilter.value;
    setOptions(locationFilter, filters.ubicaciones || [], 'Todas las ubicaciones', selectedLocation);
    setOptions(deviceFilter, filters.dispositivos || [], 'Todos los dispositivos', selectedDevice);
}

function renderKpis(data) {
    const { kpis, lecturas } = data;
    byId('active-count').textContent = kpis.activos;
    byId('inactive-count').textContent = kpis.inactivos;
    byId('fleet-count').textContent = kpis.dispositivos;
    byId('fleet-progress').style.width = `${kpis.dispositivos ? (kpis.activos / kpis.dispositivos) * 100 : 0}%`;

    const alertCount = Number(kpis.alertas_activas || 0);
    byId('alert-count').textContent = alertCount;
    byId('nav-alert-count').textContent = alertCount;
    byId('nav-alert-count').hidden = alertCount === 0;
    byId('alert-state').textContent = alertCount ? 'Requiere atención' : 'Sin alertas';
    byId('alert-state').classList.toggle('has-alerts', alertCount > 0);
    byId('alert-foot').textContent = alertCount ? `${alertCount} pendiente${alertCount === 1 ? '' : 's'} de atención` : 'Todas las alertas atendidas';
    byId('alert-dot').className = `status-dot ${alertCount ? 'red' : 'green'}`;
    byId('alert-count').closest('.kpi-card').classList.toggle('alert-active', alertCount > 0);

    const averageTemperature = numberValue(kpis.temperatura_promedio);
    const averageHumidity = numberValue(kpis.humedad_promedio);
    byId('average-temperature').textContent = averageTemperature === null ? '—' : averageTemperature.toFixed(1);
    byId('average-humidity').textContent = averageHumidity === null ? '—' : averageHumidity.toFixed(1);
    byId('temperature-state').textContent = averageTemperature === null ? 'Sin lecturas válidas' : averageTemperature < 20 || averageTemperature > 28 ? 'Fuera del rango' : 'Dentro del rango';
    byId('temperature-state').classList.toggle('outside', averageTemperature !== null && (averageTemperature < 20 || averageTemperature > 28));
    byId('humidity-state').textContent = averageHumidity === null ? 'Sin lecturas válidas' : averageHumidity < 30 || averageHumidity > 65 ? 'Fuera del rango' : 'Dentro del rango';
    byId('humidity-state').classList.toggle('outside', averageHumidity !== null && (averageHumidity < 30 || averageHumidity > 65));

    byId('last-sync').textContent = relativeTime(kpis.ultima_sincronizacion);
    byId('last-sync-date').textContent = formatDate(kpis.ultima_sincronizacion);
    byId('last-refresh').textContent = new Intl.DateTimeFormat('es-MX', { hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(new Date());
    const latestData = lecturas[0]?.datos || {};
    byId('chart-temperature').innerHTML = `${formatNumber(sensorValue(latestData, 'temperatura_c', 'Temperatura'))}<small> °C</small>`;
    byId('chart-humidity').innerHTML = `${formatNumber(sensorValue(latestData, 'humedad_pct', 'Humedad'))}<small> %</small>`;
}

function bindChartHover(container, samples, width, height) {
    const svg = container.querySelector('svg');
    const tooltip = container.querySelector('.chart-hover-tooltip');
    const guide = svg?.querySelector('.chart-hover-guide');
    if (!svg || !tooltip || !guide || !samples.length) return;

    container.onpointermove = (event) => {
        if (event.pointerType === 'touch') return;
        const svgRect = svg.getBoundingClientRect();
        if (!svgRect.width || !svgRect.height) return;
        const x = Math.max(0, Math.min(width, ((event.clientX - svgRect.left) / svgRect.width) * width));
        const y = Math.max(0, Math.min(height, ((event.clientY - svgRect.top) / svgRect.height) * height));
        const sample = samples.reduce((closest, candidate) => {
            const distance = Math.hypot(
                ((candidate.x - x) / width) * svgRect.width,
                ((candidate.y - y) / height) * svgRect.height,
            );
            return !closest || distance < closest.distance ? { candidate, distance } : closest;
        }, null)?.candidate;
        if (!sample) return;

        guide.setAttribute('x1', String(x));
        guide.setAttribute('x2', String(x));
        guide.setAttribute('visibility', 'visible');
        tooltip.innerHTML = `<strong>${escapeHtml(sample.value)}</strong>
            <span>${escapeHtml(sample.codigo)} · ${escapeHtml(sample.ubicacion || '')}</span>
            <span>${escapeHtml(formatDate(sample.fecha))} · ${escapeHtml(sample.hora)}</span>
            ${sample.detalle ? `<span>${escapeHtml(sample.detalle)}</span>` : ''}`;
        tooltip.hidden = false;

        const containerRect = container.getBoundingClientRect();
        const left = event.clientX - containerRect.left + 12;
        const top = event.clientY - containerRect.top + 12;
        tooltip.style.left = `${Math.max(4, Math.min(left, container.clientWidth - tooltip.offsetWidth - 4))}px`;
        tooltip.style.top = `${Math.max(4, Math.min(top, container.clientHeight - tooltip.offsetHeight - 4))}px`;
    };
    container.onpointerleave = () => {
        tooltip.hidden = true;
        guide.setAttribute('visibility', 'hidden');
    };
}

function renderLineChart(graph) {
    const chartContainer = byId('line-chart');
    chartContainer.onpointermove = null;
    chartContainer.onpointerleave = null;
    const series = graph.series?.length ? graph.series : (graph.lecturas?.length ? [{
        id: graph.lecturas[0].dispositivo_id || 0,
        codigo: graph.dispositivo || 'Dispositivo',
        ubicacion: graph.lecturas[0].ubicacion || '',
        lecturas: graph.lecturas,
    }] : []);
    const visibleSeries = series.filter((item) => !hiddenChartDevices.has(String(item.id)));
    byId('chart-device-label').textContent = visibleSeries.length
        ? `${visibleSeries.length} dispositivo${visibleSeries.length === 1 ? '' : 's'} · últimas ${Math.max(...visibleSeries.map((item) => item.lecturas.length))} lecturas`
        : 'Sin dispositivos activos visibles';
    byId('chart-legend').innerHTML = series.map((item, index) => {
        const hidden = hiddenChartDevices.has(String(item.id));
        return `<button type="button" class="series-toggle ${hidden ? 'is-hidden' : ''}" data-series="${escapeHtml(item.id)}" aria-pressed="${!hidden}">
            <i style="--series-color:${chartColors[index % chartColors.length]}"></i>
            <span>${escapeHtml(item.codigo)}</span><small>${escapeHtml(item.ubicacion)}</small>
        </button>`;
    }).join('');

    const readings = visibleSeries.flatMap((item) => item.lecturas || []);
    const newestReading = readings.reduce((latest, reading) => {
        const time = dateValue(reading.fecha)?.getTime();
        return Number.isFinite(time) && (!latest || time > latest.time) ? { reading, time } : latest;
    }, null)?.reading;
    const latestData = newestReading?.datos || {};
    byId('chart-temperature').innerHTML = `${formatNumber(sensorValue(latestData, 'temperatura_c', 'Temperatura'))}<small> °C</small>`;
    byId('chart-humidity').innerHTML = `${formatNumber(sensorValue(latestData, 'humedad_pct', 'Humedad'))}<small> %</small>`;
    if (!readings.length) {
        byId('line-chart').innerHTML = '<div class="chart-empty">Sin lecturas para mostrar</div>';
        byId('temperature-axis').innerHTML = '';
        byId('humidity-axis').innerHTML = '';
        return;
    }
    const timedReadings = readings.map((reading) => ({ reading, time: dateValue(reading.fecha)?.getTime() })).filter((item) => Number.isFinite(item.time));
    if (!timedReadings.length) {
        byId('line-chart').innerHTML = '<div class="chart-empty">Las lecturas no contienen fechas válidas.</div>';
        return;
    }

    const allTemperatures = readings.map((reading) => numberValue(sensorValue(reading.datos, 'temperatura_c', 'Temperatura'))).filter((value) => value !== null);
    const allHumidities = readings.map((reading) => numberValue(sensorValue(reading.datos, 'humedad_pct', 'Humedad'))).filter((value) => value !== null);
    const bounds = (values, referenceMin, referenceMax, minPadding) => {
        const low = Math.min(referenceMin, ...values);
        const high = Math.max(referenceMax, ...values);
        const padding = Math.max((high - low) * 0.08, minPadding);
        return [low - padding, high + padding];
    };
    const [temperatureMin, temperatureMax] = bounds(allTemperatures, 20, 28, 1);
    const [humidityMin, humidityMax] = bounds(allHumidities, 30, 65, 2);
    const [firstTime, lastTime] = [
        Math.min(...timedReadings.map((item) => item.time)),
        Math.max(...timedReadings.map((item) => item.time)),
    ];
    const width = 1000;
    const height = 232;
    const top = 14;
    const bottom = 184;
    const plotHeight = bottom - top;
    const x = (time) => firstTime === lastTime ? width / 2 : 18 + ((time - firstTime) / (lastTime - firstTime)) * (width - 36);
    const yTemperature = (value) => bottom - ((value - temperatureMin) / (temperatureMax - temperatureMin)) * plotHeight;
    const yHumidity = (value) => bottom - ((value - humidityMin) / (humidityMax - humidityMin)) * plotHeight;
    const axisValues = (min, max) => Array.from({ length: 5 }, (_, index) => max - ((max - min) * index) / 4);
    byId('temperature-axis').innerHTML = axisValues(temperatureMin, temperatureMax).map((value) => `<span>${value.toFixed(1)}°</span>`).join('');
    byId('humidity-axis').innerHTML = axisValues(humidityMin, humidityMax).map((value) => `<span>${value.toFixed(1)}%</span>`).join('');

    const timeLabel = (time) => new Intl.DateTimeFormat('es-MX', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(new Date(time));
    const dateLabel = (time) => new Intl.DateTimeFormat('es-MX', { day: '2-digit', month: '2-digit' }).format(new Date(time));
    const ticks = firstTime === lastTime
        ? [firstTime]
        : Array.from({ length: 5 }, (_, index) => firstTime + ((lastTime - firstTime) * index) / 4);
    const horizontalGrid = [0, 0.25, 0.5, 0.75, 1].map((fraction) =>
        `<line x1="0" x2="${width}" y1="${top + fraction * plotHeight}" y2="${top + fraction * plotHeight}" class="grid-line"/>`).join('');
    const threshold = (value, scale, label, className, anchor) => {
        const y = scale(value);
        return `<line x1="0" x2="${width}" y1="${y}" y2="${y}" class="${className}"/>
            <text x="${anchor === 'end' ? width - 5 : 5}" y="${y - 4}" text-anchor="${anchor}" class="threshold-label">${label}</text>`;
    };
    const hoverSamples = [];
    const deviceSeries = visibleSeries.map((item) => {
        const color = chartColors[series.indexOf(item) % chartColors.length];
        const values = item.lecturas.map((reading) => ({
            reading,
            time: dateValue(reading.fecha)?.getTime(),
            temperature: numberValue(sensorValue(reading.datos, 'temperatura_c', 'Temperatura')),
            humidity: numberValue(sensorValue(reading.datos, 'humedad_pct', 'Humedad')),
        })).filter((point) => Number.isFinite(point.time));
        values.forEach((point) => {
            const alert = statusIsAlert(point.reading);
            if (point.temperature !== null) {
                hoverSamples.push({
                    x: x(point.time),
                    y: yTemperature(point.temperature),
                    value: `${point.temperature.toFixed(1)} °C`,
                    codigo: item.codigo,
                    ubicacion: item.ubicacion,
                    fecha: point.reading.fecha,
                    hora: timeLabel(point.time),
                    detalle: `Estado: ${alert ? 'Alerta' : 'Normal'}`,
                });
            }
            if (point.humidity !== null) {
                hoverSamples.push({
                    x: x(point.time),
                    y: yHumidity(point.humidity),
                    value: `${point.humidity.toFixed(1)} %`,
                    codigo: item.codigo,
                    ubicacion: item.ubicacion,
                    fecha: point.reading.fecha,
                    hora: timeLabel(point.time),
                    detalle: `Estado: ${alert ? 'Alerta' : 'Normal'}`,
                });
            }
        });
        const path = (key, scale) => values.filter((point) => point[key] !== null)
            .map((point, index) => `${index ? 'L' : 'M'}${x(point.time).toFixed(1)},${scale(point[key]).toFixed(1)}`).join(' ');
        const pointMarkup = (key, scale, unit, className) => values.filter((point) => point[key] !== null).map((point) => {
            const alert = statusIsAlert(point.reading);
            const title = `${item.codigo} · ${item.ubicacion} · ${formatDate(point.reading.fecha)} · ${timeLabel(point.time)} · ${point[key].toFixed(1)} ${unit} · ${alert ? 'Alerta' : 'Normal'}`;
            return `<circle cx="${x(point.time).toFixed(1)}" cy="${scale(point[key]).toFixed(1)}" r="3" fill="${color}" class="${className}" data-alert="${alert}">
                <title>${escapeHtml(title)}</title></circle>`;
        }).join('');
        return `<g class="device-series" style="--series-color:${color}">
            <path d="${path('temperature', yTemperature)}" class="temperature-series-line"/>
            <path d="${path('humidity', yHumidity)}" class="humidity-series-line"/>
            ${pointMarkup('temperature', yTemperature, '°C', 'temperature-point')}
            ${pointMarkup('humidity', yHumidity, '%', 'humidity-point')}
        </g>`;
    }).join('');
    chartContainer.innerHTML = `<svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" role="img" aria-label="Temperatura y humedad por dispositivo, con horas exactas">
        ${horizontalGrid}
        ${threshold(28, yTemperature, 'Máx 28°C', 'temperature-threshold', 'start')}
        ${threshold(20, yTemperature, 'Mín 20°C', 'temperature-threshold', 'start')}
        ${threshold(65, yHumidity, 'Máx 65%', 'humidity-threshold', 'end')}
        ${threshold(30, yHumidity, 'Mín 30%', 'humidity-threshold', 'end')}
        ${deviceSeries}
        ${ticks.map((tick, index) => `<text x="${x(tick)}" y="202" text-anchor="${index === 0 ? 'start' : index === ticks.length - 1 ? 'end' : 'middle'}" class="time-tick"><tspan x="${x(tick)}">${timeLabel(tick)}</tspan><tspan x="${x(tick)}" dy="12">${dateLabel(tick)}</tspan></text>`).join('')}
        <line x1="0" x2="0" y1="${top}" y2="${bottom}" class="chart-hover-guide" visibility="hidden"/>
    </svg><div class="chart-hover-tooltip" role="tooltip" hidden></div>`;
    bindChartHover(chartContainer, hoverSamples, width, height);
}

function renderGas(gas) {
    const values = (gas || []).map((device) => ({ ...device, valor: numberValue(device.valor) })).filter((device) => device.valor !== null);
    if (!values.length) {
        byId('gas-chart').innerHTML = '<div class="chart-empty">Sin lecturas de gas</div>';
        byId('gas-current').textContent = '—';
        byId('gas-status').innerHTML = '<i></i> Sin datos';
        byId('gas-status').classList.remove('danger');
        return;
    }
    const maximum = Math.max(...values.map((device) => device.valor));
    const danger = maximum >= 2755;
    byId('gas-current').textContent = maximum;
    byId('gas-status').innerHTML = `<i></i> ${danger ? 'Sobre el umbral' : 'Normal'}`;
    byId('gas-status').classList.toggle('danger', danger);
    const thresholdPercent = (2755 / 4095) * 100;
    byId('gas-chart').innerHTML = `<div class="gas-scale"><span>0</span><span>Umbral crítico · 2755 ADC</span><span>4095</span></div>${values.map((device) => {
        const isDanger = device.valor >= 2755;
        const percentage = Math.min(100, (device.valor / 4095) * 100);
        return `<div class="gas-bar-item">
            <div class="gas-device-label"><strong>${escapeHtml(device.codigo)}</strong><span>${escapeHtml(device.ubicacion || '')}</span></div>
            <div class="gas-track" role="img" tabindex="0" title="${escapeHtml(device.codigo)} · ${device.valor} ADC · ${percentage.toFixed(1)}%" aria-label="${escapeHtml(device.codigo)} en ${escapeHtml(device.ubicacion || '')}: ${device.valor} ADC (${percentage.toFixed(1)}%)">
                <span class="gas-fill ${isDanger ? 'danger' : ''}" style="width:${percentage}%"></span>
                <i class="gas-threshold-marker" style="left:${thresholdPercent}%"><span>2755</span></i>
                <span class="gas-hover-tooltip">${device.valor} ADC · ${percentage.toFixed(1)}%</span>
            </div>
            <div class="gas-value"><strong>${device.valor} ADC</strong><span>${percentage.toFixed(1)}% de escala</span></div>
        </div>`;
    }).join('')}`;
}

function movementDetected(value) {
    return value === true || value === 1 || ['si', 'sí', 'true', '1', 'detectado'].includes(String(value ?? '').toLowerCase());
}

function renderSensorChart(graph) {
    const chartContainer = byId('sensor-trend-chart');
    chartContainer.onpointermove = null;
    chartContainer.onpointerleave = null;
    const series = graph.series?.length ? graph.series : (graph.lecturas?.length ? [{
        id: graph.lecturas[0].dispositivo_id || 0,
        codigo: graph.dispositivo || 'Dispositivo',
        ubicacion: graph.lecturas[0].ubicacion || '',
        lecturas: graph.lecturas,
    }] : []);
    const visibleSeries = series.filter((item) => !hiddenChartDevices.has(String(item.id)));
    const allReadings = visibleSeries.flatMap((item) => (item.lecturas || []).map((reading) => ({ reading, series: item })));
    byId('sensor-chart-device').textContent = visibleSeries.length ? visibleSeries.map((item) => item.codigo).join(' · ') : 'Sin series visibles';
    if (!allReadings.length) {
        byId('sensor-trend-chart').innerHTML = '<div class="chart-empty">Sin lecturas para mostrar</div>';
        byId('motion-count').textContent = '—';
        byId('latest-distance').textContent = '—';
        byId('distance-axis').innerHTML = '';
        byId('closest-distance').textContent = '—';
        return;
    }

    const timedReadings = allReadings.map((item) => ({
        ...item,
        time: dateValue(item.reading.fecha)?.getTime(),
        distance: numberValue(sensorValue(item.reading.datos, 'distancia_cm', 'Distancia')),
        movement: sensorValue(item.reading.datos, 'movimiento', 'Movimiento'),
    })).filter((item) => Number.isFinite(item.time));
    const validDistances = timedReadings.map((item) => item.distance).filter((value) => value !== null);
    const motionReadings = timedReadings.filter((item) => item.movement !== null && item.movement !== undefined);
    const motionCount = motionReadings.filter((item) => movementDetected(item.movement)).length;
    const latest = timedReadings.reduce((result, item) => !result || item.time > result.time ? item : result, null);
    const latestDistance = latest?.distance ?? null;
    const closestDistance = validDistances.length ? Math.min(...validDistances) : null;
    byId('motion-count').textContent = `${motionCount} / ${motionReadings.length}`;
    byId('latest-distance').textContent = latestDistance === null ? '—' : `${latestDistance.toFixed(1)} cm`;
    byId('closest-distance').textContent = closestDistance === null ? '—' : `${closestDistance.toFixed(1)} cm`;

    const width = 1000;
    const height = 240;
    const top = 12;
    const bottom = 182;
    const plotHeight = bottom - top;
    const timeMin = Math.min(...timedReadings.map((item) => item.time));
    const timeMax = Math.max(...timedReadings.map((item) => item.time));
    const maxDistance = Math.max(200, Math.ceil(Math.max(0, ...validDistances) / 50) * 50);
    const x = (time) => timeMin === timeMax ? width / 2 : 18 + ((time - timeMin) / (timeMax - timeMin)) * (width - 36);
    const y = (distance) => bottom - (distance / maxDistance) * plotHeight;
    const timeLabel = (time) => new Intl.DateTimeFormat('es-MX', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(new Date(time));
    const dateLabel = (time) => new Intl.DateTimeFormat('es-MX', { day: '2-digit', month: '2-digit' }).format(new Date(time));
    byId('distance-axis').innerHTML = Array.from({ length: 5 }, (_, index) =>
        `<span>${(maxDistance - (maxDistance * index) / 4).toFixed(0)}</span>`).join('');
    const ticks = timeMin === timeMax
        ? [timeMin]
        : Array.from({ length: 5 }, (_, index) => timeMin + ((timeMax - timeMin) * index) / 4);
    const thresholdY = y(20);
    const hoverSamples = [];
    const seriesMarkup = visibleSeries.map((item) => {
        const color = chartColors[series.indexOf(item) % chartColors.length];
        let lastPoint = null;
        const path = [];
        const points = [];
        const pins = [];
        for (const reading of item.lecturas || []) {
            const time = dateValue(reading.fecha)?.getTime();
            if (!Number.isFinite(time)) continue;
            const positionX = x(time);
            const distance = numberValue(sensorValue(reading.datos, 'distancia_cm', 'Distancia'));
            if (distance === null) {
                lastPoint = null;
            } else {
                const positionY = y(distance);
                path.push(lastPoint
                    ? `L${positionX.toFixed(1)},${lastPoint.y.toFixed(1)} L${positionX.toFixed(1)},${positionY.toFixed(1)}`
                    : `M${positionX.toFixed(1)},${positionY.toFixed(1)}`);
                lastPoint = { x: positionX, y: positionY };
                const alert = statusIsAlert(reading);
                const title = `${item.codigo} · ${item.ubicacion} · ${formatDate(reading.fecha)} · ${timeLabel(time)} · ${distance.toFixed(1)} cm · ${alert ? 'Alerta' : 'Normal'}`;
                hoverSamples.push({
                    x: positionX,
                    y: positionY,
                    value: `${distance.toFixed(1)} cm`,
                    codigo: item.codigo,
                    ubicacion: item.ubicacion,
                    fecha: reading.fecha,
                    hora: timeLabel(time),
                    detalle: `Estado: ${alert ? 'Alerta' : 'Normal'} · Movimiento: ${movementDetected(sensorValue(reading.datos, 'movimiento', 'Movimiento')) ? 'Sí' : 'No'}`,
                });
                points.push(`<circle cx="${positionX}" cy="${positionY}" r="3" class="distance-point ${distance < 20 ? 'distance-danger' : ''}">
                    <title>${escapeHtml(title)}</title></circle>`);
            }
            const movement = sensorValue(reading.datos, 'movimiento', 'Movimiento');
            if (movementDetected(movement)) {
                hoverSamples.push({
                    x: positionX,
                    y: top,
                    value: 'Movimiento detectado',
                    codigo: item.codigo,
                    ubicacion: item.ubicacion,
                    fecha: reading.fecha,
                    hora: timeLabel(time),
                    detalle: 'Sensor de movimiento: Sí',
                });
                pins.push(`<line x1="${positionX}" x2="${positionX}" y1="${top}" y2="${bottom}" class="motion-pin"/>
                    <circle cx="${positionX}" cy="${top}" r="3.5" class="motion-pin-point"><title>${escapeHtml(`${item.codigo} · ${item.ubicacion} · ${formatDate(reading.fecha)} · ${timeLabel(time)} · Movimiento detectado`)}</title></circle>`);
            }
        }
        return `<g style="--series-color:${color}"><path d="${path.join(' ')}" class="distance-path"/>${points.join('')}${pins.join('')}</g>`;
    }).join('');
    chartContainer.innerHTML = `<svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" role="img" aria-label="Distancia en línea escalonada y detecciones de movimiento con hora exacta">
        <rect x="0" y="${thresholdY}" width="${width}" height="${bottom - thresholdY}" class="danger-zone"/>
        ${[0, 0.25, 0.5, 0.75, 1].map((fraction) => `<line x1="0" x2="${width}" y1="${top + fraction * plotHeight}" y2="${top + fraction * plotHeight}" class="sensor-grid-line"/>`).join('')}
        <line x1="0" x2="${width}" y1="${thresholdY}" y2="${thresholdY}" class="distance-threshold"/>
        <text x="5" y="${thresholdY - 5}" class="threshold-label">20 cm · ZONA DE PELIGRO</text>
        ${seriesMarkup}
        ${ticks.map((tick, index) => `<text x="${x(tick)}" y="209" text-anchor="${index === 0 ? 'start' : index === ticks.length - 1 ? 'end' : 'middle'}" class="time-tick"><tspan x="${x(tick)}">${timeLabel(tick)}</tspan><tspan x="${x(tick)}" dy="12">${dateLabel(tick)}</tspan></text>`).join('')}
        <line x1="0" x2="0" y1="${top}" y2="${bottom}" class="chart-hover-guide" visibility="hidden"/>
    </svg><div class="chart-hover-tooltip" role="tooltip" hidden></div>`;
    bindChartHover(chartContainer, hoverSamples, width, height);
}

function updateCarouselSelection() {
    const grid = byId('device-grid');
    const cards = [...grid.querySelectorAll('.device-card')];
    if (!cards.length) {
        byId('device-previous').disabled = true;
        byId('device-next').disabled = true;
        return;
    }
    const center = grid.getBoundingClientRect().left + (grid.clientWidth / 2);
    const active = cards.reduce((closest, card) => {
        const bounds = card.getBoundingClientRect();
        const distance = Math.abs((bounds.left + bounds.width / 2) - center);
        return !closest || distance < closest.distance ? { card, distance } : closest;
    }, null)?.card;
    activeDeviceCode = active?.dataset.deviceCode || '';
    const activeIndex = cards.indexOf(active);
    cards.forEach((card) => card.classList.toggle('carousel-active', card === active));
    byId('device-previous').disabled = activeIndex <= 0;
    byId('device-next').disabled = activeIndex >= cards.length - 1;
}

function moveCarousel(direction) {
    const cards = [...byId('device-grid').querySelectorAll('.device-card')];
    if (!cards.length) return;
    const activeIndex = Math.max(0, cards.findIndex((card) => card.dataset.deviceCode === activeDeviceCode));
    const nextIndex = Math.max(0, Math.min(cards.length - 1, activeIndex + direction));
    const nextCard = cards[nextIndex];
    if (nextCard) {
        activeDeviceCode = nextCard.dataset.deviceCode;
        cards.forEach((card) => card.classList.toggle('carousel-active', card === nextCard));
        byId('device-previous').disabled = nextIndex === 0;
        byId('device-next').disabled = nextIndex === cards.length - 1;
        nextCard.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
    }
}

function renderDevices(devices) {
    const grid = byId('device-grid');
    const previousCode = activeDeviceCode || grid.querySelector('.device-card')?.dataset.deviceCode || '';
    byId('device-total').textContent = `${devices.length} dispositivo${devices.length === 1 ? '' : 's'}`;
    if (!devices.length) {
        activeDeviceCode = '';
        grid.innerHTML = '<div class="card empty-card">No hay dispositivos para estos filtros.</div>';
        updateCarouselSelection();
        return;
    }
    grid.innerHTML = devices.map((device) => {
        const reading = device.lectura;
        const data = reading?.datos || {};
        const temperature = numberValue(sensorValue(data, 'temperatura_c', 'Temperatura'));
        const humidity = numberValue(sensorValue(data, 'humedad_pct', 'Humedad'));
        const distance = numberValue(sensorValue(data, 'distancia_cm', 'Distancia'));
        const movement = sensorValue(data, 'movimiento', 'Movimiento');
        const gas = numberValue(sensorValue(data, 'gas_adc', 'Gas ADC'));
        const isOnline = Number(device.id_status) === 1;
        const hasMotion = movementDetected(movement);
        const distanceDanger = distance !== null && distance < 20;
        const distanceWidth = distance === null ? 0 : Math.max(2, Math.min(100, distance / 2));
        return `<article class="card device-card" data-device-code="${escapeHtml(device.codigo)}">
            <div class="device-head"><div class="device-name"><span class="device-icon">⌘</span><div><strong>${escapeHtml(device.codigo)}</strong><small>${escapeHtml(device.ubicacion)}</small></div></div><span class="device-status ${isOnline ? 'online' : 'offline'}">${isOnline ? '● Activo' : '○ Inactivo'}</span></div>
            <div class="device-metrics">
                <div class="device-metric"><span>TEMPERATURA</span><strong>${formatNumber(temperature)}<small> °C</small></strong></div>
                <div class="device-metric"><span>HUMEDAD</span><strong>${formatNumber(humidity)}<small> %</small></strong></div>
                <div class="device-metric"><span>GAS ADC</span><strong>${gas === null ? '—' : gas}</strong></div>
            </div>
            <div class="device-bottom"><span class="motion-badge ${hasMotion ? 'detected' : ''}"><i></i> Movimiento: ${movement === null ? '—' : hasMotion ? 'Sí' : 'No'}</span>
                <span class="distance-wrap"><span>Dist.</span><span class="distance-track"><i class="${distanceDanger ? 'danger' : ''}" style="width:${distanceWidth}%"></i></span><strong class="${distanceDanger ? 'danger-text' : ''}">${formatNumber(distance)} cm</strong></span></div>
            <div class="device-time">${reading ? `Última lectura ${relativeTime(reading.fecha)}` : 'Sin lecturas recibidas'}</div>
        </article>`;
    }).join('');
    const cards = [...grid.querySelectorAll('.device-card')];
    const selectedCard = cards.find((card) => card.dataset.deviceCode === previousCode) || cards[0];
    activeDeviceCode = selectedCard?.dataset.deviceCode || '';
    requestAnimationFrame(() => {
        selectedCard?.scrollIntoView({ behavior: 'auto', block: 'nearest', inline: 'start' });
        updateCarouselSelection();
    });
}

function normalizeSearch(value) {
    return String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function updateTablePagination(table, count) {
    const totalPages = Math.max(1, Math.ceil(count / tablePageSize));
    tablePages[table] = Math.min(tablePages[table], totalPages);
    const page = tablePages[table];
    const start = count ? (page - 1) * tablePageSize + 1 : 0;
    const end = Math.min(page * tablePageSize, count);
    byId(`${table}-range`).textContent = `Mostrando ${start}–${end} de ${count}`;
    byId(`${table}-page-status`).textContent = `${page} / ${totalPages}`;
    const pagination = byId(`${table}-pagination`);
    pagination.querySelector('[data-page-action="previous"]').disabled = page <= 1;
    pagination.querySelector('[data-page-action="next"]').disabled = page >= totalPages;
}

function updateAlertSeverityOptions(alerts) {
    const select = byId('alert-severity-filter');
    const previous = select.value;
    const severities = [...new Set(alerts.map((alert) => String(alert.severidad || 'Alerta')))].sort();
    select.innerHTML = `<option value="">Todas las severidades</option>${severities.map((severity) =>
        `<option value="${escapeHtml(severity)}">${escapeHtml(severity)}</option>`).join('')}`;
    if (severities.includes(previous)) select.value = previous;
}

function filteredAlerts(alerts) {
    const query = normalizeSearch(byId('alert-search').value.trim());
    const severity = normalizeSearch(byId('alert-severity-filter').value);
    return alerts.filter((alert) => {
        const values = [alert.codigo, alert.ubicacion, alert.descripcion, alert.severidad, formatDate(alert.fecha)];
        return (!query || values.some((value) => normalizeSearch(value).includes(query)))
            && (!severity || normalizeSearch(alert.severidad || 'Alerta') === severity);
    });
}

function renderAlerts(alerts) {
    latestAlerts = alerts;
    updateAlertSeverityOptions(alerts);
    const filtered = filteredAlerts(alerts);
    updateTablePagination('alerts', filtered.length);
    const pending = alerts.filter((alert) => !alert.atendida).length;
    const pageStart = (tablePages.alerts - 1) * tablePageSize;
    const pageAlerts = filtered.slice(pageStart, pageStart + tablePageSize);
    byId('alert-table-caption').textContent = showAttended.checked ? 'Alertas (incluye atendidas)' : 'Alertas pendientes';
    byId('alert-table-count').textContent = `${filtered.length} de ${alerts.length} alertas`;
    byId('alert-table-count').setAttribute('aria-label', `${pending} alertas pendientes; ${filtered.length} coincidencias`);
    if (!pageAlerts.length) {
        const emptyMessage = alerts.length
            ? 'No hay resultados para los filtros seleccionados.'
            : showAttended.checked ? 'No hay alertas registradas.' : 'No hay alertas pendientes. Todo está bajo control.';
        byId('alerts-body').innerHTML = `<tr><td class="table-empty" colspan="5">${emptyMessage}</td></tr>`;
    } else {
        byId('alerts-body').innerHTML = pageAlerts.map((alert) => {
            const severity = String(alert.severidad || 'Alerta').toLowerCase();
            const severityClass = severity.includes('crít') || severity.includes('crit') || severity.includes('alta') ? 'critical' : severity.includes('baja') ? 'low' : '';
            const state = alert.atendida
                ? '<span class="attended-badge">Atendida</span>'
                : `<button class="action-button" type="button" data-attend="${escapeHtml(alert.id)}">Marcar como atendida</button>`;
            return `<tr>
                <td><span class="table-device">${escapeHtml(alert.codigo)}</span><span class="table-location">${escapeHtml(alert.ubicacion)}</span></td>
                <td><span class="severity ${severityClass}">${escapeHtml(alert.severidad || 'Alerta')}</span></td>
                <td class="alert-description">${escapeHtml(alert.descripcion)}</td>
                <td class="date-cell">${escapeHtml(formatDate(alert.fecha))}</td>
                <td>${state}</td>
            </tr>`;
        }).join('');
    }
}

function statusIsAlert(reading) {
    const data = reading.datos || {};
    const temperature = numberValue(sensorValue(data, 'temperatura_c', 'Temperatura'));
    const humidity = numberValue(sensorValue(data, 'humedad_pct', 'Humedad'));
    const distance = numberValue(sensorValue(data, 'distancia_cm', 'Distancia'));
    const gas = numberValue(sensorValue(data, 'gas_adc', 'Gas ADC'));
    const hasTemperature = ['temperatura_c', 'Temperatura'].some((key) => Object.prototype.hasOwnProperty.call(data, key));
    const hasHumidity = ['humedad_pct', 'Humedad'].some((key) => Object.prototype.hasOwnProperty.call(data, key));
    const hasCompleteEvaluation = [
        ['temperatura_c', 'Temperatura'],
        ['humedad_pct', 'Humedad'],
        ['distancia_cm', 'Distancia'],
        ['gas_adc', 'Gas ADC'],
    ].every((keys) => keys.some((key) => Object.prototype.hasOwnProperty.call(data, key)));
    return (temperature !== null && (temperature < 20 || temperature > 28))
        || (humidity !== null && (humidity < 30 || humidity > 65))
        || (distance !== null && distance < 20)
        || (gas !== null && gas >= 2755)
        || ((hasTemperature && temperature === null) || (hasHumidity && humidity === null))
        || (!hasCompleteEvaluation && (Number(reading.id_status) === 5 || String(reading.status || '').toLowerCase() === 'alerta'));
}

function filteredReadings(readings) {
    const query = normalizeSearch(byId('reading-search').value.trim());
    const status = byId('reading-status-filter').value;
    return readings.filter((reading) => {
        const alert = statusIsAlert(reading);
        const values = [reading.codigo, reading.ubicacion, formatDate(reading.fecha)];
        return (!query || values.some((value) => normalizeSearch(value).includes(query)))
            && (!status || (alert ? 'alerta' : 'normal') === status);
    });
}

function renderReadings(readings) {
    latestReadings = readings;
    const filtered = filteredReadings(readings);
    updateTablePagination('readings', filtered.length);
    const pageStart = (tablePages.readings - 1) * tablePageSize;
    const pageReadings = filtered.slice(pageStart, pageStart + tablePageSize);
    byId('readings-table-count').textContent = `${filtered.length} de ${readings.length} lecturas`;
    if (!pageReadings.length) {
        const emptyMessage = readings.length ? 'No hay lecturas para los filtros seleccionados.' : 'Todavía no se reciben lecturas.';
        byId('readings-body').innerHTML = `<tr><td class="table-empty" colspan="6">${emptyMessage}</td></tr>`;
    } else {
        byId('readings-body').innerHTML = pageReadings.map((reading) => {
        const data = reading.datos || {};
        const alert = statusIsAlert(reading);
        const gas = sensorValue(data, 'gas_adc', 'Gas ADC');
        return `<tr>
            <td><span class="reading-code">${escapeHtml(reading.codigo)}</span></td>
            <td class="date-cell">${escapeHtml(formatDate(reading.fecha))}</td>
            <td class="reading-value">${formatNumber(sensorValue(data, 'temperatura_c', 'Temperatura'))} °C</td>
            <td class="reading-value">${formatNumber(sensorValue(data, 'humedad_pct', 'Humedad'))} %</td>
            <td class="reading-value">${gas === null || gas === undefined ? '—' : escapeHtml(gas)}</td>
            <td><span class="reading-status ${alert ? 'alert' : 'normal'}">${alert ? 'Alerta' : 'Normal'}</span></td>
        </tr>`;
        }).join('');
    }
}

function exportExcelCsv(filename, headers, rows) {
    if (!rows.length) {
        showToast('No hay registros para exportar.', true);
        return;
    }
    const csvCell = (value) => {
        let text = String(value ?? '');
        if (typeof value === 'string' && /^[\s]*[=+\-@]/.test(text)) text = `'${text}`;
        return `"${text.replace(/"/g, '""')}"`;
    };
    const contents = `\uFEFFsep=;\r\n${[headers, ...rows].map((row) => row.map(csvCell).join(';')).join('\r\n')}`;
    const file = new Blob([contents], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function showToast(message, isError = false) {
    const toast = byId('toast');
    toast.textContent = message;
    toast.classList.toggle('error', isError);
    toast.classList.add('show');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.remove('show'), 3000);
}

async function refreshDashboard(queueIfBusy = false) {
    if (requestInFlight) {
        refreshQueued = refreshQueued || queueIfBusy;
        return;
    }
    requestInFlight = true;
    const params = new URLSearchParams();
    if (locationFilter.value) params.set('ubicacion_id', locationFilter.value);
    if (deviceFilter.value) params.set('dispositivo_id', deviceFilter.value);
    if (showAttended.checked) params.set('atendidas', '1');
    try {
        const response = await fetch(`/api/dashboard?${params}`, { headers: { Accept: 'application/json' } });
        if (!response.ok) throw new Error(`Error de API (${response.status})`);
        const data = await response.json();
        latestGraph = data.grafica;
        updateFilters(data.filtros);
        renderKpis(data);
        renderLineChart(data.grafica);
        renderSensorChart(data.grafica);
        renderGas(data.gas);
        renderDevices(data.dispositivos);
        renderAlerts(data.alertas);
        renderReadings(data.lecturas);
        byId('connection-label').textContent = 'API conectada';
        byId('connection-label').parentElement.previousElementSibling.className = 'connection-dot';
    } catch (error) {
        byId('connection-label').textContent = 'API sin conexión';
        byId('connection-label').parentElement.previousElementSibling.style.background = 'var(--red)';
        showToast(error.message || 'No se pudo actualizar el dashboard.', true);
    } finally {
        requestInFlight = false;
        if (refreshQueued) {
            refreshQueued = false;
            refreshDashboard();
        }
    }
}

async function attendAlert(id, button) {
    button.disabled = true;
    try {
        const response = await fetch(`/api/alertas/${encodeURIComponent(id)}/atender`, {
            method: 'PATCH',
            headers: { Accept: 'application/json' },
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.mensaje || `Error al atender (${response.status})`);
        showToast('Alerta marcada como atendida.');
        await refreshDashboard(true);
    } catch (error) {
        button.disabled = false;
        showToast(error.message || 'No se pudo atender la alerta.', true);
    }
}

const savedTheme = localStorage.getItem('iot-theme');
if (savedTheme === 'light' || savedTheme === 'dark') document.documentElement.dataset.theme = savedTheme;
byId('theme-icon').textContent = document.documentElement.dataset.theme === 'dark' ? '☼' : '☾';
const fontScaleLimits = { min: 0.9, max: 1.3, step: 0.1 };
const applyFontScale = (value) => {
    const scale = Math.min(fontScaleLimits.max, Math.max(fontScaleLimits.min, Math.round(value * 10) / 10));
    document.documentElement.style.fontSize = `${16 * scale}px`;
    byId('font-size-value').textContent = `${Math.round(scale * 100)}%`;
    byId('font-smaller').disabled = scale <= fontScaleLimits.min;
    byId('font-larger').disabled = scale >= fontScaleLimits.max;
    localStorage.setItem('iot-font-scale', String(scale));
};
const savedFontScale = Number.parseFloat(localStorage.getItem('iot-font-scale') || '1');
applyFontScale(Number.isFinite(savedFontScale) ? savedFontScale : 1);
byId('font-smaller').addEventListener('click', () => {
    const currentScale = (Number.parseFloat(document.documentElement.style.fontSize) || 16) / 16;
    applyFontScale(currentScale - fontScaleLimits.step);
});
byId('font-larger').addEventListener('click', () => {
    const currentScale = (Number.parseFloat(document.documentElement.style.fontSize) || 16) / 16;
    applyFontScale(currentScale + fontScaleLimits.step);
});
byId('theme-toggle').addEventListener('click', () => {
    const theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('iot-theme', theme);
    byId('theme-icon').textContent = theme === 'dark' ? '☼' : '☾';
});
locationFilter.addEventListener('change', () => {
    deviceFilter.value = '';
    refreshDashboard(true);
});
deviceFilter.addEventListener('change', () => refreshDashboard(true));
showAttended.addEventListener('change', () => {
    tablePages.alerts = 1;
    refreshDashboard(true);
});
byId('device-search-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const query = normalizeSearch(byId('device-search').value.trim());
    if (!query) {
        showToast('Escribe el código del sensor que quieres encontrar.', true);
        return;
    }
    const cards = [...byId('device-grid').querySelectorAll('.device-card')];
    const match = cards.find((card) => normalizeSearch(card.dataset.deviceCode) === query)
        || cards.find((card) => normalizeSearch(card.dataset.deviceCode).includes(query));
    if (!match) {
        showToast('No se encontró ese sensor entre los dispositivos filtrados.', true);
        return;
    }
    activeDeviceCode = match.dataset.deviceCode;
    const activeIndex = cards.indexOf(match);
    cards.forEach((card) => card.classList.toggle('carousel-active', card === match));
    byId('device-previous').disabled = activeIndex === 0;
    byId('device-next').disabled = activeIndex === cards.length - 1;
    match.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
});
byId('device-grid').addEventListener('scroll', () => requestAnimationFrame(updateCarouselSelection), { passive: true });
byId('device-previous').addEventListener('click', () => moveCarousel(-1));
byId('device-next').addEventListener('click', () => moveCarousel(1));

byId('alert-search').addEventListener('input', () => {
    tablePages.alerts = 1;
    renderAlerts(latestAlerts);
});
byId('alert-severity-filter').addEventListener('change', () => {
    tablePages.alerts = 1;
    renderAlerts(latestAlerts);
});
byId('reading-search').addEventListener('input', () => {
    tablePages.readings = 1;
    renderReadings(latestReadings);
});
byId('reading-status-filter').addEventListener('change', () => {
    tablePages.readings = 1;
    renderReadings(latestReadings);
});
byId('alerts-pagination').addEventListener('click', (event) => {
    const action = event.target.closest('[data-page-action]')?.dataset.pageAction;
    if (!action) return;
    tablePages.alerts += action === 'next' ? 1 : -1;
    renderAlerts(latestAlerts);
});
byId('readings-pagination').addEventListener('click', (event) => {
    const action = event.target.closest('[data-page-action]')?.dataset.pageAction;
    if (!action) return;
    tablePages.readings += action === 'next' ? 1 : -1;
    renderReadings(latestReadings);
});
byId('alert-export').addEventListener('click', () => {
    const rows = filteredAlerts(latestAlerts).map((alert) => [
        alert.id,
        alert.codigo,
        alert.ubicacion,
        alert.severidad || 'Alerta',
        alert.descripcion,
        formatDate(alert.fecha),
        alert.atendida ? 'Atendida' : 'Pendiente',
    ]);
    exportExcelCsv('alertas-nodo.csv', ['ID', 'Dispositivo', 'Ubicación', 'Severidad', 'Descripción', 'Fecha', 'Estado'], rows);
});
byId('reading-export').addEventListener('click', () => {
    const rows = filteredReadings(latestReadings).map((reading) => {
        const data = reading.datos || {};
        const gas = sensorValue(data, 'gas_adc', 'Gas ADC');
        return [
            reading.codigo,
            reading.ubicacion,
            formatDate(reading.fecha),
            formatNumber(sensorValue(data, 'temperatura_c', 'Temperatura')),
            formatNumber(sensorValue(data, 'humedad_pct', 'Humedad')),
            gas ?? '—',
            statusIsAlert(reading) ? 'Alerta' : 'Normal',
        ];
    });
    exportExcelCsv('lecturas-nodo.csv', ['Dispositivo', 'Ubicación', 'Fecha y hora', 'Temperatura (°C)', 'Humedad (%)', 'Gas ADC', 'Estado'], rows);
});
byId('alerts-body').addEventListener('click', (event) => {
    const button = event.target.closest('[data-attend]');
    if (button) attendAlert(button.dataset.attend, button);
});
byId('chart-legend').addEventListener('click', (event) => {
    const button = event.target.closest('[data-series]');
    if (!button) return;
    const deviceId = String(button.dataset.series);
    if (hiddenChartDevices.has(deviceId)) hiddenChartDevices.delete(deviceId);
    else hiddenChartDevices.add(deviceId);
    if (latestGraph) {
        renderLineChart(latestGraph);
        renderSensorChart(latestGraph);
    }
});

const sectionLinks = [...document.querySelectorAll('.top-nav [data-section]')];
const activateSection = (section) => {
    sectionLinks.forEach((link) => link.classList.toggle('active', link.dataset.section === section));
};

sectionLinks.forEach((link) => {
    link.addEventListener('click', () => activateSection(link.dataset.section));
});

document.addEventListener('keydown', (event) => {
    if (!['1', '2', '3', '4'].includes(event.key) || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.target.closest('input, select, textarea, button, [contenteditable="true"]')) return;
    const link = sectionLinks[Number(event.key) - 1];
    if (!link) return;
    event.preventDefault();
    link.click();
    document.querySelector(link.getAttribute('href'))?.scrollIntoView({ behavior: 'smooth', block: 'start' });
});

if ('IntersectionObserver' in window) {
    const sectionObserver = new IntersectionObserver((entries) => {
        const current = entries.filter((entry) => entry.isIntersecting)
            .sort((left, right) => right.intersectionRatio - left.intersectionRatio)[0];
        if (current) activateSection(current.target.id);
    }, { rootMargin: '-20% 0px -68% 0px', threshold: [0, 0.1, 0.3, 0.6] });
    sectionLinks.forEach((link) => {
        const section = document.querySelector(link.getAttribute('href'));
        if (section) sectionObserver.observe(section);
    });
}

refreshDashboard();
refreshTimer = window.setInterval(refreshDashboard, 5000);
window.addEventListener('beforeunload', () => window.clearInterval(refreshTimer));
