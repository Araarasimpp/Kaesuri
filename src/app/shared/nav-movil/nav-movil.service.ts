import { Injectable, computed, signal } from '@angular/core';

export interface ItemNav {
  label: string;
  path: string;
  icon: string;
}

/**
 * Lo que muestra la barra de abajo del área actual (lo pone la barra) para que la
 * pantalla "Tú" y la barra de arriba sepan qué páginas hay y cuáles tienen pestaña.
 */
@Injectable({ providedIn: 'root' })
export class NavMovilService {
  readonly todos = signal<ItemNav[]>([]);
  readonly tabs = signal<ItemNav[]>([]);
  readonly raiz = signal('');
  readonly accion = signal<{ path: string; label: string } | null>(null);
  /** Cuántas veces se ha entrado a cada sección (en este celular) */
  readonly usos = signal<Record<string, number>>(NavMovilService.leerUsos());

  /** Ruta de la pantalla "Tú" del área */
  readonly rutaTu = computed(() => (this.raiz() || '') + '/tu');

  /** Las secciones a las que más se entra (fuera de la barra de abajo) */
  readonly frecuentes = computed(() => {
    const u = this.usos();
    const enBarra = new Set(this.tabs().map((p) => p.path));
    return this.todos()
      .filter((it) => !enBarra.has(it.path) && (u[it.path] ?? 0) >= 2)
      .sort((a, b) => (u[b.path] ?? 0) - (u[a.path] ?? 0))
      .slice(0, 4);
  });

  /** ¿La página abierta tiene pestaña propia en la barra (o es Nuevo)? */
  tienePestana(url: string): boolean {
    const u = url.split(/[?#]/)[0];
    const raiz = this.raiz();
    const acc = this.accion();
    if (acc && u.startsWith(acc.path)) return true;
    return this.tabs().some((t) => (t.path === raiz ? u === t.path : u === t.path || u.startsWith(t.path + '/')));
  }

  contarUso(url: string): void {
    const u = url.split(/[?#]/)[0];
    const raiz = this.raiz();
    const it = this.todos()
      .filter((x) => (x.path === raiz ? u === x.path : u === x.path || u.startsWith(x.path + '/')))
      .sort((a, b) => b.path.length - a.path.length)[0];
    if (!it) return;
    const n = { ...this.usos(), [it.path]: (this.usos()[it.path] ?? 0) + 1 };
    this.usos.set(n);
    try {
      localStorage.setItem('menu-usos', JSON.stringify(n));
    } catch {
      /* sin almacenamiento */
    }
  }

  private static leerUsos(): Record<string, number> {
    try {
      return JSON.parse(localStorage.getItem('menu-usos') ?? '{}') as Record<string, number>;
    } catch {
      return {};
    }
  }
}
