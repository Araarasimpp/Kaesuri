import { ChangeDetectorRef, Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import * as XLSX from 'xlsx';
import { SupabaseService } from '../../core/services/supabase.service';
import { EstadoPedido } from '../../shared/models/models';
import { hoyColombiaISO, inicioDiaColombia, finDiaColombia, formatoFechaCO } from '../../shared/fecha-colombia';
import { SkeletonComponent } from '../../shared/skeleton/skeleton.component';
import { CalificacionesComponent } from './calificaciones.component';
import { HorasVentasComponent } from './horas-ventas.component';
import { MesContraMesComponent } from './mes-contra-mes.component';

interface ItemReporte {
  nombre: string;
  costo: number | null;
  precioVenta: number;
  cantidad: number;
  ganancia: number;
}

/** Un pedido por fila; sus productos van listados dentro de la misma fila. */
interface FilaReporte {
  pedidoId: string;
  numero: number;
  estado: EstadoPedido;
  created_at: string;
  vendedorNombre: string;
  total: number;
  valorDomicilio: number;
  comision: number;
  items: ItemReporte[];
  cantidad: number;
  gananciaTienda: number;
}

interface Vendedor {
  id: string;
  nombre: string;
  role?: string;
}

type FiltroEstado = 'todos' | EstadoPedido;

@Component({
  selector: 'app-reportes',
  standalone: true,
  imports: [SkeletonComponent, CommonModule, FormsModule, CalificacionesComponent, HorasVentasComponent, MesContraMesComponent],
  templateUrl: './reportes.page.html',
  styleUrls: ['./reportes.page.scss'],
})
export class ReportesPage implements OnInit {
  loading = true;
  descargando = false;

  desde = '';
  hasta = '';
  vendedorId = 'todos';
  estado: FiltroEstado = 'todos';
  /** Domicilios, ventas del local o todas */
  canal: 'todos' | 'domicilio' | 'local' = 'todos';
  pestana: 'pedidos' | 'horas' | 'meses' = 'pedidos';

  vendedores: Vendedor[] = [];
  filas: FilaReporte[] = [];



  readonly estados: { valor: FiltroEstado; etiqueta: string }[] = [
    { valor: 'todos', etiqueta: 'Todos' },
    { valor: 'pendiente', etiqueta: 'Pendiente' },
    { valor: 'en_ruta', etiqueta: 'En ruta' },
    { valor: 'entregado', etiqueta: 'Entregado' },
  ];

  constructor(private supabase: SupabaseService, private cdr: ChangeDetectorRef) {}

  async ngOnInit(): Promise<void> {
    // Por defecto el reporte muestra el día de hoy (hora Colombia).
    const hoy = hoyColombiaISO();
    this.desde = hoy;
    this.hasta = hoy;

    await this.cargarVendedores();
    await this.cargarReporte();
  }

  irHoy(): void {
    const hoy = hoyColombiaISO();
    this.desde = hoy;
    this.hasta = hoy;
    this.cargarReporte();
  }

  async cargarVendedores(): Promise<void> {
    // Los administradores y despachadores también crean pedidos, así que
    // aparecen en el filtro junto a los vendedores (con su rol entre paréntesis).
    const { data, error } = await this.supabase.client
      .from('profiles')
      .select('id, nombre, role')
      .overlaps('roles', ['vendedor', 'admin', 'despachador'])
      .order('nombre');

    if (!error && data) {
      const orden: Record<string, number> = { vendedor: 0, despachador: 1, admin: 2 };
      const etiqueta: Record<string, string> = { admin: 'Admin', despachador: 'Despachador' };
      this.vendedores = (data as Vendedor[])
        .sort((a, b) => (orden[a.role ?? ''] ?? 9) - (orden[b.role ?? ''] ?? 9) || a.nombre.localeCompare(b.nombre))
        .map((v) => ({
          ...v,
          nombre: etiqueta[v.role ?? ''] ? `${v.nombre} (${etiqueta[v.role ?? '']})` : v.nombre,
        }));
    }
  }


  irEsteMes(): void {
    const hoy = hoyColombiaISO();
    const [anio, mes] = hoy.split('-');
    this.desde = `${anio}-${mes}-01`;
    this.hasta = hoy;
    this.cargarReporte();
  }

  irMesAnterior(): void {
    const hoy = new Date(hoyColombiaISO() + 'T00:00:00-05:00');
    const primerDiaMesActual = new Date(hoy.getFullYear(), hoy.getMonth(), 1);
    const ultimoDiaMesAnterior = new Date(primerDiaMesActual.getTime() - 86400000);
    const primerDiaMesAnterior = new Date(
      ultimoDiaMesAnterior.getFullYear(),
      ultimoDiaMesAnterior.getMonth(),
      1
    );

    this.desde = primerDiaMesAnterior.toISOString().slice(0, 10);
    this.hasta = ultimoDiaMesAnterior.toISOString().slice(0, 10);
    this.cargarReporte();
  }

  /** Periodo de la última consulta (para las calificaciones) */
  desdeConsultado = '';
  hastaConsultado = '';

  async cargarReporte(): Promise<void> {
    if (!this.desde || !this.hasta) return;
    this.loading = true;
    this.desdeConsultado = this.desde;
    this.hastaConsultado = this.hasta;

    const inicio = inicioDiaColombia(this.desde);
    const fin = finDiaColombia(this.hasta);

    const [pedidos, perfilesRes] = await Promise.all([
      this.traerPedidosConItems(inicio, fin),
      this.supabase.client.from('profiles').select('id, nombre'),
    ]);

    const nombresPorId = new Map((perfilesRes.data ?? []).map((p: any) => [p.id, p.nombre]));

    this.filas = pedidos.map((p: any): FilaReporte => {
      const items: ItemReporte[] = (p.pedido_items ?? []).map((item: any) => {
        const costo = item.producto?.costo ?? null;
        const precioBase = Number(item.precio_base ?? 0);
        const cantidad = Number(item.cantidad ?? 0);
        return {
          nombre: item.producto?.nombre ?? 'Producto',
          costo,
          precioVenta: Number(item.precio_unitario ?? 0),
          cantidad,
          // Ganancia de la TIENDA = precio_base - costo (no precio_unitario,
          // que ya trae la comisión del vendedor mezclada adentro).
          ganancia: cantidad * (precioBase - (costo != null ? costo : precioBase)),
        };
      });
      return {
        pedidoId: p.id,
        numero: p.numero,
        estado: p.estado,
        created_at: p.created_at,
        vendedorNombre: nombresPorId.get(p.vendedor_id) ?? 'Vendedor',
        total: Number(p.total ?? 0),
        valorDomicilio: Number(p.valor_domicilio ?? 0),
        comision: Number(p.comision ?? 0),
        items,
        cantidad: items.reduce((s, i) => s + i.cantidad, 0),
        gananciaTienda: items.reduce((s, i) => s + i.ganancia, 0),
      };
    });
    this.loading = false;
    this.cdr.detectChanges();
  }

  /** Trae los pedidos del rango con sus productos, en bloques de 1000 (límite de Supabase). */
  private async traerPedidosConItems(inicio: Date, fin: Date): Promise<any[]> {
    const todos: any[] = [];
    const bloque = 1000;
    for (let desde = 0; ; desde += bloque) {
      let query = this.supabase.client
        .from('pedidos')
        .select(
          'id, numero, estado, created_at, vendedor_id, total, valor_domicilio, comision, pedido_items(cantidad, precio_unitario, precio_base, producto:productos(nombre, costo))'
        )
        .gte('created_at', inicio.toISOString())
        .lte('created_at', fin.toISOString())
        .is('servicio', null) // los envíos de cambios y garantías no son ventas
        .order('created_at', { ascending: false })
        .range(desde, desde + bloque - 1);
      if (this.vendedorId !== 'todos') query = query.eq('vendedor_id', this.vendedorId);
      // Los cancelados nunca cuentan en los reportes
      query = this.estado !== 'todos' ? query.eq('estado', this.estado) : query.neq('estado', 'cancelado');
      if (this.canal !== 'todos') query = query.eq('canal', this.canal);

      const { data, error } = await query;
      if (error || !data) break;
      todos.push(...data);
      if (data.length < bloque) break;
    }
    return todos;
  }


  get totalPedido(): number {
    return this.filas.reduce((s, p) => s + p.total, 0);
  }

  get totalDomicilio(): number {
    return this.filas.reduce((s, p) => s + p.valorDomicilio, 0);
  }

  /**
   * Si el pedido entra en los totales de ganancia (tienda y vendedor). Con "Todos"
   * los estados solo cuenta lo que de verdad se ganó: los pedidos entregados.
   */
  sumaGanancia(estado: EstadoPedido): boolean {
    return this.estado !== 'todos' || estado === 'entregado';
  }

  /** Hay filas en pantalla que no entran en las ganancias (para avisarlo). */
  get hayExcluidosDeGanancia(): boolean {
    return this.filas.some((f) => !this.sumaGanancia(f.estado));
  }

  get totalComision(): number {
    return this.filas.reduce((s, p) => s + (this.sumaGanancia(p.estado) ? p.comision : 0), 0);
  }

  get totalGananciaTienda(): number {
    return this.filas.reduce((s, f) => s + (this.sumaGanancia(f.estado) ? f.gananciaTienda : 0), 0);
  }

  get totalCantidad(): number {
    return this.filas.reduce((s, f) => s + f.cantidad, 0);
  }

  descargarExcel(): void {
    if (!this.filas.length) return;
    this.descargando = true;

    // Una fila por pedido, igual que en pantalla; los productos van en una sola celda.
    const datos = this.filas.map((f) => ({
      Pedido: f.numero,
      Estado: this.etiquetaEstado(f.estado),
      Fecha: formatoFechaCO(f.created_at, { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }),
      Vendedor: f.vendedorNombre,
      Productos: f.items
        .map((i) => `${i.nombre} x${i.cantidad} (venta ${this.formatoMoneda(i.precioVenta)}${i.costo != null ? ', costo ' + this.formatoMoneda(i.costo) : ''})`)
        .join('; '),
      Cantidad: f.cantidad,
      'Ganancia tienda': f.gananciaTienda,
      'Total pedido': f.total,
      Domicilio: f.valorDomicilio,
      'Ganancia vendedor': f.comision,
    }));

    datos.push({
      Pedido: '' as any,
      Estado: '' as any,
      Fecha: '' as any,
      Vendedor: '' as any,
      Productos: 'TOTALES',
      Cantidad: this.totalCantidad,
      'Ganancia tienda': this.totalGananciaTienda,
      'Total pedido': this.totalPedido,
      Domicilio: this.totalDomicilio,
      'Ganancia vendedor': this.totalComision,
    });

    const hoja = XLSX.utils.json_to_sheet(datos);
    const libro = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(libro, hoja, 'Reporte');
    XLSX.writeFile(libro, `reporte_${this.desde}_a_${this.hasta}.xlsx`);

    this.descargando = false;
  }

  etiquetaEstado(estado: EstadoPedido): string {
    return this.estados.find((e) => e.valor === estado)?.etiqueta ?? estado;
  }

  claseEstado(estado: EstadoPedido): string {
    const clases: Record<EstadoPedido, string> = {
      pendiente: 'badge-bajo',
      en_ruta: 'badge-info',
      entregado: 'badge-ok',
      cancelado: 'badge-coral',
    };
    return clases[estado];
  }

  formatoFecha(fecha: string): string {
    return formatoFechaCO(fecha, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
  }

  formatoMoneda(valor: number): string {
    return valor.toLocaleString('es-CO', {
      style: 'currency',
      currency: 'COP',
      maximumFractionDigits: 0,
    });
  }
}