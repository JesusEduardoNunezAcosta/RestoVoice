import { Component, computed, effect, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  Edit3,
  LucideAngularModule,
  Minus,
  Plus,
  Save,
  Search,
  Trash2,
  X,
} from 'lucide-angular';
import { PosStoreService } from '../../services/pos-store.service';
import { ModificadorItem, Producto } from '../../models/pos.models';

interface EditableLine {
  uid: string;
  producto_id: number;
  nombre: string;
  precio_base: number;
  cantidad: number;
  notas: string;
  modificadores: ModificadorItem[];
}

@Component({
  selector: 'app-edit-order-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, LucideAngularModule],
  template: `
    @if (store.editOrderTarget(); as ord) {
      <div class="fixed inset-0 z-50 flex items-center justify-center p-4">
        <div class="fixed inset-0 bg-slate-900/55 backdrop-blur-[2px]" (click)="close()"></div>

        <div class="relative z-10 w-full max-w-3xl bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[90vh] animate-fade-in-up">
          <!-- Header -->
          <div class="px-5 py-4 border-b border-slate-200 bg-slate-950 text-white flex items-center justify-between">
            <div class="flex items-center gap-2.5">
              <lucide-icon [img]="icons.Edit3" class="w-5 h-5 text-indigo-400"></lucide-icon>
              <div>
                <h3 class="text-sm font-extrabold">Modificar Pedido {{ ord.folio }}</h3>
                <p class="text-xs text-slate-400">
                  {{ ord.cliente_nombre }} · Agrega, ajusta notas o quita platillos al gusto del cliente (sin cancelar la orden)
                </p>
              </div>
            </div>
            <button type="button" (click)="close()" class="w-9 h-9 rounded-lg hover:bg-slate-800 flex items-center justify-center text-slate-300">
              <lucide-icon [img]="icons.X" class="w-4 h-4"></lucide-icon>
            </button>
          </div>

          <div class="flex-1 overflow-y-auto grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
            <!-- Left 7 cols: Current Order Lines -->
            <div class="lg:col-span-7 p-4 space-y-3">
              <div class="flex items-center justify-between">
                <span class="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                  Platillos en la orden ({{ lines().length }})
                </span>
                <span class="tabular-nums text-xs font-bold text-slate-700">
                  Subtotal est.: {{ previewSubtotal() | currency : 'MXN' : 'symbol-narrow' : '1.2-2' }}
                </span>
              </div>

              <div class="space-y-2.5">
                @for (line of lines(); track line.uid) {
                  <div class="p-3 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2">
                    <div class="flex items-start justify-between gap-2">
                      <div class="min-w-0">
                        <div class="text-xs font-extrabold text-slate-900">{{ line.nombre }}</div>
                        @if (line.modificadores.length > 0) {
                          <div class="flex flex-wrap gap-1 mt-1">
                            @for (m of line.modificadores; track m.nombre) {
                              <span class="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[10px] font-semibold">
                                + {{ m.nombre }}{{ m.precio_extra > 0 ? ' +$' + m.precio_extra : '' }}
                              </span>
                            }
                          </div>
                        }
                      </div>
                      <span class="tabular-nums text-xs font-extrabold text-slate-900 shrink-0">
                        {{ lineSubtotal(line) | currency : 'MXN' : 'symbol-narrow' : '1.2-2' }}
                      </span>
                    </div>

                    <div class="flex items-center justify-between gap-2">
                      <div class="flex items-center gap-1.5">
                        <button
                          type="button"
                          (click)="changeQty(line.uid, -1)"
                          class="w-8 h-8 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 flex items-center justify-center text-slate-700"
                        >
                          <lucide-icon [img]="icons.Minus" class="w-3.5 h-3.5"></lucide-icon>
                        </button>
                        <span class="tabular-nums w-7 text-center text-xs font-extrabold text-slate-900">
                          {{ line.cantidad }}
                        </span>
                        <button
                          type="button"
                          (click)="changeQty(line.uid, 1)"
                          class="w-8 h-8 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 flex items-center justify-center text-slate-700"
                        >
                          <lucide-icon [img]="icons.Plus" class="w-3.5 h-3.5"></lucide-icon>
                        </button>
                      </div>

                      <button
                        type="button"
                        (click)="removeLine(line.uid)"
                        title="Quitar platillo del pedido"
                        class="h-8 px-2.5 rounded-lg text-[11px] font-bold text-rose-600 hover:bg-rose-50 border border-transparent hover:border-rose-200 flex items-center gap-1"
                      >
                        <lucide-icon [img]="icons.Trash2" class="w-3.5 h-3.5"></lucide-icon>
                        Quitar
                      </button>
                    </div>

                    <input
                      type="text"
                      [ngModel]="line.notas"
                      (ngModelChange)="updateNote(line.uid, $event)"
                      placeholder="Notas de cocina (ej. sin cebolla, término medio, salsa aparte)..."
                      class="w-full h-8 px-2.5 rounded-lg border border-amber-200 bg-amber-50/60 text-xs text-amber-950"
                    />
                  </div>
                }
              </div>

              <div class="text-[11px] text-slate-500 bg-slate-100 rounded-lg px-3 py-2">
                Nota: Puedes modificar o quitar platillos individuales. Si se requiere cancelar la orden completa, solo <strong>Caja</strong> (si está pendiente) o <strong>Administración</strong> puede hacerlo.
              </div>
            </div>

            <!-- Right 5 cols: Add dishes from menu -->
            <div class="lg:col-span-5 p-4 space-y-3 bg-slate-50/40">
              <div class="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                Agregar platillos al pedido
              </div>
              <div class="relative">
                <lucide-icon [img]="icons.Search" class="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"></lucide-icon>
                <input
                  type="text"
                  [ngModel]="search()"
                  (ngModelChange)="search.set($event)"
                  placeholder="Buscar platillo o bebida..."
                  class="w-full h-9 pl-8 pr-3 rounded-xl border border-slate-200 bg-white text-xs"
                />
              </div>

              <div class="space-y-1.5 max-h-[340px] overflow-y-auto pr-1">
                @for (p of availableProducts(); track p.id) {
                  <button
                    type="button"
                    (click)="addProduct(p)"
                    class="w-full p-2.5 rounded-xl bg-white border border-slate-200 hover:border-indigo-400 hover:bg-indigo-50/40 text-left flex items-center justify-between gap-2 transition-all active:scale-[0.99]"
                  >
                    <div class="min-w-0">
                      <div class="text-xs font-bold text-slate-900 truncate">{{ p.nombre }}</div>
                      <div class="text-[10px] text-slate-500">{{ p.categoria }}</div>
                    </div>
                    <div class="flex items-center gap-1.5 shrink-0">
                      <span class="tabular-nums text-xs font-extrabold text-slate-900">
                        \${{ p.precio.toFixed(0) }}
                      </span>
                      <span class="w-7 h-7 rounded-lg bg-slate-900 text-white flex items-center justify-center">
                        <lucide-icon [img]="icons.Plus" class="w-3.5 h-3.5"></lucide-icon>
                      </span>
                    </div>
                  </button>
                }
              </div>
            </div>
          </div>

          <!-- Footer -->
          <div class="p-4 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
            <div class="text-xs text-slate-500">
              Al guardar se sincroniza automáticamente con Cocina (KDS), Stock y Tracking en vivo.
            </div>
            <div class="flex items-center gap-2 shrink-0">
              <button
                type="button"
                (click)="close()"
                class="tactile-btn px-4 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-bold"
              >
                Cerrar
              </button>
              <button
                type="button"
                [disabled]="saving() || lines().length === 0"
                (click)="saveChanges()"
                class="tactile-btn px-5 rounded-xl bg-[#18181B] hover:bg-zinc-800 text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
              >
                <lucide-icon [img]="icons.Save" class="w-4 h-4"></lucide-icon>
                {{ saving() ? 'Guardando...' : 'Guardar Cambios' }}
              </button>
            </div>
          </div>
        </div>
      </div>
    }
  `,
})
export class EditOrderModalComponent {
  readonly store = inject(PosStoreService);

