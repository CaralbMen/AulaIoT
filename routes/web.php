<?php

use Illuminate\Support\Facades\Route;

Route::get('/', function () {
    return view('welcome');
});

Route::get('/dashboard-v2', function () {
    return view('dashboard-v2');
});

Route::get('/dashboard3', function () {
    return view('dashboard3');
});
