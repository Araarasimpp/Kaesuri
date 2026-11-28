// src/app/shared/nav-movil/nav-movil.component.ts
// Barra de navegación de abajo en el celular. Flota por encima de la barra de gestos
// del iPhone y muestra las secciones principales con su nombre; "Más" abre todas las
// opciones del área (también el tema y cerrar sesión), así ninguna queda escondida.
import { cambiarTemaConCirculo } from '../animar/animar';
import { Component, HostBinding, HostListener, Input, computed, effect, signal } from '@angular/core';
import { NavigationEnd, Router, RouterLink, RouterLinkActive } from '@angular/router';
import { IonIcon } from '@ionic/angular';
import { addIcons } from 'ionicons';
import {
  add,
  appsOutline,
  bagHandleOutline,
  bicycleOutline,
  briefcaseOutline,
  checkmarkCircle,
  closeOutline,
  logOutOutline,
  moonOutline,
  paperPlaneOutline,
  pricetagOutline,
  storefrontOutline,
  sunnyOutline,
} from 'ionicons/icons';
import { filter } from 'rxjs';
import { SupabaseService, UserRole, areasDe } from '../../core/services/supabase.service';
import { ThemeService } from '../../core/services/theme.service';

/** Ícono de cada área (para "Cambiar de área") */
const ICONO_AREA: Record<UserRole, string> = {
  admin: 'briefcase-outline',
  despachador: 'paper-plane-outline',
  vendedor: 'pricetag-outline',
  domiciliario: 'bicycle-outline',
  venta_local: 'storefront-outline',
  recolector: 'bag-handle-outline',
};

export interface ItemNav {
  label: string;
  path: string;
  icon: string;
}

const normal = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

@Component({
  selector: 'app-nav-movil',
  standalone: true,
  imports: [RouterLink, RouterLinkActive, IonIcon],
  styleUrls: ['./nav-movil.component.scss'],
  template: `
    <nav class="nav" aria-label="Navegación">
      @for (it of izquierda; track it.path) {
        <a [routerLink]="it.path" routerLinkActive="activo" [routerLinkActiveOptions]="{ exact: it.path === raiz }" class="tab">
          <ion-icon [name]="it.icon" aria-hidden="true"></ion-icon><span>{{ it.label }}</span>
        </a>
      }
      @if (accion) {
        <a [routerLink]="accion.path" class="accion" [attr.aria-label]="accion.label"><ion-icon name="add" aria-hidden="true"></ion-icon></a>
      }
      @for (it of derecha; track it.path) {
        <a [routerLink]="it.path" routerLinkActive="activo" [routerLinkActiveOptions]="{ exact: it.path === raiz }" class="tab">
          <ion-icon [name]="it.icon" aria-hidden="true"></ion-icon><span>{{ it.label }}</span>
        </a>
      }
      <button type="button" class="tab" [class.activo]="masActivo()" (click)="abierto.set(true)" aria-haspopup="dialog">
        <ion-icon name="apps-outline" aria-hidden="true"></ion-icon><span>Más</span>
      </button>
    </nav>

    @if (abierto()) {
      <button type="button" class="velo" aria-label="Cerrar" (click)="abierto.set(false)"></button>
      <div class="hoja" role="dialog" aria-label="Todas las opciones">
        <div class="hoja-tirador" aria-hidden="true"></div>
        <div class="hoja-cabecera">
          <strong>Menú</strong>
          <button type="button" class="cerrar" (click)="abierto.set(false)" aria-label="Cerrar"><ion-icon name="close-outline"></ion-icon></button>
        </div>
        <input class="buscar" type="search" [value]="busca()" (input)="busca.set($any($event.target).value)" placeholder="Buscar sección…" aria-label="Buscar sección" />
        @if (!busca().trim() && masUsados().length) {
          <p class="titulo-sec">Lo que más usas</p>
          <div class="grilla">
            @for (it of masUsados(); track it.path) {
              <a [routerLink]="it.path" routerLinkActive="activo" [routerLinkActiveOptions]="{ exact: it.path === raiz }" class="opcion">
                <span class="icono"><ion-icon [name]="it.icon" aria-hidden="true"></ion-icon></span>
                <span class="nombre">{{ it.label }}</span>
              </a>
            }
          </div>
          <p class="titulo-sec">Todo</p>
        }
        <div class="grilla">
          @for (it of filtrados(); track it.path) {
            <a [routerLink]="it.path" routerLinkActive="activo" [routerLinkActiveOptions]="{ exact: it.path === raiz }" class="opcion">
              <span class="icono"><ion-icon [name]="it.icon" aria-hidden="true"></ion-icon></span>
              <span class="nombre">{{ it.label }}</span>
            </a>
          } @empty {
            <p class="sin">No hay ninguna sección con ese nombre.</p>
          }
        </div>
        @if (areas().length > 1) {
          <div class="areas">
            <p class="areas-titulo">Cambiar de área</p>
            <div class="areas-lista">
              @for (a of areas(); track a.ruta) {
                <button type="button" class="area" [class.actual]="a.ruta === areaActual()" [attr.aria-current]="a.ruta === areaActual() ? 'page' : null"
                  (click)="irArea(a.ruta)">
                  <ion-icon [name]="icono(a.rol)" aria-hidden="true"></ion-icon>
                  <span>{{ a.etiqueta }}</span>
                  @if (a.ruta === areaActual()) { <ion-icon class="check" name="checkmark-circle" aria-label="Estás aquí"></ion-icon> }
                </button>
              }
            </div>
          </div>
        }
        <div class="fila">
          <button type="button" class="b" (click)="cambiarTema($event)">
            <ion-icon [name]="theme.isDark() ? 'sunny-outline' : 'moon-outline'" aria-hidden="true"></ion-icon>{{ theme.isDark() ? 'Modo claro' : 'Modo oscuro' }}
          </button>
          <button type="button" class="b salir" (click)="salir()">
            <ion-icon name="log-out-outline" aria-hidden="true"></ion-icon>Cerrar sesión
          </button>
        </div>
      </div>
    }
  `,
})
export class NavMovilComponent {
  cambiarTema(ev: Event): void {
    cambiarTemaConCirculo(ev, () => this.theme.toggle());
  }