  readonly icons = { Edit3, Minus, Plus, Trash2, Search, Save, X };
  readonly lines = signal<EditableLine[]>([]);
  readonly search = signal<string>('');
  readonly saving = signal<boolean>(false);

  constructor() {
    effect(() => {
      const ord = this.store.editOrderTarget();
      if (ord) {
        this.lines.set(
          ord.detalles.map((d, idx) => {
            const extra = (d.modificadores || []).reduce((s, m) => s + (Number(m.precio_extra) || 0), 0);
            return {
              uid: `${d.id}-${idx}`,
              producto_id: d.producto_id,
              nombre: d.producto_nombre,
              precio_base: Math.max(0, d.precio_unitario - extra),
              cantidad: d.cantidad,
              notas: d.notas || '',
              modificadores: (d.modificadores || []).map((m) => ({ ...m })),
            };
          })
        );
        this.search.set('');
      }
    });
  }

  readonly availableProducts = computed(() => {
    const q = this.search().trim().toLowerCase();
    return this.store.productos().filter((p) => {
      if (!p.disponible) return false;
      if (!q) return true;
      return p.nombre.toLowerCase().includes(q) || p.categoria.toLowerCase().includes(q);
    });
  });

  lineUnit(l: EditableLine): number {
    const extra = l.modificadores.reduce((s, m) => s + (Number(m.precio_extra) || 0), 0);
    return l.precio_base + extra;
  }

