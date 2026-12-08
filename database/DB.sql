create table status(
	id serial primary key,
	nombre varchar(50)
);

create table ubicaciones(
	id serial primary key,
	nombre varchar(50)
);


create table dispositivos(
	id serial primary key,
	codigo varchar(20),
	id_ubicacion int,
	id_status int,
	constraint fk_ud foreign key(id_ubicacion) references ubicaciones(id),
	constraint fk_sd foreign key(id_status) references status(id)
);

create table lecturas(
	id serial primary key,
	id_dispositivo int,
	fecha timestamp default current_timestamp,
	datos jsonb,
	procesado boolean default false,
	id_status int default 3,
	constraint fk_dl foreign key(id_dispositivo) references dispositivos(id),
	constraint fk_sl foreign key(id_status) references status(id)
);

create table severidades(
	id serial primary key,
	nombre varchar(50)
);

create table alertas(
	id serial primary key,
	id_lectura int,
	fecha timestamp default current_timestamp,
	id_severidad int,
	descripcion text,
	atendida boolean default false,

	constraint fk_la foreign key(id_lectura) references lecturas(id),
	constraint fk_sa foreign key(id_severidad) references severidades(id)
);

insert into status(nombre) values
('Activo'),
('Inactivo'),
('Pendiente'),
('Normal'),
('Alerta');

insert into ubicaciones(nombre) values
('Laboratorio de IoT'),
('Laboratorio Computo A1'),
('Laboratorio Computo A2');

select * from dispositivos;

insert into dispositivos(codigo, id_ubicacion, id_status) values
('ESP32-Aula_01', 1, 1),
('ESP32-Aula_02', 3, 1),
('ESP32-Aula_03', 2, 2);


select * from lecturas;


insert into lecturas(id_dispositivo, datos) values
(1, '{
	"Temperatura": 21.4,
	"Humedad": 53,
	"Distancia": 100,
	"Movimiento": "No",
	"Gas ADC": 2173
}'),

(2, '{
	"Temperatura": 31,
	"Humedad": 50,
	"Distancia": 100,
	"Movimiento": "No",
	"Gas ADC": 2173
}'),

(2, '{
	"Temperatura": 25,
	"Humedad": 75,
	"Distancia": 100,
	"Movimiento": "No",
	"Gas ADC": 2173
}'),

(2, '{
	"Temperatura": 24,
	"Humedad": 50,
	"Distancia": 15,
	"Movimiento": "Sí",
	"Gas ADC": 2173
}'),

(1, '{
	"Temperatura": 24,
	"Humedad": 50,
	"Distancia": 100,
	"Movimiento": "Sí",
	"Gas ADC": 3337
}');



select * from lecturas order by fecha desc;

select id, datos->>'Temperatura' as temperatura, datos->>'Humedad' as humedad
from lecturas order by id asc;


select * from lecturas where (datos->>'Temperatura')::numeric > 28;


select * from lecturas where (datos->>'Gas ADC')::numeric > 2755;

select * from lecturas where (datos->>'Movimiento') = 'Sí';

select avg((datos->>'Temperatura')::numeric) from lecturas;

select d.codigo as dispositivo, count(l.id) from lecturas l
right join dispositivos d on d.id = l.id_dispositivo
group by d.codigo;

select * from status;
select * from lecturas;
select * from alertas;

-- const float TEMP_MIN= 20.0, TEMP_MAX= 28.0;
-- const float HUM_MIN= 30.0, HUM_MAX= 65.0;
-- const float DIST_MIN= 20.0;
-- const int GAS_MAX= 2755;

-- alerta 5
drop procedure evaluarlectura;
create or replace procedure evaluarlectura(
    in id_lectura int
)
language plpgsql
as $$
declare
    documento jsonb;

    temperatura numeric;
    humedad numeric;
    distancia numeric;
    gas numeric;

    severidad int;
    hay_alerta boolean default false;
	mensaje text;
