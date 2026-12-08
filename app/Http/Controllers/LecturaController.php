<?php

namespace App\Http\Controllers;


use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Throwable;


class LecturaController extends Controller
{
    //Recibir datos del esp32
    public function store(Request $request){
        $entrada= $request->validate([
            'codigo'=> 'required|string|max: 40',
            'datos'=>
                'required|array:temperatura_c,humedad_pct,distancia_cm,movimiento,gas_adc',
            'datos.temperatura_c'=>
                'present|nullable|numeric|between:-40,80',
            'datos.humedad_pct'=>
                'present|nullable|numeric|between:0,100',
            'datos.distancia_cm'=>
                'present|nullable|numeric|between:2,400',
            'datos.movimiento'=>'required|boolean',
            'datos.gas_adc'=>
                'required|integer|between:0,4095'
        ]);

        Log::channel('stderr')->info(json_encode(
            $entrada['datos'],
            JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES
        ));

        //Buscar el ESP32 Registrado
        $dispositivo= DB::table('dispositivos')
            ->where('codigo', $entrada['codigo'])
            ->where('id_status', 1)
            ->first(['id', 'codigo']);

        if(!$dispositivo){
            return response()->json([
                'mensaje'=> 'Dispositivo no registrado o inactivo'
            ], 422);
        }

        try{
            $registro = DB::transaction(function() use($entrada, $dispositivo) {
                //Preparar el Json
                $datos= $entrada['datos'];

                $datos['temperatura_c']= $datos['temperatura_c']=== null? null:(float)$datos['temperatura_c'];
                $datos['humedad_pct']= $datos['humedad_pct']===null? null: (float)$datos['humedad_pct'];
                $datos['distancia_cm']= $datos['distancia_cm']===null? null:(float)$datos['distancia_cm'];
                $datos['movimiento']= (bool)$datos['movimiento'];
                $datos['gas_adc']= (int)$datos['gas_adc'];

                $json= json_encode(
                    $datos,
                    JSON_THROW_ON_ERROR
                );
                //INsertar la lectur
                $registro= DB::selectOne(
                    "insert into lecturas (id_dispositivo, datos) values(?, cast(? as JSONB)) returning id",
                    [$dispositivo->id, $json]
                );

                return $registro;
            });

            // The deferred trigger finishes during commit, so read its results afterward.
            $lectura= DB::table('lecturas as l')
                ->join('status as e', 'l.id_status','=', 'e.id')
                ->where('l.id', $registro->id)
                ->first([
                    'l.id',
                    'l.fecha',
                    'l.procesado',
                    'l.id_status',
                    'e.nombre as status'
                ]);

            $alertas= DB::table('alertas as a')
                ->join('severidades as s', 'a.id_severidad', '=', 's.id')
                ->where('a.id_lectura', $registro->id)
                ->get([
                    'a.descripcion',
                    'a.atendida',
                    's.nombre as severidad'
                ]);

            return response()->json([
                'mensaje'=> 'Lectura registrada',
                'id_lectura'=> (int) $lectura->id,
                'codigo'=>$dispositivo->codigo,
                'status'=>$lectura->status,
                'procesado'=>in_array(
                    $lectura->procesado,
                    [true, 1, '1', 't', 'true'],
                    true
                ),
                'alertas'=>$alertas
            ], 201);
        }catch(Throwable $e){
            Log::error('Error al registrar la lectura', ['error'=>$e->getMessage()]);

            return response()->json(['mensaje'=>'Error al registrar la lectura'], 500);
        }
    }

    //Consultar registros
    public function index(Request $request){
        $filtros= $request->validate([
            'codigo'=> 'sometimes|string|max:40',
            'limite'=>'sometimes|integer|between:1,100'
        ]);

        $consulta= DB::table('lecturas as l')
            ->join('dispositivos as d', 'l.id_dispositivo', '=','d.id')
            ->join('status as s', 'l.id_status','=','s.id')
            ->select([
                'l.id',
                'l.fecha',
                'l.datos',
                'l.procesado',
                'd.codigo',
                's.nombre as status'
            ]);
        if(!empty($filtros['codigo'])){
            $consulta->where('d.codigo', $filtros['codigo']);
        }

        $lecturas= $consulta
            ->orderByDesc('l.id')
            ->limit($filtros['limite']?? 20)
            ->get()
            ->map(function($fila) {
                return[
                    'id'=> (int)$fila->id,
                    'codigo'=> $fila->codigo,
                    'fecha'=> $fila->fecha,
                    'datos'=> json_decode($fila->datos, true),
                    'status'=>$fila->status,
                    'procesado'=> in_array(
                        $fila->procesado,
                        [true, 1, '1', 't', 'true'],
                        true
                    )
                ];
            });

        return response()->json(['lecturas'=>$lecturas]);
    }

