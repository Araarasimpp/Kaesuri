import { AfterViewInit, Component, ElementRef, OnDestroy, computed, inject, signal, viewChild } from '@angular/core';
import { Router, RouterLink, RouterLinkActive } from '@angular/router';
import { IonIcon } from '@ionic/angular';
import { addIcons } from 'ionicons';
import {
  bagHandleOutline, bicycleOutline, briefcaseOutline, checkmarkCircle, chevronDownOutline, chevronForwardOutline, closeCircle,
  createOutline, logOutOutline, moonOutline, paperPlaneOutline, pricetagOutline, searchOutline, storefrontOutline, sunnyOutline,
} from 'ionicons/icons';
import { SupabaseService, UserRole, areasDe, rolesDe } from '../../core/services/supabase.service';
import { ThemeService } from '../../core/services/theme.service';
import { Preferencia, PresenciaService } from '../../core/services/presencia.service';
import { NavMovilService } from '../../shared/nav-movil/nav-movil.service';
import { AvatarComponent } from '../../shared/avatar/avatar.component';
import { cambiarTemaConCirculo } from '../../shared/animar/animar';

const NOMBRE_ROL: Record<UserRole, string> = {
  admin: 'Administrador',
  despachador: 'Despachador',
  vendedor: 'Vendedor',
  domiciliario: 'Domiciliario',
  venta_local: 'Venta local',
  recolector: 'Recolector',
};

const ICONO_AREA: Record<UserRole, string> = {
  admin: 'briefcase-outline',
  despachador: 'paper-plane-outline',
  vendedor: 'pricetag-outline',
  domiciliario: 'bicycle-outline',
  venta_local: 'storefront-outline',
  recolector: 'bag-handle-outline',
};

const normal = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/**
 * "Tú" (pestaña de la barra del celular, como en Jasta y WhatsApp): tu foto y tu nombre arriba
 * (al tocarlos se abre Mi perfil) y debajo todas las páginas del área en listas agrupadas.
 * Reemplaza al antiguo menú "Más".
 */