begin
    select datos into documento from lecturas where id = id_lectura;

    temperatura := (documento->>'temperatura_c')::numeric;
    humedad := (documento->>'humedad_pct')::numeric;
    distancia := (documento->>'distancia_cm')::numeric;
    gas := (documento->>'gas_adc')::numeric;

    mensaje := 'todo ok';

    if temperatura < 20 or temperatura > 28 then
        if temperatura < 15 or temperatura > 35 then
            severidad := 3;
        elsif temperatura < 18 or temperatura > 30 then
            severidad := 2;
        else
            severidad := 1;
        end if;

        mensaje := 'alerta: temperatura fuera de rango';
        hay_alerta := true;
        insert into alertas (id_lectura, id_severidad, descripcion)values 
		(id_lectura, severidad, mensaje);

    end if;

    if humedad < 30 or humedad > 65 then
        if humedad < 20 or humedad > 80 then
            severidad := 3;
        elsif humedad < 25 or humedad > 70 then
            severidad := 2;
        else
            severidad := 1;
        end if;

        mensaje := 'alerta: humedad fuera de rango';
        hay_alerta := true;

        insert into alertas(id_lectura,id_severidad,descripcion)values 
		(id_lectura, severidad, mensaje);

    end if;
	
	if distancia < 20 then
		if distancia < 10 then
			severidad := 3;
		elsif distancia < 15 then
			severidad := 2;
		else
			severidad := 1;
		end if;

		mensaje := 'alerta: objeto demasiado cerca';
		hay_alerta := true;

		insert into alertas(id_lectura, id_severidad, descripcion)values
		(id_lectura, severidad, mensaje);
	end if;

	if gas > 2755 then
		if gas > 3500 then
			severidad := 3;
		elsif gas > 3000 then
			severidad := 2;
		else
			severidad := 1;
		end if;

		mensaje := 'alerta: nivel de gas elevado';
		hay_alerta := true;

		insert into alertas(id_lectura,id_severidad,descripcion)values 
		(id_lectura,severidad,mensaje);
	end if;

	if hay_alerta then 
		update lecturas set id_status = 5, procesado = true where id = id_lectura;
	else
		update lecturas set procesado = true where id = id_lectura;
	end if;
end;
$$;

create or replace function validarLectura()
returns trigger
language plpgsql as $$
declare 
	mensaje text;
begin
	call evaluarLectura(NEW.id);

	return new;
end;$$;

create constraint trigger tgr_alerta
after insert on lecturas
deferrable initially deferred
for each row execute function validarLectura();

insert into lecturas(id_dispositivo, datos) values
(1, '{
	"Temperatura": 21.4,
	"Humedad": 53,
	"Distancia": 16,
	"Movimiento": "No",
	"Gas ADC": 2173
}');
commit;


create or replace function obtener_lecturas_dashboard(
	p_fecha_inicio date default null,
	p_fecha_fin date default null,
	p_ubicacion_id int default null,
	p_dispositivo_id int default null
)
returns table (
	id int,
	fecha timestamp,
	datos jsonb,
	id_status int,
	status text,
	dispositivo_id int,
	codigo varchar,
	ubicacion varchar
)
language sql
as $$
	select
		l.id,
		l.fecha,
		l.datos,
		l.id_status,
		s.nombre,
		d.id,
		d.codigo,
		u.nombre
	from lecturas l
	join dispositivos d on d.id = l.id_dispositivo
	join ubicaciones u on u.id = d.id_ubicacion
	join status s on s.id = l.id_status
	where (p_fecha_inicio is null or l.fecha::date >= p_fecha_inicio)
		and (p_fecha_fin is null or l.fecha::date <= p_fecha_fin)
		and (p_ubicacion_id is null or d.id_ubicacion = p_ubicacion_id)
		and (p_dispositivo_id is null or d.id = p_dispositivo_id)
	order by l.fecha desc, l.id desc;
$$;

create or replace function obtener_promedios_kpi(
	p_fecha_inicio date default null,
	p_fecha_fin date default null,
	p_ubicacion_id int default null,
	p_dispositivo_id int default null
)
returns table (
	temperatura_promedio numeric,
	humedad_promedio numeric
)
language sql
as $$
	select
		avg(nullif(coalesce(l.datos->>'temperatura_c', l.datos->>'Temperatura'), '')::numeric),
		avg(nullif(coalesce(l.datos->>'humedad_pct', l.datos->>'Humedad'), '')::numeric)
	from lecturas l
	join dispositivos d on d.id = l.id_dispositivo
	where (p_fecha_inicio is null or l.fecha::date >= p_fecha_inicio)
		and (p_fecha_fin is null or l.fecha::date <= p_fecha_fin)
		and (p_ubicacion_id is null or d.id_ubicacion = p_ubicacion_id)
		and (p_dispositivo_id is null or d.id = p_dispositivo_id);
$$;















-- monse
-- =========================================
-- TABLAS
-- =========================================

CREATE TABLE status (
    id serial PRIMARY KEY,
    nombre varchar(50)
);

CREATE TABLE ubicaciones (
    id serial PRIMARY KEY,
    nombre varchar(50)
);

