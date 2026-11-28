-- ============================================================================
--  Jasta · Despachar pedidos de Jasta desde la app de Variedades JYB (Kaesuri)
--  YA APLICADO en Supabase (proyecto Jasta); se guarda aquí como registro porque
--  lo usa la app de Kaesuri (es el espejo de jasta_asignar/jasta_quitar/jasta_ordenar,
--  que Jasta usa para despachar rótulos de Variedades JYB).
--
--  En Despachar de Kaesuri, quien despacha escanea rótulos de los dos negocios. Los de
--  Jasta ("JASTA-…") llegan al puente kaesuri-puente (acciones asignar, quitar, ordenar
--  y ruta_de), que primero comprueba en Kaesuri que quien llama puede despachar
--  (despacho_domiciliario) y trae el correo del domiciliario. Aquí se busca el mensajero
--  de Jasta con ese correo y se aplica la misma regla que despachar_por_qr.
--
--  Solo las llama el puente con la llave de servicio (mismo permiso que las demás kaesuri_*).
-- ============================================================================

-- Mensajero activo de Jasta con ese correo (sin cambiar la sesión)
create or replace function public.kaesuri_mensajero_id(p_email text)
returns bigint
language sql
stable
security definer
set search_path to ''
as $function$
  select id from public.usuarios
   where lower(email) = lower(trim(p_email)) and activo and 'mensajero' = any (roles)
   limit 1;
$function$;

-- Asignar un rótulo de Jasta escaneado en Kaesuri
create or replace function public.kaesuri_asignar(p_email_mens text, p_pedido bigint, p_desp text)
returns jsonb
language plpgsql
volatile
security definer
set search_path to ''
as $function$
declare v_men bigint := public.kaesuri_mensajero_id(p_email_mens); v_mens_nombre text; p public.pedidos;
        v_antes text; v_orden int; v_txt text; v_ok boolean := false;
        v_autor text := coalesce(nullif(trim(p_desp), ''), 'Variedades JYB') || ' (Variedades JYB)';
begin
  if v_men is null then
    return jsonb_build_object('ok', false, 'texto', 'Este domiciliario no está como mensajero en Jasta (debe tener el mismo correo en las dos apps).');
  end if;
  select nombre into v_mens_nombre from public.usuarios where id = v_men;

  select * into p from public.pedidos where id = p_pedido for update;
  if not found then v_txt := 'No encontré el pedido Jasta #' || coalesce(p_pedido::text, '?') || '.';
  elsif p.estado in ('entregado', 'cancelado') then v_txt := 'El pedido Jasta #' || p.id || ' ya está ' || lower(public.estado_label(p.estado)) || '.';
  elsif p.estado = 'despachado' and p.mensajero_id = v_men then
    v_txt := 'El Jasta #' || p.id || ' ya estaba en ruta con ' || v_mens_nombre || '.';
    return jsonb_build_object('ok', false, 'repetido', true, 'texto', v_txt);
  else
    v_antes := case when p.estado = 'despachado' and p.mensajero_id is not null and p.mensajero_id <> v_men
                    then (select nombre from public.usuarios where id = p.mensajero_id) end;
    update public.pedidos set estado = 'despachado', mensajero_id = v_men, asignado_at = clock_timestamp(), updated_at = now() where id = p.id;
    insert into public.pedido_notas (pedido_id, autor, nota) values (p.id, v_autor,
      'Estado: ' || public.estado_label(p.estado) || ' → ' || public.estado_label('despachado') || ' (mensajero: ' || v_mens_nombre || ') · con QR desde Variedades JYB'
      || case when v_antes is not null then ', antes lo tenía ' || v_antes else '' end);
    select count(*) into v_orden from public.pedidos where estado = 'despachado' and mensajero_id = v_men;
    v_ok := true;
    v_txt := 'Jasta #' || p.id || ' → ' || v_mens_nombre || ' (' || v_orden || '.º en ruta de Jasta) · ' || p.cliente_nombre || coalesce(', ' || p.barrio, '')
      || case when v_antes is not null then E'\n(se le quitó a ' || v_antes || ')' else '' end;
  end if;
  return jsonb_build_object('ok', v_ok, 'texto', v_txt);
end $function$;

