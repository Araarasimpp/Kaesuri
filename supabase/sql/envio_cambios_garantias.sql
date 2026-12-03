-- ============================================================================
--  Variedades JYB · Envíos de cambios y garantías (como en Jasta)
--  YA APLICADO en Supabase (proyecto Kaesuri); se guarda como registro.
--
--  Cuando un domiciliario va donde el cliente se crea un "envío": un pedido ya
--  alistado, sin productos y con servicio = 'cambio' o 'garantia', que pasa por
--  Despachar (su QR), Mis entregas y el cuadre del domiciliario como cualquiera.
--    total           = lo que cobra el domiciliario (el deducible contra entrega)
--    valor_domicilio = lo que se le paga (se le descuenta en su cuadre y va a Gastos)
--    comision        = 0 (no es una venta)
--  Los envíos NO cuentan como ventas: las funciones de ventas, ranking,
--  comisiones, metas, clientes y reportes leen public.pedidos_venta
--  (pedidos sin servicio) en vez de public.pedidos.
-- ============================================================================

alter table public.pedidos
  add column if not exists servicio text,
  add column if not exists servicio_detalle jsonb,
  add column if not exists devolucion_id bigint;
alter table public.devoluciones add column if not exists envio_pedido_id uuid;

-- Pedidos que son ventas (sin los envíos de cambios y garantías)
create or replace view public.pedidos_venta as select * from public.pedidos where servicio is null;
revoke all on public.pedidos_venta from public, anon, authenticated;

-- Las funciones que suman ventas, ranking, comisiones, metas y clientes leen pedidos_venta
do $$
declare f text; v text;
begin
  foreach f in array array[
    'privado.cifras_periodo(date,date)', 'privado.resumen_semanal_vendedores()', 'public.avance_metas(date,date,boolean)',
    'public.calendario(date,date)', 'public.calificaciones_resumen(date,date)', 'public.cierre_dia_texto(date)',
    'public.cliente_compras()', 'public.clientes(text,integer,integer)', 'public.compras_cliente(text)', 'public.contexto_ia()',
    'public.ganancias_hoy()', 'public.ganancias_rango(date,date)', 'public.gastos_resumen(date,date)', 'public.mi_panel(date,date)',
    'public.mis_pedidos(date,date,text,integer,integer)', 'public.pedidos_parecidos(text,uuid[],uuid)', 'public.por_liquidar(uuid)',
    'public.liquidacion_pedidos(uuid,bigint)', 'public.ranking(date,date,text)', 'public.recontactar(integer,integer)',
    'public.rentabilidad(date,date)', 'public.riesgo_cliente(text)', 'public.sospecha_pedido_web(bigint)', 'public.ventas_por_hora(date,date)'
  ] loop
    v := replace(pg_get_functiondef(f::regprocedure), chr(13), '');
    if position('pedidos_venta' in v) > 0 then continue; end if;
    -- Con alias ("from pedidos p") y sin alias ("from pedidos where …")
    v := regexp_replace(v, '\m(from|join)(\s+)(public\.)?pedidos\s+(?!(?:where|join|left|inner|right|full|cross|on|group|order|limit|union|for|having|window)\M)([a-z_][a-z0-9_]*)\M',
                        '\1\2public.pedidos_venta \4', 'gi');
    v := regexp_replace(v, '\m(from|join)(\s+)(public\.)?pedidos\M(?!_)', '\1\2public.pedidos_venta pedidos', 'gi');
    execute v;
  end loop;
end $$;