@Component({
  selector: 'app-tu',
  standalone: true,
  host: { class: 'jt' },
  imports: [RouterLink, RouterLinkActive, IonIcon, AvatarComponent],
  styles: [
    `
      :host { display: block; min-height: 100%; background: var(--bg); color: var(--text); }
      .tu { max-width: 620px; margin: 0 auto; padding: 0 16px 110px; }

      .tu-barra { position: sticky; top: 0; z-index: 5; display: grid; grid-template-columns: 1fr auto 1fr; align-items: center;
        margin: 0 -16px; padding: 10px 16px; transition: background 200ms ease, box-shadow 200ms ease; }
      .tu-barra.chico { background: color-mix(in srgb, var(--bg) 72%, transparent);
        -webkit-backdrop-filter: blur(18px) saturate(180%); backdrop-filter: blur(18px) saturate(180%);
        box-shadow: 0 1px 0 var(--border); }
      .tu-mini { font-size: 16px; font-weight: 700; opacity: 0; transform: translateY(6px); transition: opacity 200ms ease, transform 200ms ease;
        white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 52vw; }
      .tu-barra.chico .tu-mini { opacity: 1; transform: none; }
      .tu-der { display: flex; gap: 8px; justify-self: end; }
      .tu-circ { width: 40px; height: 40px; display: grid; place-items: center; border-radius: 50%; cursor: pointer; text-decoration: none;
        border: 1px solid color-mix(in srgb, var(--text) 12%, transparent); color: var(--text); font-size: 19px;
        background: color-mix(in srgb, var(--surface) 55%, transparent);
        -webkit-backdrop-filter: blur(12px) saturate(180%); backdrop-filter: blur(12px) saturate(180%);
        box-shadow: inset 0 1px 1px rgba(255, 255, 255, 0.25); -webkit-tap-highlight-color: transparent; }
      .tu-circ:active { transform: scale(0.94); }
      .tu-der .tu-circ { width: auto; padding: 0 4px; border-radius: 999px; display: flex; gap: 0; }
      .tu-der .tu-circ > * { width: 36px; height: 34px; display: grid; place-items: center; border: none; background: none; color: inherit; font-size: 19px; cursor: pointer; padding: 0; }

      .tu-buscar { position: relative; display: block; margin: 4px 0 8px; }
      .tu-buscar > ion-icon { position: absolute; left: 14px; top: 50%; transform: translateY(-50%); font-size: 18px; color: var(--text-muted); }
      .tu-buscar input { width: 100%; height: 44px; box-sizing: border-box; padding: 0 40px 0 42px; border: 1px solid var(--border); border-radius: 14px;
        background: var(--surface); color: var(--text); font: inherit; font-size: 15px; outline: none; }
      .tu-buscar .limpiar { position: absolute; right: 6px; top: 50%; transform: translateY(-50%); border: none; background: none; color: var(--text-muted);
        font-size: 20px; width: 30px; height: 30px; display: grid; place-items: center; cursor: pointer; padding: 0; }

      .tu-cab { display: flex; flex-direction: column; align-items: center; padding: 8px 0 18px; position: relative; }
      .tu-nota { position: relative; z-index: 1; margin-bottom: -10px; display: inline-flex; align-items: center; gap: 7px; max-width: 80%;
        padding: 7px 13px; border-radius: 16px; border: none; cursor: pointer; font: inherit; font-size: 12.5px; color: var(--text-soft);
        background: var(--surface-2); box-shadow: 0 4px 12px rgba(0, 0, 0, 0.12); }
      .tu-nota::after { content: ''; position: absolute; left: 50%; bottom: -5px; width: 10px; height: 10px; margin-left: -5px; border-radius: 50%; background: var(--surface-2); }
      .tu-punto { width: 9px; height: 9px; border-radius: 50%; background: #80848e; flex-shrink: 0; }
      .tu-punto.activo { background: #23a55a; }
      .tu-punto.ausente { background: #f0b232; }
      .tu-estados { position: absolute; top: 40px; z-index: 6; min-width: 240px; padding: 6px; border-radius: 18px; background: var(--surface);
        box-shadow: var(--shadow-pop); border: 1px solid var(--border); animation: tu-pop 180ms cubic-bezier(0.3, 1.4, 0.5, 1) both; }
      @keyframes tu-pop { from { opacity: 0; transform: scale(0.9) translateY(-6px); } }
      .tu-estados button { width: 100%; display: flex; align-items: center; gap: 10px; padding: 10px 12px; border: none; border-radius: 12px;
        background: none; color: var(--text); font: inherit; font-size: 14.5px; text-align: left; cursor: pointer; }
      .tu-estados button.on { background: var(--surface-2); font-weight: 650; }
      .tu-estados small { display: block; color: var(--text-muted); font-size: 12px; font-weight: 400; }
      .tu-capa { position: fixed; inset: 0; z-index: 4; border: none; background: transparent; padding: 0; }
      .tu-foto { display: block; border-radius: 50%; -webkit-tap-highlight-color: transparent; transition: transform 160ms ease; }
      .tu-foto:active { transform: scale(0.96); }
      .tu-nombre { margin-top: 12px; display: inline-flex; align-items: center; gap: 4px; color: var(--text); text-decoration: none;
        font-size: 25px; font-weight: 750; letter-spacing: -0.02em; text-align: center; }
      .tu-nombre ion-icon { font-size: 17px; color: var(--text-soft); }
      .tu-rol { margin: 2px 0 0; color: var(--text-muted); font-size: 14px; text-align: center; }

      .tu-tit { margin: 18px 4px 7px; font-size: 13px; font-weight: 650; color: var(--text-soft); }
      .tu-grupo { border-radius: 18px; background: var(--surface); overflow: hidden; border: 1px solid var(--border); }
      .tu-fila { display: flex; align-items: center; gap: 14px; min-height: 50px; padding: 0 14px; color: var(--text); text-decoration: none;
        font: inherit; font-size: 15.5px; width: 100%; box-sizing: border-box; border: none; background: none; cursor: pointer; text-align: left;
        -webkit-tap-highlight-color: transparent; }
      .tu-fila + .tu-fila .tu-txt { box-shadow: 0 -1px 0 var(--border); }
      .tu-fila > ion-icon:first-child { font-size: 21px; color: var(--text-soft); flex-shrink: 0; }
      .tu-txt { flex: 1; align-self: stretch; display: flex; align-items: center; justify-content: space-between; gap: 10px; min-width: 0; }
      .tu-txt span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .tu-flecha { font-size: 16px; color: var(--text-muted); flex-shrink: 0; }
      .tu-check { font-size: 19px; color: var(--accent); flex-shrink: 0; }
      .tu-fila:active { background: var(--hover); }
      .tu-fila.active > ion-icon:first-child { color: var(--accent); }
      .tu-fila.peligro, .tu-fila.peligro > ion-icon:first-child { color: var(--danger); }
      .tu-vacio { margin: 24px 0; text-align: center; color: var(--text-soft); font-size: 14px; }
      @media (min-width: 861px) { .tu { padding-top: 16px; } }
    `,
  ],
  template: `
    <div class="tu">
      <header class="tu-barra" [class.chico]="nombreFuera()">
        <button type="button" class="tu-circ" aria-label="Buscar página" (click)="alternarBuscar()"><ion-icon name="search-outline"></ion-icon></button>
        <span class="tu-mini" aria-hidden="true">{{ nombre() }}</span>
        <div class="tu-der">
          <span class="tu-circ">
            <button type="button" (click)="cambiarTema($event)" [attr.aria-label]="theme.isDark() ? 'Modo claro' : 'Modo oscuro'">
              <ion-icon [name]="theme.isDark() ? 'sunny-outline' : 'moon-outline'"></ion-icon></button>
            <a [routerLink]="rutaPerfil()" aria-label="Editar perfil"><ion-icon name="create-outline"></ion-icon></a>
          </span>
        </div>
      </header>

      @if (buscando()) {
        <label class="tu-buscar">
          <ion-icon name="search-outline" aria-hidden="true"></ion-icon>
          <input #campo type="search" placeholder="Buscar página (ej: gastos, ranking)" aria-label="Buscar página" autocomplete="off"
            [value]="busca()" (input)="busca.set($any($event.target).value)" />
          @if (busca()) {
            <button type="button" class="limpiar" aria-label="Borrar búsqueda" (click)="busca.set('')"><ion-icon name="close-circle"></ion-icon></button>
          }
        </label>
      }

      <section class="tu-cab">
        <button type="button" class="tu-nota" (click)="estados.set(!estados())" [attr.aria-expanded]="estados()" aria-label="Cambiar mi estado">
          <span [class]="'tu-punto ' + presencia.miEstado()"></span>{{ textoEstado() }}
        </button>
        @if (estados()) {
          <button class="tu-capa" aria-label="Cerrar" (click)="estados.set(false)"></button>
          <div class="tu-estados" role="radiogroup" aria-label="Mi estado">
            @for (e of estadosYo; track e.valor) {
              <button type="button" role="radio" [class.on]="presencia.preferencia() === e.valor" [attr.aria-checked]="presencia.preferencia() === e.valor"
                (click)="elegir(e.valor)">
                <span [class]="'tu-punto ' + e.punto"></span>
                <span>{{ e.etiqueta }}<small>{{ e.ayuda }}</small></span>
              </button>
            }
          </div>
        }
        <a class="tu-foto" [routerLink]="rutaPerfil()" aria-label="Mi perfil: cambiar foto y nombre">
          <app-avatar [nombre]="sb.perfil()?.nombre" [foto]="sb.perfil()?.avatar_url" [usuario]="sb.perfil()?.id" [tam]="104"></app-avatar>
        </a>
        <a #nombreEl class="tu-nombre" [routerLink]="rutaPerfil()">{{ nombre() }}<ion-icon name="chevron-down-outline" aria-hidden="true"></ion-icon></a>
        <p class="tu-rol">{{ rolesTexto() }}</p>
      </section>

      @if (buscando() && busca().trim()) {
        <div class="tu-grupo">
          @for (item of encontradas(); track item.path) {
            <a class="tu-fila" [routerLink]="item.path" routerLinkActive="active" [routerLinkActiveOptions]="{ exact: item.path === nav.raiz() }">
              <ion-icon [name]="item.icon"></ion-icon>
              <span class="tu-txt"><span>{{ item.label }}</span><ion-icon class="tu-flecha" name="chevron-forward-outline"></ion-icon></span>
            </a>
          }
        </div>
        @if (!encontradas().length) { <p class="tu-vacio">No encontramos esa página. Prueba con otra palabra.</p> }
      } @else {
        @if (nav.frecuentes().length) {
          <h3 class="tu-tit">Lo que más usas</h3>
          <div class="tu-grupo">
            @for (item of nav.frecuentes(); track item.path) {
              <a class="tu-fila" [routerLink]="item.path">
                <ion-icon [name]="item.icon"></ion-icon>
                <span class="tu-txt"><span>{{ item.label }}</span><ion-icon class="tu-flecha" name="chevron-forward-outline"></ion-icon></span>
              </a>
            }
          </div>
        }
        @if (paginas().length) {
          <h3 class="tu-tit">Páginas</h3>
          <div class="tu-grupo">
            @for (item of paginas(); track item.path) {
              <a class="tu-fila" [routerLink]="item.path">
                <ion-icon [name]="item.icon"></ion-icon>
                <span class="tu-txt"><span>{{ item.label }}</span><ion-icon class="tu-flecha" name="chevron-forward-outline"></ion-icon></span>
              </a>
            }
          </div>
        }
        @if (areas().length > 1) {
          <h3 class="tu-tit">Cambiar de área</h3>
          <div class="tu-grupo">
            @for (a of areas(); track a.ruta) {
              <button type="button" class="tu-fila" [class.active]="a.ruta === nav.raiz()" [attr.aria-current]="a.ruta === nav.raiz() ? 'page' : null" (click)="irArea(a.ruta)">
                <ion-icon [name]="iconoArea(a.rol)"></ion-icon>
                <span class="tu-txt"><span>{{ a.etiqueta }}</span>
                  @if (a.ruta === nav.raiz()) { <ion-icon class="tu-check" name="checkmark-circle" aria-label="Estás aquí"></ion-icon> }
                  @else { <ion-icon class="tu-flecha" name="chevron-forward-outline"></ion-icon> }
                </span>
              </button>
            }
          </div>
        }
        <div class="tu-grupo" style="margin-top: 22px">
          <button type="button" class="tu-fila peligro" (click)="salir()">
            <ion-icon name="log-out-outline"></ion-icon>
            <span class="tu-txt"><span>Cerrar sesión</span></span>
          </button>
        </div>
      }
    </div>
  `,
})
export class TuPage implements AfterViewInit, OnDestroy {
  sb = inject(SupabaseService);
  nav = inject(NavMovilService);
  theme = inject(ThemeService);
  presencia = inject(PresenciaService);
  private router = inject(Router);
  private nombreEl = viewChild<ElementRef<HTMLElement>>('nombreEl');
  private campo = viewChild<ElementRef<HTMLInputElement>>('campo');
  private io?: IntersectionObserver;

