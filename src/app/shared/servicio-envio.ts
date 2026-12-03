/**
 * Envíos de cambios y garantías (como en Jasta): son pedidos sin productos con servicio = 'cambio'
 * o 'garantia'. Lo que el domiciliario recoge y entrega va en servicio_detalle.
 */
export interface DetalleServicio {
  recoge?: { nombre: string; cantidad: number }[];
  entrega?: { nombre: string; cantidad: number }[];
  nota?: string | null;
  /** El domicilio lo paga el cliente (va sumado a lo que cobra el domiciliario) */
  paga_cliente?: boolean;
}

/** Las líneas que se ven como "productos" del envío: RECOGER … / ENTREGAR … */
export function lineasServicio(detalle: DetalleServicio | null | undefined): { nombre: string; cantidad: number }[] {
  const d = detalle ?? {};
  return [
    ...(d.recoge ?? []).map((i) => ({ nombre: 'RECOGER: ' + i.nombre, cantidad: Number(i.cantidad) || 1 })),
    ...(d.entrega ?? []).map((i) => ({ nombre: 'ENTREGAR: ' + i.nombre, cantidad: Number(i.cantidad) || 1 })),
  ];
}

export function nombreServicio(servicio: string | null | undefined): string {
  return servicio === 'garantia' ? 'Envío de garantía' : servicio === 'devolucion' ? 'Envío de devolución' : 'Envío de cambio';
}
