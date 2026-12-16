import { Component, computed, effect, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  LucideAngularModule,
  Printer,
  Split,
  Users,
  X,
} from 'lucide-angular';
import { PosStoreService } from '../../services/pos-store.service';

@Component({
  selector: 'app-split-bill-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, LucideAngularModule],
  template: `
    @if (store.splitBillOrder(); as ord) {
      <div class="fixed inset-0 z-50 flex items-center justify-center p-4">
        <div class="fixed inset-0 bg-slate-900/55 backdrop-blur-[2px]" (click)="close()"></div>

        <div class="relative z-10 w-full max-w-2xl bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[90vh] animate-fade-in-up">
          <div class="px-5 py-4 border-b border-slate-200 bg-slate-950 text-white flex items-center justify-between">
            <div class="flex items-center gap-2.5">
              <lucide-icon [img]="icons.Split" class="w-5 h-5 text-indigo-400"></lucide-icon>
              <div>
                <h3 class="text-sm font-extrabold">División de Cuenta · {{ ord.folio }}</h3>
                <p class="text-xs text-slate-400">
                  {{ ord.cliente_nombre }} · Total cuenta: {{ ord.total | currency : 'MXN' : 'symbol-narrow' : '1.2-2' }}
                </p>
              </div>
            </div>
            <button type="button" (click)="close()" class="w-9 h-9 rounded-lg hover:bg-slate-800 flex items-center justify-center text-slate-300">
              <lucide-icon [img]="icons.X" class="w-4 h-4"></lucide-icon>
            </button>
          </div>

          <div class="p-5 overflow-y-auto space-y-5 flex-1">
            <!-- Mode Toggle -->
            <div class="grid grid-cols-2 gap-2 p-1 rounded-xl bg-slate-100 border border-slate-200">
              <button
                type="button"
                (click)="mode.set('igual')"
                class="min-h-[42px] rounded-lg text-xs font-bold transition-all"
                [ngClass]="mode() === 'igual' ? 'bg-white text-slate-950 shadow-sm' : 'text-slate-500'"
              >
                Partes Iguales
              </button>
              <button
                type="button"
                (click)="mode.set('platillo')"
                class="min-h-[42px] rounded-lg text-xs font-bold transition-all"
                [ngClass]="mode() === 'platillo' ? 'bg-white text-slate-950 shadow-sm' : 'text-slate-500'"
              >
                Por Platillo / Comensal
              </button>
            </div>

            <!-- Number of Diners -->
            <div class="flex items-center justify-between gap-4 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
              <div class="flex items-center gap-2 text-xs font-bold text-slate-700">
                <lucide-icon [img]="icons.Users" class="w-4 h-4 text-indigo-600"></lucide-icon>
                <span>Número de comensales</span>
              </div>
              <div class="flex items-center gap-1.5">
                @for (n of [2, 3, 4, 5, 6]; track n) {
                  <button
                    type="button"
                    (click)="setComensales(n)"
                    class="w-9 h-9 rounded-lg text-xs font-extrabold tabular-nums border transition-all"
                    [ngClass]="comensales() === n ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200'"
                  >
                    {{ n }}
                  </button>
                }
              </div>
            </div>

            <!-- Propina opcional en la división -->
            <div class="flex items-center justify-between gap-3">
              <span class="text-xs font-semibold text-slate-600">Propina sugerida adicional:</span>
              <div class="flex items-center gap-1.5">
                @for (pct of [0, 10, 15, 20]; track pct) {
                  <button
                    type="button"
                    (click)="tipPct.set(pct)"
                    class="px-2.5 py-1 rounded-lg text-xs font-bold border tabular-nums"
                    [ngClass]="tipPct() === pct ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white text-slate-600 border-slate-200'"
                  >
                    {{ pct }}%
                  </button>
                }
              </div>
            </div>

            @if (mode() === 'igual') {
              <div class="rounded-2xl bg-indigo-50/70 border border-indigo-200 p-5 text-center space-y-2">
                <div class="text-xs font-semibold text-indigo-700">Cada comensal paga ({{ comensales() }} personas)</div>
                <div class="text-3xl font-extrabold text-slate-950 tabular-nums">
                  {{ equalPerPerson() | currency : 'MXN' : 'symbol-narrow' : '1.2-2' }}
                </div>
                <div class="text-xs text-slate-500 tabular-nums">
                  Total con propina ({{ tipPct() }}%): {{ grandTotalWithTip() | currency : 'MXN' : 'symbol-narrow' : '1.2-2' }}
                </div>
              </div>
            } @else {
              <!-- Assign each item unit to a diner -->
              <div class="space-y-2.5">
                <div class="text-xs font-bold text-slate-600">Asigna cada platillo a un comensal:</div>
                <div class="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                  @for (d of ord.detalles; track d.id) {
                    <div class="p-3 bg-white flex flex-wrap items-center justify-between gap-2">
                      <div class="min-w-0">
                        <div class="text-xs font-bold text-slate-900">
                          {{ d.cantidad }}x {{ d.producto_nombre }}
                        </div>
                        <div class="text-[11px] text-slate-500 tabular-nums">
                          {{ d.subtotal | currency : 'MXN' : 'symbol-narrow' : '1.2-2' }}
                        </div>
                      </div>
                      <div class="flex items-center gap-1">
                        @for (p of dinerIndexes(); track p) {
                          <button
                            type="button"
                            (click)="assignItem(d.id, p)"
                            class="px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all"
                            [ngClass]="
                              getAssignment(d.id) === p
                                ? 'bg-indigo-600 text-white border-indigo-600'
                                : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                            "
                          >
                            P{{ p }}
                          </button>
                        }
                      </div>
                    </div>
                  }
                </div>

                <!-- Per-diner breakdown -->
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                  @for (bucket of perDinerTotals(); track bucket.diner) {
                    <div class="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between">
                      <div>
                        <div class="text-xs font-extrabold text-slate-900">Comensal {{ bucket.diner }}</div>
                        <div class="text-[11px] text-slate-500">{{ bucket.itemsCount }} platillo(s) · IVA + propina</div>
                      </div>
                      <div class="tabular-nums text-base font-extrabold text-indigo-700">
                        {{ bucket.total | currency : 'MXN' : 'symbol-narrow' : '1.2-2' }}
                      </div>
                    </div>
                  }
                </div>
              </div>
            }
          </div>

          <div class="p-4 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
            <button
              type="button"
              (click)="openTicket(ord)"
              class="tactile-btn px-4 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-800 text-xs font-bold flex items-center gap-1.5"
            >
              <lucide-icon [img]="icons.Printer" class="w-4 h-4"></lucide-icon>
              Imprimir Ticket General
            </button>
            <button
              type="button"
              (click)="close()"
              class="tactile-btn px-5 rounded-xl bg-[#18181B] hover:bg-zinc-800 text-white text-xs font-bold"
            >
              Listo
            </button>
          </div>
        </div>
      </div>
    }
  `,
})
export class SplitBillModalComponent {
  readonly store = inject(PosStoreService);

