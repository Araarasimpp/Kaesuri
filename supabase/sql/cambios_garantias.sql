-- ============================================================================
--  Variedades JYB · Cambios y garantías (como en Jasta)
--  YA APLICADO en Supabase (proyecto Kaesuri); se guarda como registro.
--
--  * Sin devoluciones de dinero: solo cambios y garantías.
--  * Domicilio de un cambio o garantía: lo paga el negocio y queda en Gastos
--    (categoría transporte, "Domicilio de cambio/garantía del pedido #…").
--  * Garantía: estados (Recibida, En arreglo con …, Esperando repuesto, Lista
--    para entregar, En camino, Entregada, No tiene arreglo) con historial.
--    Entregada = resuelta.
--  * Todos los días a la 1 p. m., si hay garantías sin resolver, aviso a admin
--    y despachadores (y franja arriba en la app).
--  * Cambio por otro producto: la comisión del vendedor queda por el producto
--    nuevo (ajuste en su próximo pago, para arriba o para abajo).
-- ============================================================================

alter table public.devoluciones
  add column if not exists domicilio numeric not null default 0,
  add column if not exists domicilio_gasto_id bigint,
  add column if not exists garantia_estado text,
  add column if not exists garantia_detalle text;

create table if not exists public.garantia_estados (
  id bigserial primary key,
  devolucion_id bigint not null references public.devoluciones(id) on delete cascade,
  estado text not null,
  detalle text,
  autor text,
  created_at timestamptz not null default now()
);
alter table public.garantia_estados enable row level security;
create index if not exists garantia_estados_dev on public.garantia_estados (devolucion_id, created_at);

create or replace function privado.estado_garantia(p text)
returns text language sql immutable set search_path to '' as $function$
  select case p
    when 'recibida' then 'Recibida en la tienda'
    when 'en_arreglo' then 'En arreglo'
    when 'esperando_repuesto' then 'Esperando repuesto'
    when 'lista' then 'Lista para entregar'
    when 'en_camino' then 'En camino al cliente'
    when 'entregada' then 'Entregada al cliente'
    when 'sin_arreglo' then 'No tiene arreglo'
    else coalesce(p, 'Recibida en la tienda') end
$function$;

-- Estado de una garantía (con detalle: "con el técnico Carlos", "le falta el cargador"…)
create or replace function public.garantia_estado(p_id bigint, p_estado text, p_detalle text)
returns void language plpgsql security definer set search_path to '' as $function$
declare d public.devoluciones; v_det text := nullif(left(trim(coalesce(p_detalle, '')), 200), '');
begin
  if not public.puede_devoluciones() then raise exception 'Sin permiso'; end if;
  if p_estado not in ('recibida', 'en_arreglo', 'esperando_repuesto', 'lista', 'en_camino', 'entregada', 'sin_arreglo') then
    raise exception 'Estado inválido';
  end if;
  if p_estado = 'en_arreglo' and v_det is null then raise exception 'Escribe con quién está en arreglo'; end if;
  select * into d from public.devoluciones where id = p_id for update;
  if not found or d.tipo <> 'garantia' then raise exception 'Esa garantía no existe'; end if;
  update public.devoluciones set garantia_estado = p_estado, garantia_detalle = v_det,
      tecnico = case when p_estado = 'en_arreglo' then v_det else tecnico end,
      tecnico_fecha = case when p_estado = 'en_arreglo' then coalesce(tecnico_fecha, (now() at time zone 'America/Bogota')::date) else tecnico_fecha end,
      resuelta_at = case when p_estado = 'entregada' then coalesce(resuelta_at, now()) else null end
   where id = d.id;
  insert into public.garantia_estados (devolucion_id, estado, detalle, autor) values (d.id, p_estado, v_det, public.mi_nombre());
end $function$;
revoke execute on function public.garantia_estado(bigint, text, text) from public, anon;
grant execute on function public.garantia_estado(bigint, text, text) to authenticated;