  lineSubtotal(l: EditableLine): number {
    return Math.round(this.lineUnit(l) * l.cantidad * 100) / 100;
  }

  readonly previewSubtotal = computed(() =>
    this.lines().reduce((acc, l) => acc + this.lineSubtotal(l), 0)
  );

  changeQty(uid: string, delta: number): void {
    const current = this.lines();
    const target = current.find((l) => l.uid === uid);
    if (!target) return;
    if (target.cantidad + delta <= 0) {
      this.removeLine(uid);
      return;
    }
    this.lines.set(current.map((l) => (l.uid === uid ? { ...l, cantidad: l.cantidad + delta } : l)));
  }

  removeLine(uid: string): void {
    if (this.lines().length <= 1) {
      this.store.pushToast(
        'No se puede vaciar la orden',
        'Debe quedar al menos 1 platillo. Para cancelar el pedido completo, solicítalo a Caja o Administración.',
        'warning'
      );
      return;
    }
    this.lines.update((list) => list.filter((l) => l.uid !== uid));
  }

  updateNote(uid: string, notas: string): void {
    this.lines.update((list) => list.map((l) => (l.uid === uid ? { ...l, notas } : l)));
  }

  addProduct(p: Producto): void {
    this.lines.update((list) => [
      ...list,
      {
        uid: `new-${p.id}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        producto_id: p.id,
        nombre: p.nombre,
        precio_base: p.precio,
        cantidad: 1,
        notas: '',
        modificadores: [],
      },
    ]);
  }

  async saveChanges(): Promise<void> {
    const ord = this.store.editOrderTarget();
    if (!ord || this.lines().length === 0) return;
    this.saving.set(true);
    try {
      await this.store.modificarOrdenItems(
        ord.id,
        this.lines().map((l) => ({
          producto_id: l.producto_id,
          cantidad: l.cantidad,
          notas: l.notas.trim() || null,
          modificadores: l.modificadores,
        }))
      );
      this.close();
    } catch (err: any) {
      this.store.pushToast('No se pudo modificar el pedido', err?.error?.detail ?? 'Verifica stock y permisos.', 'error');
    } finally {
      this.saving.set(false);
    }
  }

  close(): void {
    this.store.editOrderTarget.set(null);
  }
}
