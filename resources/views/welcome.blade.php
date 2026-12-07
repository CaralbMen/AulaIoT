<!DOCTYPE html>
<html lang="es" data-theme="dark">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="csrf-token" content="{{ csrf_token() }}">
    <title>Centro de monitoreo IoT</title>
    @if (file_exists(public_path('build/manifest.json')) || file_exists(public_path('hot')))
        @vite(['resources/css/app.css', 'resources/js/app.js'])
    @endif
</head>
<body>
    <div class="app-shell">
        <header class="topbar">
            <div class="topbar-primary">
            <a class="brand" href="/" aria-label="Centro de monitoreo">
                <span class="brand-mark">◈</span>
                <span><strong>nodo<span class="brand-accent">.</span></strong><small>CONTROL CENTER</small></span>
            </a>
                <div class="topbar-connection">
                    <span class="connection-dot"></span>
                    <div><strong id="connection-label">Conectando...</strong><small><span class="live-dot"></span> EN VIVO · API</small></div>
                </div>
                <div class="topbar-sync"><span>ÚLTIMA SINCRONIZACIÓN</span><strong id="last-sync">Esperando datos</strong><small id="last-sync-date">—</small></div>
                <div class="topbar-actions">
                    <label class="filter-control"><span>Ubicación</span><select id="location-filter"><option value="">Todas las ubicaciones</option></select></label>
                    <label class="filter-control"><span>Dispositivo</span><select id="device-filter"><option value="">Todos los dispositivos</option></select></label>
                    <div class="font-size-control" role="group" aria-label="Tamaño de fuente">
                        <button id="font-smaller" type="button" aria-label="Reducir tamaño de fuente" title="Reducir tamaño de fuente">A−</button>
                        <output id="font-size-value" aria-live="polite">100%</output>
                        <button id="font-larger" type="button" aria-label="Aumentar tamaño de fuente" title="Aumentar tamaño de fuente">A+</button>
                    </div>
                    <button class="theme-toggle" id="theme-toggle" type="button" aria-label="Cambiar tema"><span id="theme-icon">☼</span></button>
                </div>
            </div>
            <nav class="top-nav" aria-label="Vistas del dashboard">
                <a class="nav-link active" href="#overview" data-section="overview"><span class="nav-full">Resumen general</span><span class="nav-short">Resumen</span><kbd>[1]</kbd></a>
                <a class="nav-link" href="#environment" data-section="environment"><span>Sensores</span><kbd>[2]</kbd></a>
                <a class="nav-link" href="#alerts" data-section="alerts"><span class="nav-full">Centro de alertas</span><span class="nav-short">Alertas</span><span class="nav-count" id="nav-alert-count" hidden>0</span><kbd>[3]</kbd></a>
                <a class="nav-link" href="#readings" data-section="readings"><span>Bitácora</span><kbd>[4]</kbd></a>
            </nav>
        </header>

        <main class="main-content">
            <div class="dashboard-content">
                <div class="section-title" id="overview"><div><span class="section-kicker">VISTA GENERAL</span><h1>Monitoreo de flota</h1><p class="section-description">Estado ambiental y telemetría de tus dispositivos IoT.</p></div><div class="updated-label"><span class="live-dot"></span> Actualizado <span id="last-refresh">—</span></div></div>

                <section class="kpi-grid" aria-label="Indicadores principales">
                    <article class="card kpi-card">
                        <div class="kpi-top"><span class="kpi-label">Salud de la flota</span><span class="kpi-icon icon-green">⌘</span></div>
                        <div class="kpi-main"><strong id="active-count">—</strong><span class="kpi-unit">/ <span id="fleet-count">—</span></span></div>
                        <div class="kpi-foot"><span class="status-dot green"></span><span id="inactive-count">—</span> inactivos <span class="kpi-hint">dispositivos registrados</span></div>
                        <div class="kpi-progress"><span id="fleet-progress"></span></div>
                    </article>
                    <article class="card kpi-card">
                        <div class="kpi-top"><span class="kpi-label">Alertas activas</span><span class="kpi-icon icon-red">⚑</span></div>
                        <div class="kpi-main"><strong id="alert-count">—</strong><span id="alert-state" class="alert-state">Sin alertas</span></div>
                        <div class="kpi-foot"><span class="status-dot" id="alert-dot"></span><span id="alert-foot">Todas las alertas atendidas</span></div>
                        <div class="kpi-decoration alert-decoration"></div>
                    </article>
                    <article class="card kpi-card">
                        <div class="kpi-top"><span class="kpi-label">Temperatura promedio</span><span class="kpi-icon icon-orange">♨</span></div>
                        <div class="kpi-main"><strong id="average-temperature">—</strong><span class="kpi-unit">°C</span></div>
                        <div class="kpi-foot"><span id="temperature-state" class="metric-state">—</span><span class="kpi-hint">últimas lecturas válidas</span></div>
                        <div class="sparkline spark-orange"><svg viewBox="0 0 160 36" preserveAspectRatio="none"><path d="M0 26 C15 24 16 15 31 18 S49 30 63 17 S81 8 94 15 S115 27 128 12 S145 13 160 4" /></svg></div>
                    </article>
                    <article class="card kpi-card">
                        <div class="kpi-top"><span class="kpi-label">Humedad promedio</span><span class="kpi-icon icon-blue">◌</span></div>
                        <div class="kpi-main"><strong id="average-humidity">—</strong><span class="kpi-unit">%</span></div>
                        <div class="kpi-foot"><span id="humidity-state" class="metric-state">—</span><span class="kpi-hint">últimas lecturas válidas</span></div>
                        <div class="sparkline spark-blue"><svg viewBox="0 0 160 36" preserveAspectRatio="none"><path d="M0 21 C14 20 17 26 30 15 S47 13 60 20 S76 30 91 15 S107 5 122 13 S143 25 160 7" /></svg></div>
                    </article>
                </section>

                <div class="section-title section-title-spaced" id="environment"><div><span class="section-kicker">TELEMETRÍA</span><h2>Condiciones ambientales</h2></div><span class="section-note">ESCALAS DINÁMICAS · HORA LOCAL</span></div>
                <section class="chart-grid">
                    <article class="card chart-card">
                        <div class="card-heading"><div><h3>Tendencia por dispositivo</h3><p>Temperatura izquierda · humedad derecha · últimas 30 lecturas por equipo</p></div><span class="live-pill"><i></i> EN VIVO</span></div>
                        <div class="series-legend" id="chart-legend" aria-label="Mostrar u ocultar dispositivos"></div>
                        <div class="chart-summary"><div><span class="summary-label">TEMP. ACTUAL</span><strong id="chart-temperature">—<small> °C</small></strong></div><div><span class="summary-label">HUMEDAD ACTUAL</span><strong id="chart-humidity">—<small> %</small></strong></div></div>
                        <div class="time-chart-shell"><div class="dynamic-axis" id="temperature-axis"></div><div class="time-chart-plot" id="line-chart"><div class="chart-empty">Esperando lecturas...</div></div><div class="dynamic-axis right-axis" id="humidity-axis"></div></div>
                        <div class="chart-reference-legend"><span><i class="threshold-line temp-threshold"></i> Mín 20°C · Máx 28°C</span><span><i class="threshold-line humidity-threshold-line"></i> Humedad 30–65%</span><span id="chart-device-label">Todos los dispositivos activos</span></div>
                    </article>
                    <article class="card gas-card">
                        <div class="card-heading"><div><h3>Calidad del aire</h3><p>Concentración actual · escala 0–4095 ADC</p></div><span class="kpi-icon icon-green">◉</span></div>
                        <div class="gas-current"><div><span class="summary-label">VALOR MÁXIMO ACTUAL</span><strong id="gas-current">—</strong></div><span class="gas-status" id="gas-status"><i></i> Normal</span></div>
                        <div class="gas-chart" id="gas-chart"><div class="chart-empty">Esperando lecturas...</div></div>
                    </article>
                </section>
                <section class="card sensor-trend-card">
                    <div class="card-heading"><div><h3>Movimiento y distancia</h3><p>Distancia escalonada y detecciones sobre el historial sincronizado</p></div><div class="legend"><span><i class="legend-line distance-line"></i> Distancia cm</span><span><i class="motion-legend"></i> Movimiento detectado</span></div></div>
                    <div class="sensor-trend-summary"><span><small>MOVIMIENTOS DETECTADOS</small><strong id="motion-count">—</strong></span><span><small>DISTANCIA MÁS RECIENTE</small><strong id="latest-distance">—</strong></span><span><small>LECTURA MÁS CERCANA</small><strong id="closest-distance">—</strong></span></div>
                    <div class="sensor-trend-wrap"><div class="dynamic-axis sensor-axis" id="distance-axis"></div><div class="sensor-trend-chart" id="sensor-trend-chart"><div class="chart-empty">Esperando lecturas...</div></div></div>
                    <div class="sensor-chart-footer"><span><i class="threshold-dot red"></i> Zona de peligro: menos de 20 cm</span><span><i class="motion-legend"></i> Detectado</span><span><i class="motion-legend motion-off"></i> Despejado</span><span id="sensor-chart-device">—</span></div>
                </section>

                <div class="section-title section-title-spaced"><div><span class="section-kicker">DISPOSITIVOS</span><h2>Estado de sensores</h2></div></div>
                <div class="device-carousel-toolbar">
                    <form id="device-search-form" class="device-search-form" role="search">
                        <label for="device-search">Buscar sensor por código</label>
                        <div><input id="device-search" type="search" placeholder="Ej. ESP32-Aula_01" autocomplete="off"><button type="submit">Buscar</button></div>
                    </form>
                    <div class="device-carousel-controls">
                        <span class="device-total" id="device-total">— dispositivos</span>
                        <button id="device-previous" type="button" aria-label="Sensor anterior" title="Sensor anterior">‹</button>
                        <button id="device-next" type="button" aria-label="Sensor siguiente" title="Sensor siguiente">›</button>
                    </div>
                </div>
                <section class="device-grid" id="device-grid" tabindex="0" aria-label="Carrusel de sensores">
                    <div class="card empty-card">Cargando dispositivos...</div>
                </section>

                <div class="section-title section-title-spaced" id="alerts"><div><span class="section-kicker">OPERACIONES</span><h2>Centro de alertas</h2></div><label class="toggle-filter"><input type="checkbox" id="show-attended"><span class="toggle-track"></span> Mostrar atendidas</label></div>
                <section class="card table-card">
                    <div class="table-toolbar">
                        <div class="table-toolbar-title"><div class="table-caption"><span class="status-dot red"></span><span id="alert-table-caption">Alertas pendientes</span></div><span class="table-count" id="alert-table-count">0 alertas</span></div>
                        <div class="table-actions">
                            <input id="alert-search" type="search" aria-label="Buscar alertas" placeholder="Buscar alerta...">
                            <select id="alert-severity-filter" aria-label="Filtrar alertas por severidad"><option value="">Todas las severidades</option></select>
                            <button id="alert-export" class="table-export" type="button" title="Descarga CSV compatible con Excel">Exportar a Excel</button>
                        </div>
                    </div>
                    <div class="table-scroll"><table><thead><tr><th>Dispositivo / Ubicación</th><th>Severidad</th><th>Descripción</th><th>Fecha</th><th>Estado / Acción</th></tr></thead><tbody id="alerts-body"><tr><td class="table-empty" colspan="5">Cargando alertas...</td></tr></tbody></table></div>
                    <div class="table-pagination" id="alerts-pagination">
                        <span id="alerts-range">Mostrando 0 de 0</span>
                        <div><button type="button" data-page-action="previous" aria-label="Página anterior de alertas">Anterior</button><span id="alerts-page-status">1 / 1</span><button type="button" data-page-action="next" aria-label="Página siguiente de alertas">Siguiente</button></div>
                    </div>
                </section>

                <div class="section-title section-title-spaced" id="readings"><div><span class="section-kicker">ACTIVIDAD RECIENTE</span><h2>Bitácora de lecturas</h2></div><span class="table-count" id="readings-table-count">0 lecturas</span></div>
                <section class="card table-card readings-card">
                    <div class="table-toolbar">
                        <div class="table-toolbar-title"><span class="table-caption">Filtrar bitácora</span></div>
                        <div class="table-actions">
                            <input id="reading-search" type="search" aria-label="Buscar lecturas" placeholder="Buscar por sensor...">
                            <select id="reading-status-filter" aria-label="Filtrar lecturas por estado">
                                <option value="">Todos los estados</option><option value="normal">Normal</option><option value="alerta">Alerta</option>
                            </select>
                            <button id="reading-export" class="table-export" type="button" title="Descarga CSV compatible con Excel">Exportar a Excel</button>
                        </div>
                    </div>
                    <div class="table-scroll"><table><thead><tr><th>Dispositivo</th><th>Fecha y hora</th><th>Temperatura</th><th>Humedad</th><th>Gas ADC</th><th>Estado</th></tr></thead><tbody id="readings-body"><tr><td class="table-empty" colspan="6">Cargando lecturas...</td></tr></tbody></table></div>
                    <div class="table-pagination" id="readings-pagination">
                        <span id="readings-range">Mostrando 0 de 0</span>
                        <div><button type="button" data-page-action="previous" aria-label="Página anterior de lecturas">Anterior</button><span id="readings-page-status">1 / 1</span><button type="button" data-page-action="next" aria-label="Página siguiente de lecturas">Siguiente</button></div>
                    </div>
                </section>
                <footer class="page-footer"><span>◈ &nbsp;AULA IoT · CENTRO DE MONITOREO</span><span>Actualización cada 5 segundos</span></footer>
            </div>
        </main>
    </div>
    <div class="toast" id="toast" role="status" aria-live="polite"></div>
</body>
</html>
