import { ItemRotulo, RotuloService } from '../../shared/rotulo.service';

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
  return {
    titulo: 'CAMBIO · NO COBRAR',
    recoge: items,
    entrega,
    nota: dif > 0 ? 'Deducible ya pagado' : 'Cambio sin costo para el cliente',
  };
}

/** Imprime el rótulo en la impresora de rótulos, igual que el de un pedido */
export async function imprimirRotuloDevolucion(rotulos: RotuloService, d: DevolucionParaRotulo): Promise<boolean> {
  const e = especialDe(d);
  const items: ItemRotulo[] = [
    ...e.recoge.map((i) => ({ cantidad: i.cantidad, producto: { nombre: 'RECOGER: ' + i.nombre } })),
    ...e.entrega.map((i) => ({ cantidad: i.cantidad, producto: { nombre: 'ENTREGAR: ' + i.nombre } })),
  ];
  return rotulos.imprimir(
    [
      {
        numero: d.numero,
        cliente_nombre: d.cliente,
        cliente_telefono: d.cliente_telefono,
        direccion: d.direccion ?? '',
        barrio: d.barrio,
        observaciones: `${e.titulo} · ${e.nota}`,
        total: 0,
        created_at: new Date().toISOString(),
      },
    ],
    items
  );
}