create or replace function public.garantia_historial(p_id bigint)
returns jsonb language plpgsql stable security definer set search_path to '' as $function$
begin
  if not public.puede_devoluciones() then raise exception 'Sin permiso'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('estado', privado.estado_garantia(e.estado), 'detalle', e.detalle, 'autor', e.autor, 'fecha', e.created_at)
    order by e.created_at desc) from public.garantia_estados e where e.devolucion_id = p_id), '[]'::jsonb);
end $function$;
revoke execute on function public.garantia_historial(bigint) from public, anon;
grant execute on function public.garantia_historial(bigint) to authenticated;

-- Domicilio de un cambio o garantía: lo paga el negocio y queda como gasto (transporte)
create or replace function public.devolucion_domicilio(p_id bigint, p_valor numeric)
returns void language plpgsql security definer set search_path to '' as $function$
declare d public.devoluciones; v numeric := greatest(round(coalesce(p_valor, 0)), 0); v_tipo text; v_num bigint; v_gasto bigint;
begin
  if not public.puede_devoluciones() then raise exception 'Sin permiso'; end if;
  select * into d from public.devoluciones where id = p_id for update;
  if not found then raise exception 'No existe'; end if;
  select numero into v_num from public.pedidos where id = d.pedido_id;
  v_tipo := case d.tipo when 'cambio' then 'cambio' when 'garantia' then 'garantía' else 'devolución' end;
  if d.domicilio_gasto_id is not null and exists (select 1 from public.gastos where id = d.domicilio_gasto_id and not anulado) then
    if v = 0 then
      update public.gastos set anulado = true where id = d.domicilio_gasto_id;
      update public.devoluciones set domicilio = 0, domicilio_gasto_id = null where id = d.id;
    else
      update public.gastos set valor = v where id = d.domicilio_gasto_id;
      update public.devoluciones set domicilio = v where id = d.id;
    end if;
  elsif v > 0 then
    insert into public.gastos (fecha, categoria, descripcion, valor, metodo, comprobantes, creado_por, creado_por_nombre)
    values ((now() at time zone 'America/Bogota')::date, 'transporte', 'Domicilio de ' || v_tipo || ' del pedido #' || v_num, v, 'efectivo', '{}',
            auth.uid(), public.mi_nombre())
    returning id into v_gasto;
    update public.devoluciones set domicilio = v, domicilio_gasto_id = v_gasto where id = d.id;
  else
    update public.devoluciones set domicilio = 0, domicilio_gasto_id = null where id = d.id;
  end if;
end $function$;
revoke execute on function public.devolucion_domicilio(bigint, numeric) from public, anon;
grant execute on function public.devolucion_domicilio(bigint, numeric) to authenticated;

-- Garantías sin resolver (todas las fechas): para la franja de aviso y la lista de arriba en Cambios y garantías
create or replace function public.garantias_pendientes()
returns jsonb language plpgsql stable security definer set search_path to '' as $function$
begin
  if not public.puede_devoluciones() then return jsonb_build_object('n', 0, 'lista', '[]'::jsonb); end if;
  return (select jsonb_build_object('n', count(*), 'lista', coalesce(jsonb_agg(jsonb_build_object(
      'id', dv.id, 'pedido_id', dv.pedido_id, 'numero', pe.numero, 'cliente', pe.cliente_nombre, 'cliente_telefono', pe.cliente_telefono,
      'direccion', pe.direccion, 'barrio', pe.barrio, 'estado', coalesce(dv.garantia_estado, 'recibida'),
      'estado_texto', privado.estado_garantia(dv.garantia_estado), 'detalle', dv.garantia_detalle, 'nota', dv.nota, 'fecha', dv.created_at,
      'domicilio', dv.domicilio,
      'items', (select jsonb_agg(jsonb_build_object('nombre', di.nombre, 'cantidad', di.cantidad) order by di.id) from public.devolucion_items di where di.devolucion_id = dv.id))
      order by dv.created_at), '[]'::jsonb))
    from public.devoluciones dv join public.pedidos pe on pe.id = dv.pedido_id
    where dv.tipo = 'garantia' and dv.resuelta_at is null);