  readonly estadosYo: { valor: Preferencia; etiqueta: string; ayuda: string; punto: string }[] = [
    { valor: 'auto', etiqueta: 'Activo', ayuda: 'Pasas a ausente solo si no usas la app', punto: 'activo' },
    { valor: 'ausente', etiqueta: 'Ausente', ayuda: 'Los demás te ven ausente', punto: 'ausente' },
    { valor: 'invisible', etiqueta: 'Invisible', ayuda: 'Te ven desconectado, pero sigues usando la app', punto: '' },
  ];

  buscando = signal(false);
  busca = signal('');
  estados = signal(false);
  /** Cuando el nombre grande sube y se esconde, aparece pequeño en la barra de arriba */
  nombreFuera = signal(false);
  nombre = computed(() => this.sb.perfil()?.nombre ?? '');
  rolesTexto = computed(() => {
    const p = this.sb.perfil();
    return p ? rolesDe(p).map((r) => NOMBRE_ROL[r] ?? r).join(' · ') : '';
  });
  rutaPerfil = computed(() => this.nav.raiz() + '/perfil');
  areas = computed(() => {
    const p = this.sb.perfil();
    return p ? areasDe(p) : [];
  });
  textoEstado = computed(() => {
    const p = this.presencia.preferencia();
    return p === 'invisible' ? 'Invisible para los demás' : p === 'ausente' ? 'En este momento estoy ausente' : 'En este momento estoy disponible';
  });
  /** Las páginas que no están en la barra de abajo (Mi perfil ya está en la foto) */
  paginas = computed(() => {
    const enBarra = new Set(this.nav.tabs().map((t) => t.path));
    return this.nav.todos().filter((i) => !enBarra.has(i.path) && i.path !== this.rutaPerfil());
  });
  encontradas = computed(() => {
    const q = normal(this.busca());
    return q ? this.nav.todos().filter((it) => normal(it.label).includes(q)) : [];
  });

