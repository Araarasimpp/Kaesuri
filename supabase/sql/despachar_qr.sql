-- ============================================================================
--  Variedades JYB · Despachar con QR desde la app (como en Jasta)
--  YA APLICADO en Supabase (proyecto Kaesuri); se guarda como registro.
--
--  Quien despacha (admin o despachador) elige el domiciliario en la app y escanea
--  el QR de cada rótulo con la cámara. Mismas reglas que jasta_asignar / el bot de
--  Telegram: el pedido pasa a En ruta con ese domiciliario y la hora de asignación
--  (asignado_at, la pone trg_asignado_at) es la del escaneo, así la ruta queda en el
--  orden del escaneo.
--
--  Los rótulos de Jasta ("JASTA-…") se asignan por el puente de Jasta (kaesuri-puente),
--  que le pide aquí el correo del domiciliario con despacho_domiciliario (y así también
--  comprueba que quien llama puede despachar). Ver supabase/jasta/.
-- ============================================================================

-- Asignar un pedido escaneado al domiciliario
create or replace function public.despachar_qr(p_dom uuid, p_numero bigint)
returns jsonb
language plpgsql
volatile
security definer
set search_path to ''
as $function$
declare v_dom_nombre text; p public.pedidos; v_antes text; v_orden int; v_txt text; v_ok boolean := false;
begin
  if not public.tiene_rol('admin'::public.user_role, 'despachador'::public.user_role) then
    raise exception 'Solo quien despacha puede asignar pedidos';
  end if;
  select nombre into v_dom_nombre from public.profiles
   where id = p_dom and coalesce(activo, true) and 'domiciliario' = any(roles);
  if v_dom_nombre is null then raise exception 'Ese domiciliario no existe o está inactivo'; end if;

  select * into p from public.pedidos where numero = p_numero for update;
  if not found then v_txt := 'No encontré el pedido #' || coalesce(p_numero::text, '?') || '.';
  elsif p.canal = 'local' then v_txt := 'El #' || p.numero || ' es una venta del local.';
  elsif p.estado in ('entregado', 'cancelado') then v_txt := 'El pedido #' || p.numero || ' ya está ' || p.estado::text || '.';
  elsif p.cuadre_id is not null then v_txt := 'El pedido #' || p.numero || ' ya está en un cuadre.';
  elsif p.estado = 'en_ruta' and p.domiciliario_id = p_dom then
    v_txt := 'El #' || p.numero || ' ya estaba en ruta con ' || v_dom_nombre || '.';
    return jsonb_build_object('ok', false, 'repetido', true, 'texto', v_txt);
  else
    v_antes := case when p.domiciliario_id is not null and p.domiciliario_id <> p_dom
                    then (select nombre from public.profiles where id = p.domiciliario_id) end;
    update public.pedidos set estado = 'en_ruta', domiciliario_id = p_dom where id = p.id;
    select count(*) into v_orden from public.pedidos where estado = 'en_ruta' and domiciliario_id = p_dom;
    v_ok := true;
    v_txt := '#' || p.numero || ' → ' || v_dom_nombre || ' (' || v_orden || '.º en ruta) · ' || p.cliente_nombre || coalesce(', ' || p.barrio, '')
      || case when v_antes is not null then E'\n(se le quitó a ' || v_antes || ')' else '' end;
  end if;
  return jsonb_build_object('ok', v_ok, 'texto', v_txt);
end $function$;

-- Quitar de la ruta un pedido escaneado por error: vuelve a pendientes sin domiciliario
create or replace function public.quitar_de_ruta(p_dom uuid, p_numero bigint)
returns jsonb
language plpgsql
volatile
security definer
set search_path to ''
as $function$
declare v_dom_nombre text; p public.pedidos;
begin
  if not public.tiene_rol('admin'::public.user_role, 'despachador'::public.user_role) then
    raise exception 'Solo quien despacha puede quitar pedidos de la ruta';
  end if;
  select nombre into v_dom_nombre from public.profiles where id = p_dom;
  select * into p from public.pedidos where numero = p_numero for update;
  if not found then return jsonb_build_object('ok', false, 'texto', 'No encontré el pedido #' || p_numero || '.'); end if;
  if p.estado <> 'en_ruta' or p.domiciliario_id is distinct from p_dom then
    return jsonb_build_object('ok', false, 'texto', 'El #' || p.numero || ' ya no está en la ruta de este domiciliario.');
  end if;
  update public.pedidos set estado = 'pendiente', domiciliario_id = null, asignado_at = null where id = p.id;
  return jsonb_build_object('ok', true, 'texto', 'Se quitó el #' || p.numero || ' de la ruta de ' || coalesce(v_dom_nombre, '?') || '. Volvió a pendientes.');
end $function$;

-- Nuevo orden de la ruta (arrastrado en Despachar): nueva hora de asignación de cada pedido.
-- trg_asignado_at no la pisa porque no cambian ni el estado ni el domiciliario.
create or replace function public.ordenar_ruta(p_dom uuid, p_items jsonb)
returns int
language plpgsql
volatile
security definer
set search_path to ''
as $function$
declare it jsonb; v_n int := 0;
begin
  if not public.tiene_rol('admin'::public.user_role, 'despachador'::public.user_role) then
    raise exception 'Solo quien despacha puede ordenar la ruta';
  end if;
  for it in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    update public.pedidos set asignado_at = (it->>'at')::timestamptz
     where numero = (it->>'numero')::bigint and domiciliario_id = p_dom and estado = 'en_ruta';
    if found then v_n := v_n + 1; end if;
  end loop;
  return v_n;
end $function$;

-- Correo del domiciliario y nombre de quien despacha, para que el puente de Jasta busque
-- allá al mensajero con ese correo (solo quien despacha)
create or replace function public.despacho_domiciliario(p_dom uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare v_email text; v_desp text;
begin
  select nombre into v_desp from public.profiles
   where id = auth.uid() and coalesce(activo, true) and roles && array['admin', 'despachador']::public.user_role[];
  if v_desp is null then raise exception 'Solo quien despacha puede asignar pedidos'; end if;
  select email into v_email from public.profiles where id = p_dom and coalesce(activo, true) and 'domiciliario' = any(roles);
  if v_email is null then raise exception 'Ese domiciliario no existe o está inactivo'; end if;
  return jsonb_build_object('email', v_email, 'despachador', v_desp);
end $function$;

revoke all on function public.despachar_qr(uuid, bigint) from public, anon;
revoke all on function public.quitar_de_ruta(uuid, bigint) from public, anon;
revoke all on function public.ordenar_ruta(uuid, jsonb) from public, anon;
revoke all on function public.despacho_domiciliario(uuid) from public, anon;
grant execute on function public.despachar_qr(uuid, bigint) to authenticated;
grant execute on function public.quitar_de_ruta(uuid, bigint) to authenticated;
grant execute on function public.ordenar_ruta(uuid, jsonb) to authenticated;
grant execute on function public.despacho_domiciliario(uuid) to authenticated;
