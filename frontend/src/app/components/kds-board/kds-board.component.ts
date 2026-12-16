import { Component, OnDestroy, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  AlertTriangle,
  CheckCircle2,
  ChefHat,
  Clock,
  Edit3,
  ExternalLink,
  Flame,
  Lock,
  LucideAngularModule,
  Monitor,
  PhoneCall,
  Printer,
  ShieldAlert,
  Store,
  Truck,
  UtensilsCrossed,
  X,
  XCircle,
} from 'lucide-angular';
import { PosStoreService } from '../../services/pos-store.service';
import { EstadoOrden, Orden } from '../../models/pos.models';

@Component({
  selector: 'app-kds-board',
  standalone: true,
  imports: [CommonModule, FormsModule, LucideAngularModule],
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
            Cada cambio de estado actualiza el seguimiento en vivo y envía SMS al cliente · Borde ámbar ≥10 min, rojo ≥15 min
          </p>
        </div>

        <div class="flex items-center gap-1.5 bg-white p-1 rounded-xl border border-slate-200 max-w-full overflow-x-auto self-start">
          @for (tab of tabs; track tab.id) {
            <button
              type="button"
              (click)="filterEstado.set(tab.id)"
              class="min-h-[40px] px-3 sm:px-3.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all whitespace-nowrap shrink-0"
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
            No hay comandas activas en esta vista. Usa la Terminal POS o “Simular Llamada IA” para generar un pedido en tiempo real.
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
                <div class="px-4 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 bg-slate-50/70">
                  <div class="flex items-center gap-2 min-w-0">
                    <span class="tabular-nums text-lg font-extrabold text-slate-950 tracking-tight">
                      #{{ orden.folio.replace('ORD-', '') }}
                    </span>
                    <span class="text-xs font-medium text-slate-400">{{ orden.folio }}</span>
                  </div>

                  <div class="flex flex-wrap items-center gap-1.5">
                    @if (store.currentPermisos().puede_modificar_orden) {
                      <button
                        type="button"
                        (click)="store.openEditOrder(orden)"
                        title="Modificar platillos o notas del pedido"
                        class="h-7 px-2 rounded-lg border border-slate-200 bg-white hover:bg-indigo-50 hover:border-indigo-300 text-slate-700 hover:text-indigo-700 text-[11px] font-bold flex items-center gap-1"
                      >
                        <lucide-icon [img]="icons.Edit3" class="w-3 h-3"></lucide-icon>
                        <span>Editar</span>
                      </button>
                    }
                    <button
                      type="button"
                      (click)="store.openThermalTicket(orden)"
                      title="Imprimir Ticket Térmico QR"
                      class="w-7 h-7 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 flex items-center justify-center text-slate-600"
                    >
                      <lucide-icon [img]="icons.Printer" class="w-3.5 h-3.5"></lucide-icon>
                    </button>
                    <button
                      type="button"
                      (click)="store.openTrackingInNewTab(orden.folio)"
                      title="Abrir vista pública de seguimiento en vivo"
                      class="w-7 h-7 rounded-lg border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 flex items-center justify-center text-indigo-700"
                    >
                      <lucide-icon [img]="icons.ExternalLink" class="w-3.5 h-3.5"></lucide-icon>
                    </button>
                    <!-- Live Elapsed Timer -->
                    <div
                      class="tabular-nums inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-bold border"
                      [ngClass]="timerBadgeClass(orden)"
                    >
                      <lucide-icon [img]="icons.Clock" class="w-3.5 h-3.5"></lucide-icon>
                      {{ formatElapsed(orden.created_at) }}
                    </div>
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
                    @if (orden.codigo_cupon) {
                      <span class="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px] font-bold">
                        {{ orden.codigo_cupon }}
                      </span>
                    }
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

                <!-- Items, Modificadores & Kitchen Notes -->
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
                          @if (det.modificadores && det.modificadores.length > 0) {
                            <div class="flex flex-wrap gap-1 mt-1">
                              @for (m of det.modificadores; track m.nombre) {
                                <span class="px-2 py-0.5 rounded bg-indigo-50 border border-indigo-200/80 text-[10px] font-bold text-indigo-800">
                                  + {{ m.nombre }}
                                </span>
                              }
                            </div>
                          }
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

                  @if (orden.notas_generales || (orden.pago_con_efectivo && orden.cambio_efectivo !== null && orden.cambio_efectivo !== undefined)) {
                    <div class="mt-2 px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-950 space-y-0.5">
                      @if (orden.pago_con_efectivo && orden.cambio_efectivo !== null && orden.cambio_efectivo !== undefined) {
                        <div class="tabular-nums font-bold">
                          💵 Efectivo: paga con \${{ orden.pago_con_efectivo | number : '1.2-2' }} · Cambio: \${{ orden.cambio_efectivo | number : '1.2-2' }} MXN
                        </div>
                      }
                      @if (orden.notas_generales && !orden.pago_con_efectivo) {
                        <div>{{ orden.notas_generales }}</div>
                      }
                    </div>
                  }
                </div>
              </div>

              <!-- Role-Strict Workflow Action Footer -->
              <div class="p-3.5 bg-slate-50 border-t border-slate-100 flex flex-wrap items-center gap-2">
                @if (orden.estado === 'pendiente') {
                  @if (store.currentPermisos().puede_iniciar_preparacion) {
                    <button
                      type="button"
                      (click)="advance(orden, 'preparando')"
                      class="tactile-btn flex-1 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-sm font-bold flex items-center justify-center gap-2 shadow-sm"
                    >
                      <lucide-icon [img]="icons.Flame" class="w-4 h-4"></lucide-icon>
                      Iniciar Preparación
                    </button>
                  } @else {
                    <div class="flex-1 min-h-[48px] px-3 rounded-xl bg-slate-100 border border-slate-200 text-slate-500 text-xs font-semibold flex items-center justify-center gap-1.5">
                      <lucide-icon [img]="icons.ChefHat" class="w-4 h-4 text-slate-400"></lucide-icon>
                      En espera de Cocina (Chef)
                    </div>
                  }
                } @else if (orden.estado === 'preparando') {
                  @if (store.currentPermisos().puede_marcar_lista) {
                    <button
                      type="button"
                      (click)="advance(orden, 'lista')"
                      class="tactile-btn flex-1 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold flex items-center justify-center gap-2 shadow-sm"
                    >
                      <lucide-icon [img]="icons.CheckCircle2" class="w-4 h-4"></lucide-icon>
                      Marcar Lista
                    </button>
                  } @else {
                    <div class="flex-1 min-h-[48px] px-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold flex items-center justify-center gap-1.5">
                      <lucide-icon [img]="icons.Flame" class="w-4 h-4 text-amber-500"></lucide-icon>
                      Cocinando en progreso...
                    </div>
                  }
                } @else if (orden.estado === 'lista') {
                  @if (store.currentPermisos().puede_entregar_orden) {
                    <button
                      type="button"
                      (click)="advance(orden, 'entregada')"
                      class="tactile-btn flex-1 rounded-xl bg-[#18181B] hover:bg-zinc-800 text-white text-sm font-bold flex items-center justify-center gap-2 shadow-sm"
                    >
                      <lucide-icon [img]="icons.CheckCircle2" class="w-4 h-4"></lucide-icon>
                      Entregada
                    </button>
                  } @else {
                    <div class="flex-1 min-h-[48px] px-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-center justify-center gap-1.5">
                      <lucide-icon [img]="icons.CheckCircle2" class="w-4 h-4 text-emerald-600"></lucide-icon>
                      Lista · Esperando entrega (Mesero/Caja)
                    </div>
                  }
                }

                <!-- Botón Cancelar: Cajero solo si está pendiente; Admin en cualquier estado; Mesero/Chef nunca -->
                @if (canCancelOrder(orden)) {
                  <button
                    type="button"
                    (click)="openCancelModal(orden)"
                    title="Cancelar comanda"
                    class="tactile-btn px-3.5 rounded-xl bg-white border border-rose-200 hover:bg-rose-50 text-rose-600 text-xs font-bold flex items-center justify-center gap-1.5 shrink-0"
                  >
                    <lucide-icon [img]="icons.XCircle" class="w-4 h-4"></lucide-icon>
                    <span class="hidden sm:inline">Cancelar</span>
                  </button>
                } @else if (store.currentPermisos().puede_cancelar_pendiente && orden.estado !== 'pendiente') {
                  <div
                    title="Una vez en preparación, únicamente el Administrador puede cancelar este pedido"
                    class="min-h-[48px] px-3 rounded-xl bg-slate-100 border border-slate-200 text-slate-400 text-[11px] font-bold flex items-center justify-center gap-1 shrink-0 cursor-not-allowed"
                  >
                    <lucide-icon [img]="icons.Lock" class="w-3.5 h-3.5"></lucide-icon>
                    <span class="hidden sm:inline">Solo Admin</span>
                  </div>
                }
              </div>
            </article>
          }
        </div>
      }
    </div>

    <!-- MODAL DE CANCELACIÓN, AUTORIZACIÓN PIN Y REPORTE DE ALBUR / SPAM -->
    @if (cancelTarget(); as ord) {
      <div class="fixed inset-0 z-50 flex items-center justify-center p-4">
        <div class="fixed inset-0 bg-slate-900/50 backdrop-blur-[2px]" (click)="closeCancelModal()"></div>
        <div class="relative z-10 w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden animate-fade-in-up">
          <div class="px-5 py-4 border-b border-slate-200 bg-rose-50 flex items-center justify-between">
            <div class="flex items-center gap-2.5">
              <lucide-icon [img]="icons.XCircle" class="w-5 h-5 text-rose-600"></lucide-icon>
              <div>
                <h3 class="text-sm font-extrabold text-rose-950">Cancelar Comanda {{ ord.folio }}</h3>
                <p class="text-xs text-rose-700">{{ ord.cliente_nombre }} · {{ ord.total | currency : 'MXN' : 'symbol-narrow' : '1.2-2' }}</p>
              </div>
            </div>
            <button type="button" (click)="closeCancelModal()" class="w-9 h-9 rounded-lg hover:bg-rose-100 flex items-center justify-center text-rose-700">
              <lucide-icon [img]="icons.X" class="w-4 h-4"></lucide-icon>
            </button>
          </div>

          <div class="p-5 space-y-4">
            <div>
              <div class="text-xs font-semibold text-slate-600 mb-2">Motivo de cancelación</div>
              <div class="flex flex-wrap gap-1.5">
                @for (reason of cancelReasons; track reason) {
                  <button
                    type="button"
                    (click)="selectCancelReason(reason)"
                    class="px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all"
                    [ngClass]="
                      cancelMotivo === reason
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    "
                  >
                    {{ reason }}
                  </button>
                }
              </div>
              <input
                type="text"
                [(ngModel)]="cancelMotivo"
                placeholder="Motivo personalizado..."
                class="w-full h-10 mt-2.5 px-3 rounded-xl border border-slate-200 text-sm focus:outline-none"
              />
            </div>

            <!-- Reportar nombre falso / albur (NO bloquea el teléfono) -->
            <label class="flex items-start gap-3 p-3.5 rounded-xl border border-amber-200 bg-amber-50/70 cursor-pointer">
              <input
                type="checkbox"
                [(ngModel)]="reportarComoAlbur"
                class="mt-0.5 w-4 h-4 accent-amber-600 rounded"
              />
              <div class="text-xs">
                <div class="font-bold text-amber-950 flex items-center gap-1.5">
                  <lucide-icon [img]="icons.ShieldAlert" class="w-3.5 h-3.5 text-amber-600"></lucide-icon>
                  Reportar «{{ ord.cliente_nombre }}» como nombre falso / albur
                </div>
                <p class="text-amber-800 mt-0.5 leading-relaxed">
                  Se agregará al dataset anti-troll para rechazar futuras órdenes con ese nombre (sin bloquear el teléfono). El stock de porciones se devolverá automáticamente.
                </p>
              </div>
            </label>

            <div class="flex items-center gap-2 pt-1">
              <button
                type="button"
                (click)="closeCancelModal()"
                class="tactile-btn flex-1 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold"
              >
                Volver
              </button>
              <button
                type="button"
                [disabled]="canceling()"
                (click)="confirmCancel()"
                class="tactile-btn flex-1 rounded-xl bg-[#EF4444] hover:bg-rose-600 text-white text-sm font-bold disabled:opacity-50"
              >
                {{ canceling() ? 'Cancelando...' : 'Confirmar Cancelación' }}
              </button>
            </div>
          </div>
        </div>
      </div>
    }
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
    ShieldAlert,
    X,
    XCircle,
    Printer,
    ExternalLink,
    Edit3,
    Lock,
  };

  readonly cancelReasons = [
    'Nombre falso / albur',
    'Pedido broma / spam',
    'Cliente canceló',
    'Producto agotado',
    'Error de captura',
  ];

  readonly cancelTarget = signal<Orden | null>(null);
  readonly canceling = signal<boolean>(false);
  cancelMotivo = 'Cliente canceló';
  reportarComoAlbur = false;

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

  canCancelOrder(orden: Orden): boolean {
    const perms = this.store.currentPermisos();
    if (orden.estado === 'pendiente') {
      return perms.puede_cancelar_pendiente;
    }
    if (orden.estado === 'preparando' || orden.estado === 'lista') {
      return perms.puede_cancelar_en_preparacion;
    }
    return false;
  }

  async advance(orden: Orden, nextState: EstadoOrden): Promise<void> {
    try {
      await this.store.avanzarEstadoOrden(orden.id, nextState);
      const labels: Record<string, string> = {
        preparando: 'en preparación',
        lista: 'lista para entregar',
        entregada: 'marcada como entregada',
      };
      const smsHint = orden.telefono ? ' · SMS y tracking actualizados' : ' · Tracking actualizado';
      this.store.pushToast(
        `Orden ${orden.folio} actualizada`,
        `Comanda ${labels[nextState] ?? nextState}${smsHint}.`,
        nextState === 'lista' || nextState === 'entregada' ? 'success' : 'warning'
      );
    } catch (err: any) {
      this.store.pushToast('Acción no permitida para tu rol', err?.error?.detail ?? 'Sin permisos.', 'error');
    }
  }

  openCancelModal(orden: Orden): void {
    if (!this.canCancelOrder(orden)) return;
    this.cancelTarget.set(orden);
    this.cancelMotivo = 'Cliente canceló';
    this.reportarComoAlbur = false;
  }

  closeCancelModal(): void {
    this.cancelTarget.set(null);
  }

  selectCancelReason(reason: string): void {
    this.cancelMotivo = reason;
    if (reason.toLowerCase().includes('albur') || reason.toLowerCase().includes('broma')) {
      this.reportarComoAlbur = true;
    }
  }

  async confirmCancel(): Promise<void> {
    const ord = this.cancelTarget();
    if (!ord) return;
    this.canceling.set(true);
    try {
      await this.store.avanzarEstadoOrden(ord.id, 'cancelada', {
        motivo_cancelacion: this.cancelMotivo.trim() || 'Cancelada en cocina',
        reportar_nombre_troll: this.reportarComoAlbur,
      });
      const extra = this.reportarComoAlbur
        ? ` · Nombre «${ord.cliente_nombre}» reportado al filtro anti-albur.`
        : ord.telefono
          ? ' · SMS de cancelación enviado.'
          : '.';
      this.store.pushToast(`Comanda ${ord.folio} cancelada`, `${this.cancelMotivo}${extra}`, 'warning');
      this.closeCancelModal();
    } catch (err: any) {
      this.store.pushToast('Acción no permitida', err?.error?.detail ?? 'No se pudo cancelar.', 'error');
    } finally {
      this.canceling.set(false);
    }
  }
}