  readonly icons = { Split, Users, Printer, X };
  readonly mode = signal<'igual' | 'platillo'>('igual');
  readonly comensales = signal<number>(2);
  readonly tipPct = signal<number>(10);
  readonly assignments = signal<Record<number, number>>({});

  constructor() {
    effect(() => {
      const ord = this.store.splitBillOrder();
      if (ord) {
        const init: Record<number, number> = {};
        ord.detalles.forEach((d, idx) => {
          init[d.id] = (idx % 2) + 1;
        });
        this.assignments.set(init);
        this.comensales.set(2);
      }
    });
  }

  readonly dinerIndexes = computed(() => Array.from({ length: this.comensales() }, (_, i) => i + 1));

  readonly grandTotalWithTip = computed(() => {
    const ord = this.store.splitBillOrder();
    if (!ord) return 0;
    const base = ord.total;
    return Math.round(base * (1 + this.tipPct() / 100) * 100) / 100;
  });

  readonly equalPerPerson = computed(() => {
    const n = Math.max(1, this.comensales());
    return Math.round((this.grandTotalWithTip() / n) * 100) / 100;
  });

  readonly perDinerTotals = computed(() => {
    const ord = this.store.splitBillOrder();
    if (!ord) return [];
    const map = this.assignments();
    const rawTotal = ord.detalles.reduce((acc, d) => acc + d.subtotal, 0) || 1;
    const grand = this.grandTotalWithTip();

    return this.dinerIndexes().map((diner) => {
      const items = ord.detalles.filter((d) => (map[d.id] ?? 1) === diner);
      const sum = items.reduce((acc, d) => acc + d.subtotal, 0);
      const share = Math.round((sum / rawTotal) * grand * 100) / 100;
      return { diner, itemsCount: items.length, total: share };
    });
  });

  setComensales(n: number): void {
    this.comensales.set(n);
    const current = { ...this.assignments() };
    Object.keys(current).forEach((k) => {
      if (current[Number(k)] > n) current[Number(k)] = 1;
    });
    this.assignments.set(current);
  }

  assignItem(detalleId: number, diner: number): void {
    this.assignments.update((m) => ({ ...m, [detalleId]: diner }));
  }

  getAssignment(detalleId: number): number {
    return this.assignments()[detalleId] ?? 1;
  }

  openTicket(ord: any): void {
    this.close();
    this.store.openThermalTicket(ord);
  }

  close(): void {
    this.store.splitBillOrder.set(null);
  }
}
