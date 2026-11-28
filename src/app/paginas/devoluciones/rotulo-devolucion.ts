import { SupabaseClient } from '@supabase/supabase-js';
import { ItemRotulo, RotuloService } from '../../shared/rotulo.service';
import { DetalleServicio } from '../../shared/servicio-envio';
import { pesos } from '../../shared/formato';

/** Lo necesario para el rótulo de un cambio o una garantía (como en Jasta) */
export interface DevolucionParaRotulo {
  tipo: 'devolucion' | 'cambio' | 'garantia';
  numero: number;
  cliente: string;
  cliente_telefono: string | null;
  direccion: string | null;
  barrio: string | null;
  fecha: string;
  items: { nombre: string; cantidad: number }[] | null;
  /** Cambio por otro igual */
  reemplazo?: boolean | null;
  /** Cambio por otro producto */
  nuevo_nombre?: string | null;
  nuevo_cantidad?: number | null;
  diferencia?: number | null;
  diferencia_metodo?: string | null;
  /** Garantía: por qué se dejó y en qué va */
  nota?: string | null;
  garantia_estado?: string | null;
}

/** Qué dice el rótulo: qué recoger, qué entregar y que no se cobra */
export function especialDe(d: DevolucionParaRotulo): { titulo: string; recoge: { nombre: string; cantidad: number }[]; entrega: { nombre: string; cantidad: number }[]; nota: string } {
  const items = d.items ?? [];
  if (d.tipo === 'garantia') {
    // Ya arreglada: se le lleva; si no, se recoge para mandarla al arreglo
    const llevar = ['lista', 'en_camino', 'entregada'].includes(d.garantia_estado ?? '');
    return {
      titulo: 'GARANTÍA · NO COBRAR',
      recoge: llevar ? [] : items,
      entrega: llevar ? items : [],
      nota: llevar ? 'Entregar la garantía arreglada' : d.nota ? 'Garantía: ' + d.nota : 'Recoger para garantía',
    };
  }
  const dif = Number(d.diferencia) || 0;
  const entrega = d.nuevo_nombre ? [{ nombre: d.nuevo_nombre, cantidad: Number(d.nuevo_cantidad) || 1 }] : d.reemplazo === false ? [] : items;
  const contraEntrega = dif > 0 && d.diferencia_metodo === 'contra_entrega';
  return {
    titulo: contraEntrega ? 'CAMBIO · COBRAR ' + pesos(dif) : 'CAMBIO · NO COBRAR',
    recoge: items,
    entrega,
    nota: contraEntrega ? 'Deducible por cambio a un producto de más valor' : dif > 0 ? 'Deducible ya pagado' : 'Cambio sin costo para el cliente',
  };
}

/** Lo que cobra el domiciliario: el deducible si se acordó contra entrega */
export function cobroDe(d: DevolucionParaRotulo): number {
  const dif = Number(d.diferencia) || 0;
  return d.tipo === 'cambio' && dif > 0 && d.diferencia_metodo === 'contra_entrega' ? dif : 0;
}

/**
 * Crea el envío para el domiciliario (un pedido sin productos que pasa por Despachar con su QR,
 * Mis entregas y su cuadre) y, si se pide, imprime su rótulo. Devuelve el número del envío.
 */
export async function crearEnvioDevolucion(
  client: SupabaseClient, rotulos: RotuloService, id: number, d: DevolucionParaRotulo, domicilio: number, cobrar: number, imprimir: boolean
): Promise<number> {
  const e = especialDe(d);
  const detalle: DetalleServicio = { recoge: e.recoge, entrega: e.entrega, nota: e.nota };
  const { data, error } = await client.rpc('crear_envio_devolucion', { p_devolucion: id, p_domicilio: domicilio, p_cobrar: cobrar, p_detalle: detalle });
  if (error) throw error;
  const numero = Number(data);
  if (imprimir) await imprimirRotuloDevolucion(rotulos, d, { numero, cobrar });
  return numero;
}

/** Imprime el rótulo en la impresora de rótulos, igual que el de un pedido */
export async function imprimirRotuloDevolucion(rotulos: RotuloService, d: DevolucionParaRotulo, envio?: { numero: number; cobrar: number }): Promise<boolean> {
  const e = especialDe(d);
  // Con envío, el rótulo lleva el número (y el QR) del envío, que es el que se escanea en Despachar
  if (envio) e.titulo = (d.tipo === 'garantia' ? 'GARANTÍA' : 'CAMBIO') + (envio.cobrar > 0 ? ' · COBRAR ' + pesos(envio.cobrar) : ' · NO COBRAR');
  const items: ItemRotulo[] = [
    ...e.recoge.map((i) => ({ cantidad: i.cantidad, producto: { nombre: 'RECOGER: ' + i.nombre } })),
    ...e.entrega.map((i) => ({ cantidad: i.cantidad, producto: { nombre: 'ENTREGAR: ' + i.nombre } })),
  ];
  return rotulos.imprimir(
    [
      {
        numero: envio?.numero ?? d.numero,
        cliente_nombre: d.cliente,
        cliente_telefono: d.cliente_telefono,
        direccion: d.direccion ?? '',
        barrio: d.barrio,
        observaciones: `${e.titulo} · ${e.nota}${envio ? ' · del pedido #' + d.numero : ''}`,
        total: envio?.cobrar ?? 0,
        created_at: new Date().toISOString(),
      },
    ],
    items
  );
}
