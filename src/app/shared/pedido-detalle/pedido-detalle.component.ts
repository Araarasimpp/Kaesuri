import { Component, EventEmitter, Input, OnChanges, Output, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { IonIcon } from '@ionic/angular';
import { addIcons } from 'ionicons';
import { chatbubbleEllipsesOutline, chevronForwardOutline, closeOutline } from 'ionicons/icons';
import { SupabaseService, rolesDe } from '../../core/services/supabase.service';
import { NotificacionesService } from '../../core/services/notificaciones.service';
import { DevolucionComponent } from '../../paginas/devoluciones/devolucion.component';
import { Registro, TextoActividad } from '../actividad-texto';
import { ChatHojaComponent } from '../chat-pedido/chat-hoja.component';
import { comprobantesDe, ETIQUETA_METODO } from '../pago';
import { urlsComprobantes } from '../comprobantes';
import { confirmar } from '../dialogo';
import { DespacharNacionalComponent } from '../envio-nacional/despachar-nacional.component';
import { mensajeGuia } from '../envio-nacional/envio-nacional';
import { formatoFechaCO, formatoHoraCO } from '../fecha-colombia';
import { mensajeError, pesos, urlImagen, urlMini } from '../formato';
import { EstadoPedido, MetodoPago } from '../models/models';
import { RotuloService } from '../rotulo.service';
import { DetalleServicio, lineasServicio, nombreServicio } from '../servicio-envio';
import { SkeletonComponent } from '../skeleton/skeleton.component';
import { ToastService } from '../toast/toast.service';
import { nombreConVariante, variante } from '../variante';
import { VisorService } from '../visor/visor.service';
import { enlaceWhatsapp } from '../whatsapp';

interface Persona { nombre: string }

interface PedidoFicha {
  id: string; numero: number; canal: 'domicilio' | 'local'; estado: EstadoPedido; created_at: string;
  cliente_nombre: string; cliente_telefono: string | null; direccion: string; barrio: string | null; observaciones: string | null;
  total: number; valor_domicilio: number | null; comision: number | null; propina: number | null;
  vendedor_id: string | null; domiciliario_id: string | null; registrado_por: string | null;
  alistado_at: string | null; asignado_at: string | null; entregado_at: string | null; rotulo_impreso_at: string | null; cuadre_id: string | null;
  metodo_pago: MetodoPago | null; monto_efectivo: number | null; monto_transferencia: number | null; transferencia_estado: string | null;
  comprobante_url: string | null; comprobantes: string[] | null; seguimiento: string | null;
  novedades: number | null; ultima_novedad: string | null; novedad_at: string | null;
  envio_nacional: boolean; destino_ciudad: string | null; destino_departamento: string | null; destinatario_cedula: string | null;
  transportadora: string | null; guia: string | null; costo_envio: number | null;
  servicio: string | null; servicio_detalle: DetalleServicio | null;
  vendedor: Persona | null; domiciliario: Persona | null; registro: Persona | null; alisto: Persona | null; cuadre: { estado: string } | null;
  pedido_items: { id: string; cantidad: number; precio_unitario: number; color: string | null; talla: string | null; producto: { nombre: string; imagen_url: string | null } | null }[];
}

/** Un producto del pedido como sale en la ficha (en un envío, lo que se recoge y se entrega) */
interface Linea { id: string; cantidad: number; nombre: string; variante: string; completo: string; foto: string | null; total: number | null }

const COLUMNAS =
  'id, numero, canal, estado, created_at, cliente_nombre, cliente_telefono, direccion, barrio, observaciones, total, valor_domicilio, comision, propina, ' +
  'vendedor_id, domiciliario_id, registrado_por, alistado_at, asignado_at, entregado_at, rotulo_impreso_at, cuadre_id, metodo_pago, monto_efectivo, monto_transferencia, ' +
  'transferencia_estado, comprobante_url, comprobantes, seguimiento, novedades, ultima_novedad, novedad_at, envio_nacional, destino_ciudad, destino_departamento, ' +
  'destinatario_cedula, transportadora, guia, costo_envio, servicio, servicio_detalle, ' +
  'vendedor:profiles!pedidos_vendedor_id_fkey(nombre), domiciliario:profiles!pedidos_domiciliario_id_fkey(nombre), ' +
  'registro:profiles!pedidos_registrado_por_fkey(nombre), alisto:profiles!pedidos_alistado_por_fkey(nombre), cuadre:cuadres!pedidos_cuadre_id_fkey(estado), ' +
  'pedido_items(id, cantidad, precio_unitario, color, talla, producto:productos(nombre, imagen_url))';

type Accion = 'alistar' | 'nacional' | 'rotulo' | 'editar' | 'cambio' | 'cancelar';

/** Hoja lateral con todo el pedido y las acciones que le tocan a cada rol (como en Jasta) */
@Component({
  selector: 'app-pedido-detalle',
  standalone: true,
  host: { class: 'jt' },
  imports: [FormsModule, IonIcon, ChatHojaComponent, DevolucionComponent, DespacharNacionalComponent, SkeletonComponent],
  styles: [
    `
      :host { display: contents; }
      .resumen { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
      .total { font-size: 26px; font-weight: 600; letter-spacing: -0.03em; }
      .ruta { list-style: none; margin: -6px 0 0; padding: 0; display: grid; grid-template-columns: repeat(4, 1fr); gap: 4px; }
      .ruta li { display: flex; flex-direction: column; gap: 6px; font-size: 12px; font-weight: 500; color: var(--text-muted); }
      .ruta .punto { height: 4px; border-radius: 2px; background: var(--border); transition: background 300ms var(--ease); }
      .ruta li.hecho { color: var(--text-2); }
      .ruta li.hecho .punto { background: var(--text); }
      .ruta li.actual { color: var(--text); font-weight: 650; }
      .ruta li.actual:nth-child(2) .punto { background: var(--st-alistado); }
      .ruta li.actual:nth-child(3) .punto { background: var(--st-ruta); }
      .ruta li.actual:nth-child(4) .punto { background: var(--efectivo); }
      .lineas { width: 100%; border-collapse: collapse; font-size: 13px; }
      .lineas td { padding: 5px 0; vertical-align: middle; }
      .lineas td:last-child { text-align: right; white-space: nowrap; }
      .lineas .cant { width: 36px; color: var(--text-soft); }
      .lider { display: flex; align-items: baseline; gap: 8px; padding-right: 8px; }
      .item-nom { display: flex; flex-direction: column; gap: 1px; }
      .variante { font-size: 12px; font-weight: 600; color: var(--oro-texto); }
      .lider::after { content: ''; flex: 1; min-width: 16px; border-bottom: 1px dotted var(--border-strong); transform: translateY(-4px); }
      .lineas tfoot tr:first-child td { border-top: var(--perfora); padding-top: 9px; }
      .lineas tfoot td { color: var(--text-soft); }
      .lineas tfoot tr.fin td { padding-top: 9px; border-bottom: 3px double var(--text); color: var(--text); font-size: 15px; font-weight: 650; }
      .lineas tfoot tr.fin td:first-child { border-bottom: none; }
      .fotos { display: flex; gap: 8px; flex-wrap: wrap; }
      .fotos button { display: block; width: 88px; height: 88px; padding: 0; border-radius: var(--radius-sm); overflow: hidden;
        border: 1px solid var(--border); background: var(--surface-2); cursor: zoom-in; }
      .fotos img { width: 100%; height: 100%; object-fit: cover; display: block; }
      .mini-foto { flex-shrink: 0; width: 40px; height: 40px; padding: 0; align-self: center; border: 1px solid var(--border);
        border-radius: 6px; overflow: hidden; background: var(--surface-2); cursor: zoom-in; }
      .mini-foto img { width: 100%; height: 100%; object-fit: cover; display: block; }
      .historial { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; font-size: 13px; }
      .historial li { display: grid; grid-template-columns: 104px minmax(0, 1fr); gap: 10px; }
      .historial time { color: var(--text-muted); font-size: 11.5px; line-height: 1.6; }
      .historial small { display: block; margin-top: 2px; font-size: 12.5px; color: var(--text-soft); overflow-wrap: anywhere; }
      .historial s { color: var(--text-muted); }
      .contacto { display: flex; flex-wrap: wrap; gap: 6px; }
      .novedad { margin: 0; padding: 10px 12px; border-radius: var(--radius-sm); background: var(--danger-wash); color: var(--danger); font-size: 13.5px; }
      .despachar { display: flex; gap: 8px; }
      .despachar select { flex: 1; min-width: 0; }
      .cargando { padding: 40px 20px; color: var(--text-soft); font-size: 14px; }
      .abrir-chat { display: flex; align-items: center; gap: 12px; width: 100%; min-height: 56px; padding: 10px 14px; border: 1px solid var(--accent-soft);
        border-radius: var(--radius-lg); background: var(--accent-wash); color: var(--text); font: inherit; text-align: left; cursor: pointer;
        transition: background 120ms var(--ease); -webkit-tap-highlight-color: transparent; }
      .abrir-chat > ion-icon:first-child { font-size: 22px; color: var(--accent); flex-shrink: 0; }
      .abrir-chat > ion-icon:last-child { margin-left: auto; color: var(--text-muted); flex-shrink: 0; }
      .abrir-chat span { display: flex; flex-direction: column; gap: 1px; font-size: 14.5px; font-weight: 600; }
      .abrir-chat small { font-size: 12.5px; font-weight: 400; color: var(--text-soft); }
      .abrir-chat .nuevo { margin-left: auto; padding: 2px 9px; border-radius: 999px; background: var(--danger); color: #fff; font-size: 11.5px; font-weight: 700; }
      .abrir-chat .nuevo + ion-icon { margin-left: 0 !important; }
      .abrir-chat:active { background: var(--accent-soft); }
      @media (hover: hover) { .abrir-chat:hover { background: var(--accent-soft); } }
    `,
  ],
  template: `
    <button class="velo" aria-label="Cerrar" (click)="cerrar.emit()"></button>
    <aside class="hoja" role="dialog" aria-labelledby="t-pedido">
      <div class="hoja-head">
        <h2 id="t-pedido">{{ pedido()?.servicio ? nombreServicio(pedido()!.servicio) : 'Pedido' }} @if (pedido(); as p) { <span class="guia guia-grande">#{{ p.numero }}</span> }</h2>
        <button class="b b-icono" aria-label="Cerrar" (click)="cerrar.emit()"><ion-icon name="close-outline"></ion-icon></button>
      </div>

      @if (pedido(); as p) {
        <div class="hoja-body">
          <div class="resumen">
            <span class="estado {{ claseEstado() }}">{{ etiquetaEstado() }}</span>
            <span class="total num">{{ pesos(p.total) }}</span>
          </div>

          @if (p.novedades && p.estado !== 'entregado' && p.estado !== 'cancelado') {
            <p class="novedad">No se pudo entregar{{ p.novedades > 1 ? ' (' + p.novedades + ' intentos)' : '' }}: {{ p.ultima_novedad }}{{ p.novedad_at ? ' · ' + fechaCorta(p.novedad_at) : '' }}</p>
          }

          @if (participa()) {
            <button type="button" class="abrir-chat" (click)="chat.set(true)">
              <ion-icon name="chatbubble-ellipses-outline" aria-hidden="true"></ion-icon>
              <span>Chat del pedido<small>Habla con {{ conQuien() }}</small></span>
              @if (avisos.pedidosConMensajes().has(p.id)) { <span class="nuevo">Nuevo</span> }
              <ion-icon name="chevron-forward-outline" aria-hidden="true"></ion-icon>
            </button>
          }

          @if (p.estado !== 'cancelado' && p.canal !== 'local') {
            <ol class="ruta" aria-label="Recorrido del pedido">
              @for (paso of pasos; track paso; let i = $index) {
                <li [class.hecho]="i <= pasoActual()" [class.actual]="i === pasoActual()"><span class="punto"></span>{{ paso }}</li>
              }
            </ol>
          }

          <section>
            <h3 class="seccion-titulo">Cliente</h3>
            <dl class="datos">
              <dt>Nombre</dt><dd>{{ p.cliente_nombre || '—' }}</dd>
              <dt>Teléfono</dt>
              <dd>
                @if (p.cliente_telefono) {
                  <span class="contacto">
                    <a [href]="'tel:' + p.cliente_telefono">{{ p.cliente_telefono }}</a>
                    · <a [href]="whatsapp()" target="_blank" rel="noopener">WhatsApp</a>
                  </span>
                } @else { — }
              </dd>
              @if (p.seguimiento && p.estado !== 'cancelado' && p.canal !== 'local' && puedeSeguimiento()) {
                <dt>Seguimiento</dt>
                <dd>
                  <span class="contacto">
                    @if (p.cliente_telefono) { <a [href]="whatsappSeguimiento()" target="_blank" rel="noopener">Enviar enlace por WhatsApp</a> · }
                    <a href="" (click)="$event.preventDefault(); copiar(enlaceSeguimiento(), 'Enlace de seguimiento copiado')">Copiar enlace</a>
                  </span>
                </dd>
              }
              @if (p.canal !== 'local') { <dt>Dirección</dt><dd>{{ p.direccion || '—' }}</dd> }
              @if (p.envio_nacional) {
                <dt>Envío a</dt><dd><strong>{{ p.destino_ciudad }}</strong>{{ p.destino_departamento ? ', ' + p.destino_departamento : '' }} · por transportadora</dd>
                <dt>Cédula</dt><dd>{{ p.destinatario_cedula || '—' }}</dd>
                @if (p.guia) {
                  <dt>Guía</dt><dd><strong>{{ p.guia }}</strong> · {{ p.transportadora }}{{ p.costo_envio ? ' · el envío costó ' + pesos(p.costo_envio) : '' }}</dd>
                }
              } @else if (p.canal !== 'local') {
                <dt>Barrio</dt><dd>{{ p.barrio || '—' }}</dd>
              }
              @if (p.observaciones) { <dt>Observaciones</dt><dd>{{ p.observaciones }}</dd> }
            </dl>
          </section>

          <section>
            <h3 class="seccion-titulo">{{ p.servicio ? 'Qué se recoge y se entrega' : 'Productos' }}</h3>
            <table class="lineas">
              <tbody>
                @for (l of lineas(); track l.id) {
                  <tr>
                    <td class="cant num">{{ l.cantidad }}×</td>
                    <td><span class="lider">
                      @if (l.foto) { <button type="button" class="mini-foto" (click)="verProducto(l)" [attr.aria-label]="'Ver foto de ' + l.nombre"><img [src]="urlMini(l.foto)" alt="" loading="lazy" /></button> }
                      <span class="item-nom">{{ l.nombre }}@if (l.variante) {<small class="variante">{{ l.variante }}</small>}</span></span></td>
                    <td class="num">{{ l.total === null ? '' : pesos(l.total) }}</td>
                  </tr>
                }
              </tbody>
              <tfoot>
                @if (p.valor_domicilio) { <tr><td></td><td><span class="lider">{{ p.servicio ? 'Domicilio (se le paga al domiciliario)' : 'Domicilio' }}</span></td><td class="num">{{ pesos(p.valor_domicilio) }}</td></tr> }
                <tr class="fin"><td></td><td><span class="lider">{{ p.servicio ? 'Cobrar al cliente' : 'Total' }}</span></td><td class="num">{{ pesos(p.total) }}</td></tr>
              </tfoot>
            </table>
          </section>

          <section>
            <h3 class="seccion-titulo">Seguimiento</h3>
            <dl class="datos">
              <dt>Canal</dt><dd>{{ p.canal === 'local' ? 'Venta en el local' : p.envio_nacional ? 'Envío nacional' : 'Domicilio' }}</dd>
              <dt>Creado</dt><dd>{{ fecha(p.created_at) }}@if (p.registro && p.registrado_por !== p.vendedor_id) { · lo registró {{ p.registro.nombre }} }</dd>
              <dt>Vendedor</dt><dd>{{ p.vendedor?.nombre || '—' }}</dd>
              @if (!p.servicio && (gestiona() || p.vendedor_id === yo())) { <dt>Comisión</dt><dd class="num">{{ pesos(p.comision) }}</dd> }
              @if (p.canal !== 'local') {
                @if (p.alistado_at) { <dt>Alistado</dt><dd>{{ fecha(p.alistado_at) }}{{ p.alisto ? ' · ' + p.alisto.nombre : '' }}</dd> }
                @if (!p.envio_nacional) { <dt>Domiciliario</dt><dd>{{ p.domiciliario?.nombre || 'Sin asignar' }}</dd> }
                @if (p.asignado_at && p.domiciliario_id) { <dt>Salió a ruta</dt><dd>{{ fecha(p.asignado_at) }}</dd> }
              }
              @if (p.entregado_at) { <dt>Entregado</dt><dd>{{ fecha(p.entregado_at) }}</dd> }
              @if (p.metodo_pago) {
                <dt>Pago</dt>
                <dd>{{ metodos[p.metodo_pago] }}
                  @if (p.metodo_pago === 'mixto') { · efectivo {{ pesos(p.monto_efectivo) }} · transferencia {{ pesos(p.monto_transferencia) }} }
                  @if (p.propina) { · propina {{ pesos(p.propina) }} }</dd>
              }
              @if (textoTransferencia(); as t) { <dt>Transferencia</dt><dd>{{ t }}</dd> }
              @if (p.canal !== 'local') { <dt>Rótulo</dt><dd>{{ p.rotulo_impreso_at ? 'Impreso ' + fechaCorta(p.rotulo_impreso_at) : 'Sin imprimir' }}</dd> }
              @if (p.estado === 'entregado' && p.domiciliario_id) {
                <dt>Cuadre</dt><dd>{{ !p.cuadre_id ? 'Pendiente' : p.cuadre && p.cuadre.estado !== 'confirmado' ? 'Por confirmar' : 'Cuadrado' }}</dd>
              }
            </dl>
          </section>

          @if (comprobantes().length) {
            <section>
              <h3 class="seccion-titulo">Comprobantes</h3>
              <div class="fotos">
                @for (u of comprobantes(); track u; let i = $index) {
                  <button type="button" (click)="verComprobantes(i)" aria-label="Ver comprobante"><img [src]="u" alt="" loading="lazy" /></button>
                }
              </div>
            </section>
          }

          @if (p.envio_nacional && p.guia && puedeSeguimiento()) {
            <section>
              <h3 class="seccion-titulo">Avisarle al cliente</h3>
              <div class="despachar">
                @if (p.cliente_telefono) { <a class="b b-pri" [href]="whatsappGuia()" target="_blank" rel="noopener">Mandar la guía por WhatsApp</a> }
                <button class="b" (click)="copiar(textoGuia(), 'Mensaje copiado')">Copiar mensaje</button>
              </div>
            </section>
          }

          @if (puedeAsignar()) {
            <section>
              <h3 class="seccion-titulo">{{ p.domiciliario_id ? 'Domiciliario' : 'Despachar' }}</h3>
              <div class="despachar">
                <select class="inp" [(ngModel)]="domSel" aria-label="Domiciliario">
                  <option [ngValue]="null">Elige un domiciliario…</option>
                  @for (d of domiciliarios(); track d.id) { <option [ngValue]="d.id">{{ d.nombre }}</option> }
                </select>
                <button class="b" [class.b-pri]="!p.domiciliario_id" [disabled]="!domSel || domSel === p.domiciliario_id || ocupado()" (click)="asignar()">{{ p.domiciliario_id ? 'Cambiar' : 'Despachar' }}</button>
              </div>
            </section>
          }

          @if (historial().length) {
            <section>
              <h3 class="seccion-titulo">Historial</h3>
              <ul class="historial">
                @for (h of historial(); track h.id) {
                  <li><time>{{ fechaCorta(h.cuando) }}</time>
                    <span><strong>{{ h.quien }}</strong> {{ h.texto }}
                      @for (c of h.cambios; track c.campo) { <small>{{ c.campo }}: @if (c.antes !== '—') { <s>{{ c.antes }}</s> → }{{ c.despues }}</small> }
                    </span></li>
                }
              </ul>
            </section>
          }
        </div>

        @if (acciones().length) {
          <div class="hoja-pie">
            @for (a of acciones(); track a.id) {
              <button class="b" [class.b-pri]="a.principal" [class.b-peligro]="a.peligro" [disabled]="ocupado()" (click)="ejecutar(a.id)">{{ a.label }}</button>
            }
          </div>
        }
      } @else if (error()) {
        <div class="cargando">{{ error() }}</div>
      } @else {
        <div style="padding: 20px"><app-skeleton variante="filas" [cantidad]="6"></app-skeleton></div>
      }
    </aside>

    @if (chat()) { <app-chat-hoja [pedidoId]="pedidoId" (cerrar)="chat.set(false)"></app-chat-hoja> }
    @if (cambiando()) { <app-devolucion [pedidoId]="pedidoId" (cerrar)="cambiando.set(false)" (registrado)="cambiando.set(false); refrescar()"></app-devolucion> }
    @if (despachandoNac() && pedido(); as p) {
      <app-despachar-nacional [pedido]="p" (cerrar)="despachandoNac.set(false)" (despachado)="despachandoNac.set(false); refrescar()"></app-despachar-nacional>
    }
  `,
})
export class PedidoDetalleComponent implements OnChanges {
  @Input({ required: true }) pedidoId!: string;
  @Output() cerrar = new EventEmitter<void>();
  /** Se cambió algo del pedido desde la ficha (para recargar la lista) */
  @Output() cambiado = new EventEmitter<void>();

  private sb = inject(SupabaseService);
  private router = inject(Router);
  private toast = inject(ToastService);
  private rotulos = inject(RotuloService);
  private visor = inject(VisorService);
  avisos = inject(NotificacionesService);

  pedido = signal<PedidoFicha | null>(null);
  comprobantes = signal<string[]>([]);
  private registros = signal<Registro[]>([]);
  private personas = signal<{ id: string; nombre: string; roles: string[] | null }[]>([]);
  error = signal('');
  ocupado = signal(false);
  chat = signal(false);
  cambiando = signal(false);
  despachandoNac = signal(false);
  domSel: string | null = null;

  yo = computed(() => this.sb.perfil()?.id ?? null);
  private tiene(...roles: string[]): boolean {
    const p = this.sb.perfil();
    return !!p && rolesDe(p).some((r) => roles.includes(r));
  }
  /** Admin y despachador manejan los pedidos */
  gestiona = computed(() => this.tiene('admin', 'despachador'));

  pesos = pesos;
  urlMini = urlMini;
  nombreServicio = nombreServicio;
  metodos = ETIQUETA_METODO;
  pasos = ['Por alistar', 'Alistado', 'En ruta', 'Entregado'];

  private alistado = computed(() => this.pedido()?.estado === 'pendiente' && !!this.pedido()?.alistado_at);
  pasoActual = computed(() => {
    const e = this.pedido()?.estado;
    return e === 'entregado' ? 3 : e === 'en_ruta' ? 2 : this.alistado() ? 1 : 0;
  });
  etiquetaEstado = computed(() => (this.pedido()?.estado === 'cancelado' ? 'Cancelado' : this.pasos[this.pasoActual()]));
  claseEstado = computed(() => (this.pedido()?.estado === 'cancelado' ? 'cancelado' : ['por_alistar', 'alistado', 'despachado', 'entregado'][this.pasoActual()]));

  lineas = computed<Linea[]>(() => {
    const p = this.pedido();
    if (!p) return [];
    if (p.servicio) return lineasServicio(p.servicio_detalle).map((l, i) => ({ id: 's' + i, ...l, variante: '', completo: l.nombre, foto: null, total: null }));
    return p.pedido_items.map((i) => {
      const nombre = i.producto?.nombre ?? 'Producto';
      return { id: i.id, cantidad: i.cantidad, nombre, variante: variante(i), completo: nombreConVariante(nombre, i), foto: urlImagen(i.producto?.imagen_url), total: i.cantidad * Number(i.precio_unitario) };
    });
  });

  participa = computed(() => {
    const p = this.pedido();
    return !!p && (this.gestiona() || p.vendedor_id === this.yo() || p.domiciliario_id === this.yo());
  });
  /** Quien solo es domiciliario no manda el enlace de seguimiento (ya habla con el cliente en la entrega) */
  puedeSeguimiento = computed(() => this.tiene('admin', 'despachador', 'vendedor', 'venta_local'));
  private abierto = computed(() => ['pendiente', 'en_ruta'].includes(this.pedido()?.estado ?? ''));
  puedeAsignar = computed(() => this.gestiona() && this.abierto() && !this.pedido()?.envio_nacional && this.pedido()?.canal !== 'local');
  domiciliarios = computed(() => this.personas().filter((p) => p.roles?.includes('domiciliario')).sort((a, b) => a.nombre.localeCompare(b.nombre)));

  textoTransferencia = computed(() => {
    const e = this.pedido()?.transferencia_estado;
    return e === 'llego' ? 'Confirmada en el banco' : e === 'no_llego' ? 'No llegó al banco' : e === 'por_revisar' ? 'Por revisar' : '';
  });

  acciones = computed(() => {
    const p = this.pedido();
    if (!p) return [];
    const out: { id: Accion; label: string; principal?: boolean; peligro?: boolean }[] = [];
    if (this.gestiona()) {
      if (p.estado === 'pendiente' && !p.alistado_at) out.push({ id: 'alistar', label: 'Marcar alistado', principal: true });
      if (p.envio_nacional && this.abierto()) out.push({ id: 'nacional', label: 'Despachar por transportadora', principal: true });
      if (this.abierto()) out.push({ id: 'cancelar', label: 'Cancelar pedido', peligro: true });
      if (p.estado !== 'cancelado' && p.canal !== 'local') out.push({ id: 'rotulo', label: p.rotulo_impreso_at ? 'Reimprimir rótulo' : 'Imprimir rótulo' });
      if (this.abierto() && !p.servicio) out.push({ id: 'editar', label: 'Editar' });
    }
    if (p.estado === 'entregado' && !p.servicio && this.tiene('admin', 'despachador', 'venta_local')) out.push({ id: 'cambio', label: 'Cambio o garantía' });
    return out;
  });

  /** Quién hizo cada cosa (lo guarda la base; solo lo ve el admin) */
  historial = computed(() => {
    const texto = new TextoActividad(new Map(this.personas().map((p) => [p.id, p.nombre])));
    return this.registros().map((r) => {
      const t = texto.descripcion(r).replace(/ de$/, '');
      return {
        id: r.id, cuando: r.created_at, quien: r.usuario_nombre || 'Sistema',
        texto: t === 'editó' || t === 'creó' ? t + ' el pedido' : t,
        cambios: t === 'editó' ? texto.detalles(r).filter((c) => !c.campo.includes('_')) : [],
      };
    });
  });

  constructor() {
    addIcons({ chatbubbleEllipsesOutline, chevronForwardOutline, closeOutline });
  }

  ngOnChanges(): void {
    this.pedido.set(null);
    this.comprobantes.set([]);
    this.registros.set([]);
    this.error.set('');
    void this.cargar();
  }

  private async cargar(): Promise<void> {
    const id = this.pedidoId;
    try {
      await this.sb.getCurrentProfile();
      const { data, error } = await this.sb.client.from('pedidos').select(COLUMNAS).eq('id', id).maybeSingle();
      if (id !== this.pedidoId) return;
      if (error) throw error;
      if (!data) return this.error.set('Este pedido ya no existe o no tienes permiso para verlo.');
      const p = data as unknown as PedidoFicha;
      this.pedido.set(p);
      this.domSel = p.domiciliario_id;
      const fotos = comprobantesDe(p);
      if (fotos.length) void urlsComprobantes(this.sb.client, fotos).then((u) => id === this.pedidoId && this.comprobantes.set(u.filter(Boolean)));
      if (this.gestiona() && !this.personas().length) {
        void this.sb.client.from('profiles').select('id, nombre, roles').then(({ data: d }) => d && this.personas.set(d as any));
      }
      if (this.tiene('admin')) {
        void this.sb.client.from('auditoria').select('*').eq('tabla', 'pedidos').eq('registro_id', id).order('created_at', { ascending: false }).limit(40)
          .then(({ data: d }) => d && id === this.pedidoId && this.registros.set(d as Registro[]));
      }
    } catch (e) {
      this.error.set('No se pudo cargar el pedido: ' + mensajeError(e));
    }
  }

  async refrescar(): Promise<void> {
    await this.cargar();
    this.cambiado.emit();
  }

  async ejecutar(id: Accion): Promise<void> {
    const p = this.pedido()!;
    switch (id) {
      case 'nacional': return this.despachandoNac.set(true);
      case 'cambio': return this.cambiando.set(true);
      case 'editar':
        void this.router.navigate([this.router.url.startsWith('/despachador') ? '/despachador/pedidos/nuevo' : '/admin/pedidos/nuevo'], { queryParams: { editar: p.id } });
        return this.cerrar.emit();
      case 'alistar':
        return this.guardar(`Pedido #${p.numero} alistado`, () =>
          this.sb.client.from('pedidos').update({ alistado_at: new Date().toISOString() }).eq('id', p.id).eq('estado', 'pendiente').is('alistado_at', null));
      case 'rotulo': {
        const items = this.lineas().map((l) => ({ pedido_id: p.id, cantidad: l.cantidad, producto: { nombre: l.completo } }));
        if (!(await this.rotulos.imprimir([p], items))) return this.toast.error('No se pudo abrir la impresión');
        return this.guardar('', () => this.sb.client.from('pedidos').update({ rotulo_impreso_at: new Date().toISOString() }).eq('id', p.id));
      }
      case 'cancelar': {
        const ok = await confirmar(`Se cancelará el pedido #${p.numero} de ${p.cliente_nombre} y se devolverá el stock de los productos.`,
          { titulo: 'Cancelar pedido', aceptar: 'Cancelar pedido', cancelar: 'Volver', peligro: true });
        if (ok) await this.guardar(`Pedido #${p.numero} cancelado`, () => this.sb.client.rpc('cancelar_pedido', { p_pedido_id: p.id }));
      }
    }
  }

  asignar(): Promise<void> {
    const p = this.pedido()!;
    const nombre = this.personas().find((x) => x.id === this.domSel)?.nombre ?? 'el domiciliario';
    // Solo si sigue abierto: uno ya entregado o cancelado no se reasigna
    return this.guardar(`Pedido #${p.numero} con ${nombre}`, () =>
      this.sb.client.from('pedidos').update({ domiciliario_id: this.domSel, estado: 'en_ruta' }).eq('id', p.id).in('estado', ['pendiente', 'en_ruta']));
  }

  private async guardar(ok: string, hacer: () => PromiseLike<{ error: unknown }>): Promise<void> {
    this.ocupado.set(true);
    try {
      const { error } = await hacer();
      if (error) throw error;
      if (ok) this.toast.ok(ok);
      await this.refrescar();
    } catch (e) {
      this.toast.error(mensajeError(e));
    } finally {
      this.ocupado.set(false);
    }
  }

  private nombreCorto(): string {
    return (this.pedido()?.cliente_nombre ?? '').trim().split(/\s+/)[0];
  }

  whatsapp(): string {
    const p = this.pedido()!;
    return enlaceWhatsapp(p.cliente_telefono, `Hola ${this.nombreCorto()}, te escribimos de Variedades JYB por tu pedido #${p.numero}.`);
  }

  enlaceSeguimiento(): string {
    return `${location.origin}/seguimiento/${this.pedido()?.seguimiento ?? ''}`;
  }

  whatsappSeguimiento(): string {
    const p = this.pedido()!;
    return enlaceWhatsapp(p.cliente_telefono, `Hola ${this.nombreCorto()}, aquí puedes ver en qué va tu pedido #${p.numero} de Variedades JYB: ${this.enlaceSeguimiento()}`);
  }

  textoGuia(): string {
    return mensajeGuia(this.pedido()!);
  }

  whatsappGuia(): string {
    return enlaceWhatsapp(this.pedido()!.cliente_telefono, this.textoGuia());
  }

  async copiar(texto: string, ok: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(texto);
      this.toast.ok(ok);
    } catch {
      this.toast.error('No se pudo copiar: ' + texto);
    }
  }

  /** Con quién se habla en el chat, según quién lo abre */
  conQuien(): string {
    const p = this.pedido();
    const yo = this.yo();
    if (p?.domiciliario_id === yo && p?.vendedor_id !== yo) return 'el vendedor y la tienda';
    if (p?.vendedor_id === yo && p?.domiciliario_id !== yo) return p?.domiciliario ? `${p.domiciliario.nombre.split(' ')[0]} y la tienda` : 'la tienda';
    return 'el vendedor y el domiciliario';
  }

  fecha(iso: string): string {
    return formatoFechaCO(iso, { day: 'numeric', month: 'short', year: 'numeric' }) + ' · ' + formatoHoraCO(iso);
  }

  fechaCorta(iso: string): string {
    return formatoFechaCO(iso, { day: 'numeric', month: 'short' }) + ' ' + formatoHoraCO(iso);
  }

  verComprobantes(i: number): void {
    this.visor.abrir(this.comprobantes().map((url, n) => ({ url, titulo: `Comprobante ${n + 1} de #${this.pedido()?.numero}` })), i);
  }

  verProducto(l: Linea): void {
    const conFoto = this.lineas().filter((x) => x.foto);
    this.visor.abrir(conFoto.map((x) => ({ url: x.foto!, titulo: x.completo })), conFoto.indexOf(l));
  }
}
