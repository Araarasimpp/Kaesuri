-- ============================================================================
--  Variedades JYB · IA con Gemini (como en Jasta)
--  YA APLICADO en Supabase (proyecto Kaesuri); se guarda como registro.
--
--  La IA corre en la función ia-kaesuri del proyecto de Jasta, con la misma llave de
--  Gemini de Jasta (la del Vault de Jasta: no se copia a este proyecto). Esa función
--  valida la sesión de Kaesuri y el rol de quien llama, y para "Pregúntale" pide aquí
--  los datos del negocio con contexto_ia() usando la sesión de quien pregunta (solo admin).
--  Copia de la función en supabase/jasta/ia-kaesuri.ts.
-- ============================================================================

create or replace function public.contexto_ia()
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_hoy date := (now() at time zone 'America/Bogota')::date;
  v_mes date := date_trunc('month', v_hoy)::date;
  v_ant date := (v_mes - interval '1 month')::date;
  v_lun date := v_hoy - ((extract(isodow from v_hoy)::int + 6) % 7);
  d timestamptz := (v_mes::text || ' 00:00 America/Bogota')::timestamptz;
  da timestamptz := (v_ant::text || ' 00:00 America/Bogota')::timestamptz;
begin
  if not public.tiene_rol('admin'::public.user_role) then raise exception 'Sin permiso'; end if;
  return jsonb_build_object(
    'hoy', v_hoy,
    'nota', 'Ventas = total menos domicilio de los pedidos entregados, por el día en que se subió el pedido. Ganancia = (precio base − costo) × cantidad. Comisión = ganancia del vendedor. Montos en pesos colombianos. Para comparar el mes en curso con el pasado usa mes_pasado_mismos_dias (mismos días), no el mes pasado completo.',
    'hoy_cifras', privado.cifras_periodo(v_hoy, v_hoy),
    'semana_lunes_a_hoy', privado.cifras_periodo(v_lun, v_hoy),
    'este_mes', privado.cifras_periodo(v_mes, v_hoy),
    'mes_pasado', privado.cifras_periodo(v_ant, v_mes - 1),
    'mes_pasado_mismos_dias', privado.cifras_periodo(v_ant, least(v_ant + (v_hoy - v_mes), v_mes - 1)),
    'ultimos_6_meses', (select jsonb_agg(jsonb_build_object('mes', to_char(m, 'YYYY-MM'), 'cifras', privado.cifras_periodo(m::date, least((m + interval '1 month - 1 day')::date, v_hoy))) order by m)
      from generate_series(v_mes - interval '5 months', v_mes, interval '1 month') m),
    'vendedores_este_mes', (select jsonb_agg(x order by (x->>'ventas')::numeric desc) from (
      select jsonb_build_object('nombre', u.nombre, 'pedidos', count(*), 'ventas', sum(p.total - p.valor_domicilio), 'comision', sum(p.comision)) x
        from public.pedidos p join public.profiles u on u.id = p.vendedor_id
       where p.estado = 'entregado' and p.created_at >= d group by u.nombre) s),
    'vendedores_mes_pasado', (select jsonb_agg(x) from (
      select jsonb_build_object('nombre', u.nombre, 'pedidos', count(*), 'ventas', sum(p.total - p.valor_domicilio), 'comision', sum(p.comision)) x
        from public.pedidos p join public.profiles u on u.id = p.vendedor_id
       where p.estado = 'entregado' and p.created_at >= da and p.created_at < d group by u.nombre) s),
    'domiciliarios_este_mes', (select jsonb_agg(jsonb_build_object('nombre', s.nombre, 'entregas', s.n)) from (
      select u.nombre, count(*) n from public.pedidos p join public.profiles u on u.id = p.domiciliario_id
       where p.estado = 'entregado' and p.created_at >= d group by 1 order by 2 desc) s),
    'productos_mas_vendidos_este_mes', (select jsonb_agg(jsonb_build_object('producto', s.nombre, 'unidades', s.u, 'ventas', s.t, 'ganancia_tienda', s.g)) from (
      select pr.nombre, sum(i.cantidad) u, sum(i.cantidad * i.precio_unitario) t, sum(i.cantidad * (i.precio_base - coalesce(pr.costo, i.precio_base))) g
        from public.pedido_items i join public.pedidos p on p.id = i.pedido_id join public.productos pr on pr.id = i.producto_id
       where p.estado = 'entregado' and p.created_at >= d group by 1 order by 2 desc limit 20) s),
    'productos_mas_ganancia_este_mes', (select jsonb_agg(jsonb_build_object('producto', s.nombre, 'ganancia_tienda', s.g, 'unidades', s.u)) from (
      select pr.nombre, sum(i.cantidad * (i.precio_base - coalesce(pr.costo, i.precio_base))) g, sum(i.cantidad) u
        from public.pedido_items i join public.pedidos p on p.id = i.pedido_id join public.productos pr on pr.id = i.producto_id
       where p.estado = 'entregado' and p.created_at >= d group by 1 order by 2 desc limit 15) s),
    'stock_bajo', (select jsonb_agg(jsonb_build_object('producto', s.nombre, 'stock', s.stock, 'minimo', s.stock_minimo)) from (
      select nombre, stock, stock_minimo from public.productos
       where activo and (stock <= 0 or stock <= coalesce(stock_minimo, 0)) order by stock limit 30) s),
    'gastos_este_mes_por_categoria', (select jsonb_object_agg(g.categoria, g.t) from (
      select categoria, sum(valor) t from public.gastos where not anulado and fecha >= v_mes group by 1) g),
    'clientes_top_este_mes', (select jsonb_agg(jsonb_build_object('cliente', s.c, 'pedidos', s.n, 'total', s.t)) from (
      select cliente_nombre c, count(*) n, sum(total) t from public.pedidos
       where estado = 'entregado' and created_at >= d group by 1 order by 3 desc limit 10) s),
    'pedidos_activos', jsonb_build_object(
      'pendientes_sin_alistar', (select count(*) from public.pedidos where estado = 'pendiente' and alistado_at is null),
      'alistados', (select count(*) from public.pedidos where estado = 'pendiente' and alistado_at is not null),
      'en_ruta', (select count(*) from public.pedidos where estado = 'en_ruta'))
  );