CREATE TABLE dispositivos (
    id serial PRIMARY KEY,
    codigo varchar(20),
    id_ubicacion integer,
    id_status integer,
    CONSTRAINT fk_ud
        FOREIGN KEY (id_ubicacion) REFERENCES ubicaciones(id),
    CONSTRAINT fk_sd
        FOREIGN KEY (id_status) REFERENCES status(id)
);

CREATE TABLE lecturas (
    id serial PRIMARY KEY,
    id_dispositivo integer,
    fecha timestamp DEFAULT current_timestamp,
    datos jsonb,
    procesado boolean DEFAULT false,
    id_status integer DEFAULT 3,
    CONSTRAINT fk_dl
        FOREIGN KEY (id_dispositivo) REFERENCES dispositivos(id),
    CONSTRAINT fk_sl
        FOREIGN KEY (id_status) REFERENCES status(id)
);

CREATE TABLE severidades (
    id serial PRIMARY KEY,
    nombre varchar(50)
);

CREATE TABLE alertas (
    id serial PRIMARY KEY,
    id_lectura integer,
    fecha timestamp DEFAULT current_timestamp,
    id_severidad integer,
    descripcion text,
    atendida boolean DEFAULT false,
    CONSTRAINT fk_la
        FOREIGN KEY (id_lectura) REFERENCES lecturas(id),
    CONSTRAINT fk_sa
        FOREIGN KEY (id_severidad) REFERENCES severidades(id)
);


-- =========================================
-- INSERTS DE STATUS, UBICACIONES Y DISPOSITIVOS
-- =========================================

INSERT INTO status (nombre) VALUES
('Activo'),
('Inactivo'),
('Pendiente'),
('Normal'),
('Alerta');

INSERT INTO ubicaciones (nombre) VALUES
('Contenedor principal'),
('Contenedor secundario'),
('Reserva de agua');

INSERT INTO dispositivos (codigo, id_ubicacion, id_status) VALUES
('ESP32-AGUA-01', 1, 1),
('ESP32-AGUA-02', 2, 1),
('ESP32-AGUA-03', 3, 2);

-- El procedimiento utiliza los ID de severidad 1, 2 y 3.
INSERT INTO severidades (id, nombre) VALUES
(1, 'Baja'),
(2, 'Media'),
(3, 'Alta');


-- =========================================
-- PROCEDIMIENTO PARA EVALUAR LAS LECTURAS
-- =========================================

CREATE OR REPLACE PROCEDURE evaluarlectura(
    IN id_lectura integer
)
LANGUAGE plpgsql
AS $$
DECLARE
    documento jsonb;
    temperatura numeric;
    humedad numeric;
    distancia numeric;
    gas numeric;
    severidad integer;
    hay_alerta boolean DEFAULT false;
    mensaje text;
BEGIN
    SELECT datos
    INTO documento
    FROM lecturas
    WHERE id = id_lectura;

    temperatura := (documento ->> 'temperatura_c')::numeric;
    humedad := (documento ->> 'humedad_pct')::numeric;
    distancia := (documento ->> 'distancia_cm')::numeric;
    gas := (documento ->> 'gas_adc')::numeric;

    mensaje := 'Sin alertas';

    IF temperatura < 20 OR temperatura > 28 THEN
        IF temperatura < 15 OR temperatura > 35 THEN
            severidad := 3;
        ELSIF temperatura < 18 OR temperatura > 30 THEN
            severidad := 2;
        ELSE
            severidad := 1;
        END IF;

        mensaje := 'Alerta: temperatura del contenedor fuera del rango establecido';
        hay_alerta := true;

        INSERT INTO alertas (id_lectura, id_severidad, descripcion)
        VALUES (id_lectura, severidad, mensaje);
    END IF;

    IF humedad < 30 OR humedad > 65 THEN
        IF humedad < 20 OR humedad > 80 THEN
            severidad := 3;
        ELSIF humedad < 25 OR humedad > 70 THEN
            severidad := 2;
        ELSE
            severidad := 1;
        END IF;

        mensaje := 'Alerta: humedad alrededor del contenedor fuera del rango establecido';
        hay_alerta := true;

        INSERT INTO alertas (id_lectura, id_severidad, descripcion)
        VALUES (id_lectura, severidad, mensaje);
    END IF;

    IF distancia < 20 THEN
        IF distancia < 10 THEN
            severidad := 3;
        ELSIF distancia < 15 THEN
            severidad := 2;
        ELSE
            severidad := 1;
        END IF;

        mensaje := 'Alerta: nivel de agua alto o posible desbordamiento';
        hay_alerta := true;

        INSERT INTO alertas (id_lectura, id_severidad, descripcion)
        VALUES (id_lectura, severidad, mensaje);
    END IF;

    IF gas > 2755 THEN
        IF gas > 3500 THEN
            severidad := 3;
        ELSIF gas > 3000 THEN
            severidad := 2;
        ELSE
            severidad := 1;
        END IF;

        mensaje := 'Alerta: lectura de gas elevada; revisar el contenedor';
        hay_alerta := true;

        INSERT INTO alertas (id_lectura, id_severidad, descripcion)
        VALUES (id_lectura, severidad, mensaje);
    END IF;

    IF hay_alerta THEN
        UPDATE lecturas
        SET id_status = 5,
            procesado = true
        WHERE id = id_lectura;
    ELSE
        UPDATE lecturas
        SET id_status = 4,
            procesado = true
        WHERE id = id_lectura;
    END IF;