end $function$;
revoke execute on function public.garantias_pendientes() from public, anon;
grant execute on function public.garantias_pendientes() to authenticated;

-- Aviso diario a la 1 p. m. (18:00 UTC) si hay garantías sin resolver: a admin y despachadores
create or replace function privado.recordar_garantias()
returns void language plpgsql security definer set search_path to '' as $function$
declare v_n int; v_lista text; u record;
begin
  select count(*), string_agg('#' || pe.numero || ' ' || pe.cliente_nombre || ' (' || lower(privado.estado_garantia(dv.garantia_estado)) || ')', ', ' order by dv.created_at)
    into v_n, v_lista
  from public.devoluciones dv join public.pedidos pe on pe.id = dv.pedido_id
  where dv.tipo = 'garantia' and dv.resuelta_at is null;
  if v_n > 0 then
    for u in select id from public.profiles where coalesce(activo, true) and roles && array['admin', 'despachador']::public.user_role[] loop
      perform public.notificar(u.id, 'garantia',
        case when v_n = 1 then 'Tienes 1 garantía pendiente' else 'Tienes ' || v_n || ' garantías pendientes' end,
        left(v_lista, 300), 'devoluciones');
    end loop;
  end if;
end $function$;
revoke all on function privado.recordar_garantias() from public, anon, authenticated;
do $$ begin
  if not exists (select 1 from cron.job where jobname = 'recordar-garantias') then
    perform cron.schedule('recordar-garantias', '0 18 * * *', 'select privado.recordar_garantias()');
  end if;
end $$;

-- Las garantías nuevas arrancan en "Recibida" con su primer paso en el historial
create or replace function privado.garantia_inicial()
returns trigger language plpgsql security definer set search_path to '' as $function$
begin
  if new.tipo = 'garantia' then
    new.garantia_estado := coalesce(new.garantia_estado, 'recibida');
  end if;
  return new;
end $function$;
create or replace function privado.garantia_inicial_historial()
returns trigger language plpgsql security definer set search_path to '' as $function$
begin
  if new.tipo = 'garantia' then
    insert into public.garantia_estados (devolucion_id, estado, detalle, autor) values (new.id, 'recibida', null, new.creado_por_nombre);
  end if;
  return new;
end $function$;
create or replace trigger trg_garantia_inicial before insert on public.devoluciones for each row execute function privado.garantia_inicial();
create or replace trigger trg_garantia_inicial_historial after insert on public.devoluciones for each row execute function privado.garantia_inicial_historial();

