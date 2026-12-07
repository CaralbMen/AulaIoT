<?php

use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Route;


use App\Http\Controllers\LecturaController;


// Comprobar conexion
Route::get('/saludo', function(){
    try{
        DB::select('SELECT 1');

        return response()->json([
            'api'=>'Funcionando correctamente',
            'postgresql'=>'Conectado'
        ]);
    }catch(\Throwable $e){
        return response()->json([
            'api'=>'Funcionando',
            'postgresql'=>'Sin conexion'
        ], 503);
    }
});

//Recibir datos del esp32
Route::post('/lecturas', [LecturaController::class, 'store'])
    ->middleware('throttle:60,1');

// Mostrar las lecturas
Route::get('/lecturas', [LecturaController::class, 'index']);
Route::get('/dashboard', [LecturaController::class, 'dashboard']);
Route::patch('/alertas/{id}/atender', [LecturaController::class, 'atenderAlerta'])
    ->whereNumber('id');

Route::get('/user', function (Request $request) {
    return $request->user();
})->middleware('auth:sanctum');
