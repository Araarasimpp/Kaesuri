// src/app/shared/nav-movil/nav-movil.component.ts
// Barra de abajo en el celular, de vidrio líquido como en Jasta: una burbuja de vidrio marca
// la pestaña activa y sigue el dedo. Muestra las secciones principales, el botón Nuevo y "Tú"
// (tu foto): ahí están todas las demás páginas, el tema y cerrar sesión.
import { Component, HostBinding, Input, OnChanges, computed, signal } from '@angular/core';
import { NavigationEnd, Router, RouterLink, RouterLinkActive } from '@angular/router';
import { IonIcon } from '@ionic/angular';
import { addIcons } from 'ionicons';
import { addCircleOutline } from 'ionicons/icons';
import { filter } from 'rxjs';
import { SupabaseService } from '../../core/services/supabase.service';
import { AvatarComponent } from '../avatar/avatar.component';
import { VidrioLiquidoDirective } from '../vidrio-liquido.directive';
import { ItemNav, NavMovilService } from './nav-movil.service';

export type { ItemNav } from './nav-movil.service';

@Component({
  selector: 'app-nav-movil',
  standalone: true,
  imports: [RouterLink, RouterLinkActive, IonIcon, AvatarComponent, VidrioLiquidoDirective],
  styleUrls: ['./nav-movil.component.scss'],
  template: `
    <nav class="pill-nav" aria-label="Secciones" appVidrioLiquido>
      @for (it of tabs(); track it.path; let i = $index; let ultimo = $last) {
        <a class="pn-item" [routerLink]="it.path" routerLinkActive="active" [routerLinkActiveOptions]="{ exact: it.path === raiz }">
          <ion-icon [name]="it.icon" aria-hidden="true"></ion-icon>
          <span class="tab-label">{{ it.label }}</span>
        </a>
        @if (accion && (i === 1 || (ultimo && i < 1))) {
          <a class="pn-item pill-action" [routerLink]="accion.path" routerLinkActive="active" [attr.aria-label]="accion.label">
            <ion-icon name="add-circle-outline" aria-hidden="true"></ion-icon>
            <span class="tab-label">Nuevo</span>
          </a>
        }
      }
      <a class="pn-item tab-tu" [routerLink]="nav.rutaTu()" [class.active]="tuActivo()" [attr.aria-current]="tuActivo() ? 'page' : null">
        <app-avatar [nombre]="sb.perfil()?.nombre" [foto]="sb.perfil()?.avatar_url" [usuario]="sb.perfil()?.id" [tam]="26"></app-avatar>
        <span class="tab-label">Tú</span>
      </a>
    </nav>
  `,
})
export class NavMovilComponent implements OnChanges {
  /** Secciones principales: las primeras van en la barra (3 con botón Nuevo, 4 sin él) */
  @Input() principales: ItemNav[] = [];
  /** Todas las secciones del área (se ven en "Tú") */
  @Input() todos: ItemNav[] = [];
  /** Botón Nuevo (nuevo pedido, nueva venta…) */
  @Input() accion: { path: string; label: string } | null = null;
  /** Ruta de inicio del área (se marca activa solo si es exacta) */
  @Input() raiz = '';
  /** En las áreas sin menú lateral la barra se ve también en el computador */
  @Input() @HostBinding('class.siempre') siempre = false;

  private url = signal('');
  tabs = signal<ItemNav[]>([]);
  /** "Tú" queda marcada en su página y en cualquier página que no tenga pestaña propia */
  tuActivo = computed(() => {
    this.tabs();
    return !this.nav.tienePestana(this.url());
  });

  constructor(
    public sb: SupabaseService,
    public nav: NavMovilService,
    private router: Router
  ) {
    addIcons({ addCircleOutline });
    void this.sb.getCurrentProfile();
    this.url.set(this.router.url);
    this.router.events.pipe(filter((e) => e instanceof NavigationEnd)).subscribe((e) => {
      const u = (e as NavigationEnd).urlAfterRedirects;
      this.url.set(u);
      this.nav.contarUso(u);
    });
  }

  ngOnChanges(): void {
    const tabs = this.principales.slice(0, this.accion ? 3 : 4);
    this.tabs.set(tabs);
    this.nav.tabs.set(tabs);
    this.nav.todos.set(this.todos);
    this.nav.raiz.set(this.raiz);
    this.nav.accion.set(this.accion);
  }
}