END;
$$;


-- =========================================
-- FUNCIÓN Y TRIGGER
-- =========================================

CREATE OR REPLACE FUNCTION validarlectura()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    CALL evaluarlectura(NEW.id);
    RETURN NEW;
END;
$$;

CREATE CONSTRAINT TRIGGER tgr_alerta
AFTER INSERT ON lecturas
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
EXECUTE FUNCTION validarlectura();


-- =========================================
-- INSERTS DE LECTURAS
-- El trigger evalúa cada una automáticamente.
-- movimiento true/false registra presencia detectada.
-- Por sí solo, movimiento no crea una alerta.
-- =========================================

INSERT INTO lecturas (id_dispositivo, datos) VALUES
(
    1,
    '{
        "temperatura_c": 21.4,
        "humedad_pct": 53,
        "distancia_cm": 100,
        "movimiento": false,
        "gas_adc": 2173
    }'
),
(
    2,
    '{
        "temperatura_c": 31,
        "humedad_pct": 50,
        "distancia_cm": 100,
        "movimiento": false,
        "gas_adc": 2173
    }'
),
(
    2,
    '{
        "temperatura_c": 25,
        "humedad_pct": 75,
        "distancia_cm": 100,
        "movimiento": false,
        "gas_adc": 2173
    }'
),
(
    2,
    '{
        "temperatura_c": 24,
        "humedad_pct": 50,
        "distancia_cm": 15,
        "movimiento": true,
        "gas_adc": 2173
    }'
),
(
    1,
    '{
        "temperatura_c": 24,
        "humedad_pct": 50,
        "distancia_cm": 100,
        "movimiento": true,
        "gas_adc": 3337
    }'
);

COMMIT;


-- =========================================
-- CONSULTAS
-- =========================================

-- Mostrar dispositivos
SELECT * FROM dispositivos;

-- Mostrar lecturas, de la más reciente a la más antigua
SELECT *
FROM lecturas
ORDER BY fecha DESC;

-- Extraer temperatura y humedad del JSONB
SELECT
    datos ->> 'temperatura_c' AS temperatura,
    datos ->> 'humedad_pct' AS humedad
FROM lecturas
ORDER BY id ASC;

-- Lecturas con temperatura mayor de 28 °C
SELECT *
FROM lecturas
WHERE (datos ->> 'temperatura_c')::numeric > 28;

-- Lecturas con gas superior a 2755 ADC
SELECT *
FROM lecturas
WHERE (datos ->> 'gas_adc')::numeric > 2755;

-- Lecturas donde se detectó presencia
SELECT *
FROM lecturas
WHERE datos ->> 'movimiento' = 'true';

-- Temperatura promedio
SELECT AVG((datos ->> 'temperatura_c')::numeric)
FROM lecturas;

-- Cantidad de lecturas por dispositivo
SELECT
    d.codigo AS dispositivo,
    COUNT(l.id) AS total_lecturas
FROM dispositivos AS d
LEFT JOIN lecturas AS l ON l.id_dispositivo = d.id
GROUP BY d.codigo
ORDER BY d.codigo;

-- Revisar status
SELECT * FROM status;

-- Revisar lecturas
SELECT * FROM lecturas;

-- Revisar alertas y su severidad
SELECT
    a.id,
    a.id_lectura,
    a.fecha,
    s.nombre AS severidad,
    a.descripcion,
    a.atendida
FROM alertas AS a
JOIN severidades AS s ON s.id = a.id_severidad
ORDER BY a.id;


-- =========================================
-- FUNCIÓN PARA CONSULTAR LECTURAS DEL DASHBOARD
-- =========================================