-- Avisos: un envío no es un pedido nuevo de un vendedor
do $$
declare v text;
begin
  v := replace(pg_get_functiondef('public.notif_pedidos()'::regprocedure), chr(13), '');
  if position('servicio' in v) = 0 then
    v := replace(v, '  if tg_op = ''INSERT'' then', '  if tg_op = ''INSERT'' then
    if new.servicio is not null then return new; end if;');
    v := replace(v, 'perform public.notificar(new.vendedor_id,', 'perform public.notificar(case when new.servicio is null then new.vendedor_id end,');
    if position('new.servicio is not null' in v) = 0 then raise exception 'No se pudo cambiar notif_pedidos'; end if;
    execute v;
  end if;

  -- registrar_cambio_otro: la diferencia también se puede cobrar contra entrega (la cobra el domiciliario)
  v := replace(pg_get_functiondef('public.registrar_cambio_otro(uuid,jsonb,text,text,uuid,integer,text,text,text[])'::regprocedure), chr(13), '');
  if position('contra_entrega' in v) = 0 then
    v := replace(v, 'not in (''efectivo'', ''transferencia'', ''otro'')', 'not in (''efectivo'', ''transferencia'', ''otro'', ''contra_entrega'')');
    if position('contra_entrega' in v) = 0 then raise exception 'No se pudo cambiar registrar_cambio_otro'; end if;
    execute v;
  end if;
end $$;

-- Crea el envío de un cambio o una garantía. Devuelve el número del envío (va en el QR del rótulo).
create or replace function public.crear_envio_devolucion(p_devolucion bigint, p_domicilio numeric, p_cobrar numeric, p_detalle jsonb)
returns bigint language plpgsql security definer set search_path to '' as $function$
declare d public.devoluciones; pe public.pedidos; v_id uuid; v_num bigint; v_dom numeric := greatest(round(coalesce(p_domicilio, 0)), 0);
  v_cobrar numeric := greatest(round(coalesce(p_cobrar, 0)), 0); v_tipo text;
begin
  if not public.puede_devoluciones() then raise exception 'Sin permiso'; end if;
  select * into d from public.devoluciones where id = p_devolucion for update;
  if not found then raise exception 'No existe'; end if;
  if d.envio_pedido_id is not null and exists (select 1 from public.pedidos where id = d.envio_pedido_id and estado not in ('entregado', 'cancelado')) then
    raise exception 'Ya tiene un envío en curso';
  end if;
  select * into pe from public.pedidos where id = d.pedido_id;
  v_tipo := case d.tipo when 'cambio' then 'cambio' when 'garantia' then 'garantía' else 'devolución' end;
  insert into public.pedidos (vendedor_id, estado, alistado_at, alistado_por, cliente_nombre, cliente_telefono, direccion, barrio, observaciones,
                              valor_domicilio, total, comision, canal, registrado_por, servicio, servicio_detalle, devolucion_id)
  values (pe.vendedor_id, 'pendiente', now(), auth.uid(), pe.cliente_nombre, pe.cliente_telefono, pe.direccion, pe.barrio,
          left(initcap(v_tipo) || ' del pedido #' || pe.numero || coalesce(' · ' || nullif(p_detalle->>'nota', ''), ''), 300),
          v_dom, v_cobrar, 0, 'domicilio', auth.uid(), d.tipo, coalesce(p_detalle, '{}'::jsonb), d.id)
  returning id, numero into v_id, v_num;
  update public.devoluciones set envio_pedido_id = v_id, domicilio = domicilio + v_dom where id = d.id;
  if v_dom > 0 then
    insert into public.gastos (fecha, categoria, descripcion, valor, metodo, comprobantes, creado_por, creado_por_nombre)
    values ((now() at time zone 'America/Bogota')::date, 'transporte', 'Domicilio de ' || v_tipo || ' del pedido #' || pe.numero || ' (envío #' || v_num || ')',
            v_dom, 'efectivo', '{}', auth.uid(), public.mi_nombre());
  end if;
  return v_num;
end $function$;
revoke execute on function public.crear_envio_devolucion(bigint, numeric, numeric, jsonb) from public, anon;
grant execute on function public.crear_envio_devolucion(bigint, numeric, numeric, jsonb) to authenticated;

-- devoluciones_lista y garantias_pendientes: también el envío (número, estado, cobro y domicilio)
do $$
declare v text;
begin
  v := replace(pg_get_functiondef('public.devoluciones_lista(date,date)'::regprocedure), chr(13), '');
  if position('envio_numero' in v) = 0 then
    v := replace(v, '''garantia_detalle'', dv.garantia_detalle,', '''garantia_detalle'', dv.garantia_detalle,
        ''envio_pedido_id'', dv.envio_pedido_id, ''envio_numero'', (select x.numero from pedidos x where x.id = dv.envio_pedido_id),
        ''envio_estado'', (select case when x.estado = ''pendiente'' and x.alistado_at is not null then ''alistado'' else x.estado::text end from pedidos x where x.id = dv.envio_pedido_id),
        ''envio_total'', (select x.total from pedidos x where x.id = dv.envio_pedido_id),');
    if position('envio_numero' in v) = 0 then raise exception 'No se pudo cambiar devoluciones_lista'; end if;
    execute v;
  end if;
  v := replace(pg_get_functiondef('public.garantias_pendientes()'::regprocedure), chr(13), '');
  if position('envio_numero' in v) = 0 then
    v := replace(v, '''domicilio'', dv.domicilio,', '''domicilio'', dv.domicilio, ''envio_pedido_id'', dv.envio_pedido_id,
      ''envio_numero'', (select x.numero from public.pedidos x where x.id = dv.envio_pedido_id),
      ''envio_estado'', (select case when x.estado = ''pendiente'' and x.alistado_at is not null then ''alistado'' else x.estado::text end from public.pedidos x where x.id = dv.envio_pedido_id),');
    if position('envio_numero' in v) = 0 then raise exception 'No se pudo cambiar garantias_pendientes'; end if;
    execute v;
  end if;
end $$;

-- ============================================================================
--  El domicilio lo puede pagar el cliente (p_detalle->>'paga_cliente' = true):
--  se suma a lo que cobra el domiciliario (total) y NO va a Gastos ni al domicilio
--  de la devolución. En el cuadre: cobra deducible + domicilio, se le paga el domicilio.
-- ============================================================================
create or replace function public.crear_envio_devolucion(p_devolucion bigint, p_domicilio numeric, p_cobrar numeric, p_detalle jsonb)
returns bigint language plpgsql security definer set search_path to '' as $function$
declare d public.devoluciones; pe public.pedidos; v_id uuid; v_num bigint; v_dom numeric := greatest(round(coalesce(p_domicilio, 0)), 0);
  v_cobrar numeric := greatest(round(coalesce(p_cobrar, 0)), 0); v_tipo text;
  v_paga_cliente boolean := coalesce((p_detalle->>'paga_cliente')::boolean, false);
begin
  if not public.puede_devoluciones() then raise exception 'Sin permiso'; end if;
  select * into d from public.devoluciones where id = p_devolucion for update;
  if not found then raise exception 'No existe'; end if;
  if d.envio_pedido_id is not null and exists (select 1 from public.pedidos where id = d.envio_pedido_id and estado not in ('entregado', 'cancelado')) then
    raise exception 'Ya tiene un envío en curso';
  end if;
  select * into pe from public.pedidos where id = d.pedido_id;
  v_tipo := case d.tipo when 'cambio' then 'cambio' when 'garantia' then 'garantía' else 'devolución' end;
  insert into public.pedidos (vendedor_id, estado, alistado_at, alistado_por, cliente_nombre, cliente_telefono, direccion, barrio, observaciones,
                              valor_domicilio, total, comision, canal, registrado_por, servicio, servicio_detalle, devolucion_id)
  values (pe.vendedor_id, 'pendiente', now(), auth.uid(), pe.cliente_nombre, pe.cliente_telefono, pe.direccion, pe.barrio,
          left(initcap(v_tipo) || ' del pedido #' || pe.numero || case when v_paga_cliente and v_dom > 0 then ' · domicilio lo paga el cliente' else '' end
               || coalesce(' · ' || nullif(p_detalle->>'nota', ''), ''), 300),
          v_dom, v_cobrar + case when v_paga_cliente then v_dom else 0 end, 0, 'domicilio', auth.uid(), d.tipo, coalesce(p_detalle, '{}'::jsonb), d.id)
  returning id, numero into v_id, v_num;
  update public.devoluciones set envio_pedido_id = v_id, domicilio = domicilio + case when v_paga_cliente then 0 else v_dom end where id = d.id;
  if v_dom > 0 and not v_paga_cliente then
    insert into public.gastos (fecha, categoria, descripcion, valor, metodo, comprobantes, creado_por, creado_por_nombre)
    values ((now() at time zone 'America/Bogota')::date, 'transporte', 'Domicilio de ' || v_tipo || ' del pedido #' || pe.numero || ' (envío #' || v_num || ')',
            v_dom, 'efectivo', '{}', auth.uid(), public.mi_nombre());
  end if;
  return v_num;
end $function$;