-- registrar_devolucion: ya no se registran devoluciones de dinero ("En el negocio no se devuelve plata").
-- registrar_cambio_otro: la comisión queda por el producto nuevo (comision_descuento = comisión de lo
--   devuelto − comisión del nuevo; negativo = se le suma) y el mensaje pide uno de igual o más valor.
-- descuentos_por_liquidar: toma los ajustes en los dos sentidos (<> 0) y los nombra "Cambio por …".
-- devoluciones_lista: estado de la garantía, domicilio y datos del cliente (para el rótulo).
-- (Se cambiaron con replace sobre su definición; ver abajo.)
do $$
declare v text;
begin
  v := replace(pg_get_functiondef('public.registrar_devolucion(uuid,jsonb,text,text,text,boolean,numeric,text,boolean,text,text[])'::regprocedure), chr(13), '');
  if position('no se devuelve plata' in v) = 0 then
    v := replace(v, '  if p_tipo not in (''devolucion'', ''cambio'', ''garantia'') then raise exception ''Tipo inválido''; end if;',
      '  if p_tipo not in (''devolucion'', ''cambio'', ''garantia'') then raise exception ''Tipo inválido''; end if;
  if p_tipo = ''devolucion'' then raise exception ''En el negocio no se devuelve plata: registra un cambio o una garantía''; end if;');
    if position('no se devuelve plata' in v) = 0 then raise exception 'No se pudo cambiar registrar_devolucion'; end if;
    execute v;
  end if;

  v := replace(pg_get_functiondef('public.registrar_cambio_otro(uuid,jsonb,text,text,uuid,integer,text,text,text[])'::regprocedure), chr(13), '');
  if position('v_com_dev' in v) = 0 then
    v := replace(v, 'v_caja boolean := false; v_num bigint;', 'v_caja boolean := false; v_num bigint; v_com_dev numeric; v_com_nuevo numeric; v_vend uuid;');
    v := replace(v, ': para eso usa Devolución'', ', ': escoge uno de igual o más valor'', ');
    v := replace(v, '  select numero into v_num from pedidos where id = p_pedido;',
      '  select numero, vendedor_id into v_num, v_vend from pedidos where id = p_pedido;
  select coalesce(sum(greatest(precio_venta - precio_base, 0) * cantidad), 0) into v_com_dev from devolucion_items where devolucion_id = v_id;');
    v := replace(v, '  return jsonb_build_object(''id'', v_id,',
      '  -- La comisión del vendedor queda por el producto nuevo (ajuste en su próximo pago)
  v_com_nuevo := greatest(coalesce(pr.precio_sugerido, 0) - coalesce(pr.precio_base, 0), 0) * v_cant;
  if v_vend is not null and v_com_dev <> v_com_nuevo then
    update devoluciones set comision_descuento = v_com_dev - v_com_nuevo where id = v_id;
    perform public.notificar(v_vend, ''devolucion'', ''Cambio en el pedido #'' || v_num,
      ''Lo cambiaron por '' || v_cant || '' '' || pr.nombre || '' · tu comisión pasa de '' || public.fmt_pesos(v_com_dev) || '' a '' || public.fmt_pesos(v_com_nuevo)
        || '' (ajuste en tu próximo pago)'', ''comisiones'');
  end if;
  return jsonb_build_object(''id'', v_id,');
    if position('v_com_nuevo :=' in v) = 0 or position('into v_com_dev' in v) = 0 or position('igual o más valor' in v) = 0 then
      raise exception 'No se pudo cambiar registrar_cambio_otro';
    end if;
    execute v;
  end if;

  v := replace(pg_get_functiondef('public.descuentos_por_liquidar(uuid)'::regprocedure), chr(13), '');
  if position('comision_descuento <> 0' in v) = 0 then
    v := replace(v, '''Devolución · '' || coalesce(', 'case when d.nuevo_nombre is not null then ''Cambio por '' || d.nuevo_cantidad || '' '' || d.nuevo_nombre || '' · devolvió '' else ''Devolución · '' end || coalesce(');
    v := replace(v, 'where d.comision_descuento > 0', 'where d.comision_descuento <> 0');
    if position('comision_descuento <> 0' in v) = 0 or position('Cambio por' in v) = 0 then raise exception 'No se pudo cambiar descuentos_por_liquidar'; end if;
    execute v;
  end if;

  v := replace(pg_get_functiondef('public.liquidacion_pedidos(uuid,bigint)'::regprocedure), chr(13), '');
  if position('''Devolución'', 0::numeric, -d.comision_descuento' in v) > 0 then
    v := replace(v, '''Devolución'', 0::numeric, -d.comision_descuento', 'case when d.nuevo_nombre is not null then ''Cambio'' else ''Devolución'' end, 0::numeric, -d.comision_descuento');
    execute v;
  end if;

  v := replace(pg_get_functiondef('public.devoluciones_lista(date,date)'::regprocedure), chr(13), '');
  if position('garantia_estado' in v) = 0 then
    v := replace(v, '''resuelta'', dv.resuelta_at is not null,', '''resuelta'', dv.resuelta_at is not null,
        ''garantia_estado'', coalesce(dv.garantia_estado, ''recibida''), ''garantia_estado_texto'', privado.estado_garantia(dv.garantia_estado),
        ''garantia_detalle'', dv.garantia_detalle, ''domicilio'', dv.domicilio, ''cliente_telefono'', pe.cliente_telefono,
        ''direccion'', pe.direccion, ''barrio'', pe.barrio,');
    if position('garantia_estado' in v) = 0 then raise exception 'No se pudo cambiar devoluciones_lista'; end if;
    execute v;
  end if;
end $$;