  /** Secciones que se ven siempre (hasta 4; la mitad a cada lado del botón +) */
  @Input() principales: ItemNav[] = [];
  /** Todas las secciones del área (se ven en "Más") */
  @Input() todos: ItemNav[] = [];
  /** Botón + del centro (nuevo pedido, nueva venta…) */
  @Input() accion: { path: string; label: string } | null = null;
  /** Ruta de inicio del área (se marca activa solo si es exacta) */
  @Input() raiz = '';
  /** En las áreas sin menú lateral la barra se ve también en el computador */
  @Input() @HostBinding('class.siempre') siempre = false;

  abierto = signal(false);
  /** Buscador del menú */
  busca = signal('');
  /** Cuántas veces se ha entrado a cada sección (en este celular) */
  private usos = signal<Record<string, number>>(NavMovilComponent.leerUsos());
  filtrados = computed(() => {
    const q = normal(this.busca());
    return q ? this.todos.filter((it) => normal(it.label).includes(q)) : this.todos;
  });
  /** Las 4 secciones a las que más se entra (fuera de la barra de abajo) */
  masUsados = computed(() => {
    const u = this.usos();
    const enBarra = new Set(this.principales.map((p) => p.path));
    return this.todos.filter((it) => !enBarra.has(it.path) && (u[it.path] ?? 0) >= 2)
      .sort((a, b) => (u[b.path] ?? 0) - (u[a.path] ?? 0)).slice(0, 4);
  });

  private static leerUsos(): Record<string, number> {
    try {
      return JSON.parse(localStorage.getItem('menu-usos') ?? '{}') as Record<string, number>;
    } catch {
      return {};
    }
  }

  private contarUso(url: string): void {
    const u = url.split(/[?#]/)[0];
    const it = this.todos.filter((x) => (x.path === this.raiz ? u === x.path : u === x.path || u.startsWith(x.path + '/')))
      .sort((a, b) => b.path.length - a.path.length)[0];
    if (!it) return;
    const n = { ...this.usos(), [it.path]: (this.usos()[it.path] ?? 0) + 1 };
    this.usos.set(n);
    try { localStorage.setItem('menu-usos', JSON.stringify(n)); } catch { /* sin almacenamiento */ }
  }
  private url = signal('');
  /** Áreas de la persona (si tiene varios roles, se puede pasar de una a otra) */
  areas = computed(() => {
    const p = this.supabase.perfil();
    return p ? areasDe(p) : [];
  });
  /** Área donde está ahora ("/vendedor", "/admin"…) */
  areaActual = computed(() => '/' + this.url().split(/[/?#]/)[1]);

  constructor(
    public theme: ThemeService,
    private supabase: SupabaseService,
    private router: Router
  ) {
    addIcons({
      add,
      appsOutline,
      bagHandleOutline,
      bicycleOutline,
      briefcaseOutline,
      checkmarkCircle,
      closeOutline,
      logOutOutline,
      moonOutline,
      paperPlaneOutline,
      pricetagOutline,
      storefrontOutline,
      sunnyOutline,
    });
    void this.supabase.getCurrentProfile();
    // Con el menú abierto se esconde lo que flota fuera de la app (aviso de instalar)
    effect(() => document.body.classList.toggle('menu-movil-abierto', this.abierto()));
    this.url.set(this.router.url);
    this.router.events.pipe(filter((e) => e instanceof NavigationEnd)).subscribe((e) => {
      this.url.set((e as NavigationEnd).urlAfterRedirects);
      this.contarUso((e as NavigationEnd).urlAfterRedirects);
      this.abierto.set(false);
      this.busca.set('');
    });
  }

  get izquierda(): ItemNav[] {
    return this.principales.slice(0, Math.ceil(this.principales.length / 2));
  }

  get derecha(): ItemNav[] {
    return this.principales.slice(Math.ceil(this.principales.length / 2));
  }

  /** "Más" se marca cuando estás en una sección que no está en la barra */
  masActivo(): boolean {
    const u = this.url().split(/[?#]/)[0];
    const enBarra = this.principales.some((p) => (p.path === this.raiz ? u === p.path : u.startsWith(p.path)));
    return !enBarra && (this.accion ? !u.startsWith(this.accion.path) : true);
  }

  @HostListener('document:keydown.escape')
  cerrar(): void {
    this.abierto.set(false);
  }

  icono(rol: UserRole): string {
    return ICONO_AREA[rol] ?? 'apps-outline';
  }

  irArea(ruta: string): void {
    this.abierto.set(false);
    if (ruta !== this.areaActual()) void this.router.navigateByUrl(ruta);
  }

  async salir(): Promise<void> {
    this.abierto.set(false);
    await this.supabase.logout();
    void this.router.navigateByUrl('/auth/login');
  }
}
