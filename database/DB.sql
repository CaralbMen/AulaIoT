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

