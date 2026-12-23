// Historial de actividad: quién creó, editó o eliminó pedidos, productos,
// cuadres, usuarios, zonas y configuración. Lo llena la base de datos
// (tabla "auditoria", solo visible para el admin).

import { ChangeDetectorRef, Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { SupabaseService } from '../../core/services/supabase.service';
import { finDiaColombia, hoyColombiaISO, inicioDiaColombia } from '../../shared/fecha-colombia';
import { SkeletonComponent } from '../../shared/skeleton/skeleton.component';
import { Cambio, Registro, TABLAS, TextoActividad } from '../../shared/actividad-texto';
import { PedidoDetalleComponent } from '../../shared/pedido-detalle/pedido-detalle.component';

const TAMANO_PAGINA = 50;

@Component({
  selector: 'app-actividad',
  standalone: true,
  imports: [SkeletonComponent, CommonModule, FormsModule, PedidoDetalleComponent],
  templateUrl: './actividad.page.html',
  styleUrls: ['./actividad.page.scss'],
})
export class ActividadPage implements OnInit {
  loading = true;
  cargandoMas = false;
  registros: Registro[] = [];
  total = 0;
  abiertoId: number | null = null;

  fecha = hoyColombiaISO();
  tabla = 'todas';
  usuarioId = 'todos';
  usuarios: { id: string; nombre: string }[] = [];
  readonly tablas = Object.entries(TABLAS).map(([valor, etiqueta]) => ({ valor, etiqueta }));

  /** Pedido con la ficha abierta */
  pedidoId: string | null = null;
  private texto = new TextoActividad();

  constructor(private supabase: SupabaseService, private cdr: ChangeDetectorRef) {}

  async ngOnInit(): Promise<void> {
    const { data } = await this.supabase.client.from('profiles').select('id, nombre').order('nombre');
    this.usuarios = (data as any[]) ?? [];
    this.texto = new TextoActividad(new Map(this.usuarios.map((u) => [u.id, u.nombre])));
    await this.cargar();
  }

  private consulta(desde: number): any {
    let q: any = this.supabase.client.from('auditoria').select('*', { count: 'exact' });
    if (this.fecha) {
      q = q.gte('created_at', inicioDiaColombia(this.fecha).toISOString()).lte('created_at', finDiaColombia(this.fecha).toISOString());
    }
    if (this.tabla !== 'todas') q = q.eq('tabla', this.tabla);
    if (this.usuarioId !== 'todos') q = q.eq('usuario_id', this.usuarioId);
    return q.order('created_at', { ascending: false }).range(desde, desde + TAMANO_PAGINA - 1);
  }

  async cargar(): Promise<void> {
    this.loading = true;
    this.cdr.detectChanges();
    const { data, count } = await this.consulta(0);
    this.registros = (data as Registro[]) ?? [];
    this.total = count ?? this.registros.length;
    this.loading = false;
    this.cdr.detectChanges();
  }

  async cargarMas(): Promise<void> {
    this.cargandoMas = true;
    this.cdr.detectChanges();
    const { data } = await this.consulta(this.registros.length);
    this.registros = this.registros.concat((data as Registro[]) ?? []);
    this.cargandoMas = false;
    this.cdr.detectChanges();
  }

  get hayMas(): boolean {
    return this.registros.length < this.total;
  }

  alternar(r: Registro): void {
    this.abiertoId = this.abiertoId === r.id ? null : r.id;
  }

  etiquetaTabla(t: string): string {
    return this.texto.etiquetaTabla(t);
  }

  etiquetaRol(rol: string | null): string {
    return this.texto.etiquetaRol(rol);
  }

  descripcion(r: Registro): string {
    return this.texto.descripcion(r);
  }

  detalles(r: Registro): Cambio[] {
    return this.texto.detalles(r);
  }

  fechaHora(iso: string): string {
    return this.texto.fechaHora(iso);
  }

  hora(iso: string): string {
    return this.texto.hora(iso);
  }
}