end $function$;
revoke all on function public.contexto_ia() from public, anon;
grant execute on function public.contexto_ia() to authenticated;

-- Notas de voz del chat: lo que dijo, guardado para no volver a transcribir
alter table public.pedido_mensajes add column if not exists transcripcion text;
create or replace function public.guardar_transcripcion(p_mensaje bigint, p_texto text)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare v_ped uuid;
begin
  select pedido_id into v_ped from public.pedido_mensajes where id = p_mensaje and tipo = 'audio';
  if v_ped is null or not public.participa_en_pedido(v_ped) then raise exception 'Sin permiso'; end if;
  update public.pedido_mensajes set transcripcion = left(trim(p_texto), 4000) where id = p_mensaje;
end $function$;
revoke all on function public.guardar_transcripcion(bigint, text) from public, anon;
grant execute on function public.guardar_transcripcion(bigint, text) to authenticated;

-- Comprobantes de transferencia leídos por la IA (para detectar el mismo comprobante en otro pedido)
create table if not exists public.comprobantes_leidos (
  ruta text primary key,
  pedido_id uuid references public.pedidos(id) on delete cascade,
  valor numeric,
  banco text,
  fecha text,
  referencia text,
  datos jsonb not null default '{}',
  leido_at timestamptz not null default now()
);
alter table public.comprobantes_leidos enable row level security;
create index if not exists comprobantes_leidos_ref on public.comprobantes_leidos (referencia) where referencia is not null;

create or replace function public.registrar_comprobante(p_ruta text, p_pedido uuid, p_datos jsonb)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare v_ref text := nullif(regexp_replace(coalesce(p_datos->>'referencia', ''), '\s', '', 'g'), '');
  v_valor numeric := nullif(regexp_replace(coalesce(p_datos->>'valor', ''), '[^0-9.]', '', 'g'), '')::numeric;
