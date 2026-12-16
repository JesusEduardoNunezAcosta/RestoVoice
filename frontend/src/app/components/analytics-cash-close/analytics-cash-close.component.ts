import { Component, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  BarChart3,
  Bot,
  Calculator,
  Download,
  FileText,
  History,
  LucideAngularModule,
  Monitor,
  Printer,
  ShieldCheck,
  TrendingUp,
} from 'lucide-angular';
import { PosStoreService } from '../../services/pos-store.service';

@Component({
  selector: 'app-analytics-cash-close',
  standalone: true,
  imports: [CommonModule, FormsModule, LucideAngularModule],
  template: `
    <div class="p-4 lg:p-6 max-w-[1550px] mx-auto space-y-6">
      <!-- Header -->
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
        <div>
          <h1 class="text-xl font-extrabold text-slate-900 tracking-tight flex items-center gap-2.5">
            <lucide-icon [img]="icons.BarChart3" class="w-6 h-6 text-slate-900"></lucide-icon>
            Analítica del Turno y Corte de Caja
          </h1>
          <p class="text-xs text-slate-500 mt-0.5">
            Ventas por hora pico, desglose por método de pago, rendimiento Voz IA vs Caja POS, cierre Z exportable a PDF/CSV y auditoría
          </p>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <a
            href="/api/cortes-caja/export.csv"
            download
            class="tactile-btn px-4 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold flex items-center gap-1.5"
          >
            <lucide-icon [img]="icons.Download" class="w-4 h-4"></lucide-icon>
            Exportar CSV
          </a>
          <button
            type="button"
            (click)="printPdfReport()"
            class="tactile-btn px-4 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold flex items-center gap-1.5"
          >
            <lucide-icon [img]="icons.Printer" class="w-4 h-4"></lucide-icon>
            Imprimir / PDF
          </button>
          @if (store.currentPermisos().puede_corte_caja) {
            <button
              type="button"
              [disabled]="closing()"
              (click)="ejecutarCorte()"
              class="tactile-btn px-5 rounded-xl bg-[#18181B] hover:bg-zinc-800 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm disabled:opacity-50"
            >
              <lucide-icon [img]="icons.Calculator" class="w-4 h-4"></lucide-icon>
              {{ closing() ? 'Registrando...' : 'Registrar Corte de Caja' }}
            </button>
          }
        </div>
      </div>

      @if (store.analitica(); as an) {
        <!-- Printable Summary Wrapper -->
        <div class="space-y-6 print-area">
          <!-- KPI Row -->
          <div class="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3.5">
            <div class="pos-card rounded-2xl p-4">
              <div class="text-[11px] font-bold uppercase tracking-wider text-slate-400">Ventas Totales</div>
              <div class="tabular-nums text-2xl font-extrabold text-slate-950 mt-1">
                {{ an.totales_turno.ventas_totales | currency : 'MXN' : 'symbol-narrow' : '1.2-2' }}
              </div>
              <div class="text-[11px] text-emerald-700 font-semibold mt-1 tabular-nums">
                Cobrado: {{ an.totales_turno.ventas_pagadas | currency : 'MXN' : 'symbol-narrow' : '1.2-2' }}
              </div>
            </div>

            <div class="pos-card rounded-2xl p-4">
              <div class="text-[11px] font-bold uppercase tracking-wider text-slate-400">Ticket Promedio</div>
              <div class="tabular-nums text-2xl font-extrabold text-slate-950 mt-1">
                {{ an.totales_turno.ticket_promedio | currency : 'MXN' : 'symbol-narrow' : '1.2-2' }}
              </div>
              <div class="text-[11px] text-slate-500 mt-1 tabular-nums">
                {{ an.totales_turno.total_ordenes }} órdenes válidas · {{ an.totales_turno.ordenes_canceladas }} canc.
              </div>
            </div>

            <div class="pos-card rounded-2xl p-4">
              <div class="text-[11px] font-bold uppercase tracking-wider text-slate-400">Propinas</div>
              <div class="tabular-nums text-2xl font-extrabold text-emerald-700 mt-1">
                {{ an.totales_turno.propinas | currency : 'MXN' : 'symbol-narrow' : '1.2-2' }}
              </div>
              <div class="text-[11px] text-slate-500 mt-1">Acumuladas en turno</div>
            </div>

            <div class="pos-card rounded-2xl p-4">
              <div class="text-[11px] font-bold uppercase tracking-wider text-slate-400">Descuentos / Cupones</div>
              <div class="tabular-nums text-2xl font-extrabold text-amber-700 mt-1">
                {{ an.totales_turno.descuentos | currency : 'MXN' : 'symbol-narrow' : '1.2-2' }}
              </div>
              <div class="text-[11px] text-slate-500 mt-1">Aplicados en caja y voz IA</div>
            </div>

            <div class="pos-card rounded-2xl p-4 bg-indigo-50/50 border-indigo-200/80">
              <div class="text-[11px] font-bold uppercase tracking-wider text-indigo-600">Conversión Voz IA</div>
              <div class="tabular-nums text-2xl font-extrabold text-indigo-950 mt-1">
                {{ an.origen_ordenes.voz_ia.porcentaje }}%
              </div>
              <div class="text-[11px] text-indigo-700 mt-1 tabular-nums">
                {{ an.origen_ordenes.voz_ia.ordenes }} pedidos IA / {{ an.totales_turno.llamadas_ia }} llamadas
              </div>
            </div>
          </div>

          <!-- Charts Grid -->
          <div class="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <!-- Peak Hour Sales Bar Chart (7 cols) -->
            <div class="lg:col-span-7 pos-card rounded-2xl p-5 space-y-4">
              <div class="flex items-center justify-between">
                <h2 class="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                  <lucide-icon [img]="icons.TrendingUp" class="w-4 h-4 text-indigo-600"></lucide-icon>
                  Ventas por Hora Pico (MXN)
                </h2>
                <span class="text-[11px] text-slate-400">Actualización en tiempo real</span>
              </div>

              @if (an.ventas_por_hora.length === 0) {
                <div class="h-44 flex items-center justify-center text-xs text-slate-400">
                  Sin ventas registradas en este turno.
                </div>
              } @else {
                <div class="overflow-x-auto pb-2">
                  <div class="h-52 flex items-end gap-3 pt-6 pb-1 px-2 border-b border-slate-100 min-w-[320px]">
                    @for (h of an.ventas_por_hora; track h.hora) {
                      <div class="flex-1 flex flex-col items-center gap-1.5 h-full justify-end min-w-[44px]">
                        <div class="tabular-nums text-[10px] font-bold text-slate-700 whitespace-nowrap">
                          \${{ h.ventas.toFixed(0) }}
                        </div>
                        <div
                          class="w-full max-w-[44px] rounded-t-xl ai-badge-gradient transition-all duration-300 shadow-sm"
                          [style.height.%]="barHeight(h.ventas)"
                          [title]="h.hora + ': $' + h.ventas.toFixed(2) + ' (' + h.ordenes + ' órdenes)'"
                        ></div>
                        <div class="tabular-nums text-[11px] font-semibold text-slate-500">{{ h.hora }}</div>
                      </div>
                    }
                  </div>
                </div>
              }
            </div>

            <!-- Payment Methods & Channel Split (5 cols) -->
            <div class="lg:col-span-5 space-y-5">
              <!-- Payment Breakdown -->
              <div class="pos-card rounded-2xl p-5 space-y-3.5">
                <h2 class="text-sm font-extrabold text-slate-900">Desglose por Método de Pago</h2>
                <div class="space-y-3">
                  @for (mp of an.por_metodo_pago; track mp.metodo) {
                    <div class="space-y-1">
                      <div class="flex items-center justify-between text-xs">
                        <span class="font-bold text-slate-700">{{ mp.label }} ({{ mp.ordenes }})</span>
                        <span class="tabular-nums font-extrabold text-slate-900">
                          {{ mp.total | currency : 'MXN' : 'symbol-narrow' : '1.2-2' }}
                        </span>
                      </div>
                      <div class="h-2.5 rounded-full bg-slate-100 overflow-hidden">
                        <div
                          class="h-full rounded-full transition-all"
                          [ngClass]="mpBarClass(mp.metodo)"
                          [style.width.%]="mpPercent(mp.total, an.totales_turno.ventas_totales)"
                        ></div>
                      </div>
                    </div>
                  }
                </div>
              </div>

              <!-- AI vs POS Channel Share -->
              <div class="pos-card rounded-2xl p-5 space-y-3">
                <h2 class="text-sm font-extrabold text-slate-900">Pedidos Voz IA vs. Caja POS</h2>
                <div class="h-4 rounded-full overflow-hidden flex bg-slate-100">
                  <div
                    class="ai-badge-gradient h-full transition-all"
                    [style.width.%]="an.origen_ordenes.voz_ia.porcentaje"
                  ></div>
                  <div
                    class="bg-slate-800 h-full transition-all"
                    [style.width.%]="an.origen_ordenes.pos_manual.porcentaje"
                  ></div>
                </div>
                <div class="grid grid-cols-2 gap-3 pt-1">
                  <div class="p-3 rounded-xl bg-indigo-50/70 border border-indigo-200/70">
                    <div class="text-[11px] font-bold text-indigo-700 flex items-center gap-1">
                      <lucide-icon [img]="icons.Bot" class="w-3.5 h-3.5"></lucide-icon>
                      Voz IA ({{ an.origen_ordenes.voz_ia.porcentaje }}%)
                    </div>
                    <div class="tabular-nums text-sm font-extrabold text-slate-900 mt-0.5">
                      {{ an.origen_ordenes.voz_ia.ingresos | currency : 'MXN' : 'symbol-narrow' : '1.2-2' }}
                    </div>
                    <div class="text-[10px] text-slate-500">{{ an.origen_ordenes.voz_ia.ordenes }} órdenes</div>
                  </div>
                  <div class="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <div class="text-[11px] font-bold text-slate-700 flex items-center gap-1">
                      <lucide-icon [img]="icons.Monitor" class="w-3.5 h-3.5"></lucide-icon>
                      Caja POS ({{ an.origen_ordenes.pos_manual.porcentaje }}%)
                    </div>
                    <div class="tabular-nums text-sm font-extrabold text-slate-900 mt-0.5">
                      {{ an.origen_ordenes.pos_manual.ingresos | currency : 'MXN' : 'symbol-narrow' : '1.2-2' }}
                    </div>
                    <div class="text-[10px] text-slate-500">{{ an.origen_ordenes.pos_manual.ordenes }} órdenes</div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <!-- Top Dishes + Notes for Cash Close -->
          <div class="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <!-- Top Dishes -->
            <div class="lg:col-span-7 pos-card rounded-2xl overflow-hidden">
              <div class="px-5 py-3.5 border-b border-slate-200 bg-slate-50/70">
                <h2 class="text-sm font-extrabold text-slate-900">Top Platillos Más Vendidos</h2>
              </div>
              <div class="divide-y divide-slate-100">
                @for (dish of an.top_platillos; track dish.producto_id; let idx = $index) {
                  <div class="px-5 py-3 flex items-center justify-between gap-3">
                    <div class="flex items-center gap-3 min-w-0">
                      <span class="w-7 h-7 rounded-lg bg-slate-900 text-white text-xs font-extrabold flex items-center justify-center tabular-nums shrink-0">
                        {{ idx + 1 }}
                      </span>
                      <div class="min-w-0">
                        <div class="text-sm font-bold text-slate-900 truncate">{{ dish.nombre }}</div>
                        <div class="text-[11px] text-slate-400">{{ dish.categoria }}</div>
                      </div>
                    </div>
                    <div class="text-right shrink-0">
                      <div class="tabular-nums text-sm font-extrabold text-slate-950">
                        {{ dish.ingresos | currency : 'MXN' : 'symbol-narrow' : '1.2-2' }}
                      </div>
                      <div class="tabular-nums text-[11px] text-indigo-600 font-semibold">
                        {{ dish.unidades }} pzas vendidas
                      </div>
                    </div>
                  </div>
                }
              </div>
            </div>

            <!-- Corte de Caja Form + History -->
            <div class="lg:col-span-5 space-y-5">
              @if (store.currentPermisos().puede_corte_caja) {
                <div class="pos-card rounded-2xl p-5 space-y-3 no-print">
                  <h2 class="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                    <lucide-icon [img]="icons.FileText" class="w-4 h-4 text-indigo-600"></lucide-icon>
                    Notas del Cierre de Turno (Corte Z)
                  </h2>
                  <textarea
                    [(ngModel)]="notasCorte"
                    rows="2"
                    placeholder="Ej. Fondo de caja $1,500 MXN, sin incidencias, efectivo verificado..."
                    class="w-full p-3 rounded-xl border border-slate-200 text-xs resize-none"
                  ></textarea>
                </div>
              }

              <div class="pos-card rounded-2xl overflow-hidden">
                <div class="px-5 py-3.5 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between">
                  <h2 class="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                    <lucide-icon [img]="icons.History" class="w-4 h-4 text-slate-700"></lucide-icon>
                    Historial de Cortes de Caja
                  </h2>
                  <span class="tabular-nums text-xs font-bold text-slate-500">{{ store.cortesCaja().length }}</span>
                </div>
                <div class="divide-y divide-slate-100 max-h-60 overflow-y-auto">
                  @for (c of store.cortesCaja(); track c.id) {
                    <div class="p-3.5 space-y-1 text-xs">
                      <div class="flex items-center justify-between">
                        <span class="font-extrabold text-slate-900">{{ c.folio_corte }} · {{ c.empleado_nombre }}</span>
                        <span class="tabular-nums font-extrabold text-emerald-700">
                          {{ c.total_ventas | currency : 'MXN' : 'symbol-narrow' : '1.2-2' }}
                        </span>
                      </div>
                      <div class="text-[11px] text-slate-500 tabular-nums">
                        Efectivo \${{ c.total_efectivo.toFixed(0) }} · Tarjeta \${{ c.total_tarjeta.toFixed(0) }} · Transf. \${{ c.total_transferencia.toFixed(0) }} · Propinas \${{ c.total_propinas.toFixed(0) }}
                      </div>
                      @if (c.notas) {
                        <div class="text-[11px] text-slate-400 italic">{{ c.notas }}</div>
                      }
                    </div>
                  } @empty {
                    <div class="p-6 text-center text-xs text-slate-400">
                      Aún no se ha registrado ningún corte de caja en este turno.
                    </div>
                  }
                </div>
              </div>
            </div>
          </div>

          <!-- Staff Audit Log -->
          <div class="pos-card rounded-2xl overflow-hidden no-print">
            <div class="px-5 py-3.5 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between">
              <h2 class="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                <lucide-icon [img]="icons.ShieldCheck" class="w-4 h-4 text-indigo-600"></lucide-icon>
                Bitácora de Auditoría de Empleados (Acciones por PIN)
              </h2>
              <span class="text-xs text-slate-400">Últimos {{ store.auditoria().length }} eventos</span>
            </div>
            <div class="divide-y divide-slate-100 max-h-64 overflow-y-auto">
              @for (a of store.auditoria(); track a.id) {
                <div class="px-5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div class="flex items-center gap-2 min-w-0">
                    <span class="px-2 py-0.5 rounded bg-slate-900 text-white text-[10px] font-bold uppercase">{{ a.empleado_rol }}</span>
                    <span class="font-bold text-slate-900">{{ a.empleado_nombre }}</span>
                    <span class="text-slate-500 truncate">· {{ a.detalle }}</span>
                  </div>
                  <span class="tabular-nums text-[11px] text-slate-400 shrink-0">
                    {{ a.created_at | date : 'dd/MM HH:mm' }}
                  </span>
                </div>
              }
            </div>
          </div>
        </div>
      }
    </div>
  `,
})
export class AnalyticsCashCloseComponent {
  readonly store = inject(PosStoreService);

  readonly icons = { BarChart3, Download, Printer, Calculator, TrendingUp, Bot, Monitor, FileText, History, ShieldCheck };
  readonly closing = signal<boolean>(false);
  notasCorte = '';

  readonly maxHourSales = computed(() => {
    const list = this.store.analitica()?.ventas_por_hora ?? [];
    return Math.max(100, ...list.map((h) => h.ventas));
  });

  barHeight(val: number): number {
    return Math.max(8, Math.round((val / this.maxHourSales()) * 100));
  }

  mpPercent(val: number, total: number): number {
    if (!total || total <= 0) return 0;
    return Math.min(100, Math.round((val / total) * 100));
  }

  mpBarClass(metodo: string): string {
    if (metodo === 'efectivo') return 'bg-emerald-500';
    if (metodo === 'tarjeta') return 'bg-indigo-600';
    if (metodo === 'transferencia') return 'bg-violet-500';
    return 'bg-amber-400';
  }

  async ejecutarCorte(): Promise<void> {
    this.closing.set(true);
    try {
      await this.store.generarCorteCaja(this.notasCorte);
      this.notasCorte = '';
    } finally {
      this.closing.set(false);
    }
  }

  printPdfReport(): void {
    window.print();
  }
}
