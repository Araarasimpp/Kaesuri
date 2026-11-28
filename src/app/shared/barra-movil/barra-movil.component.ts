// src/app/shared/barra-movil/barra-movil.component.ts
// Barra de arriba en el celular: logo, tema, avisos y la cuenta (foto). Va dentro
// del contenido (pegada arriba al hacer scroll), así nunca tapa los botones de cada página.
// En pantallas grandes no se muestra (allá está el menú lateral o los botones de siempre).
import { cambiarTemaConCirculo } from '../animar/animar';
import { Component, HostBinding, Input, computed, inject, signal } from '@angular/core';
import { Location } from '@angular/common';
import { NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs';
import { NavMovilService } from '../nav-movil/nav-movil.service';
import { IonIcon } from '@ionic/angular';
import { addIcons } from 'ionicons';
import { chevronBackOutline, moonOutline, sunnyOutline } from 'ionicons/icons';
import { ThemeService } from '../../core/services/theme.service';
import { NotificacionesComponent } from '../notificaciones/notificaciones.component';
import { CambiarAreaComponent } from '../cambiar-area/cambiar-area.component';

@Component({
  selector: 'app-barra-movil',
  standalone: true,
  imports: [IonIcon, NotificacionesComponent, CambiarAreaComponent],
  styles: [
    `
      :host {
        position: sticky;
        top: 0;
        z-index: 90;
        display: block;
        padding-top: env(safe-area-inset-top);
        background: color-mix(in srgb, var(--k-bg) 88%, transparent);
        -webkit-backdrop-filter: saturate(1.6) blur(14px);
        backdrop-filter: saturate(1.6) blur(14px);
        border-bottom: 1px solid var(--k-border);
      }
      .barra { display: flex; align-items: center; gap: 8px; height: 56px; padding: 0 12px 0 14px; }
      .marca { display: flex; align-items: center; gap: 8px; min-width: 0; margin-right: auto; }
      .marca img { width: 32px; height: 32px; object-fit: contain; flex-shrink: 0; }
      .marca span { font-weight: 700; font-size: 15px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: var(--k-text); }
      .tema { width: 40px; height: 40px; border-radius: 50%; border: 1px solid var(--k-border); background: var(--k-card-bg);
        color: var(--k-text-soft); display: grid; place-items: center; font-size: 18px; cursor: pointer; flex-shrink: 0; }
      .atras { width: 40px; height: 40px; flex-shrink: 0; display: grid; place-items: center; padding: 0; margin-left: -4px; border-radius: 50%;
        border: 1px solid color-mix(in srgb, var(--k-text) 12%, transparent); background: color-mix(in srgb, var(--k-card-bg) 55%, transparent);
        -webkit-backdrop-filter: blur(12px) saturate(180%); backdrop-filter: blur(12px) saturate(180%); color: var(--k-text); font-size: 21px; cursor: pointer;
        animation: atras-entra 220ms cubic-bezier(0.3, 1.4, 0.5, 1) both; -webkit-tap-highlight-color: transparent; }
      .atras:active { transform: scale(0.92); }
      @keyframes atras-entra { from { opacity: 0; transform: translateX(-8px) scale(0.9); } }
      @media (min-width: 861px) {
        :host(:not(.siempre)) { display: none; }
      }
    `,
  ],
  template: `
    <div class="barra">
      @if (conAtras()) {
        <button type="button" class="atras" aria-label="Volver" (click)="volver()"><ion-icon name="chevron-back-outline"></ion-icon></button>
      }
      <div class="marca">
        <img src="assets/icon/logo.png" alt="" />
        <span>Variedades JYB</span>
      </div>
      <button type="button" class="tema" (click)="cambiarTema($event)" [attr.aria-label]="theme.isDark() ? 'Modo claro' : 'Modo oscuro'">
        <ion-icon [name]="theme.isDark() ? 'sunny-outline' : 'moon-outline'"></ion-icon>
      </button>
      <app-notificaciones modo="barra"></app-notificaciones>
      <app-cambiar-area modo="barra"></app-cambiar-area>
    </div>
  `,
})
export class BarraMovilComponent {
  cambiarTema(ev: Event): void {
    cambiarTemaConCirculo(ev, () => this.theme.toggle());
  }

  /** En las áreas sin menú lateral la barra se ve también en el computador */
  @Input() @HostBinding('class.siempre') siempre = false;

  private nav = inject(NavMovilService);
  private router = inject(Router);
  private location = inject(Location);
  private url = signal(this.router.url);
  /** Páginas abiertas desde "Tú" (sin pestaña propia en la barra de abajo): llevan el botón de volver, como en Jasta */
  conAtras = computed(() => {
    const u = this.url().split(/[?#]/)[0];
    const raiz = this.nav.raiz();
    if (!raiz || u === this.nav.rutaTu() || u === raiz + '/perfil') return false;
    return !this.nav.tienePestana(u);
  });

  constructor(public theme: ThemeService) {
    addIcons({ chevronBackOutline, moonOutline, sunnyOutline });
    this.router.events.pipe(filter((e) => e instanceof NavigationEnd)).subscribe((e) => this.url.set((e as NavigationEnd).urlAfterRedirects));
  }

  volver(): void {
    if (history.length > 1) this.location.back();
    else void this.router.navigateByUrl(this.nav.rutaTu());
  }
}