begin
  if not public.tiene_rol('admin'::public.user_role) then raise exception 'Sin permiso'; end if;
  insert into public.comprobantes_leidos (ruta, pedido_id, valor, banco, fecha, referencia, datos)
  values (p_ruta, p_pedido, v_valor, p_datos->>'banco', p_datos->>'fecha', v_ref, coalesce(p_datos, '{}'))
  on conflict (ruta) do update set pedido_id = excluded.pedido_id, valor = excluded.valor, banco = excluded.banco,
    fecha = excluded.fecha, referencia = excluded.referencia, datos = excluded.datos, leido_at = now();
  -- El mismo comprobante (misma referencia) usado en otro pedido: se devuelven los números de esos pedidos
  return jsonb_build_object('repetidos', (select coalesce(jsonb_agg(distinct pe.numero), '[]')
    from public.comprobantes_leidos c join public.pedidos pe on pe.id = c.pedido_id
    where c.ruta <> p_ruta and c.pedido_id is distinct from p_pedido and v_ref is not null and length(v_ref) >= 4 and c.referencia = v_ref));
end $function$;

create or replace function public.comprobantes_leidos_de(p_rutas text[])
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
begin
  if not public.tiene_rol('admin'::public.user_role) then raise exception 'Sin permiso'; end if;
  return (select coalesce(jsonb_object_agg(c.ruta, c.datos || jsonb_build_object('repetidos', (select coalesce(jsonb_agg(distinct pe.numero), '[]')
      from public.comprobantes_leidos o join public.pedidos pe on pe.id = o.pedido_id
     where o.ruta <> c.ruta and o.pedido_id is distinct from c.pedido_id and c.referencia is not null
       and length(c.referencia) >= 4 and o.referencia = c.referencia))), '{}')
    from public.comprobantes_leidos c where c.ruta = any(p_rutas));
end $function$;
revoke all on function public.registrar_comprobante(text, uuid, jsonb) from public, anon;
revoke all on function public.comprobantes_leidos_de(text[]) from public, anon;
grant execute on function public.registrar_comprobante(text, uuid, jsonb) to authenticated;
grant execute on function public.comprobantes_leidos_de(text[]) to authenticated;

-- Pedidos de la tienda: la dirección se ordena con IA al abrir "Pedidos de la tienda" (como en Jasta,
-- donde se hace al entrar el pedido). En la dirección queda solo la vía y la placa; el conjunto, la
-- torre o el apto pasan a las observaciones. Lo que escribió el cliente queda en direccion_original.
alter table public.pedidos_web add column if not exists direccion_original text;

create or replace function public.ordenar_direccion_web(p_id bigint, p_direccion text, p_extra text)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare w public.pedidos_web; v_dir text := left(trim(coalesce(p_direccion, '')), 200); v_extra text := nullif(left(trim(coalesce(p_extra, '')), 200), '');
begin
  select * into w from public.pedidos_web where id = p_id for update;
  if not found then raise exception 'Ese pedido no existe'; end if;
  if not (public.tiene_rol('admin'::public.user_role) or (public.tiene_rol('vendedor'::public.user_role) and w.vendedor_id = auth.uid())) then
    raise exception 'Sin permiso';
  end if;
  -- Solo una vez y solo mientras está por confirmar
  if w.estado <> 'por_confirmar' or w.direccion_original is not null or length(v_dir) <= 4 then return; end if;
  update public.pedidos_web
     set direccion_original = w.direccion,
         direccion = v_dir,
         observaciones = case when v_extra is null or position(lower(v_extra) in lower(coalesce(w.observaciones, ''))) > 0 then w.observaciones
                              else concat_ws(' · ', v_extra, nullif(trim(coalesce(w.observaciones, '')), '')) end
   where id = w.id;
end $function$;
revoke all on function public.ordenar_direccion_web(bigint, text, text) from public, anon;
grant execute on function public.ordenar_direccion_web(bigint, text, text) to authenticated;

-- pedidos_web_lista también devuelve 'direccion_original' (se agrega con replace sobre su definición)
do $$
declare v text;
begin
  v := replace(pg_get_functiondef('public.pedidos_web_lista()'::regprocedure), chr(13), '');
  if position('direccion_original' in v) = 0 then
    v := replace(v, '''direccion'', w.direccion,', '''direccion'', w.direccion, ''direccion_original'', w.direccion_original,');
    if position('direccion_original' in v) = 0 then raise exception 'No se pudo cambiar pedidos_web_lista'; end if;
    execute v;
  end if;
end $$;
