import { ChangeDetectorRef, Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { SupabaseService } from '../../core/services/supabase.service';
import { MetodoPago, Producto, ProductoColor } from '../../shared/models/models';
import { mensajeError, urlMini } from '../../shared/formato';
import { pedirIa } from '../../shared/ia';
import { PedidoLeido, leerPedido } from '../../shared/pegar-pedido';

import { avisar, confirmar } from '../../shared/dialogo';
import { PAISES, bandera, errorTelefono, limpiarNombre, separarTelefono, unirTelefono } from '../../shared/paises';

/** Historial del cliente (riesgo_cliente) */
interface Riesgo {
  nivel: 'alto' | 'medio' | null;
  pedidos: number;
  entregados: number;
  rechazados: number;
  novedades: number;
  devoluciones: number;
  marca: { nota: string; autor: string | null } | null;
}
import { SkeletonComponent } from '../../shared/skeleton/skeleton.component';
import { BotonTicketComponent } from '../../shared/ticket/boton-ticket.component';
import { PesosDirective } from '../../shared/pesos/pesos.directive';
interface ItemCarrito {
  /** Cada línea es un producto con un color y una talla */
  key: number;
  producto: Producto;
  cantidad: number;
  color: string | null;
  talla: string | null;
  // Precio al que se vende ESTE pedido. Arranca en precio_sugerido, pero el
  // vendedor lo puede subir si vende más caro — ahí su comisión sube también.
  precioUnitario: number;
}

@Component({
  selector: 'app-nuevo-pedido',
  standalone: true,
  imports: [PesosDirective, SkeletonComponent, BotonTicketComponent, CommonModule, FormsModule],
  templateUrl: './nuevo-pedido.page.html',
  styleUrls: ['./nuevo-pedido.page.scss'],
})
export class NuevoPedidoPage implements OnInit {
  loadingProductos = true;
  productos: Producto[] = [];
  busquedaProducto = '';

  carrito: ItemCarrito[] = [];
  private claves = 0;
  urlMini = urlMini;

  clienteNombre = '';
  /** Solo los dígitos del número; el indicativo va aparte (Colombia por defecto) */
  clienteTelefono = '';
  prefijo = '57';
  paises = PAISES;
  bandera = bandera;
  riesgo: Riesgo | null = null;
  direccion = '';
  barrio = '';
  /** Envío nacional por transportadora (otra ciudad, pago anticipado) */
  envioNacional = false;
  destinoCiudad = '';
  destinoDepartamento = '';
  destinatarioCedula = '';
  zonas: { id: string; nombre: string; valor: number }[] = [];
  valorDomicilio: number = 0;
  observaciones = '';

  guardando = false;
  errorMsg = '';

  /** Venta en el punto físico (ruta con data.modo = 'local'): queda entregada y cobrada de una vez */
  local = false;
  /** Número de la última venta del local registrada (para imprimir su ticket) */
  ultimaVenta: number | null = null;
  vendedores: { id: string; nombre: string }[] = [];
  vendedorId: string | null = null;
  readonly metodos: { id: MetodoPago; label: string }[] = [
    { id: 'efectivo', label: 'Efectivo' },
    { id: 'transferencia', label: 'Transferencia' },
    { id: 'mixto', label: 'Mixto' },
  ];
  metodo: MetodoPago = 'efectivo';
  efectivo: number | null = null;

  /** Editando un pedido existente (admin y despachador, desde Pedidos → Editar pedido) */
  editarId: string | null = null;
  numeroEditando: number | null = null;
  /** Lo que el pedido ya tenía de cada producto: vuelve al inventario al guardar, así que cuenta como disponible */
  private enPedido = new Map<string, number>();

  constructor(
    private supabase: SupabaseService,
    private router: Router,
    private route: ActivatedRoute,
    private cdr: ChangeDetectorRef
  ) {}

  async ngOnInit(): Promise<void> {
    this.local = this.route.snapshot.data['modo'] === 'local';
    this.editarId = this.local ? null : this.route.snapshot.queryParamMap.get('editar');
    if (this.editarId) await this.cargarPedido(this.editarId);
    await this.cargarProductos();
    if (this.local) await this.cargarVendedores();
    else await this.cargarZonas();
    if (this.editarId) this.armarCarritoDelPedido();
    else this.agregarDesdeCatalogo();
  }

  /** Desde el catálogo llega ?producto=…&color=…: el producto ya queda en el carrito */
  private agregarDesdeCatalogo(): void {
    const q = this.route.snapshot.queryParamMap;
    const producto = this.productos.find((p) => p.id === q.get('producto'));
    if (!producto) return;
    this.agregarProducto(producto);
    const linea = this.carrito.at(-1);
    const color = q.get('color');
    if (linea && color && producto.colores?.some((c) => c.nombre === color)) linea.color = color;
    this.cdr.detectChanges();
  }

  private itemsDelPedido: { producto_id: string; cantidad: number; precio_unitario: number; color: string | null; talla: string | null }[] = [];

  /** Trae el pedido a editar y llena los datos del cliente */
  private async cargarPedido(id: string): Promise<void> {
    const { data, error } = await this.supabase.client
      .from('pedidos')
      .select('numero, estado, cliente_nombre, cliente_telefono, direccion, barrio, valor_domicilio, observaciones, pedido_items(producto_id, cantidad, precio_unitario, color, talla)')
      .eq('id', id)
      .single();
    if (error || !data) {
      this.errorMsg = 'No se encontró el pedido para editar.';
      this.editarId = null;
      return;
    }
    const p = data as any;
    if (p.estado !== 'pendiente' && p.estado !== 'en_ruta') {
      this.errorMsg = 'Este pedido ya no se puede editar.';
      this.editarId = null;
      return;
    }
    this.numeroEditando = p.numero;
    this.clienteNombre = p.cliente_nombre ?? '';
    const t = separarTelefono(p.cliente_telefono);
    this.prefijo = t.prefijo;
    this.clienteTelefono = t.numero;
    this.direccion = p.direccion ?? '';
    this.barrio = p.barrio ?? '';
    this.valorDomicilio = Number(p.valor_domicilio) || 0;
    this.observaciones = p.observaciones ?? '';
    this.itemsDelPedido = p.pedido_items ?? [];
    for (const i of this.itemsDelPedido) this.enPedido.set(i.producto_id, (this.enPedido.get(i.producto_id) ?? 0) + i.cantidad);
  }

  private armarCarritoDelPedido(): void {
    for (const i of this.itemsDelPedido) {
      const producto = this.productos.find((p) => p.id === i.producto_id);
      if (!producto) continue;
      this.carrito.push({
        key: ++this.claves,
        producto,
        cantidad: i.cantidad,
        color: i.color,
        talla: i.talla,
        precioUnitario: Number(i.precio_unitario),
      });
    }
    this.cdr.detectChanges();
  }

  /** Unidades que se pueden pedir: el inventario más lo que el pedido que se edita ya tenía */
  disponible(p: Producto): number {
    return p.stock + (this.enPedido.get(p.id) ?? 0);
  }

  async cargarZonas(): Promise<void> {
    const { data, error } = await this.supabase.client
      .from('zonas_domicilio')
      .select('id, nombre, valor')
      .order('nombre');

    if (!error && data) {
      this.zonas = data;
    }
    this.cdr.detectChanges();
  }

  mostrarSugerenciasBarrio = false;

  get sugerenciasBarrio(): { id: string; nombre: string; valor: number }[] {
    const q = this.barrio.trim().toLowerCase();
    if (!q) return this.zonas;
    return this.zonas.filter((z) => z.nombre.toLowerCase().includes(q));
  }

  seleccionarZona(zona: { nombre: string; valor: number }): void {
    this.barrio = zona.nombre;
    this.valorDomicilio = zona.valor;
    this.mostrarSugerenciasBarrio = false;
  }

  cerrarSugerenciasBarrio(): void {
    // pequeño retraso para que el (mousedown) de la opción alcance a
    // dispararse antes de que el blur del input cierre la lista
    setTimeout(() => (this.mostrarSugerenciasBarrio = false), 150);
  }

  // ---------- Ordenar la dirección con IA (como en Jasta) ----------
  ordenandoDir = false;
  /** Cómo estaba la dirección antes de que la IA la ordenara (para devolverla) */
  dirOriginal = '';
  dirOrdenada = '';
  /** Observaciones antes de pasarles el conjunto, la torre o el apto */
  obsAntes: string | null = null;
  /** Se escribió o cambió la dirección (al editar un pedido no se toca si no la cambian) */
  dirTocada = false;
  private ordenandoAhora: Promise<void> | null = null;

  cambioDireccion(v: string): void {
    this.direccion = v;
    this.dirTocada = true;
  }

  /** El botón: ordena y avisa si algo falla */
  async ordenarDireccion(): Promise<void> {
    await this.ordenar(true);
  }

  /** Al salir del campo la dirección se ordena sola (si la IA no responde, queda como se escribió) */
  ordenarSola(): void {
    if (!this.dirTocada || this.envioNacional || this.direccion.trim().length <= 4 || this.direccion === this.dirOrdenada) return;
    void this.ordenar(false);
  }

  dejarDireccion(): void {
    if (this.obsAntes !== null) this.observaciones = this.obsAntes;
    this.obsAntes = null;
    this.direccion = this.dirOriginal;
    this.dirOriginal = '';
    this.dirOrdenada = '';
    this.dirTocada = false;
  }

  private ordenar(avisarError: boolean): Promise<void> {
    if (this.ordenandoAhora) return this.ordenandoAhora;
    const antes = this.direccion;
    this.ordenandoDir = true;
    this.cdr.detectChanges();
    this.ordenandoAhora = (async () => {
      try {
        // En la dirección queda solo la vía y la placa (así Waze y Maps la encuentran);
        // el conjunto, la torre o el apto pasan a las observaciones y el barrio se quita
        const r = await pedirIa<{ texto: string; extra?: string | null }>(this.supabase.client, { accion: 'direccion', texto: antes, barrio: this.barrio || null }, 15000);
        const nueva = r.texto?.trim();
        // Solo si nadie la cambió mientras tanto
        if (nueva && this.direccion === antes) {
          this.dirTocada = false;
          const extra = r.extra?.trim();
          if (nueva !== antes.trim() || extra) {
            this.dirOriginal = antes;
            this.dirOrdenada = nueva;
            this.direccion = nueva;
            if (extra && !this.observaciones.toLowerCase().includes(extra.toLowerCase())) {
              this.obsAntes = this.observaciones;
              this.observaciones = [extra, this.observaciones.trim()].filter(Boolean).join(' · ');
            } else {
              this.obsAntes = null;
            }
          }
        }
      } catch (e) {
        if (avisarError) void avisar(mensajeError(e));
      } finally {
        this.ordenandoDir = false;
        this.ordenandoAhora = null;
        this.cdr.detectChanges();
      }
    })();
    return this.ordenandoAhora;
  }

  // ---------- Pegar pedido de WhatsApp (como en Jasta) ----------
  pegando = false;
  textoPegado = '';
  resumenPegado: { llenos: string[]; revisar: string[]; ia?: boolean } | null = null;
  leyendoIa = false;

  async pegarDelPortapapeles(): Promise<void> {
    try {
      const t = await navigator.clipboard.readText();
      if (t) this.textoPegado = t;
    } catch {
      void avisar('Pega el mensaje en el cuadro (mantén presionado y Pegar).');
    }
    this.cdr.detectChanges();
  }

  /** La IA (Gemini) lee el mensaje; si no responde, se lee por palabras */
  private async leerConIa(): Promise<PedidoLeido<Producto, { id: string; nombre: string; valor: number }> | null> {
    try {
      const d = await pedirIa<{
        telefono?: string | null; nombre?: string | null; direccion?: string | null; barrio?: string | null; observaciones?: string | null;
        items?: { producto_id: string; cantidad: number; color?: string | null; talla?: string | null }[]; no_entendido?: string[];
      }>(this.supabase.client, {
        accion: 'leer_pedido',
        texto: this.textoPegado,
        productos: this.productos.map((p) => ({ id: p.id, nombre: p.nombre })),
        barrios: this.zonas.map((z) => z.nombre),
      }, 15000);
      if (!d || typeof d !== 'object') return null;
      const porId = new Map(this.productos.map((p) => [p.id, p]));
      const nb = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
      const barrio = d.barrio ? this.zonas.find((z) => nb(z.nombre) === nb(d.barrio!)) ?? null : null;
      const tel = (d.telefono ?? '').replace(/\D/g, '').replace(/^57(?=3\d{9}$)/, '');
      return {
        telefono: /^3\d{9}$/.test(tel) ? tel : null,
        nombre: d.nombre?.trim() || null,
        direccion: d.direccion?.trim() || null,
        barrio,
        barrioTexto: barrio ? null : d.barrio?.trim() || null,
        observaciones: d.observaciones?.trim() || null,
        items: (d.items ?? []).filter((i) => porId.has(String(i.producto_id))).map((i) => ({
          producto: porId.get(String(i.producto_id))!, cantidad: Math.max(1, Math.min(99, Math.round(Number(i.cantidad) || 1))), texto: '',
        })),
        sinEntender: (d.no_entendido ?? []).filter((x) => typeof x === 'string' && x.trim()),
      };
    } catch {
      return null;
    }
  }

  /** Lee el mensaje y llena lo que entienda; lo demás queda para revisar */
  async leerPegado(): Promise<void> {
    this.leyendoIa = true;
    this.cdr.detectChanges();
    const ia = await this.leerConIa();
    this.leyendoIa = false;
    const r = ia ?? leerPedido(this.textoPegado, this.productos, this.zonas);
    const llenos: string[] = [];
    const revisar: string[] = [];
    if (r.telefono) { this.prefijo = '57'; this.cambioTelefono(r.telefono); llenos.push('celular'); }
    if (r.nombre) { this.cambioNombre(r.nombre); llenos.push('nombre'); }
    if (r.direccion) { this.direccion = r.direccion; llenos.push('dirección'); this.dirTocada = true; setTimeout(() => this.ordenarSola()); }
    if (r.barrio) { this.seleccionarZona(r.barrio); llenos.push('barrio'); }
    else if (r.barrioTexto) { this.barrio = r.barrioTexto; revisar.push(`el barrio "${r.barrioTexto}" no está en la lista`); }
    if (r.observaciones) { this.observaciones = [this.observaciones.trim(), r.observaciones].filter(Boolean).join('. '); llenos.push('observaciones'); }
    let agregados = 0;
    for (const it of r.items) {
      for (let k = 0; k < it.cantidad; k++) {
        const antes = this.cantidadEnCarrito(it.producto.id);
        this.agregarProducto(it.producto);
        if (this.cantidadEnCarrito(it.producto.id) > antes) agregados++;
      }
      if (this.cantidadEnCarrito(it.producto.id) < it.cantidad) revisar.push(`no hay suficiente de ${it.producto.nombre}`);
    }
    if (r.items.length) llenos.push(r.items.length === 1 ? '1 producto' : r.items.length + ' productos');
    if (r.items.some((it) => this.tieneVariantes(it.producto))) revisar.push('escoge el color o la talla');
    if (r.sinEntender.length) revisar.push('no entendí "' + r.sinEntender.slice(0, 3).join('", "') + '"');
    if (!r.telefono) revisar.push('falta el celular');
    if (!r.items.length || !agregados) revisar.push('agrega los productos');
    this.resumenPegado = { llenos, revisar, ia: !!ia };
    this.cdr.detectChanges();
    // Con el celular se revisa el historial del cliente
    if (r.telefono) await this.buscarRiesgo();
  }

  volver(): void {
    const volverA = (this.route.snapshot.data['volverA'] as string) ?? '/vendedor';
    this.router.navigateByUrl(volverA);
  }

  async cargarProductos(): Promise<void> {
    this.loadingProductos = true;
    const { data, error } = await this.supabase.client
      .from('productos')
      .select(
        'id, nombre, sku, descripcion, categoria, precio_base, precio_sugerido, costo, stock, imagen_url, activo, tallas, tallas_agotadas, colores:producto_colores(id, nombre, hex, imagen_url, orden, disponible)'
      )
      .eq('activo', true)
      .order('nombre');

    if (!error && data) {
      // Los colores y tallas marcados como agotados en Inventario no se pueden pedir
      type ConAgotados = Producto & { tallas_agotadas?: string[] | null; colores?: (ProductoColor & { disponible?: boolean })[] };
      this.productos = (data as ConAgotados[]).filter((p) => this.disponible(p) > 0).map((p) => ({
        ...p,
        tallas: (p.tallas ?? []).filter((t) => !(p.tallas_agotadas ?? []).includes(t)),
        colores: [...(p.colores ?? [])].filter((c) => c.disponible !== false).sort((a, b) => a.orden - b.orden || a.id - b.id),
      }));
    }
    this.loadingProductos = false;
    this.cdr.detectChanges();
  }

  get productosFiltrados(): Producto[] {
    if (!this.busquedaProducto.trim()) return this.productos;
    const q = this.busquedaProducto.trim().toLowerCase();
    return this.productos.filter(
      (p) => p.nombre.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q)
    );
  }

  // Cuánto de un producto ya está en el carrito (para no dejar agregar más del stock disponible)
  cantidadEnCarrito(productoId: string): number {
    return this.carrito.filter((i) => i.producto.id === productoId).reduce((s, i) => s + i.cantidad, 0);
  }

  tieneVariantes(p: Producto): boolean {
    return !!(p.colores?.length || p.tallas?.length);
  }

  agregarProducto(producto: Producto): void {
    if (this.cantidadEnCarrito(producto.id) >= this.disponible(producto)) return;
    // Con colores o tallas, cada vez que se agrega es una línea nueva (puede ser otra variante)
    const existente = this.tieneVariantes(producto) ? null : this.carrito.find((i) => i.producto.id === producto.id);

    if (existente) {
      existente.cantidad++;
    } else {
      // Si solo hay un color o una talla, ya queda elegida
      const color = producto.colores?.length === 1 ? producto.colores[0].nombre : null;
      const talla = producto.tallas?.length === 1 ? producto.tallas[0] : null;
      this.carrito.push({ key: ++this.claves, producto, cantidad: 1, color, talla, precioUnitario: producto.precio_sugerido });
    }
  }

  elegir(item: ItemCarrito, campo: 'color' | 'talla', valor: string): void {
    item[campo] = item[campo] === valor ? null : valor;
  }

  /** Le falta elegir color o talla */
  faltaVariante(item: ItemCarrito): boolean {
    return (!!item.producto.colores?.length && !item.color) || (!!item.producto.tallas?.length && !item.talla);
  }

  incrementar(item: ItemCarrito): void {
    if (this.cantidadEnCarrito(item.producto.id) < this.disponible(item.producto)) {
      item.cantidad++;
    }
  }

  decrementar(item: ItemCarrito): void {
    item.cantidad--;
    if (item.cantidad <= 0) {
      this.quitarDelCarrito(item);
    }
  }

  quitarDelCarrito(item: ItemCarrito): void {
    this.carrito = this.carrito.filter((i) => i.key !== item.key);
  }

  // Comisión que deja ESTE item con el precio actual (puede subir si el
  // vendedor editó el precio hacia arriba, o bajar si lo editó hacia abajo)
  comisionDe(item: ItemCarrito): number {
    return item.cantidad * (item.precioUnitario - item.producto.precio_base);
  }

  get subtotal(): number {
    return this.carrito.reduce((sum, i) => sum + i.cantidad * i.precioUnitario, 0);
  }

  get comisionTotal(): number {
    return this.carrito.reduce((sum, i) => sum + this.comisionDe(i), 0);
  }

  get total(): number {
    return this.subtotal + (Number(this.valorDomicilio) || 0);
  }

  get errorTel(): string {
    return errorTelefono(this.prefijo, this.clienteTelefono);
  }

  /** Lo que se guarda: 10 dígitos si es de Colombia; "+<indicativo> <número>" si no */
  private telefonoGuardar(): string {
    return unirTelefono(this.prefijo, this.clienteTelefono);
  }

  /** Teléfono: solo números (si pegan "+57 300 123 4567" se quita el 57) */
  cambioTelefono(v: string): void {
    let n = (v ?? '').replace(/\D/g, '');
    if (this.prefijo === '57' && n.length > 10 && n.startsWith('57')) n = n.slice(2);
    n = n.slice(0, this.prefijo === '57' ? 10 : 14);
    this.clienteTelefono = n;
    const el = document.getElementById('np-tel') as HTMLInputElement | null;
    if (el && el.value !== n) el.value = n;
  }

  /** Nombre: solo letras, espacios y signos de nombres (tildes, ñ, punto, guion) */
  cambioNombre(v: string): void {
    const limpio = limpiarNombre(v ?? '');
    this.clienteNombre = limpio;
    const el = document.getElementById('np-nombre') as HTMLInputElement | null;
    if (el && el.value !== limpio) el.value = limpio;
  }

  /** Al terminar de escribir el teléfono: ¿el cliente ha tenido problemas antes? */
  async buscarRiesgo(): Promise<void> {
    this.riesgo = null;
    const tel = this.telefonoGuardar();
    if (this.clienteTelefono.length < 7 || this.errorTel || this.editarId) return this.cdr.detectChanges();
    const { data } = await this.supabase.client.rpc('riesgo_cliente', { p_telefono: tel });
    const r = data as Riesgo | null;
    if (tel === this.telefonoGuardar()) this.riesgo = r?.nivel ? r : null;
    this.cdr.detectChanges();
  }

  resumenRiesgo(r: Riesgo): string {
    const p: string[] = [];
    if (r.rechazados) p.push(`${r.rechazados} ${r.rechazados === 1 ? 'pedido salió y se canceló' : 'pedidos salieron y se cancelaron'}`);
    if (r.devoluciones) p.push(`${r.devoluciones} ${r.devoluciones === 1 ? 'devolución' : 'devoluciones'}`);
    if (r.novedades) p.push(`${r.novedades} ${r.novedades === 1 ? 'novedad' : 'novedades'} de entrega`);
    p.push(`${r.entregados} de ${r.pedidos} entregados`);
    return p.join(' · ');
  }

  /** Si el mismo teléfono ya pidió en las últimas 24 horas, pregunta antes de crear otro. Devuelve si se sigue. */
  private async seguirSiHayParecido(productos: string[]): Promise<boolean> {
    const { data, error } = await this.supabase.client.rpc('pedidos_parecidos', { p_telefono: this.telefonoGuardar(), p_productos: productos });
    const lista = (error ? [] : (data ?? [])) as { numero: number; estado: string; created_at: string; vendedor: string; productos: string | null; mismos: boolean; canal: string }[];
    if (!lista.length) return true;
    const ESTADO: Record<string, string> = { pendiente: 'en la tienda', en_ruta: 'en ruta', entregado: 'entregado' };
    const p = lista.find((x) => x.mismos) ?? lista[0];
    const hace = Math.max(1, Math.round((Date.now() - new Date(p.created_at).getTime()) / 60000));
    const cuando = hace < 60 ? `hace ${hace} min` : `hace ${Math.round(hace / 60)} h`;
    return confirmar(
      `${p.mismos ? 'Este cliente ya tiene un pedido con estos mismos productos' : 'Este cliente ya hizo un pedido'} ${cuando}: ` +
        `#${p.numero} (${p.canal === 'local' ? 'venta en el local' : ESTADO[p.estado] ?? p.estado}${p.vendedor ? ', de ' + p.vendedor : ''}) · ${p.productos ?? ''}` +
        (lista.length > 1 ? `. Y ${lista.length - 1} más en las últimas 24 horas.` : '.') +
        ' ¿Crear este pedido de todas formas?',
      { titulo: '⚠️ ¿Pedido repetido?', aceptar: 'Crear de todas formas', cancelar: 'Es el mismo, no crear' }
    );
  }

  async onCrearPedido(): Promise<void> {
    this.errorMsg = '';
    if (this.clienteNombre.trim() && !/\p{L}/u.test(this.clienteNombre)) {
      this.errorMsg = 'El nombre debe tener letras.';
      return;
    }
    if (!this.local && !this.clienteTelefono) {
      this.errorMsg = 'Escribe el teléfono del cliente.';
      return;
    }
    if (this.errorTel) {
      this.errorMsg = this.errorTel;
      return;
    }

    if (this.carrito.length === 0) {
      this.errorMsg = 'Agrega al menos un producto al pedido.';
      return;
    }

    const sinVariante = this.carrito.find((i) => this.faltaVariante(i));
    if (sinVariante) {
      const falta = [!sinVariante.color && sinVariante.producto.colores?.length ? 'color' : '', !sinVariante.talla && sinVariante.producto.tallas?.length ? 'talla' : '']
        .filter(Boolean)
        .join(' y ');
      this.errorMsg = `Elige ${falta} de ${sinVariante.producto.nombre}.`;
      return;
    }

    if (this.local) return this.registrarVentaLocal();

    if (!this.clienteNombre || !this.direccion) {
      this.errorMsg = 'Nombre del cliente y dirección son obligatorios.';
      return;
    }

    if (this.envioNacional && !this.editarId) {
      if (this.destinoCiudad.trim().length < 3 || this.destinoDepartamento.trim().length < 3) {
        this.errorMsg = 'Escribe la ciudad y el departamento de destino.';
        return;
      }
      const cc = this.destinatarioCedula.replace(/[^0-9A-Za-z]/g, '');
      if (cc.length < 5 || cc.length > 15) {
        this.errorMsg = 'Revisa la cédula del destinatario (la pide la transportadora).';
        return;
      }
    }

    this.guardando = true;

    const items = this.carrito.map((i) => ({
      producto_id: i.producto.id,
      cantidad: i.cantidad,
      precio_unitario: i.precioUnitario,
      precio_base: i.producto.precio_base,
      color: i.color,
      talla: i.talla,
    }));

    if (this.editarId) {
      const { error } = await this.supabase.client.rpc('editar_pedido', {
        p_pedido_id: this.editarId,
        p_cliente_nombre: this.clienteNombre,
        p_cliente_telefono: this.telefonoGuardar() || null,
        p_direccion: this.direccion,
        p_barrio: this.barrio || null,
        p_valor_domicilio: Number(this.valorDomicilio) || 0,
        p_observaciones: this.observaciones || null,
        p_items: items,
      });
      this.guardando = false;
      if (error) {
        this.errorMsg = error.message.includes('editar_pedido') ? 'Editar pedidos aún no está activo en la base de datos.' : error.message;
        this.cdr.detectChanges();
        return;
      }
      avisar(`Pedido #${this.numeroEditando} actualizado.`);
      this.volver();
      return;
    }

    // Pedido nuevo: si el mismo teléfono ya pidió en las últimas 24 horas, se pregunta antes
    if (!(await this.seguirSiHayParecido(items.map((i) => i.producto_id)))) {
      this.guardando = false;
      this.cdr.detectChanges();
      return;
    }

    const { data, error } = await this.supabase.client.rpc('crear_pedido', {
      p_cliente_nombre: this.clienteNombre,
      p_cliente_telefono: this.telefonoGuardar() || null,
      p_direccion: this.direccion,
      p_barrio: this.barrio || null,
      p_valor_domicilio: Number(this.valorDomicilio) || 0,
      p_observaciones: this.observaciones || null,
      p_items: items,
    });

    this.guardando = false;

    if (error) {
      // error.message trae el texto exacto del raise exception en Postgres,
      // por ejemplo "Stock insuficiente para el producto ...: disponible 2, solicitado 5"
      this.errorMsg = error.message;
      this.cdr.detectChanges();
      return;
    }

    const numeroPedido = data as number;
    if (this.envioNacional) {
      const { data: ped } = await this.supabase.client.from('pedidos').select('id').eq('numero', numeroPedido).maybeSingle();
      const { error: errEnvio } = ped
        ? await this.supabase.client.rpc('marcar_envio_nacional', {
            p_pedido: (ped as { id: string }).id, p_ciudad: this.destinoCiudad.trim(),
            p_departamento: this.destinoDepartamento.trim(), p_cedula: this.destinatarioCedula.trim(),
          })
        : { error: { message: 'No se encontró el pedido' } };
      if (errEnvio) avisar(`Pedido #${numeroPedido} creado, pero no quedó como envío nacional: ${errEnvio.message}`);
      else avisar(`Pedido #${numeroPedido} creado como envío nacional a ${this.destinoCiudad.trim()}.`);
    } else {
      avisar(`Pedido #${numeroPedido} creado con éxito.`);
    }

    const volverA = (this.route.snapshot.data['volverA'] as string) ?? '/vendedor';
    this.router.navigateByUrl(volverA);
  }

  private async cargarVendedores(): Promise<void> {
    const { data } = await this.supabase.client
      .from('profiles')
      .select('id, nombre')
      .contains('roles', ['vendedor'])
      .eq('activo', true)
      .order('nombre');
    this.vendedores = (data ?? []) as { id: string; nombre: string }[];
    this.cdr.detectChanges();
  }

  private async registrarVentaLocal(): Promise<void> {
    if (this.metodo === 'mixto') {
      const e = Number(this.efectivo) || 0;
      if (e <= 0 || e >= this.subtotal) {
        this.errorMsg = `En el pago mixto, el efectivo debe ser mayor que 0 y menor que ${this.formatoMoneda(this.subtotal)}.`;
        return;
      }
    }
    this.guardando = true;
    const { data, error } = await this.supabase.client.rpc('registrar_venta_local', {
      p_cliente_nombre: this.clienteNombre || null,
      p_cliente_telefono: this.telefonoGuardar() || null,
      p_observaciones: this.observaciones || null,
      p_items: this.carrito.map((i) => ({
        producto_id: i.producto.id,
        cantidad: i.cantidad,
        precio_unitario: i.precioUnitario,
        color: i.color,
        talla: i.talla,
      })),
      p_metodo: this.metodo,
      p_efectivo: this.metodo === 'mixto' ? Number(this.efectivo) : null,
      p_vendedor: this.vendedorId,
    });
    this.guardando = false;
    if (error) {
      this.errorMsg = error.message;
      this.cdr.detectChanges();
      return;
    }
    // En vez de un aviso, queda arriba la venta con el botón para imprimir el ticket
    this.ultimaVenta = data as number;
    window.scrollTo({ top: 0, behavior: 'smooth' });
    // Queda en blanco para la siguiente venta (el vendedor elegido se mantiene)
    this.carrito = [];
    this.clienteNombre = this.clienteTelefono = this.observaciones = '';
    this.prefijo = '57';
    this.riesgo = null;
    this.metodo = 'efectivo';
    this.efectivo = null;
    await this.cargarProductos();
    this.cdr.detectChanges();
  }

  formatoMoneda(valor: number): string {
    return (valor || 0).toLocaleString('es-CO', {
      style: 'currency',
      currency: 'COP',
      maximumFractionDigits: 0,
    });
  }
}