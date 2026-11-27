import { Component, OnDestroy, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import {
  AlertTriangle,
  CheckCircle2,
  ChefHat,
  Clock,
  Flame,
  LucideAngularModule,
  Monitor,
  PhoneCall,
  Store,
  Truck,
  UtensilsCrossed,
} from 'lucide-angular';
import { PosStoreService } from '../../services/pos-store.service';
import { EstadoOrden, Orden } from '../../models/pos.models';

@Component({
  selector: 'app-kds-board',
  standalone: true,
  imports: [CommonModule, LucideAngularModule],
  template: `
    <div class="p-4 lg:p-6 space-y-5 max-w-[1600px] mx-auto">
      <!-- KDS Header & Filter Tabs -->
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 class="text-xl font-extrabold text-slate-900 tracking-tight flex items-center gap-2.5">
            <lucide-icon [img]="icons.ChefHat" class="w-6 h-6 text-slate-900"></lucide-icon>
            Monitor de Cocina (KDS)
          </h1>
          <p class="text-xs text-slate-500 mt-0.5">
            Comandas ordenadas por tiempo de espera · Borde ámbar a los 10 min, rojo urgente a los 15 min
          </p>
        </div>

        <div class="flex items-center gap-1.5 bg-white p-1 rounded-xl border border-slate-200 self-start">
          @for (tab of tabs; track tab.id) {
            <button
              type="button"
              (click)="filterEstado.set(tab.id)"
              class="min-h-[40px] px-3.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all"
              [class.bg-[#18181B]]="filterEstado() === tab.id"
              [class.text-white]="filterEstado() === tab.id"
              [class.text-slate-600]="filterEstado() !== tab.id"
              [class.hover:bg-slate-50]="filterEstado() !== tab.id"
            >
              <span>{{ tab.label }}</span>
              <span
                class="tabular-nums px-1.5 py-0.5 rounded-md text-[11px]"
                [ngClass]="filterEstado() === tab.id ? 'bg-white/20' : 'bg-slate-100'"
              >
                {{ countByFilter(tab.id) }}
              </span>
            </button>
          }
        </div>
      </div>

      <!-- KDS Ticket Grid -->
      @if (visibleOrders().length === 0) {
        <div class="pos-card rounded-2xl p-12 flex flex-col items-center justify-center text-center">
          <div class="w-14 h-14 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-center mb-3">
            <lucide-icon [img]="icons.CheckCircle2" class="w-7 h-7 text-emerald-600"></lucide-icon>
          </div>
          <h3 class="text-base font-bold text-slate-900">Cocina al día</h3>
          <p class="text-xs text-slate-500 mt-1 max-w-sm">
            No hay comandas activas en esta vista. Usa la Terminal POS o el botón “Simular Llamada IA” para generar un pedido en tiempo real.
          </p>
        </div>
      } @else {
        <div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          @for (orden of visibleOrders(); track orden.id) {
            <article
              class="bg-white rounded-2xl border-2 flex flex-col justify-between overflow-hidden transition-all shadow-card animate-fade-in-up"
              [ngClass]="[
                cardBorderClass(orden),
                store.highlightedOrderFolio() === orden.folio ? 'ring-4 ring-indigo-400/50' : ''
              ]"
            >
              <!-- Card Top Header -->
              <div>
                <div class="px-4 py-3.5 border-b border-slate-100 flex items-center justify-between gap-2 bg-slate-50/70">
                  <div class="flex items-center gap-2 min-w-0">
                    <span class="tabular-nums text-lg font-extrabold text-slate-950 tracking-tight">
                      #{{ orden.folio.replace('ORD-', '') }}
                    </span>
                    <span class="text-xs font-medium text-slate-400">{{ orden.folio }}</span>
                  </div>

                  <!-- Live Elapsed Timer -->
                  <div
                    class="tabular-nums inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold border"
                    [ngClass]="timerBadgeClass(orden)"
                  >
                    <lucide-icon [img]="icons.Clock" class="w-3.5 h-3.5"></lucide-icon>
                    {{ formatElapsed(orden.created_at) }}
                  </div>
                </div>

                <!-- Badges Row: Origin (AI vs POS) & Order Type -->
                <div class="px-4 pt-3 pb-2 flex flex-wrap items-center justify-between gap-2">
                  <div class="flex flex-wrap items-center gap-1.5">
                    @if (orden.origen === 'voz_ia') {
                      <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold text-white ai-badge-gradient shadow-sm">
                        <span class="w-1.5 h-1.5 rounded-full bg-white animate-pulse"></span>
                        <lucide-icon [img]="icons.PhoneCall" class="w-3 h-3"></lucide-icon>
                        Llamada IA
                      </span>
                    } @else {
                      <span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                        <lucide-icon [img]="icons.Monitor" class="w-3 h-3"></lucide-icon>
                        Caja POS
                      </span>
                    }

                    <span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-800">
                      @if (orden.tipo === 'mesa') {
                        <lucide-icon [img]="icons.UtensilsCrossed" class="w-3 h-3"></lucide-icon>
                        Mesa {{ orden.mesa_numero }}
                      } @else if (orden.tipo === 'recoger') {
                        <lucide-icon [img]="icons.Store" class="w-3 h-3"></lucide-icon>
                        Recoger
                      } @else {
                        <lucide-icon [img]="icons.Truck" class="w-3 h-3"></lucide-icon>
                        Domicilio
                      }
                    </span>
                  </div>

                  <span
                    class="px-2 py-0.5 rounded-md text-[11px] font-bold uppercase tracking-wide"
                    [ngClass]="statusPillClass(orden.estado)"
                  >
                    {{ estadoLabel(orden.estado) }}
                  </span>
                </div>

                <!-- Client Info -->
                <div class="px-4 pb-3 border-b border-slate-100 flex items-center justify-between gap-2 text-xs text-slate-600">
                  <span class="font-semibold text-slate-800 truncate">{{ orden.cliente_nombre }}</span>
                  <div class="flex items-center gap-1.5 shrink-0">
                    @if (orden.metodo_pago && orden.metodo_pago !== 'pendiente') {
                      <span class="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold capitalize">
                        {{ orden.metodo_pago }}
                      </span>
                    }
                    @if (orden.telefono) {
                      <span class="tabular-nums text-slate-400">{{ orden.telefono }}</span>
                    }
                  </div>
                </div>

                <!-- Items & Kitchen Notes -->
                <div class="p-4 space-y-2.5">
                  @for (det of orden.detalles; track det.id) {
                    <div class="space-y-1.5">
                      <div class="flex items-start gap-2.5">
                        <span
                          class="tabular-nums w-7 h-7 rounded-lg bg-slate-900 text-white text-xs font-extrabold flex items-center justify-center shrink-0"
                        >
                          {{ det.cantidad }}x
                        </span>
                        <div class="flex-1 pt-0.5">
                          <div class="text-sm font-bold text-slate-900 leading-snug">
                            {{ det.producto_nombre }}
                          </div>
                        </div>
                      </div>

                      @if (det.notas) {
                        <div
                          class="ml-9 px-3 py-2 rounded-lg bg-amber-50 border border-amber-300/80 text-xs font-semibold text-amber-950 flex items-start gap-1.5"
                        >
                          <lucide-icon [img]="icons.AlertTriangle" class="w-3.5 h-3.5 text-amber-600 mt-0.5 shrink-0"></lucide-icon>
                          <span>{{ det.notas }}</span>
                        </div>
                      }
                    </div>
                  }
                </div>
              </div>

              <!-- One-Tap Workflow Action Footer -->
              <div class="p-3.5 bg-slate-50 border-t border-slate-100">
                @if (orden.estado === 'pendiente') {
                  <button
                    type="button"
                    (click)="advance(orden, 'preparando')"
                    class="tactile-btn w-full rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-sm font-bold flex items-center justify-center gap-2 shadow-sm"
                  >
                    <lucide-icon [img]="icons.Flame" class="w-4 h-4"></lucide-icon>
                    Iniciar Preparación
                  </button>
                } @else if (orden.estado === 'preparando') {
                  <button
                    type="button"
                    (click)="advance(orden, 'lista')"
                    class="tactile-btn w-full rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold flex items-center justify-center gap-2 shadow-sm"
                  >
                    <lucide-icon [img]="icons.CheckCircle2" class="w-4 h-4"></lucide-icon>
                    Marcar Lista
                  </button>
                } @else if (orden.estado === 'lista') {
                  <button
                    type="button"
                    (click)="advance(orden, 'entregada')"
                    class="tactile-btn w-full rounded-xl bg-[#18181B] hover:bg-zinc-800 text-white text-sm font-bold flex items-center justify-center gap-2 shadow-sm"
                  >
                    <lucide-icon [img]="icons.CheckCircle2" class="w-4 h-4"></lucide-icon>
                    Entregada
                  </button>
                }
              </div>
            </article>
          }
        </div>
      }
    </div>
  `,
})
export class KdsBoardComponent implements OnDestroy {
  readonly store = inject(PosStoreService);

  readonly icons = {
    ChefHat,
    Clock,
    PhoneCall,
    Monitor,
    UtensilsCrossed,
    Store,
    Truck,
    AlertTriangle,
    Flame,
    CheckCircle2,
  };

  readonly tabs: Array<{ id: 'todas' | EstadoOrden; label: string }> = [
    { id: 'todas', label: 'Todas Activas' },
    { id: 'pendiente', label: 'Pendientes' },
    { id: 'preparando', label: 'En Preparación' },
    { id: 'lista', label: 'Listas' },
  ];

  readonly filterEstado = signal<'todas' | EstadoOrden>('todas');
  readonly nowMs = signal<number>(Date.now());
  private readonly timer = setInterval(() => this.nowMs.set(Date.now()), 1000);

  ngOnDestroy(): void {
    clearInterval(this.timer);
  }

  readonly visibleOrders = computed(() => {
    const f = this.filterEstado();
    const list = this.store.ordenesActivas();
    if (f === 'todas') return list;
    return list.filter((o) => o.estado === f);
  });

  countByFilter(id: 'todas' | EstadoOrden): number {
    const list = this.store.ordenesActivas();
    if (id === 'todas') return list.length;
    return list.filter((o) => o.estado === id).length;
  }

  elapsedMinutes(isoDate: string): number {
    const diff = Math.max(0, this.nowMs() - new Date(isoDate).getTime());
    return Math.floor(diff / 60000);
  }

  formatElapsed(isoDate: string): string {
    const totalSecs = Math.max(0, Math.floor((this.nowMs() - new Date(isoDate).getTime()) / 1000));
    const mins = Math.floor(totalSecs / 60);
    const secs = totalSecs % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }

  cardBorderClass(orden: Orden): string {
    const mins = this.elapsedMinutes(orden.created_at);
    if (mins >= 15) return 'border-[#EF4444]';
    if (mins >= 10) return 'border-[#F59E0B]';
    if (orden.estado === 'lista') return 'border-[#10B981]';
    return 'border-[#E2E8F0]';
  }

  timerBadgeClass(orden: Orden): string {
    const mins = this.elapsedMinutes(orden.created_at);
    if (mins >= 15) return 'bg-rose-50 text-rose-700 border-rose-200';
    if (mins >= 10) return 'bg-amber-50 text-amber-800 border-amber-200';
    return 'bg-slate-100 text-slate-700 border-slate-200';
  }

  statusPillClass(estado: EstadoOrden): string {
    if (estado === 'lista') return 'bg-emerald-100 text-emerald-800';
    if (estado === 'preparando') return 'bg-amber-100 text-amber-800';
    return 'bg-slate-200 text-slate-700';
  }

  estadoLabel(estado: EstadoOrden): string {
    if (estado === 'pendiente') return 'Pendiente';
    if (estado === 'preparando') return 'En Cocina';
    if (estado === 'lista') return 'Lista';
    return estado;
  }

  async advance(orden: Orden, nextState: EstadoOrden): Promise<void> {
    await this.store.avanzarEstadoOrden(orden.id, nextState);
    const labels: Record<string, string> = {
      preparando: 'en preparación',
      lista: 'lista para entregar',
      entregada: 'marcada como entregada',
    };
    this.store.pushToast(
      `Orden ${orden.folio} actualizada`,
      `Comanda ${labels[nextState] ?? nextState}.`,
      nextState === 'lista' || nextState === 'entregada' ? 'success' : 'warning'
    );
  }
}
