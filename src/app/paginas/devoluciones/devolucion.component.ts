import { Component, EventEmitter, Input, OnInit, Output, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { SupabaseService, rolesDe } from '../../core/services/supabase.service';
import { ComprobantesInputComponent } from '../../shared/comprobantes/comprobantes-input.component';
import { mensajeError, pesos } from '../../shared/formato';
import { formatoFechaCO } from '../../shared/fecha-colombia';
import { PesosDirective } from '../../shared/pesos/pesos.directive';
import { ToastService } from '../../shared/toast/toast.service';
import { RotuloService } from '../../shared/rotulo.service';
import { DevolucionParaRotulo, crearEnvioDevolucion, imprimirRotuloDevolucion } from './rotulo-devolucion';

interface ProdNuevo { id: string; nombre: string; sku: string | null; precio_sugerido: number; stock: number }
const normal = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

type Tipo = 'devolucion' | 'cambio' | 'garantia';

/** Lo que devuelve pedido_para_devolucion: el pedido con sus productos y lo ya devuelto */
export interface PedidoDevolucion {
  id: string;
  numero: number;
  cliente_nombre: string;
  cliente_telefono: string | null;
  estado: string;
  total: number;
  entregado_at: string | null;
  vendedor: string | null;
  items: ItemDevolucion[];
}
export interface ItemDevolucion {
  id: string;
  cantidad: number;
  precio: number;
  nombre: string;
  devueltas: number;
}

const MOTIVOS = [
  { id: 'defectuoso', label: 'Salió defectuoso' },
  { id: 'llego_danado', label: 'Llegó dañado' },
  { id: 'no_le_gusto', label: 'No le gustó' },
  { id: 'talla_color', label: 'Talla o color' },
  { id: 'incompleto', label: 'Llegó incompleto' },
  { id: 'otro', label: 'Otro motivo' },
];

/**
 * Hoja para registrar una devolución, un cambio o una garantía de un pedido entregado
 * (como en Jasta): qué productos y cuántos, por qué, si el producto vuelve al inventario
 * o se dañó, y (en una devolución) cuánto se le devuelve al cliente y si se le descuenta
 * la comisión al vendedor. Se abre con el pedido ya cargado, con su número o su id; sin
 * nada, primero pide el número del pedido.
 */
@Component({
  selector: 'app-devolucion',
  standalone: true,
  host: { class: 'jt' },
  imports: [PesosDirective, FormsModule, ComprobantesInputComponent],
  styles: [
    `
      :host { display: contents; }
      .tipos, .estados { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
      .estados { grid-template-columns: 1fr 1fr; }
      .op { min-height: 44px; padding: 6px 8px; border: 1px solid var(--border-strong); border-radius: var(--radius-sm); background: var(--surface);
        color: var(--text); font: inherit; font-size: 13.5px; font-weight: 550; cursor: pointer; text-align: center; line-height: 1.2; }
      .op small { display: block; font-size: 11.5px; font-weight: 450; color: var(--text-muted); }
      .op.on { border-color: var(--accent); background: var(--accent-wash); color: var(--accent); }
      .motivos { display: flex; flex-wrap: wrap; gap: 6px; }
      .chip { height: 34px; padding: 0 12px; border: 1px solid var(--border-strong); border-radius: 999px; background: var(--surface); color: var(--text);
        font: inherit; font-size: 13px; cursor: pointer; }
      .chip.on { border-color: var(--accent); background: var(--accent-wash); color: var(--accent); font-weight: 650; }
      .items { display: flex; flex-direction: column; gap: 8px; }
      .item { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 10px; align-items: center; padding: 8px 10px; border-radius: var(--radius-sm); background: var(--surface-2); }
      .item .nom { font-size: 13.5px; font-weight: 550; }
      .item small { display: block; font-size: 12px; color: var(--text-muted); }
      .paso { display: flex; align-items: center; gap: 6px; }
      .paso button { width: 32px; height: 32px; border: 1px solid var(--border-strong); border-radius: 8px; background: var(--surface); color: var(--text); font-size: 18px; cursor: pointer; }
      .paso button:disabled { opacity: .4; cursor: default; }
      .paso span { min-width: 22px; text-align: center; font-family: var(--mono-font); font-weight: 700; }
      .check { display: flex; gap: 8px; align-items: flex-start; font-size: 13.5px; }
      .nota-com { margin: 0; font-size: 12.5px; color: var(--text-soft); }
      .resumen { margin: 0; padding: 10px 12px; border-radius: var(--radius-sm); background: var(--surface-2); font-size: 13px; color: var(--text-soft); }
      .resumen strong { color: var(--text); font-size: 14px; }
      .buscar { display: flex; gap: 8px; }
      .buscar input { flex: 1; min-width: 0; }
      .obl { color: var(--danger); }
      .busca-nuevo { position: relative; }
      .sug { position: absolute; left: 0; right: 0; top: 100%; z-index: 5; margin: 4px 0 0; padding: 4px; list-style: none; border: 1px solid var(--border); border-radius: var(--radius);
        background: var(--surface); box-shadow: 0 6px 20px rgba(0,0,0,.12); max-height: 220px; overflow-y: auto; }
      .sug button { width: 100%; display: flex; justify-content: space-between; gap: 8px; padding: 9px 10px; border: 0; border-radius: var(--radius-sm); background: none;
        color: var(--text); font: inherit; font-size: 14px; text-align: left; cursor: pointer; }
      .sug button:disabled { opacity: .45; cursor: default; }
      .sug small { color: var(--text-muted); white-space: nowrap; font-family: var(--mono-font); }
      .dif { display: grid; grid-template-columns: 1fr auto; gap: 4px 12px; padding: 10px 12px; border-radius: var(--radius-sm); background: var(--surface-2); font-size: 13.5px; }
      .dif span:nth-child(even) { text-align: right; font-family: var(--mono-font); }
      .dif .fin { font-weight: 700; padding-top: 6px; border-top: 1px dashed var(--border-strong); }
      .dif .fin.paga { color: var(--efectivo-texto, #15803d); }
    `,
  ],
  template: `
    <button class="velo" aria-label="Cerrar" (click)="cerrar.emit()"></button>
    <div class="hoja hoja-centro" role="dialog" aria-labelledby="t-dev">
      @if (pedidoS(); as p) {
        <div class="hoja-head"><h2 id="t-dev">Cambio o garantía · #{{ p.numero }}</h2></div>
        <div class="hoja-body">
          <p class="resumen"><strong>{{ p.cliente_nombre }}</strong> · {{ pesos(p.total) }}
            @if (p.entregado_at) { · entregado el {{ dia(p.entregado_at) }} }@if (p.vendedor) { · vendió {{ p.vendedor }} }</p>

          <div class="campo"><span class="etq">¿Qué pasó?</span>
            <div class="tipos">
              <button type="button" class="op" [class.on]="tipo() === 'cambio'" (click)="elegirTipo('cambio')">Cambio<small>Lo cambia por otro</small></button>
              <button type="button" class="op" [class.on]="tipo() === 'garantia'" (click)="elegirTipo('garantia')">Garantía<small>Falló y se responde</small></button>
            </div>
          </div>

          <div class="campo"><span class="etq">¿Qué productos?</span>
            <div class="items">
              @for (i of p.items; track i.id) {
                <div class="item">
                  <span><span class="nom">{{ i.nombre }}</span>
                    <small>Compró {{ i.cantidad }} · {{ pesos(i.precio) }} c/u@if (i.devueltas) { · ya devolvió {{ i.devueltas }} }</small></span>
                  <span class="paso">
                    <button type="button" (click)="cambiar(i, -1)" [disabled]="!cant()[i.id]" aria-label="Menos">−</button>
                    <span>{{ cant()[i.id] || 0 }}</span>
                    <button type="button" (click)="cambiar(i, 1)" [disabled]="(cant()[i.id] || 0) >= maximo(i)" aria-label="Más">+</button>
                  </span>
                </div>
              }
            </div>
          </div>

          @if (tipo() === 'garantia') {
            <p class="nota-com">En garantía no se toca el inventario: solo queda registrado el producto y por qué se deja. Después le cambias el estado (en arreglo, lista, entregada…) desde <strong>Cambios y garantías</strong>.</p>
            <div class="campo"><label for="dv-pq">¿Por qué se deja en garantía? <span class="obl">*</span></label>
              <textarea id="dv-pq" rows="3" maxlength="300" [(ngModel)]="nota" placeholder="Ej: no prende, la batería no carga, hace un ruido raro…"></textarea></div>
          } @else {
          <div class="campo"><span class="etq">Motivo</span>
            <div class="motivos">
              @for (m of motivos; track m.id) {
                <button type="button" class="chip" [class.on]="motivo() === m.id" (click)="motivo.set(m.id)">{{ m.label }}</button>
              }
            </div>
          </div>

          <div class="campo"><span class="etq">El producto que regresa</span>
            <div class="estados">
              <button type="button" class="op" [class.on]="estado() === 'vuelve_stock'" (click)="estado.set('vuelve_stock')">Está bien<small>Vuelve al inventario</small></button>
              <button type="button" class="op" [class.on]="estado() === 'danado'" (click)="estado.set('danado')">Está dañado<small>No se puede vender</small></button>
            </div>
          </div>
          }

          @if (tipo() === 'cambio') {
            <div class="campo"><span class="etq">¿Por cuál lo cambia?</span>
              <div class="estados">
                <button type="button" class="op" [class.on]="!porOtro()" (click)="porOtro.set(false)">Por el mismo<small>Otro igual</small></button>
                <button type="button" class="op" [class.on]="porOtro()" (click)="elegirOtro()">Por otro producto<small>Más caro: paga la diferencia</small></button>
              </div>
            </div>
            @if (!porOtro()) {
              <label class="check"><input type="checkbox" [(ngModel)]="reemplazo" /> <span>Se le entregó otro igual (sale del inventario)</span></label>
            } @else {
              @if (nuevo(); as n) {
                <div class="item">
                  <span><span class="nom">{{ n.nombre }}</span><small>{{ pesos(n.precio_sugerido) }} c/u · quedan {{ n.stock }} · <a href="" (click)="$event.preventDefault(); nuevo.set(null)">Cambiar</a></small></span>
                  <span class="paso">
                    <button type="button" (click)="cantNuevo.set(cantNuevo() - 1)" [disabled]="cantNuevo() <= 1" aria-label="Menos">−</button>
                    <span>{{ cantNuevo() }}</span>
                    <button type="button" (click)="cantNuevo.set(cantNuevo() + 1)" [disabled]="cantNuevo() >= n.stock" aria-label="Más">+</button>
                  </span>
                </div>
                <div class="dif">
                  <span>Lo que devuelve</span><span>{{ pesos(valorSel()) }}</span>
                  <span>Producto nuevo</span><span>{{ pesos(totalNuevo()) }}</span>
                  <span class="fin" [class.paga]="diferencia() > 0">{{ diferencia() < 0 ? 'Vale menos' : 'El cliente paga' }}</span><span class="fin" [class.paga]="diferencia() > 0">{{ pesos(diferencia()) }}</span>
                </div>
                @if (p.vendedor) {
                  <p class="nota-com">La comisión de {{ p.vendedor }} queda por el producto nuevo (el ajuste va en su próximo pago).</p>
                }
                @if (diferencia() < 0) {
                  <p class="error" style="margin: 0">El producto nuevo vale menos que lo que devuelve. En el negocio no se devuelve plata: escoge uno de igual o más valor.</p>
                } @else if (diferencia() > 0) {
                  <div class="campo"><label for="dv-md">¿Cómo pagó la diferencia?</label>
                    <select id="dv-md" [(ngModel)]="metodoDif"><option value="contra_entrega">Contra entrega (lo cobra el domiciliario)</option><option value="efectivo">Efectivo (entra a la caja del local)</option><option value="transferencia">Transferencia</option><option value="otro">Otro</option></select></div>
                }
              } @else {
                <div class="campo busca-nuevo"><label for="dv-bn">Producto nuevo</label>
                  <input id="dv-bn" [ngModel]="buscaNuevo()" (ngModelChange)="buscaNuevo.set($event)" placeholder="Escribe el nombre o el SKU" autocomplete="off" />
                  @if (sugNuevo().length) {
                    <ul class="sug">
                      @for (p of sugNuevo(); track p.id) {
                        <li><button type="button" [disabled]="p.stock <= 0" (click)="ponerNuevo(p)"><span>{{ p.nombre }}</span>
                          <small>{{ pesos(p.precio_sugerido) }} · {{ p.stock > 0 ? p.stock : 'agotado' }}</small></button></li>
                      }
                    </ul>
                  }
                </div>
              }
            }
          }

          <label class="check"><input type="checkbox" [(ngModel)]="conEnvio" /> <span>Lo lleva un domiciliario (crea el envío con su rótulo para Despachar)</span></label>
          @if (conEnvio) {
            <div class="campo"><label for="dv-dom">Domicilio</label>
              <input pesos id="dv-dom" class="num" [(ngModel)]="domicilio" placeholder="$ 0" />
              <label class="check"><input type="checkbox" [(ngModel)]="pagaCliente" /> <span>El domicilio lo paga el cliente</span></label>
              <small class="nota-com">{{ pagaCliente
                ? 'El domiciliario se lo cobra al cliente junto con lo demás; no es un gasto de la tienda.'
                : 'Lo paga la tienda: se le descuenta al domiciliario en su cuadre y queda anotado en Gastos.' }}</small></div>
            <label class="check"><input type="checkbox" [(ngModel)]="conRotulo" /> <span>Imprimir el rótulo ahora</span></label>
          } @else {
            <label class="check"><input type="checkbox" [(ngModel)]="conRotulo" /> <span>Imprimir el rótulo</span></label>
          }

          @if (puedeFotos()) {
            @if (conFotos() || fotos().length) {
              <app-comprobantes-input titulo="Fotos" pista="Foto del producto." [rutas]="fotos()"
                (cambio)="fotos.set($event)"></app-comprobantes-input>
            } @else {
              <button type="button" class="b" (click)="conFotos.set(true)">Agregar fotos (opcional)</button>
            }
          }
          @if (tipo() !== 'garantia') {
            <div class="campo"><label for="dv-no">Nota (opcional)</label><input id="dv-no" maxlength="300" [(ngModel)]="nota" placeholder="Ej: la pantalla no prende" /></div>
          }
          @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
        </div>
        <div class="hoja-pie">
          @if (!fijo()) { <button class="b" (click)="volver()">Otro pedido</button> } @else { <button class="b" (click)="cerrar.emit()">Cancelar</button> }
          <button class="b b-pri" (click)="guardar()" [disabled]="guardando()">{{ guardando() ? 'Guardando…' : 'Registrar' }}</button>
        </div>
      } @else {
        <div class="hoja-head"><h2 id="t-dev">Registrar cambio o garantía</h2></div>
        <div class="hoja-body">
          @if (fijo()) {
            <p class="nota-com">{{ buscando() ? 'Cargando el pedido…' : '' }}</p>
          } @else {
            <div class="campo"><label for="dv-num">Número del pedido</label>
              <div class="buscar">
                <input id="dv-num" class="num" type="number" inputmode="numeric" min="1" placeholder="Ej: 1234" [(ngModel)]="numeroTxt" (keyup.enter)="buscar()" />
                <button class="b b-pri" (click)="buscar()" [disabled]="buscando()">{{ buscando() ? 'Buscando…' : 'Buscar' }}</button>
              </div>
            </div>
            <p class="nota-com">Solo se registran cambios y garantías de pedidos entregados. En el negocio no se devuelve plata.</p>
          }
          @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
        </div>
        <div class="hoja-pie">
          <button class="b" (click)="cerrar.emit()">Cancelar</button>
        </div>
      }
    </div>
  `,
})
export class DevolucionComponent implements OnInit {
  private sb = inject(SupabaseService);
  private toast = inject(ToastService);
  private rotulos = inject(RotuloService);

  /** El pedido ya cargado con pedido_para_devolucion */
  @Input() pedido: PedidoDevolucion | null = null;
  /** O el número visible del pedido */
  @Input() numero: number | null = null;
  /** O el id (uuid) del pedido */
  @Input() pedidoId: string | null = null;
  @Output() cerrar = new EventEmitter<void>();
  @Output() registrado = new EventEmitter<void>();

  motivos = MOTIVOS;
  pedidoS = signal<PedidoDevolucion | null>(null);
  /** Se abrió para un pedido dado (no se puede cambiar de pedido) */
  fijo = signal(false);
  buscando = signal(false);
  numeroTxt: number | null = null;

  /** En el negocio no se devuelve plata: solo cambios y garantías */
  tipo = signal<Tipo>('cambio');
  /** Domicilio de ir donde el cliente: lo paga el negocio (va a Gastos) */
  domicilio: number | null = null;
  conRotulo = true;
  /** Un domiciliario va donde el cliente: se crea el envío (pasa por Despachar con su QR y por su cuadre) */
  conEnvio = true;
  /** El domicilio lo paga el cliente: se suma a lo que cobra el domiciliario y no va a Gastos */
  pagaCliente = false;
  motivo = signal('defectuoso');
  estado = signal<'vuelve_stock' | 'danado'>('vuelve_stock');
  cant = signal<Record<string, number>>({});
  fotos = signal<string[]>([]);
  conFotos = signal(false);
  error = signal('');
  guardando = signal(false);
  reemplazo = true;
  descontarComision = true;
  metodo = 'efectivo';
  nota = '';
  reembolso: number | null = null;
  pesos = pesos;
  /** Solo el admin puede subir fotos al bucket de comprobantes */
  puedeFotos = signal(false);

  // Cambio por otro producto
  porOtro = signal(false);
  private prods = signal<ProdNuevo[]>([]);
  buscaNuevo = signal('');
  nuevo = signal<ProdNuevo | null>(null);
  cantNuevo = signal(1);
  metodoDif = 'contra_entrega';
  sugNuevo = computed(() => {
    const t = normal(this.buscaNuevo());
    if (t.length < 2) return [];
    return this.prods().filter((p) => normal(p.nombre).includes(t) || normal(p.sku ?? '').includes(t)).slice(0, 8);
  });
  totalNuevo = computed(() => Number(this.nuevo()?.precio_sugerido ?? 0) * this.cantNuevo());
  diferencia = computed(() => this.totalNuevo() - this.valorSel());

  valorSel = computed(() => (this.pedidoS()?.items ?? []).reduce((s, i) => s + (this.cant()[i.id] || 0) * Number(i.precio), 0));

  async ngOnInit(): Promise<void> {
    void this.sb.getCurrentProfile().then((p) => this.puedeFotos.set(!!p && rolesDe(p).includes('admin')));
    if (this.pedido) {
      this.fijo.set(true);
      return this.usar(this.pedido);
    }
    if (this.numero || this.pedidoId) {
      this.fijo.set(true);
      let n = this.numero;
      if (!n && this.pedidoId) {
        this.buscando.set(true);
        const { data, error } = await this.sb.client.from('pedidos').select('numero').eq('id', this.pedidoId).maybeSingle();
        this.buscando.set(false);
        if (error) return this.error.set(mensajeError(error));
        n = (data as { numero: number } | null)?.numero ?? null;
        if (!n) return this.error.set('No se encontró el pedido.');
      }
      await this.cargar(n!);
    }
  }

  async buscar(): Promise<void> {
    const n = Math.trunc(Number(this.numeroTxt));
    if (!n || n < 1) return this.error.set('Escribe el número del pedido.');
    await this.cargar(n);
  }

  private async cargar(n: number): Promise<void> {
    this.error.set('');
    this.buscando.set(true);
    const { data, error } = await this.sb.client.rpc('pedido_para_devolucion', { p_numero: n });
    this.buscando.set(false);
    if (error) return this.error.set(mensajeError(error));
    const p = data as PedidoDevolucion | null;
    if (!p) return this.error.set(`No existe el pedido #${n}.`);
    if (p.estado !== 'entregado') return this.error.set(`El pedido #${n} no está entregado: solo se registran devoluciones de pedidos entregados.`);
    if (!p.items?.length) return this.error.set(`El pedido #${n} no tiene productos.`);
    this.usar(p);
  }

  private usar(p: PedidoDevolucion): void {
    this.error.set('');
    this.pedidoS.set(p);
    this.tipo.set('cambio');
    this.domicilio = null;
    this.pagaCliente = false;
    this.fotos.set([]);
    this.conFotos.set(false);
    // Con un solo producto (y algo por devolver), ya queda elegido
    const uno = p.items.length === 1 ? p.items[0] : null;
    this.cant.set(uno && this.maximo(uno) > 0 ? { [uno.id]: 1 } : {});
    this.reembolso = this.valorSel() || null;
  }

  /** Vuelve a pedir el número (para registrar la de otro pedido) */
  volver(): void {
    this.pedidoS.set(null);
    this.error.set('');
  }

  elegirTipo(t: Tipo): void {
    this.tipo.set(t);
    // En una devolución no se puede pasar de lo que falta por devolver
    const p = this.pedidoS();
    if (!p) return;
    this.cant.update((c) => Object.fromEntries(Object.entries(c).map(([id, n]) => {
      const i = p.items.find((x) => x.id === id);
      return [id, i ? Math.min(n, this.maximo(i)) : n];
    })));
  }

  async elegirOtro(): Promise<void> {
    this.porOtro.set(true);
    if (this.prods().length) return;
    const { data } = await this.sb.client.from('productos').select('id, nombre, sku, precio_sugerido, stock').eq('activo', true).order('nombre');
    this.prods.set((data ?? []) as ProdNuevo[]);
  }

  ponerNuevo(p: ProdNuevo): void {
    this.nuevo.set(p);
    this.buscaNuevo.set('');
    // Por defecto, las mismas unidades que devuelve
    const n = Object.values(this.cant()).reduce((s, x) => s + (x || 0), 0) || 1;
    this.cantNuevo.set(Math.max(1, Math.min(n, p.stock)));
  }

  maximo(i: ItemDevolucion): number {
    return this.tipo() === 'devolucion' ? Math.max(0, i.cantidad - (Number(i.devueltas) || 0)) : i.cantidad;
  }

  cambiar(i: ItemDevolucion, d: number): void {
    const antes = this.valorSel();
    const n = Math.min(this.maximo(i), Math.max(0, (this.cant()[i.id] || 0) + d));
    this.cant.update((c) => ({ ...c, [i.id]: n }));
    // El reembolso sigue el valor de lo elegido mientras no lo hayan cambiado a mano
    if (this.reembolso === null || this.reembolso === antes) this.reembolso = this.valorSel();
  }

  dia(iso: string): string {
    return formatoFechaCO(iso, { day: 'numeric', month: 'short' });
  }

  async guardar(): Promise<void> {
    const p = this.pedidoS();
    if (!p) return;
    const items = Object.entries(this.cant()).filter(([, n]) => n > 0).map(([id, n]) => ({ item_id: id, cantidad: n }));
    if (!items.length) return this.error.set('Elige qué productos y cuántos.');
    const t = this.tipo();
    if (t === 'garantia' && !this.nota.trim()) return this.error.set('Escribe por qué se deja en garantía.');
    this.error.set('');
    if (t === 'cambio' && this.porOtro()) return this.guardarOtro(p.id, items);
    this.guardando.set(true);
    const { data: id, error } = await this.sb.client.rpc('registrar_devolucion', {
      p_pedido: p.id, p_items: items, p_tipo: t, p_motivo: t === 'garantia' ? 'defectuoso' : this.motivo(),
      p_estado_producto: t === 'garantia' ? 'vuelve_stock' : this.estado(),
      p_reemplazo: t === 'cambio' && this.reemplazo, p_reembolso: 0,
      p_metodo: null, p_descontar_comision: false, p_nota: this.nota.trim(), p_fotos: this.fotos(),
    });
    if (error) {
      this.guardando.set(false);
      return this.error.set(mensajeError(error));
    }
    await this.despues(Number(id));
    this.guardando.set(false);
    if (!this.conEnvio) this.toast.ok(t === 'garantia' ? 'Garantía registrada' : 'Cambio registrado');
    this.registrado.emit();
  }

  /** Lo de después de registrar: el envío para el domiciliario (con su rótulo), o solo el rótulo */
  private async despues(id: number): Promise<void> {
    if (!id || (!this.conEnvio && !this.conRotulo)) return;
    const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Bogota' });
    const { data } = await this.sb.client.rpc('devoluciones_lista', { p_desde: hoy, p_hasta: hoy });
    const d = ((data as { lista?: any[] } | null)?.lista ?? []).find((x) => Number(x.id) === id);
    if (!d) return;
    const datos: DevolucionParaRotulo = {
      tipo: d.tipo, numero: d.numero, cliente: d.cliente, cliente_telefono: d.cliente_telefono, direccion: d.direccion, barrio: d.barrio,
      fecha: d.fecha, items: d.items, reemplazo: d.reemplazo, nuevo_nombre: d.nuevo_nombre, nuevo_cantidad: d.nuevo_cantidad,
      diferencia: d.diferencia, diferencia_metodo: d.diferencia_metodo, nota: d.nota, garantia_estado: d.garantia_estado,
    };
    if (!this.conEnvio) {
      await imprimirRotuloDevolucion(this.rotulos, datos);
      return;
    }
    try {
      const cobrar = d.diferencia_metodo === 'contra_entrega' ? Number(d.diferencia) || 0 : 0;
      const n = await crearEnvioDevolucion(this.sb.client, this.rotulos, id, datos, Number(this.domicilio) || 0, cobrar, this.conRotulo, this.pagaCliente);
      this.toast.ok(`Envío #${n} creado: escanéalo en Despachar para asignárselo al domiciliario`);
    } catch (e) {
      this.toast.error('No se pudo crear el envío: ' + mensajeError(e));
    }
  }

  private async guardarOtro(pedido: string, items: { item_id: string; cantidad: number }[]): Promise<void> {
    const n = this.nuevo();
    if (!n) return this.error.set('Elige el producto nuevo.');
    if (this.diferencia() < 0) return this.error.set('El producto nuevo vale menos: escoge uno de igual o más valor.');
    if (this.diferencia() > 0 && this.metodoDif === 'contra_entrega' && !this.conEnvio) {
      return this.error.set('Para cobrarlo contra entrega, marca que lo lleva un domiciliario.');
    }
    this.guardando.set(true);
    const { data, error } = await this.sb.client.rpc('registrar_cambio_otro', {
      p_pedido: pedido, p_items: items, p_motivo: this.motivo(), p_estado_producto: this.estado(),
      p_producto_nuevo: n.id, p_cantidad_nuevo: this.cantNuevo(), p_metodo: this.metodoDif, p_nota: this.nota.trim(), p_fotos: this.fotos(),
    });
    if (error) {
      this.guardando.set(false);
      return this.error.set(mensajeError(error));
    }
    const r = data as { id: number; diferencia: number; en_caja: boolean };
    await this.despues(Number(r.id));
    this.guardando.set(false);
    const dif = Number(r.diferencia);
    if (dif > 0 && this.metodoDif === 'efectivo' && !r.en_caja) {
      this.toast.ok(`Cambio registrado. Los ${pesos(dif)} no entraron a la caja (ya se cerró o no tienes acceso): guárdalos aparte.`);
    } else {
      if (!this.conEnvio) this.toast.ok(dif > 0 ? `Cambio registrado · el cliente pagó ${pesos(dif)}` : 'Cambio registrado');
    }
    this.registrado.emit();
  }
}