  constructor() {
    addIcons({
      bagHandleOutline, bicycleOutline, briefcaseOutline, checkmarkCircle, chevronDownOutline, chevronForwardOutline, closeCircle,
      createOutline, logOutOutline, moonOutline, paperPlaneOutline, pricetagOutline, searchOutline, storefrontOutline, sunnyOutline,
    });
    void this.sb.getCurrentProfile();
  }

  ngAfterViewInit(): void {
    const el = this.nombreEl()?.nativeElement;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    this.io = new IntersectionObserver(([e]) => this.nombreFuera.set(!e.isIntersecting && e.boundingClientRect.top < 120), {
      rootMargin: '-70px 0px 0px 0px',
    });
    this.io.observe(el);
  }

  ngOnDestroy(): void {
    this.io?.disconnect();
  }

  cambiarTema(ev: Event): void {
    cambiarTemaConCirculo(ev, () => this.theme.toggle());
  }

  alternarBuscar(): void {
    this.buscando.set(!this.buscando());
    if (!this.buscando()) this.busca.set('');
    else setTimeout(() => this.campo()?.nativeElement.focus(), 0);
  }

  elegir(p: Preferencia): void {
    this.presencia.elegir(p);
    this.estados.set(false);
  }

  iconoArea(rol: UserRole): string {
    return ICONO_AREA[rol] ?? 'apps-outline';
  }

  irArea(ruta: string): void {
    if (ruta !== this.nav.raiz()) void this.router.navigateByUrl(ruta);
  }

  async salir(): Promise<void> {
    await this.sb.logout();
    void this.router.navigateByUrl('/auth/login');
  }
}
