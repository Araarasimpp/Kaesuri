import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonIcon } from '@ionic/angular';
import { addIcons } from 'ionicons';
import { sparkles } from 'ionicons/icons';
import { SupabaseService } from '../../core/services/supabase.service';
import { pedirIa } from '../../shared/ia';
import { mensajeError } from '../../shared/formato';

/**
 * Pregúntale (como "Pregúntale a Jasta"): el admin pregunta en palabras y la IA responde
 * con los datos del negocio (ventas, vendedores, productos, stock, gastos…).
 */
@Component({
  selector: 'app-preguntale',
  standalone: true,
  host: { class: 'jt' },
  imports: [FormsModule, IonIcon],
  styles: [
    `
      :host { display: block; }
      .pregunta { display: flex; flex-direction: column; gap: 8px; padding: 10px 12px; border: 1px solid var(--accent-soft, var(--border));
        border-radius: var(--radius-lg, 14px); background: var(--surface); }
      .pregunta form { display: flex; align-items: center; gap: 8px; }
      .pregunta form > ion-icon { flex-shrink: 0; font-size: 20px; color: var(--accent); }
      .pregunta input { flex: 1; min-width: 0; height: 40px; border: 0; background: none; color: var(--text); font: inherit; font-size: 15px; outline: none; }
      .pregunta .b { height: 36px; flex-shrink: 0; }
      .sugeridas { display: flex; gap: 6px; overflow-x: auto; scrollbar-width: none; }
      .sugeridas button { flex-shrink: 0; height: 30px; padding: 0 12px; border: 1px solid var(--border-strong); border-radius: 999px; background: var(--surface-2);
        color: var(--text-soft); font: inherit; font-size: 12.5px; cursor: pointer; }
      .respuesta { padding: 10px 12px; border-radius: var(--radius, 10px); background: var(--accent-wash); animation: resp-entra .3s ease-out; }
      .respuesta p { margin: 0 0 6px; font-size: 14.5px; line-height: 1.5; white-space: pre-wrap; }
      .link { border: 0; background: none; padding: 0; color: var(--accent); font: inherit; font-size: 13px; font-weight: 650; cursor: pointer; }
      @keyframes resp-entra { from { opacity: 0; transform: translateY(4px); } }
      @media (prefers-reduced-motion: reduce) { .respuesta { animation: none; } }
    `,
  ],
  template: `
    <section class="pregunta" aria-label="Pregúntale">
      <form (ngSubmit)="preguntar()">
        <ion-icon name="sparkles" aria-hidden="true"></ion-icon>
        <input name="q" [(ngModel)]="pregunta" maxlength="300" placeholder="Pregúntale: ¿cuánto vendió cada vendedor este mes?" aria-label="Pregunta" />
        <button type="submit" class="b b-pri" [disabled]="!pregunta.trim() || preguntando()">{{ preguntando() ? 'Pensando…' : 'Preguntar' }}</button>
      </form>
      @if (!respuesta() && !preguntando()) {
        <div class="sugeridas">
          @for (q of sugeridas; track q) { <button type="button" (click)="pregunta = q; preguntar()">{{ q }}</button> }
        </div>
      }
      @if (respuesta(); as r) {
        <div class="respuesta" role="status"><p>{{ r }}</p><button type="button" class="link" (click)="respuesta.set(''); pregunta = ''">Hacer otra pregunta</button></div>
      }
    </section>
  `,
})
export class PreguntaleComponent {
  private sb = inject(SupabaseService);
  pregunta = '';
  preguntando = signal(false);
  respuesta = signal('');
  readonly sugeridas = [
    '¿Cómo vamos este mes contra el pasado?',
    '¿Quién vendió más esta semana?',
    '¿Qué producto deja más ganancia?',
    '¿Qué se está acabando?',
  ];

  constructor() {
    addIcons({ sparkles });
  }

  async preguntar(): Promise<void> {
    const q = this.pregunta.trim();
    if (!q || this.preguntando()) return;
    this.preguntando.set(true);
    this.respuesta.set('');
    try {
      const r = await pedirIa<{ texto: string }>(this.sb.client, { accion: 'pregunta', texto: q }, 40000);
      this.respuesta.set(r.texto || 'No encontré la respuesta.');
    } catch (e) {
      this.respuesta.set(mensajeError(e));
    } finally {
      this.preguntando.set(false);
    }
  }
}