-- Quitar de la ruta un rótulo de Jasta escaneado por error: vuelve a Alistados sin mensajero
create or replace function public.kaesuri_quitar(p_email_mens text, p_pedido bigint, p_desp text)
returns jsonb
language plpgsql
volatile
security definer
set search_path to ''
as $function$
declare v_men bigint := public.kaesuri_mensajero_id(p_email_mens); v_mens_nombre text; p public.pedidos;
        v_autor text := coalesce(nullif(trim(p_desp), ''), 'Variedades JYB') || ' (Variedades JYB)';
begin
  if v_men is null then
    return jsonb_build_object('ok', false, 'texto', 'Este domiciliario no está como mensajero en Jasta.');
  end if;
  select nombre into v_mens_nombre from public.usuarios where id = v_men;
  select * into p from public.pedidos where id = p_pedido for update;
  if not found then return jsonb_build_object('ok', false, 'texto', 'No encontré el pedido Jasta #' || p_pedido || '.'); end if;
  if p.estado <> 'despachado' or p.mensajero_id is distinct from v_men then
    return jsonb_build_object('ok', false, 'texto', 'El Jasta #' || p.id || ' ya no está en la ruta de este mensajero.');
  end if;
  update public.pedidos set estado = 'alistado', mensajero_id = null, asignado_at = null, updated_at = now() where id = p.id;
  insert into public.pedido_notas (pedido_id, autor, nota) values (p.id, v_autor,
    'Estado: ' || public.estado_label('despachado') || ' → ' || public.estado_label('alistado') || ' (se quitó de la ruta de ' || coalesce(v_mens_nombre, '?') || ') · desde Variedades JYB');
  return jsonb_build_object('ok', true, 'texto', 'Se quitó el Jasta #' || p.id || ' de la ruta de ' || coalesce(v_mens_nombre, '?') || '. Quedó en Alistados de Jasta.');
end $function$;

-- Nuevo orden de la ruta de Jasta (arrastrado en Despachar de Kaesuri)
create or replace function public.kaesuri_ordenar(p_email_mens text, p_items jsonb)
returns int
language plpgsql
volatile
security definer
set search_path to ''
as $function$
declare v_men bigint := public.kaesuri_mensajero_id(p_email_mens); it jsonb; v_n int := 0;
begin
  if v_men is null then return 0; end if;
  for it in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    update public.pedidos set asignado_at = (it->>'at')::timestamptz, updated_at = now()
     where id = (it->>'id')::bigint and mensajero_id = v_men and estado = 'despachado';
    if found then v_n := v_n + 1; end if;
  end loop;
  return v_n;
end $function$;

-- Lo que lleva en ruta ese mensajero en Jasta (para la pantalla de Despachar de Kaesuri)
create or replace function public.kaesuri_ruta_de(p_email_mens text)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare v_men bigint := public.kaesuri_mensajero_id(p_email_mens);
begin
  if v_men is null then return jsonb_build_object('vinculado', false, 'en_ruta', '[]'::jsonb); end if;
  return jsonb_build_object('vinculado', true, 'en_ruta', coalesce((
    select jsonb_agg(jsonb_build_object('id', p.id, 'cliente_nombre', p.cliente_nombre, 'barrio', p.barrio,
                                        'asignado_at', p.asignado_at) order by p.asignado_at nulls first, p.id)
      from public.pedidos p where p.mensajero_id = v_men and p.estado = 'despachado'), '[]'::jsonb));
end $function$;

revoke all on function public.kaesuri_mensajero_id(text) from public, anon, authenticated;
revoke all on function public.kaesuri_asignar(text, bigint, text) from public, anon, authenticated;
revoke all on function public.kaesuri_quitar(text, bigint, text) from public, anon, authenticated;
revoke all on function public.kaesuri_ordenar(text, jsonb) from public, anon, authenticated;
revoke all on function public.kaesuri_ruta_de(text) from public, anon, authenticated;
grant execute on function public.kaesuri_mensajero_id(text) to service_role;
grant execute on function public.kaesuri_asignar(text, bigint, text) to service_role;
grant execute on function public.kaesuri_quitar(text, bigint, text) to service_role;
grant execute on function public.kaesuri_ordenar(text, jsonb) to service_role;
grant execute on function public.kaesuri_ruta_de(text) to service_role;