    public function dashboard(Request $request)
    {
        $filtros = $request->validate([
            'ubicacion_id' => 'sometimes|nullable|integer|min:1',
            'dispositivo_id' => 'sometimes|nullable|integer|min:1',
            'atendidas' => 'sometimes|boolean',
            'fecha_inicio' => 'sometimes|nullable|date_format:Y-m-d|before_or_equal:today',
            'fecha_fin' => 'sometimes|nullable|date_format:Y-m-d|after_or_equal:fecha_inicio|before_or_equal:today',
        ]);

        $ubicaciones = DB::table('ubicaciones')
            ->orderBy('nombre')
            ->get(['id', 'nombre']);

        $dispositivosQuery = DB::table('dispositivos as d')
            ->join('ubicaciones as u', 'd.id_ubicacion', '=', 'u.id')
            ->join('status as s', 'd.id_status', '=', 's.id')
            ->when(!empty($filtros['ubicacion_id']), function ($query) use ($filtros) {
                $query->where('d.id_ubicacion', $filtros['ubicacion_id']);
            });

        $dispositivos = (clone $dispositivosQuery)
            ->orderBy('d.codigo')
            ->get([
                'd.id',
                'd.codigo',
                'd.id_status',
                's.nombre as status',
                'u.nombre as ubicacion',
            ]);

        $dispositivosVisibles = $dispositivos
            ->when(!empty($filtros['dispositivo_id']), function ($items) use ($filtros) {
                return $items->where('id', (int) $filtros['dispositivo_id']);
            })
            ->values();
        $idsDispositivos = $dispositivosVisibles->pluck('id');

        $consultaLecturas = DB::table('lecturas as l')
            ->join('dispositivos as d', 'l.id_dispositivo', '=', 'd.id')
            ->join('ubicaciones as u', 'd.id_ubicacion', '=', 'u.id')
            ->join('status as s', 'l.id_status', '=', 's.id')
            ->when($idsDispositivos->isEmpty(), function ($query) {
                $query->whereRaw('1 = 0');
            }, function ($query) use ($idsDispositivos) {
                $query->whereIn('l.id_dispositivo', $idsDispositivos);
            })
            ->when(!empty($filtros['fecha_inicio']), function ($query) use ($filtros) {
                $query->whereDate('l.fecha', '>=', $filtros['fecha_inicio']);
            })
            ->when(!empty($filtros['fecha_fin']), function ($query) use ($filtros) {
                $query->whereDate('l.fecha', '<=', $filtros['fecha_fin']);
            });
        if (DB::connection()->getDriverName() === 'pgsql') {
            $lecturas = collect(DB::select(
                'select * from obtener_lecturas_dashboard(?::date, ?::date, ?, ?)',
                [
                    $filtros['fecha_inicio'] ?? null,
                    $filtros['fecha_fin'] ?? null,
                    $filtros['ubicacion_id'] ?? null,
                    $filtros['dispositivo_id'] ?? null,
                ]
            ));
        } else {
            $lecturas = $consultaLecturas
                ->orderByDesc('l.id')
                ->get([
                'l.id',
                'l.fecha',
                'l.datos',
                'l.id_status',
                's.nombre as status',
                'd.id as dispositivo_id',
                'd.codigo',
                'u.nombre as ubicacion',
            ])
            ->map(function ($fila) {
                $fila->datos = json_decode($fila->datos, true) ?: [];

                return $fila;
            });
        }

        $lecturaRecientePorDispositivo = DB::table('lecturas as l')
            ->join('dispositivos as d', 'l.id_dispositivo', '=', 'd.id')
            ->join('ubicaciones as u', 'd.id_ubicacion', '=', 'u.id')
            ->join('status as s', 'l.id_status', '=', 's.id')
            ->when($idsDispositivos->isEmpty(), function ($query) {
                $query->whereRaw('1 = 0');
            }, function ($query) use ($idsDispositivos) {
                $query->whereIn('l.id_dispositivo', $idsDispositivos);
            })
            ->whereIn('l.id', function ($query) use ($idsDispositivos) {
                $query->from('lecturas')
                    ->selectRaw('MAX(id)')
                    ->whereIn('id_dispositivo', $idsDispositivos)
                    ->groupBy('id_dispositivo');
            })
            ->orderByDesc('l.id')
            ->get([
                'l.id',
                'l.fecha',
                'l.datos',
                'l.id_status',
                's.nombre as status',
                'd.id as dispositivo_id',
                'd.codigo',
                'u.nombre as ubicacion',
                ])
                ->map(function ($fila) {
                    $fila->datos = json_decode($fila->datos, true) ?: [];

                    return $fila;
                });
        $lecturas->each(function ($lectura) {
            if (is_string($lectura->datos)) {
                $lectura->datos = json_decode($lectura->datos, true) ?: [];
            }
        });
        if (DB::connection()->getDriverName() === 'pgsql') {
            $promedios = DB::selectOne(
                'select * from obtener_promedios_kpi(?::date, ?::date, ?, ?)',
                [
                    $filtros['fecha_inicio'] ?? null,
                    $filtros['fecha_fin'] ?? null,
                    $filtros['ubicacion_id'] ?? null,
                    $filtros['dispositivo_id'] ?? null,
                ]
            );
            $temperaturaPromedio = $promedios->temperatura_promedio;
            $humedadPromedio = $promedios->humedad_promedio;
        } else {
            $temperaturas = $lecturas
                ->map(fn ($lectura) => $this->valorDato($lectura->datos, 'temperatura_c'))
                ->filter(fn ($valor) => is_numeric($valor));
            $humedades = $lecturas
                ->map(fn ($lectura) => $this->valorDato($lectura->datos, 'humedad_pct'))
                ->filter(fn ($valor) => is_numeric($valor));
            $temperaturaPromedio = $temperaturas->isNotEmpty() ? $temperaturas->avg() : null;
            $humedadPromedio = $humedades->isNotEmpty() ? $humedades->avg() : null;
        }

        $filtrosAlertas = function ($query) use ($idsDispositivos) {
            if ($idsDispositivos->isEmpty()) {
                $query->whereRaw('1 = 0');
            } else {
                $query->whereIn('d.id', $idsDispositivos);
            }
        };
        $alertasBase = DB::table('alertas as a')
            ->join('lecturas as l', 'a.id_lectura', '=', 'l.id')
            ->join('dispositivos as d', 'l.id_dispositivo', '=', 'd.id')
            ->join('ubicaciones as u', 'd.id_ubicacion', '=', 'u.id')
            ->leftJoin('severidades as sv', 'a.id_severidad', '=', 'sv.id')
            ->where($filtrosAlertas);
        $alertasPendientes = (clone $alertasBase)->where('a.atendida', false)->count();
        $alertasAtendidas = (clone $alertasBase)->where('a.atendida', true)->count();
        $conteoAlertasPorSeveridad = (clone $alertasBase)
            ->selectRaw("
                CASE
                    WHEN LOWER(COALESCE(sv.nombre, '')) LIKE '%baj%'
                        OR LOWER(COALESCE(sv.nombre, '')) LIKE '%low%' THEN 'baja'
                    WHEN LOWER(COALESCE(sv.nombre, '')) LIKE '%med%' THEN 'media'
                    WHEN LOWER(COALESCE(sv.nombre, '')) LIKE '%alt%'
                        OR LOWER(COALESCE(sv.nombre, '')) LIKE '%high%'
                        OR LOWER(COALESCE(sv.nombre, '')) LIKE '%crit%' THEN 'alta'
                END AS severidad,
                COUNT(*) AS cantidad
            ")
            ->groupBy('severidad')
            ->pluck('cantidad', 'severidad');
        $alertas = (clone $alertasBase)
            ->when(empty($filtros['atendidas']), function ($query) {
                $query->where('a.atendida', false);
            })
            ->orderByDesc('a.fecha')
            ->limit(500)
            ->get([
                'a.id',
                'a.fecha',
                'a.descripcion',
                'a.atendida',
                'sv.nombre as severidad',
                'd.codigo',
                'u.nombre as ubicacion',
            ]);

        $dispositivosActuales = $dispositivosVisibles->count();
        $activos = $dispositivosVisibles->where('id_status', 1)->count();
        $inactivos = $dispositivosVisibles->where('id_status', 2)->count();

        $serializarLectura = function ($lectura) {
            return [
                'id' => (int) $lectura->id,
                'fecha' => $lectura->fecha,
                'datos' => $lectura->datos,
                'id_status' => (int) $lectura->id_status,
                'status' => $lectura->status,
                'dispositivo_id' => (int) $lectura->dispositivo_id,
                'codigo' => $lectura->codigo,
                'ubicacion' => $lectura->ubicacion,
            ];
        };

        $chartSeries = $dispositivosVisibles->map(function ($dispositivo) use ($lecturas, $serializarLectura) {
            return [
                'id' => (int) $dispositivo->id,
                'codigo' => $dispositivo->codigo,
                'ubicacion' => $dispositivo->ubicacion,
                'lecturas' => $lecturas
                    ->where('dispositivo_id', $dispositivo->id)
                    ->sort(function ($left, $right) {
                        $dateOrder = strcmp((string) $left->fecha, (string) $right->fecha);

                        return $dateOrder === 0 ? $left->id <=> $right->id : $dateOrder;
                    })
                    ->values()
                    ->map($serializarLectura),
            ];
        })->values();
        $chartDeviceId = !empty($filtros['dispositivo_id'])
            ? (int) $filtros['dispositivo_id']
            : ($lecturas->first()->dispositivo_id ?? null);
        $selectedChartSeries = $chartSeries->firstWhere('id', $chartDeviceId) ?? $chartSeries->first();

        return response()->json([
            'filtros' => [
                'ubicaciones' => $ubicaciones,
                'dispositivos' => $dispositivos,
            ],
            'kpis' => [
                'activos' => $activos,
                'inactivos' => $inactivos,
                'dispositivos' => $dispositivosActuales,
                'alertas_activas' => $alertasPendientes,
                'alertas_atendidas' => $alertasAtendidas,
                'alertas_por_severidad' => [
                    'baja' => (int) ($conteoAlertasPorSeveridad['baja'] ?? 0),
                    'media' => (int) ($conteoAlertasPorSeveridad['media'] ?? 0),
                    'alta' => (int) ($conteoAlertasPorSeveridad['alta'] ?? 0),
                ],
                'temperatura_promedio' => $temperaturaPromedio,
                'humedad_promedio' => $humedadPromedio,
                'ultima_sincronizacion' => $lecturas->first()->fecha ?? null,
            ],
            'dispositivos' => $dispositivosVisibles->map(function ($dispositivo) use ($lecturaRecientePorDispositivo) {
                $lectura = $lecturaRecientePorDispositivo
                    ->firstWhere('dispositivo_id', $dispositivo->id);

                return [
                    'id' => (int) $dispositivo->id,
                    'codigo' => $dispositivo->codigo,
                    'status' => $dispositivo->status,
                    'id_status' => (int) $dispositivo->id_status,
                    'ubicacion' => $dispositivo->ubicacion,
                    'lectura' => $lectura ? [
                        'fecha' => $lectura->fecha,
                        'datos' => $lectura->datos,
                    ] : null,
                ];
            })->values(),
            'grafica' => [
                'dispositivo' => $selectedChartSeries['codigo'] ?? null,
                'lecturas' => $selectedChartSeries['lecturas'] ?? [],
                'series' => $chartSeries,
            ],
            'gas' => $lecturaRecientePorDispositivo->map(function ($lectura) {
                return [
                    'codigo' => $lectura->codigo,
                    'ubicacion' => $lectura->ubicacion,
                    'valor' => $this->valorDato($lectura->datos, 'gas_adc'),
                ];
            })->values(),
            'alertas' => $alertas,
            'lecturas' => $lecturas->map($serializarLectura)->values(),
        ]);
    }

    public function atenderAlerta(int $id)
    {
        $actualizadas = DB::table('alertas')
            ->where('id', $id)
            ->where('atendida', false)
            ->update(['atendida' => true]);

        if ($actualizadas === 0 && !DB::table('alertas')->where('id', $id)->exists()) {
            return response()->json(['mensaje' => 'Alerta no encontrada'], 404);
        }

        return response()->json(['mensaje' => 'Alerta marcada como atendida']);
    }

    private function valorDato(array $datos, string $clave)
    {
        $claves = [
            'temperatura_c' => ['temperatura_c', 'Temperatura'],
            'humedad_pct' => ['humedad_pct', 'Humedad'],
            'distancia_cm' => ['distancia_cm', 'Distancia'],
            'movimiento' => ['movimiento', 'Movimiento'],
            'gas_adc' => ['gas_adc', 'Gas ADC'],
        ];

        foreach ($claves[$clave] as $nombre) {
            if (array_key_exists($nombre, $datos)) {
                return $datos[$nombre];
            }
        }

        return null;
    }
}
