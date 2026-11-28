-- ============================================================================
--  Variedades JYB · Mes contra mes y resumen semanal del vendedor (como en Jasta)
--  YA APLICADO en Supabase (proyecto Kaesuri); se guarda como registro.
--
--  Mismas cifras que el resto de Kaesuri:
--    ventas = total − domicilio de los pedidos entregados
--    ganancia de la tienda = (precio base − costo) × cantidad
--    comisiones = la comisión de cada pedido (ganancia del vendedor)
-- ============================================================================

-- Cifras de un periodo (pedidos entregados que se subieron en esas fechas, como en Reportes)
create or replace function privado.cifras_periodo(p_desde date, p_hasta date)
returns jsonb
language sql
stable
security definer
set search_path to ''
as $function$
  with p as (
    select * from public.pedidos
     where estado = 'entregado'
       and created_at >= (p_desde::text || ' 00:00 America/Bogota')::timestamptz
       and created_at < ((p_hasta + 1)::text || ' 00:00 America/Bogota')::timestamptz
  )
  select jsonb_build_object(
    'desde', p_desde, 'hasta', p_hasta,
    'pedidos', (select count(*) from p),
    'ventas', (select coalesce(sum(p.total - p.valor_domicilio), 0) from p),
    'ganancia', (select coalesce(sum(i.cantidad * (i.precio_base - coalesce(pr.costo, i.precio_base))), 0)
                   from p join public.pedido_items i on i.pedido_id = p.id left join public.productos pr on pr.id = i.producto_id),
    'comisiones', (select coalesce(sum(p.comision), 0) from p),
    'gastos', (select coalesce(sum(g.valor), 0) from public.gastos g where not g.anulado and g.fecha between p_desde and p_hasta)
  )
$function$;
revoke all on function privado.cifras_periodo(date, date) from public, anon, authenticated;

-- Mes contra mes: el mes elegido contra el mes pasado y el mismo mes del año pasado.
-- Si el mes va en curso, se compara con los mismos días (del 1 al día de hoy) de los otros meses.
create or replace function public.comparar_meses(p_mes date)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_hoy date := (now() at time zone 'America/Bogota')::date;
  v_ini date := date_trunc('month', p_mes)::date;
  v_fin date := (date_trunc('month', p_mes) + interval '1 month - 1 day')::date;
  v_dias int;
  v_ant date := (v_ini - interval '1 month')::date;
  v_anio date := (v_ini - interval '1 year')::date;
begin
  if not public.tiene_rol('admin'::public.user_role) then raise exception 'Sin permiso'; end if;
  if v_ini > v_hoy then raise exception 'Ese mes todavía no ha llegado'; end if;
  v_dias := (least(v_fin, v_hoy) - v_ini);
  return jsonb_build_object(
    'en_curso', v_fin > v_hoy,
    'actual', privado.cifras_periodo(v_ini, v_ini + v_dias),
    'anterior', privado.cifras_periodo(v_ant, least((v_ant + v_dias), (v_ini - 1))),
    'anio', privado.cifras_periodo(v_anio, least((v_anio + v_dias), (v_anio + interval '1 month - 1 day')::date)));
end $function$;
revoke all on function public.comparar_meses(date) from public, anon;
grant execute on function public.comparar_meses(date) to authenticated;

-- Resumen de la semana para cada vendedor: el domingo a las 7 p. m. le llega un aviso con lo que
-- vendió en los últimos 7 días, lo que ganó, su puesto y su producto estrella (abre el Ranking).
-- Mismo criterio del Ranking: pedidos entregados en esos días.
create or replace function privado.resumen_semanal_vendedores()
returns int
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_hasta date := (now() at time zone 'America/Bogota')::date;
  v_desde date := v_hasta - 6;
  d timestamptz := (v_desde::text || ' 00:00 America/Bogota')::timestamptz;
  h timestamptz := ((v_hasta + 1)::text || ' 00:00 America/Bogota')::timestamptz;
  r record; v_n int := 0; v_top text;
begin
  for r in
    with s as (
      select p.vendedor_id, count(*) pedidos, sum(p.total - p.valor_domicilio) ventas, sum(p.comision) ganancia
        from public.pedidos p
       where p.estado = 'entregado' and p.canal <> 'local'
         and coalesce(p.entregado_at, p.created_at) >= d and coalesce(p.entregado_at, p.created_at) < h
       group by 1
    )
    select s.*, rank() over (order by s.ventas desc) puesto, count(*) over () total
      from s join public.profiles u on u.id = s.vendedor_id
     where coalesce(u.activo, true) and 'vendedor' = any (u.roles)
  loop
    select pr.nombre into v_top
      from public.pedido_items i
      join public.pedidos p on p.id = i.pedido_id
      join public.productos pr on pr.id = i.producto_id
     where p.vendedor_id = r.vendedor_id and p.estado = 'entregado' and p.canal <> 'local'
       and coalesce(p.entregado_at, p.created_at) >= d and coalesce(p.entregado_at, p.created_at) < h
     group by pr.nombre order by sum(i.cantidad) desc limit 1;
    perform public.notificar(r.vendedor_id, 'resumen', 'Tu semana: ganaste ' || public.fmt_pesos(r.ganancia),
      r.pedidos || case when r.pedidos = 1 then ' pedido entregado' else ' pedidos entregados' end
        || ' · vendiste ' || public.fmt_pesos(r.ventas)
        || ' · puesto ' || r.puesto || ' de ' || r.total
        || coalesce(' · lo que más vendiste: ' || v_top, ''),
      'ranking');
    v_n := v_n + 1;
  end loop;
  return v_n;
end $function$;
revoke all on function privado.resumen_semanal_vendedores() from public, anon, authenticated;

-- Domingos 7:00 p. m. de Colombia (00:00 UTC del lunes)
do $$ begin
  if not exists (select 1 from cron.job where jobname = 'resumen-semanal-vendedores') then
    perform cron.schedule('resumen-semanal-vendedores', '0 0 * * 1', 'select privado.resumen_semanal_vendedores()');
  end if;
end $$;
