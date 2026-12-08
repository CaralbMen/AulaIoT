<?php

namespace Tests\Feature;

use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

class DashboardTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();

        foreach (['alertas', 'severidades', 'lecturas', 'dispositivos', 'ubicaciones', 'status'] as $table) {
            Schema::dropIfExists($table);
        }

        Schema::create('status', function (Blueprint $table) {
            $table->increments('id');
            $table->string('nombre');
        });
        Schema::create('ubicaciones', function (Blueprint $table) {
            $table->increments('id');
            $table->string('nombre');
        });
        Schema::create('dispositivos', function (Blueprint $table) {
            $table->increments('id');
            $table->string('codigo');
            $table->unsignedInteger('id_ubicacion');
            $table->unsignedInteger('id_status');
        });
        Schema::create('lecturas', function (Blueprint $table) {
            $table->increments('id');
            $table->unsignedInteger('id_dispositivo');
            $table->timestamp('fecha')->useCurrent();
            $table->json('datos');
            $table->boolean('procesado')->default(false);
            $table->unsignedInteger('id_status')->default(3);
        });
        Schema::create('severidades', function (Blueprint $table) {
            $table->increments('id');
            $table->string('nombre');
        });
        Schema::create('alertas', function (Blueprint $table) {
            $table->increments('id');
            $table->unsignedInteger('id_lectura');
            $table->timestamp('fecha')->useCurrent();
            $table->unsignedInteger('id_severidad');
            $table->text('descripcion');
            $table->boolean('atendida')->default(false);
        });

        DB::table('status')->insert([
            ['id' => 1, 'nombre' => 'Activo'],
            ['id' => 2, 'nombre' => 'Inactivo'],
            ['id' => 4, 'nombre' => 'Normal'],
            ['id' => 5, 'nombre' => 'Alerta'],
        ]);
        DB::table('ubicaciones')->insert([
            ['id' => 1, 'nombre' => 'Laboratorio A'],
            ['id' => 2, 'nombre' => 'Laboratorio B'],
        ]);
        DB::table('dispositivos')->insert([
            ['id' => 1, 'codigo' => 'ESP32-01', 'id_ubicacion' => 1, 'id_status' => 1],
            ['id' => 2, 'codigo' => 'ESP32-02', 'id_ubicacion' => 2, 'id_status' => 1],
        ]);
        DB::table('lecturas')->insert([
            [
                'id' => 1,
                'id_dispositivo' => 1,
                'fecha' => '2026-12-03 10:00:00',
                'datos' => json_encode(['temperatura_c' => 24, 'humedad_pct' => 50, 'distancia_cm' => 100, 'movimiento' => false, 'gas_adc' => 2000]),
                'id_status' => 4,
            ],
            [
                'id' => 2,
                'id_dispositivo' => 2,
                'fecha' => '2026-12-03 10:01:00',
                'datos' => json_encode(['temperatura_c' => 31, 'humedad_pct' => 75, 'distancia_cm' => 15, 'movimiento' => true, 'gas_adc' => 3000]),
                'id_status' => 5,
            ],
        ]);
        DB::table('severidades')->insert(['id' => 1, 'nombre' => 'Alta']);
        DB::table('alertas')->insert([
            [
                'id' => 1,
                'id_lectura' => 1,
                'fecha' => '2026-12-03 10:00:00',
                'id_severidad' => 1,
                'descripcion' => 'Temperatura alta',
                'atendida' => false,
            ],
            [
                'id' => 2,
                'id_lectura' => 2,
                'fecha' => '2026-12-03 10:01:00',
                'id_severidad' => 1,
                'descripcion' => 'Gas elevado',
                'atendida' => true,
            ],
        ]);
    }

    public function test_dashboard_returns_filtered_fleet_metrics_and_live_data(): void
    {
        $this->getJson('/api/dashboard?ubicacion_id=1')
            ->assertOk()
            ->assertJsonPath('kpis.activos', 1)
            ->assertJsonPath('kpis.inactivos', 0)
            ->assertJsonPath('kpis.dispositivos', 1)
            ->assertJsonPath('kpis.alertas_activas', 1)
            ->assertJsonPath('kpis.alertas_por_severidad.alta', 1)
            ->assertJsonPath('kpis.temperatura_promedio', 24)
            ->assertJsonPath('kpis.humedad_promedio', 50)
            ->assertJsonPath('dispositivos.0.codigo', 'ESP32-01')
            ->assertJsonPath('alertas.0.descripcion', 'Temperatura alta')
            ->assertJsonPath('lecturas.0.status', 'Normal');
    }

    public function test_dashboard_counts_alerts_in_each_severity_level(): void
    {
        DB::table('severidades')->insert([
            ['id' => 2, 'nombre' => 'Media'],
            ['id' => 3, 'nombre' => 'Baja'],
        ]);
        DB::table('alertas')->insert([
            [
                'id' => 3,
                'id_lectura' => 1,
                'fecha' => '2026-12-03 10:02:00',
                'id_severidad' => 2,
                'descripcion' => 'Nivel preventivo',
                'atendida' => true,
            ],
            [
                'id' => 4,
                'id_lectura' => 1,
                'fecha' => '2026-12-03 10:03:00',
                'id_severidad' => 3,
                'descripcion' => 'Aviso informativo',
                'atendida' => false,
            ],
        ]);

        $this->getJson('/api/dashboard?ubicacion_id=1')
            ->assertOk()
            ->assertJsonPath('kpis.alertas_por_severidad.baja', 1)
            ->assertJsonPath('kpis.alertas_por_severidad.media', 1)
            ->assertJsonPath('kpis.alertas_por_severidad.alta', 1)
            ->assertJsonPath('kpis.alertas_activas', 2)
            ->assertJsonPath('kpis.alertas_atendidas', 1);
    }

    public function test_alert_can_be_marked_as_attended(): void
    {
        $this->patchJson('/api/alertas/1/atender')
            ->assertOk()
            ->assertJsonPath('mensaje', 'Alerta marcada como atendida');

        $this->assertDatabaseHas('alertas', ['id' => 1, 'atendida' => true]);
        $this->patchJson('/api/alertas/999/atender')->assertNotFound();
    }

    public function test_chart_data_contains_each_active_device_and_sensor_history(): void
    {
        $this->getJson('/api/dashboard')
            ->assertOk()
            ->assertJsonCount(2, 'grafica.series')
            ->assertJsonPath('grafica.series.0.codigo', 'ESP32-01')
            ->assertJsonPath('grafica.series.0.lecturas.0.datos.distancia_cm', 100)
            ->assertJsonPath('grafica.series.1.lecturas.0.datos.movimiento', true)
            ->assertJsonPath('kpis.alertas_por_severidad.alta', 2)
            ->assertJsonPath('gas.0.ubicacion', 'Laboratorio B');
    }

    public function test_dashboard_period_filters_all_nodes_and_calculates_period_averages(): void
    {
        DB::table('lecturas')->insert([
            'id' => 3,
            'id_dispositivo' => 1,
            'fecha' => '2026-12-04 10:00:00',
            'datos' => json_encode([
                'temperatura_c' => 40,
                'humedad_pct' => 90,
                'distancia_cm' => 100,
                'movimiento' => false,
                'gas_adc' => 2000,
            ]),
            'id_status' => 4,
        ]);

        $this->getJson('/api/dashboard?fecha_inicio=2026-12-03&fecha_fin=2026-12-03')
            ->assertOk()
            ->assertJsonPath('kpis.temperatura_promedio', 27.5)
            ->assertJsonPath('kpis.humedad_promedio', 62.5)
            ->assertJsonCount(2, 'lecturas')
            ->assertJsonCount(2, 'grafica.series')
            ->assertJsonCount(1, 'grafica.series.0.lecturas')
            ->assertJsonCount(1, 'grafica.series.1.lecturas');

        $this->getJson('/api/dashboard?fecha_inicio=2026-12-04&fecha_fin=2026-12-03')
            ->assertUnprocessable();
    }

    public function test_dashboard_rejects_future_period_dates(): void
    {
        $tomorrow = now()->addDay()->toDateString();

        $this->getJson('/api/dashboard?fecha_inicio=' . $tomorrow)
            ->assertUnprocessable()
            ->assertJsonValidationErrors('fecha_inicio');

        $this->getJson('/api/dashboard?fecha_fin=' . $tomorrow)
            ->assertUnprocessable()
            ->assertJsonValidationErrors('fecha_fin');
    }

    public function test_chart_history_is_not_limited_to_thirty_readings_per_device(): void
    {
        for ($id = 3; $id <= 35; $id++) {
            DB::table('lecturas')->insert([
                'id' => $id,
                'id_dispositivo' => 1,
                'fecha' => '2026-12-03 11:' . str_pad((string) ($id % 60), 2, '0', STR_PAD_LEFT) . ':00',
                'datos' => json_encode([
                    'temperatura_c' => 24,
                    'humedad_pct' => 50,
                    'distancia_cm' => 100,
                    'movimiento' => false,
                    'gas_adc' => 2000,
                ]),
                'id_status' => 4,
            ]);
        }

        $this->getJson('/api/dashboard')
            ->assertOk()
            ->assertJsonCount(34, 'grafica.series.0.lecturas');
    }

    public function test_dashboard_v2_is_served_and_telemetry_history_is_not_truncated_to_fifteen_rows(): void
    {
        for ($id = 3; $id <= 20; $id++) {
            DB::table('lecturas')->insert([
                'id' => $id,
                'id_dispositivo' => 1,
                'fecha' => '2026-12-03 10:' . str_pad((string) $id, 2, '0', STR_PAD_LEFT) . ':00',
                'datos' => json_encode([
                    'temperatura_c' => 24,
                    'humedad_pct' => 50,
                    'distancia_cm' => 100,
                    'movimiento' => false,
                    'gas_adc' => 2000,
                ]),
                'id_status' => 4,
            ]);
        }

        $this->get('/dashboard-v2')
            ->assertOk()
            ->assertSee('AquaNode');

        $this->get('/dashboard3')
            ->assertOk()
            ->assertSee('data-dashboard="3"', false)
            ->assertSee('class="chart-filters"', false)
            ->assertSee('id="location-filter"', false)
            ->assertSee('id="device-filter"', false)
            ->assertSee('id="temperature-zoom-level"', false)
            ->assertSee('id="temperature-zoom-level">30 °C', false)
            ->assertSee('id="export-filter-card"', false)
            ->assertSee('id="download-export"', false)
            ->assertSee('id="date-from" type="date" max="' . now()->toDateString() . '"', false)
            ->assertSee('id="date-to" type="date" max="' . now()->toDateString() . '"', false)
            ->assertSee('id="font-smaller"', false)
            ->assertSee('id="font-larger"', false)
            ->assertSee('id="theme-toggle"', false)
            ->assertDontSee('href="/dashboard-v2"', false)
            ->assertSee('Todo el historial')
            ->assertSee('Control hídrico');

        $this->getJson('/api/dashboard?ubicacion_id=1')
            ->assertOk()
            ->assertJsonCount(19, 'lecturas');
    }
}
