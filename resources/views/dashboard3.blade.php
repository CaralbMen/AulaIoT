<!DOCTYPE html>
<html lang="es" data-dashboard="3">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="csrf-token" content="{{ csrf_token() }}">
    <meta name="theme-color" content="#1B5964">
    <title>AquaNode · Operación hídrica</title>
    @if (file_exists(public_path('build/manifest.json')) || file_exists(public_path('hot')))
        @vite(['resources/css/dashboard3.css', 'resources/js/dashboard-v2.js'])
    @endif
</head>
<body class="dashboard3">
    <header class="dock-wrap">
        <div class="dock glass">
            <a class="brand" href="/dashboard3" aria-label="AquaNode, resumen hídrico">
                <span class="brand-icon" aria-hidden="true"><i></i><i></i><i></i></span>
                            <span class="brand-copy"><strong>AquaNode</strong><small>TELEMETRÍA HÍDRICA</small></span>
            </a>
            <nav class="dock-nav" aria-label="Navegación principal">
                <a class="nav-tab active" href="#overview" data-section="overview">Resumen Hídrico</a>
                <a class="nav-tab" href="#stations" data-section="stations">Nodos y Pozos</a>
                <a class="nav-tab" href="#alerts" data-section="alerts">Alertas <b id="nav-alert-count" hidden>0</b></a>
                <a class="nav-tab" href="#logbook" data-section="logbook">Bitácora</a>
            </nav>
            <div class="chart-filters" aria-label="Filtros de gráficas">
                <label><span>ESTACIÓN</span><select id="location-filter"><option value="">Todas</option></select></label>
                <label><span>NODO ESP32</span><select id="device-filter"><option value="">Todos</option></select></label>
                <button class="button button-quiet clear-filters" id="clear-filters" type="button" title="Restablecer todos los filtros">Limpiar filtros</button>
            </div>
            <div class="export-menu">
                <button class="button button-export" id="global-export" type="button" title="Abrir filtros y opciones de exportación" aria-expanded="false" aria-controls="export-filter-card">
                    <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 2.8h7l3 3v11.4H5zM12 3v3h3M7 10l4 4m0-4-4 4m8-3h-2"/></svg>
                    <span>Exportar Excel</span>
                </button>
                <section class="export-filter-card glass" id="export-filter-card" aria-label="Filtros de datos y exportación" hidden>
                    <div class="filter-card-heading">
                        <div><strong>Filtrar por periodo</strong><small>Aplica el rango de fechas al panel y al archivo Excel.</small></div>
                        <button class="filter-card-close" id="close-export-filter" type="button" aria-label="Cerrar filtros">×</button>
                    </div>
                    <div class="filter-card-grid">
                        <label><span>DESDE</span><input id="date-from" type="date" max="{{ now()->toDateString() }}" aria-label="Fecha inicial del periodo"></label>
                        <label><span>HASTA</span><input id="date-to" type="date" max="{{ now()->toDateString() }}" aria-label="Fecha final del periodo"></label>
                    </div>
                    <div class="filter-card-actions">
                        <button class="button button-quiet" id="clear-date-filter" type="button">Todo el historial</button>
                        <button class="button button-export" id="download-export" type="button">
                            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 2.8h7l3 3v11.4H5zM12 3v3h3M7 10l4 4m0-4-4 4m8-3h-2"/></svg>
                            <span>Descargar Excel</span>
                        </button>
                    </div>
                </section>
            </div>
            <div class="appearance-controls" role="group" aria-label="Controles de apariencia">
                <div class="font-size-control" role="group" aria-label="Tamaño de fuente">
                    <button id="font-smaller" type="button" aria-label="Reducir tamaño de fuente" title="Reducir tamaño de fuente">A−</button>
                    <output id="font-size-value" aria-live="polite">100%</output>
                    <button id="font-larger" type="button" aria-label="Aumentar tamaño de fuente" title="Aumentar tamaño de fuente">A+</button>
                </div>
                <button class="theme-toggle" id="theme-toggle" type="button" aria-label="Cambiar al tema oscuro" title="Cambiar tema">
                    <span id="theme-icon" aria-hidden="true">☾</span>
                    <span class="theme-toggle-label">Oscuro</span>
                </button>
            </div>
        </div>
    </header>

    <main class="page">
        <section class="hero" id="overview">
            <div class="hero-copy">
                <span class="eyebrow"><i></i> OPERACIÓN DE INFRAESTRUCTURA</span>
                <h1>Control hídrico<span>.</span></h1>
                <p>Estado ambiental, pozos y capacidad de almacenamiento de la red.</p>
            </div>
            <div class="hero-meta"><span id="connection-label">Conectando a la API</span><small>ACTUALIZADO <b id="last-refresh">—</b></small></div>
        </section>

        <section class="overview-grid" aria-label="Resumen de operación">
            <article class="glass overview-card overview-primary">
                <div class="card-top"><span class="card-label">NODOS OPERATIVOS</span><span class="icon-orbit">◈</span></div>
                <div class="metric-main"><strong id="active-count">—</strong><span>/ <span id="fleet-count">—</span></span></div>
                <div class="metric-foot"><span id="inactive-count">—</span> fuera de línea</div>
                <div class="progress-track"><i id="fleet-progress"></i></div>
            </article>
            <article class="glass overview-card" id="alerts-kpi">
                <div class="card-top"><span class="card-label">ALERTAS HÍDRICAS</span><span class="card-symbol alert-symbol">!</span></div>
                <div class="metric-main"><strong id="alert-count">—</strong><span class="metric-caption">pendientes de atención</span></div>
                <div class="metric-foot" id="alert-foot">Cargando estado de alertas</div>
                <div class="card-glow glow-red"></div>
            </article>
            <article class="glass overview-card">
                <div class="card-top"><span class="card-label">TEMP. SALAS DE BOMBAS</span><span class="card-symbol">⌁</span></div>
                <div class="metric-main"><strong id="average-temperature">—</strong><span>°C</span></div>
                <div class="metric-foot"><span id="temperature-state" class="state-chip">Esperando lectura</span></div>
            </article>
            <article class="glass overview-card">
                <div class="card-top"><span class="card-label">HUMEDAD AMBIENTAL</span><span class="card-symbol cyan-symbol">◌</span></div>
                <div class="metric-main"><strong id="average-humidity">—</strong><span>%</span></div>
                <div class="metric-foot"><span id="humidity-state" class="state-chip">Esperando lectura</span></div>
            </article>
        </section>

        <section class="section-block" aria-labelledby="trends-title">
            <div class="section-heading">
                <div><span class="eyebrow">LECTURA DE SENSORES</span><h2 id="trends-title">Tendencias de la red</h2></div>
                <span class="section-note"><i></i> HISTORIAL POR NODO · HORA LOCAL</span>
            </div>
            <div class="chart-grid">
                <article class="glass chart-card">
                    <div class="chart-heading"><div><span class="chart-index">01 / AMBIENTE</span><h3>Temperatura en bombas</h3><p>Temperatura de motores y tableros · DHT22</p></div><span class="chart-unit">°C</span></div>
                    <div class="chart-summary"><strong id="chart-temperature">—</strong><span id="temperature-chart-state" class="state-chip">—</span><div class="chart-zoom" role="group" aria-label="Escala de temperatura"><button class="zoom-button" type="button" data-chart-zoom="temperature" data-direction="-1" aria-label="Ampliar rango de temperatura">−</button><span id="temperature-zoom-level">30 °C</span><button class="zoom-button" type="button" data-chart-zoom="temperature" data-direction="1" aria-label="Reducir rango de temperatura">+</button></div></div>
                    <div class="chart-frame"><div class="chart-plot" id="temperature-chart"><div class="chart-empty">Esperando telemetría…</div></div></div>
                    <div class="chart-footer"><span><i class="threshold-mark"></i> Rango operativo 20–28 °C</span><span class="chart-series-label" id="temperature-series-label">—</span></div>
                </article>
                <article class="glass chart-card">
                    <div class="chart-heading"><div><span class="chart-index">02 / CONDENSACIÓN</span><h3>Humedad ambiental</h3><p>Riesgo de condensación en sala · DHT22</p></div><span class="chart-unit cyan">%</span></div>
                    <div class="chart-summary"><strong id="chart-humidity">—</strong><span id="humidity-chart-state" class="state-chip">—</span><div class="chart-zoom" role="group" aria-label="Escala de humedad"><button class="zoom-button" type="button" data-chart-zoom="humidity" data-direction="-1" aria-label="Ampliar rango de humedad">−</button><span id="humidity-zoom-level">75%</span><button class="zoom-button" type="button" data-chart-zoom="humidity" data-direction="1" aria-label="Reducir rango de humedad">+</button></div></div>
                    <div class="chart-frame"><div class="chart-plot" id="humidity-chart"><div class="chart-empty">Esperando telemetría…</div></div></div>
                    <div class="chart-footer"><span><i class="threshold-mark cyan-mark"></i> Rango operativo 30–65 %</span><span class="chart-series-label" id="humidity-series-label">—</span></div>
                </article>
                <article class="glass chart-card">
                    <div class="chart-heading"><div><span class="chart-index">03 / AIRE EN POZOS</span><h3>Gases y agua estancada</h3><p>Calidad de aire en pozo y cárcamo · HQ</p></div><span class="chart-unit green">ADC</span></div>
                    <div class="chart-summary"><strong id="chart-gas">—</strong><span id="gas-chart-state" class="state-chip">—</span><div class="chart-zoom" role="group" aria-label="Escala de gases"><button class="zoom-button" type="button" data-chart-zoom="gas" data-direction="-1" aria-label="Ampliar rango de gases">−</button><span id="gas-zoom-level">4095 ADC</span><button class="zoom-button" type="button" data-chart-zoom="gas" data-direction="1" aria-label="Reducir rango de gases">+</button></div></div>
                    <div class="chart-frame"><div class="chart-plot" id="gas-chart"><div class="chart-empty">Esperando telemetría…</div></div></div>
                    <div class="chart-footer"><span><i class="threshold-mark red-mark"></i> Alerta de gases &gt; 2755 ADC</span><span class="chart-series-label" id="gas-series-label">—</span></div>
                </article>
                <article class="glass chart-card">
                    <div class="chart-heading"><div><span class="chart-index">04 / NIVEL DEL POZO</span><h3>Nivel de tanque y presencia de agua</h3><p>Capacidad estimada para un tanque de 200 cm · Ultrasónico + PIR</p></div><span class="chart-unit">%</span></div>
                    <div class="chart-summary"><strong id="chart-distance">—</strong><span id="distance-chart-state" class="state-chip">—</span><div class="chart-zoom" role="group" aria-label="Escala del nivel de agua"><button class="zoom-button" type="button" data-chart-zoom="distance" data-direction="-1" aria-label="Ampliar rango del nivel de agua">−</button><span id="distance-zoom-level">100%</span><button class="zoom-button" type="button" data-chart-zoom="distance" data-direction="1" aria-label="Reducir rango del nivel de agua">+</button></div></div>
                    <div class="chart-frame"><div class="chart-plot" id="distance-chart"><div class="chart-empty">Esperando telemetría…</div></div></div>
                    <div class="chart-footer"><span><i class="threshold-mark cyan-mark"></i> 0% vacío · 100% lleno</span><span><i class="flow-mark"></i> Flujo / presencia de agua</span><span class="chart-series-label" id="distance-series-label">—</span></div>
                </article>
            </div>
        </section>

        <section class="section-block" aria-labelledby="severity-title">
            <div class="severity-chart-layout">
                <article class="glass chart-card severity-chart-card">
                    <div class="chart-heading">
                        <div><span class="chart-index">ATENCIÓN OPERATIVA</span><h3 id="severity-title">Alertas por severidad</h3><p>Conteo según los filtros activos</p></div>
                        <div class="chart-zoom" role="group" aria-label="Escala de alertas por severidad">
                            <button class="zoom-button" type="button" data-chart-zoom="severity" data-direction="-1" aria-label="Ampliar escala de alertas">−</button>
                            <span id="severity-zoom-level">—</span>
                            <button class="zoom-button" type="button" data-chart-zoom="severity" data-direction="1" aria-label="Reducir escala de alertas">+</button>
                        </div>
                    </div>
                    <div class="chart-frame"><div class="chart-plot" id="severity-chart" role="img" aria-label="Gráfica de barras de alertas por severidad"></div></div>
                </article>
                <article class="glass chart-card severity-status-card">
                    <div class="chart-heading"><div><span class="chart-index">ESTADO DE LA FLOTA</span><h3>Sensores por estado</h3></div></div>
                    <div class="chart-frame"><div class="chart-plot pie-chart-plot" id="device-status-chart" role="img" aria-label="Gráfica circular de sensores por estado"><div class="chart-empty">Cargando sensores…</div></div></div>
                </article>
            </div>
        </section>

        <section class="section-block" id="stations">
            <div class="section-heading">
                <div><span class="eyebrow">ESTACIONES Y POZOS</span><h2>Nodos de monitoreo</h2><p class="section-subtitle">Estado de sensores instalados en la infraestructura.</p></div>
                <div class="carousel-controls"><span id="device-total">— nodos</span><button class="button button-quiet" id="device-previous" type="button" aria-label="Nodo anterior">‹ <span>Anterior</span></button><button class="button button-quiet" id="device-next" type="button"><span>Siguiente</span> ›</button></div>
            </div>
            <label class="search-field device-search"><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.5"/><path d="m13 13 4 4"/></svg><input id="device-search" type="search" placeholder="Buscar por nodo o estación (ej. ESP32-Aula_01)" autocomplete="off"><kbd>⌘ K</kbd></label>
            <div class="device-carousel" id="device-grid" tabindex="0" aria-label="Carrusel manual de nodos ESP32"><div class="glass empty-card">Cargando nodos…</div></div>
        </section>

        <section class="section-block" id="alerts">
            <div class="section-heading">
                <div><span class="eyebrow">ATENCIÓN OPERATIVA</span><h2>Centro de alertas hídricas</h2></div>
                <span class="section-note" id="alert-summary">— alertas pendientes</span>
            </div>
            <div class="glass table-card">
                <div class="table-toolbar">
                    <label class="search-field"><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.5"/><path d="m13 13 4 4"/></svg><input id="alert-search" type="search" placeholder="Buscar alerta, estación o nodo"></label>
                    <div class="table-tools">
                        <select id="alert-status-filter" aria-label="Filtrar alertas"><option value="">Todos los estados</option><option value="pendiente">Pendientes</option><option value="atendida">Atendidas</option></select>
                        <div class="alert-totals" aria-label="Totales de alertas">
                            <span class="alert-total low">Baja <b id="alert-total-low">—</b></span>
                            <span class="alert-total medium">Media <b id="alert-total-medium">—</b></span>
                            <span class="alert-total high">Alta <b id="alert-total-high">—</b></span>
                            <span class="alert-total pending">Pendientes <b id="alert-total-pending">—</b></span>
                            <span class="alert-total attended">Atendidas <b id="alert-total-attended">—</b></span>
                        </div>
                        <button class="button button-quiet table-export" id="alert-export" type="button">↓ Excel</button>
                    </div>
                </div>
                <div class="table-scroll"><table><thead><tr><th>NODO / ESTACIÓN</th><th>CONDICIÓN HÍDRICA</th><th>SEVERIDAD</th><th>FECHA Y HORA</th><th>ESTADO / ACCIÓN</th></tr></thead><tbody id="alerts-body"><tr><td class="table-empty" colspan="5">Cargando alertas…</td></tr></tbody></table></div>
                <div class="table-pagination" id="alerts-pagination"><span id="alerts-range">Mostrando 0-0 de 0 registros</span><div class="page-controls" id="alerts-pages"></div></div>
            </div>
        </section>

        <section class="section-block" id="logbook">
            <div class="section-heading">
                <div><span class="eyebrow">REGISTRO DE TELEMETRÍA</span><h2>Bitácora de operación</h2></div>
                <div class="reading-totals" aria-label="Totales de la bitácora">
                    <span class="section-note" id="readings-total">— registros</span>
                    <span class="reading-status-count alert">En alerta <b id="readings-alert-count">—</b></span>
                    <span class="reading-status-count normal">Operación normal <b id="readings-normal-count">—</b></span>
                </div>
            </div>
            <div class="glass table-card">
                <div class="table-toolbar">
                    <label class="search-field"><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.5"/><path d="m13 13 4 4"/></svg><input id="reading-search" type="search" placeholder="Buscar por nodo o estación"></label>
                    <div class="table-tools"><select id="reading-status-filter" aria-label="Filtrar lecturas por estado"><option value="">Todos los estados</option><option value="normal">Operación normal</option><option value="alerta">En alerta</option></select><button class="button button-quiet table-export" id="reading-export" type="button">↓ Excel</button></div>
                </div>
                <div class="table-scroll"><table><thead><tr><th>ID / NODO ESP32</th><th>ESTACIÓN / UBICACIÓN</th><th>FECHA Y HORA</th><th>TEMP. BOMBAS</th><th>HUMEDAD</th><th>GASES POZO</th><th>NIVEL DE AGUA</th><th>DISTANCIA ULTRASÓNICA</th><th>PRESENCIA DE AGUA</th><th>ESTADO OPERACIONAL</th></tr></thead><tbody id="readings-body"><tr><td class="table-empty" colspan="10">Cargando bitácora…</td></tr></tbody></table></div>
                <div class="table-pagination" id="readings-pagination"><span id="readings-range">Mostrando 0-0 de 0 registros</span><div class="page-controls" id="readings-pages"></div></div>
            </div>
        </section>
        <footer class="page-footer"><span><span class="footer-mark">◈</span> AQUANODE · SISTEMA DE TELEMETRÍA HÍDRICA</span><span>Datos actualizados cada 5 segundos</span><a href="/">Dashboard anterior ↗</a></footer>
    </main>
    <div class="toast" id="toast" role="status" aria-live="polite"></div>
</body>
</html>