CREATE OR REPLACE FUNCTION obtener_lecturas_dashboard(
    p_fecha_inicio date DEFAULT NULL,
    p_fecha_fin date DEFAULT NULL,
    p_ubicacion_id integer DEFAULT NULL,
    p_dispositivo_id integer DEFAULT NULL
)
RETURNS TABLE (
    id integer,
    fecha timestamp,
    datos jsonb,
    id_status integer,
    status text,
    dispositivo_id integer,
    codigo varchar,
    ubicacion varchar
)
LANGUAGE sql
AS $$
    SELECT
        l.id,
        l.fecha,
        l.datos,
        l.id_status,
        s.nombre,
        d.id,
        d.codigo,
        u.nombre
    FROM lecturas AS l
    JOIN dispositivos AS d ON d.id = l.id_dispositivo
    JOIN ubicaciones AS u ON u.id = d.id_ubicacion
    JOIN status AS s ON s.id = l.id_status
    WHERE (p_fecha_inicio IS NULL OR l.fecha::date >= p_fecha_inicio)
      AND (p_fecha_fin IS NULL OR l.fecha::date <= p_fecha_fin)
      AND (p_ubicacion_id IS NULL OR d.id_ubicacion = p_ubicacion_id)
      AND (p_dispositivo_id IS NULL OR d.id = p_dispositivo_id)
    ORDER BY l.fecha DESC, l.id DESC;
$$;


-- =========================================
-- FUNCIÓN PARA PROMEDIOS DEL DASHBOARD
-- =========================================

CREATE OR REPLACE FUNCTION obtener_promedios_kpi(
    p_fecha_inicio date DEFAULT NULL,
    p_fecha_fin date DEFAULT NULL,
    p_ubicacion_id integer DEFAULT NULL,
    p_dispositivo_id integer DEFAULT NULL
)
RETURNS TABLE (
    temperatura_promedio numeric,
    humedad_promedio numeric
)
LANGUAGE sql
AS $$
    SELECT
        AVG(NULLIF(
            COALESCE(l.datos ->> 'temperatura_c', l.datos ->> 'Temperatura'),
            ''
        )::numeric),
        AVG(NULLIF(
            COALESCE(l.datos ->> 'humedad_pct', l.datos ->> 'Humedad'),
            ''
        )::numeric)
    FROM lecturas AS l
    JOIN dispositivos AS d ON d.id = l.id_dispositivo
    WHERE (p_fecha_inicio IS NULL OR l.fecha::date >= p_fecha_inicio)
      AND (p_fecha_fin IS NULL OR l.fecha::date <= p_fecha_fin)
      AND (p_ubicacion_id IS NULL OR d.id_ubicacion = p_ubicacion_id)
      AND (p_dispositivo_id IS NULL OR d.id = p_dispositivo_id);
$$;







-- capturas de la presentacion
SELECT
    d.codigo,
    l.fecha,
    l.datos ->> 'temperatura_c' AS temperatura_c,
    l.datos ->> 'humedad_pct' AS humedad_pct,
    l.datos ->> 'distancia_cm' AS distancia_cm,
    l.datos ->> 'movimiento' AS movimiento,
    l.datos ->> 'gas_adc' AS gas_adc
FROM lecturas AS l
JOIN dispositivos AS d ON d.id = l.id_dispositivo
ORDER BY l.id DESC
LIMIT 5;

SELECT
    l.id,
    d.codigo,
    l.fecha,
    s.nombre AS estado,
    l.datos ->> 'temperatura_c' AS temperatura_c,
    l.datos ->> 'humedad_pct' AS humedad_pct,
    l.datos ->> 'distancia_cm' AS distancia_cm,
    l.datos ->> 'movimiento' AS movimiento,
    l.datos ->> 'gas_adc' AS gas_adc,
    l.procesado
FROM lecturas AS l
JOIN dispositivos AS d ON d.id = l.id_dispositivo
JOIN status AS s ON s.id = l.id_status
WHERE l.id_status = 4
ORDER BY l.id;


SELECT
    l.id AS id_lectura,
    d.codigo,
    l.fecha AS fecha_lectura,
    a.descripcion,
    sev.nombre AS severidad,
    a.fecha AS fecha_alerta,
    a.atendida,
    l.procesado
FROM alertas AS a
JOIN lecturas AS l ON l.id = a.id_lectura
JOIN dispositivos AS d ON d.id = l.id_dispositivo
JOIN severidades AS sev ON sev.id = a.id_severidad
WHERE l.id_status = 5
ORDER BY l.id, a.id;

