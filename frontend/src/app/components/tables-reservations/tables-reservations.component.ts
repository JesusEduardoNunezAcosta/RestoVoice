import { Component, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  Banknote,
  BellRing,
  CalendarClock,
  CheckCircle2,
  CreditCard,
  Edit3,
  Landmark,
  LayoutGrid,
  LucideAngularModule,
  MessageCircle,
  PhoneCall,
  Plus,
  Printer,
  ShoppingBag,
  Split,
  UserCheck,
  Users,
  X,
  XCircle,
} from 'lucide-angular';
import { PosStoreService } from '../../services/pos-store.service';
import { Mesa, MetodoPago, Orden, Reservacion } from '../../models/pos.models';

@Component({
  selector: 'app-tables-reservations',
  standalone: true,
  imports: [CommonModule, FormsModule, LucideAngularModule],
  template: `
    <div class="p-4 lg:p-6 max-w-[1600px] mx-auto">
      <div class="flex flex-col xl:flex-row gap-6 items-start">
        <!-- LEFT (70%): VISUAL FLOOR PLAN -->
        <section class="w-full xl:w-[70%] space-y-4">
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h1 class="text-xl font-extrabold text-slate-900 tracking-tight flex items-center gap-2.5">
                <lucide-icon [img]="icons.LayoutGrid" class="w-6 h-6 text-slate-900"></lucide-icon>
                Mapa de Mesas (12 Mesas)
              </h1>
              <div class="flex flex-wrap items-center gap-4 mt-1.5 text-xs font-medium text-slate-600">
                <span class="inline-flex items-center gap-1.5">
                  <span class="w-2.5 h-2.5 rounded-full bg-[#10B981]"></span>
                  Libre ({{ countEstado('libre') }})
                </span>
                <span class="inline-flex items-center gap-1.5">
                  <span class="w-2.5 h-2.5 rounded-full bg-[#F59E0B]"></span>
                  Reservada ({{ countEstado('reservada') }})
                </span>
                <span class="inline-flex items-center gap-1.5">
                  <span class="w-2.5 h-2.5 rounded-full bg-[#EF4444]"></span>
                  Ocupada ({{ countEstado('ocupada') }})
                </span>
              </div>
            </div>

            <!-- Zone Filter -->
            <div class="flex items-center gap-1 bg-white p-1 rounded-xl border border-slate-200 max-w-full overflow-x-auto self-start">
              @for (z of ['Todas', 'Salón', 'Terraza']; track z) {
                <button
                  type="button"
                  (click)="selectedZone.set(z)"
                  class="min-h-[38px] px-3.5 rounded-lg text-xs font-semibold transition-all whitespace-nowrap shrink-0"
                  [class.bg-[#18181B]]="selectedZone() === z"
                  [class.text-white]="selectedZone() === z"
                  [class.text-slate-600]="selectedZone() !== z"
                >
                  {{ z }}
                </button>
              }
            </div>
          </div>

          <!-- 12 Table Cards Grid -->
          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            @for (mesa of filteredMesas(); track mesa.id) {
              <button
                type="button"
                (click)="onSelectMesa(mesa)"
                class="text-left pos-card rounded-2xl p-4 border-2 transition-all duration-100 active:scale-[0.98] hover:shadow-md flex flex-col justify-between min-h-[156px]"
                [ngClass]="mesaCardClass(mesa)"
              >
                <div class="flex items-start justify-between gap-2 w-full">
                  <div>
                    <div class="text-xs font-semibold uppercase tracking-wider text-slate-400">
                      {{ mesa.zona }}
                    </div>
                    <div class="text-lg font-extrabold text-slate-900 mt-0.5 tabular-nums">
                      Mesa {{ mesa.numero }}
                    </div>
                  </div>
                  <span
                    class="px-2.5 py-1 rounded-full text-[11px] font-bold border"
                    [ngClass]="mesaBadgeClass(mesa)"
                  >
                    {{ mesaEstadoLabel(mesa.estado) }}
                  </span>
                </div>

                <div class="mt-3 space-y-1.5 w-full">
                  <div class="flex items-center gap-1.5 text-xs text-slate-600 tabular-nums">
                    <lucide-icon [img]="icons.Users" class="w-3.5 h-3.5 text-slate-400"></lucide-icon>
                    <span>Capacidad: {{ mesa.capacidad }} personas</span>
                  </div>

                  @if (mesa.cliente_actual) {
                    <div class="text-xs font-semibold text-slate-800 truncate">
                      {{ mesa.cliente_actual }}
                    </div>
                  } @else {
                    <div class="text-xs text-slate-400">Lista para asignar orden o reserva</div>
                  }
                </div>

                <div class="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between w-full">
                  @if (mesa.estado === 'ocupada') {
                    <span class="text-[11px] font-semibold text-slate-500">Consumo actual</span>
                    <span class="tabular-nums text-sm font-extrabold text-rose-600">
                      {{ mesa.consumo_acumulado | currency : 'MXN' : 'symbol-narrow' : '1.2-2' }}
                    </span>
                  } @else if (mesa.estado === 'reservada' && mesa.reservacion_proxima) {
                    <span class="text-[11px] font-semibold text-amber-700">Reserva hoy</span>
                    <span class="tabular-nums text-xs font-bold text-amber-800">
                      {{ mesa.reservacion_proxima | date : 'HH:mm' }} hrs
                    </span>
                  } @else {
                    <span class="text-[11px] font-semibold text-emerald-700">Disponible ahora</span>
                    <span class="text-[11px] font-semibold text-slate-400">Tocar para abrir →</span>
                  }
                </div>
              </button>
            }
          </div>
        </section>

        <!-- RIGHT (30%): TODAY'S RESERVATION AGENDA -->
        <aside class="w-full xl:w-[30%] pos-card rounded-2xl overflow-hidden">
          <div class="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 bg-slate-50/70">
            <div>
              <h2 class="text-base font-bold text-slate-900 flex items-center gap-2">
                <lucide-icon [img]="icons.CalendarClock" class="w-4 h-4 text-slate-700"></lucide-icon>
                Agenda de Hoy
              </h2>
              <p class="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                {{ store.reservacionesActivas().length }} reservaciones activas
              </p>
            </div>
            <div class="flex items-center gap-1.5">
              <button
                type="button"
                (click)="store.ejecutarRecordatoriosReservaciones()"
                title="Enviar recordatorios SMS a citas en la próxima hora"
                class="min-h-[40px] px-2.5 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-[11px] font-bold flex items-center gap-1 active:scale-[0.98]"
              >
                <lucide-icon [img]="icons.BellRing" class="w-3.5 h-3.5"></lucide-icon>
                <span class="hidden sm:inline">Recordar 1h</span>
              </button>
              <button
                type="button"
                (click)="openNewResModal(null)"
                class="min-h-[40px] px-3 rounded-xl bg-[#18181B] hover:bg-zinc-800 text-white text-xs font-semibold flex items-center gap-1.5 active:scale-[0.98]"
              >
                <lucide-icon [img]="icons.Plus" class="w-3.5 h-3.5"></lucide-icon>
                Nueva
              </button>
            </div>
          </div>

          <div class="divide-y divide-slate-100 max-h-[calc(100vh-200px)] overflow-y-auto">
            @if (store.reservaciones().length === 0) {
              <div class="p-8 text-center text-xs text-slate-400">
                No hay reservaciones registradas para hoy.
              </div>
            } @else {
              @for (res of store.reservaciones(); track res.id) {
                <div
                  class="p-4 space-y-2.5 transition-colors"
                  [ngClass]="{
                    'opacity-50': res.estado === 'cancelada',
                    'bg-indigo-50/60': store.highlightedReservationId() === res.id
                  }"
                >
                  <div class="flex items-start justify-between gap-2">
                    <div>
                      <div class="flex flex-wrap items-center gap-1.5">
                        <span class="tabular-nums text-sm font-extrabold text-slate-900">
                          {{ res.fecha_hora | date : 'HH:mm' }}
                        </span>
                        @if (res.origen === 'voz_ia') {
                          <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold text-white ai-badge-gradient">
                            <span class="w-1.5 h-1.5 rounded-full bg-white animate-pulse"></span>
                            Voz IA
                          </span>
                        } @else {
                          <span class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 text-slate-600 border border-slate-200">
                            Manual
                          </span>
                        }
                        @if (res.whatsapp_enviado) {
                          <span
                            title="Confirmación enviada vía SMS/WhatsApp"
                            class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200"
                          >
                            <lucide-icon [img]="icons.MessageCircle" class="w-2.5 h-2.5"></lucide-icon>
                            Confirmado
                          </span>
                        }
                        @if (res.recordatorio_enviado) {
                          <span
                            title="Recordatorio SMS 1h enviado"
                            class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200"
                          >
                            <lucide-icon [img]="icons.BellRing" class="w-2.5 h-2.5"></lucide-icon>
                            Recordatorio SMS
                          </span>
                        }
                      </div>
                      <div class="text-sm font-bold text-slate-900 mt-1">{{ res.cliente_nombre }}</div>
                      <div class="tabular-nums text-xs text-slate-500">
                        {{ res.telefono }} · {{ res.personas }} pers. ·
                        <span class="font-semibold text-slate-700">
                          Mesa {{ res.mesa_numero ?? 'Sin asignar' }}
                        </span>
                      </div>
                    </div>

                    <span
                      class="px-2 py-0.5 rounded-md text-[10px] font-bold uppercase"
                      [class.bg-amber-100]="res.estado === 'confirmada'"
                      [class.text-amber-800]="res.estado === 'confirmada'"
                      [class.bg-emerald-100]="res.estado === 'sentada'"
                      [class.text-emerald-800]="res.estado === 'sentada'"
                      [class.bg-slate-200]="res.estado === 'cancelada'"
                      [class.text-slate-600]="res.estado === 'cancelada'"
                    >
                      {{ res.estado }}
                    </span>
                  </div>

                  @if (res.notas) {
                    <p class="text-xs text-slate-500 bg-slate-50 border border-slate-200/70 rounded-lg px-2.5 py-1.5">
                      {{ res.notas }}
                    </p>
                  }

                  @if (res.estado === 'confirmada') {
                    <div class="flex flex-wrap items-center gap-1.5 pt-1">
                      <button
                        type="button"
                        (click)="sentar(res)"
                        class="flex-1 min-h-[40px] px-3 rounded-xl bg-[#18181B] hover:bg-zinc-800 text-white text-xs font-bold flex items-center justify-center gap-1.5 active:scale-[0.98]"
                      >
                        <lucide-icon [img]="icons.UserCheck" class="w-3.5 h-3.5"></lucide-icon>
                        Sentar Cliente
                      </button>
                      @if (!res.recordatorio_enviado) {
                        <button
                          type="button"
                          (click)="store.enviarRecordatorioIndividual(res.id)"
                          title="Enviar recordatorio SMS ahora"
                          class="min-h-[40px] px-2.5 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-semibold flex items-center gap-1"
                        >
                          <lucide-icon [img]="icons.BellRing" class="w-3.5 h-3.5"></lucide-icon>
                        </button>
                      }
                      <button
                        type="button"
                        (click)="cancelar(res)"
                        title="Cancelar reservación"
                        class="min-h-[40px] px-3 rounded-xl border border-slate-200 hover:bg-rose-50 hover:border-rose-200 hover:text-rose-700 text-slate-500 text-xs font-semibold active:scale-[0.98]"
                      >
                        Cancelar
                      </button>
                    </div>
                  }
                </div>
              }
            }
          </div>
        </aside>
      </div>
    </div>

    <!-- MODAL: MESA LIBRE / RESERVADA (Abrir POS o Crear Reservación) -->
    @if (selectedMesaModal(); as mesa) {
      <div class="fixed inset-0 z-50 flex items-center justify-center p-4">
        <div class="fixed inset-0 bg-slate-900/45 backdrop-blur-[2px]" (click)="closeModals()"></div>
        <div class="relative z-10 w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden animate-fade-in-up">
          <div class="px-5 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
            <div>
              <h3 class="text-base font-extrabold text-slate-900">
                Mesa {{ mesa.numero }} · {{ mesa.zona }}
              </h3>
              <p class="text-xs text-slate-500 tabular-nums">
                Capacidad {{ mesa.capacidad }} personas · Estado: {{ mesaEstadoLabel(mesa.estado) }}
              </p>
            </div>
            <button type="button" (click)="closeModals()" class="w-9 h-9 rounded-lg hover:bg-slate-200 flex items-center justify-center">
              <lucide-icon [img]="icons.X" class="w-4 h-4"></lucide-icon>
            </button>
          </div>

          <div class="p-5 space-y-4">
            @if (mesa.estado === 'ocupada') {
              <!-- Detalle de Cuenta y Cobro -->
              @if (mesaActiveOrder(); as ord) {
                <div class="space-y-3">
                  <div class="flex items-center justify-between text-xs bg-slate-50 p-3 rounded-xl border border-slate-200">
                    <div>
                      <div class="font-bold text-slate-900">{{ ord.folio }} · {{ ord.cliente_nombre }}</div>
                      <div class="text-slate-500 mt-0.5">Estado cocina: {{ ord.estado }}</div>
                    </div>
                    <span class="tabular-nums text-lg font-extrabold text-slate-950">
                      {{ ord.total | currency : 'MXN' : 'symbol-narrow' : '1.2-2' }}
                    </span>
                  </div>

                  <div class="max-h-40 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-xl px-3">
                    @for (d of ord.detalles; track d.id) {
                      <div class="py-2 flex items-center justify-between text-xs">
                        <span class="text-slate-700">
                          <strong class="tabular-nums">{{ d.cantidad }}x</strong> {{ d.producto_nombre }}
                        </span>
                        <span class="tabular-nums font-semibold text-slate-900">
                          {{ d.subtotal | currency : 'MXN' : 'symbol-narrow' : '1.2-2' }}
                        </span>
                      </div>
                    }
                  </div>

                  <div class="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                    @for (mp of ['efectivo', 'tarjeta', 'transferencia']; track mp) {
                      <button
                        type="button"
                        (click)="cobroMetodo.set($any(mp))"
                        class="min-h-[40px] rounded-xl border text-xs font-semibold capitalize"
                        [class.bg-slate-900]="cobroMetodo() === mp"
                        [class.text-white]="cobroMetodo() === mp"
                        [class.border-slate-900]="cobroMetodo() === mp"
                        [class.border-slate-200]="cobroMetodo() !== mp"
                      >
                        {{ mp }}
                      </button>
                    }
                  </div>

                  <!-- Propina opcional al cobrar mesa -->
                  <div class="flex items-center justify-between gap-2 text-xs">
                    <span class="font-semibold text-slate-600">Propina sugerida:</span>
                    <div class="flex items-center gap-1">
                      @for (pct of [0, 10, 15]; track pct) {
                        <button
                          type="button"
                          (click)="cobroTipPct.set(pct)"
                          class="px-2.5 py-1 rounded-lg border font-bold tabular-nums"
                          [ngClass]="cobroTipPct() === pct ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-slate-50 text-slate-700 border-slate-200'"
                        >
                          {{ pct }}%
                        </button>
                      }
                    </div>
                  </div>

                  <div class="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                    @if (store.currentPermisos().puede_modificar_orden) {
                      <button
                        type="button"
                        (click)="openEdit(ord)"
                        class="min-h-[42px] rounded-xl border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-bold flex items-center justify-center gap-1"
                      >
                        <lucide-icon [img]="icons.Edit3" class="w-3.5 h-3.5"></lucide-icon>
                        Editar
                      </button>
                    }
                    <button
                      type="button"
                      (click)="openSplit(ord)"
                      class="min-h-[42px] rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 text-xs font-bold flex items-center justify-center gap-1"
                    >
                      <lucide-icon [img]="icons.Split" class="w-3.5 h-3.5"></lucide-icon>
                      Dividir
                    </button>
                    <button
                      type="button"
                      (click)="openTicket(ord)"
                      class="min-h-[42px] rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold flex items-center justify-center gap-1"
                    >
                      <lucide-icon [img]="icons.Printer" class="w-3.5 h-3.5"></lucide-icon>
                      Ticket QR
                    </button>
                  </div>

                  <div class="flex flex-col gap-2 pt-1">
                    <button
                      type="button"
                      (click)="cobrarYLiberar(ord)"
                      class="tactile-btn w-full rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold flex items-center justify-center gap-2"
                    >
                      <lucide-icon [img]="icons.CheckCircle2" class="w-4 h-4"></lucide-icon>
                      Cobrar {{ totalConPropina(ord) | currency : 'MXN' : 'symbol-narrow' : '1.2-2' }} y Liberar Mesa
                    </button>
                    <button
                      type="button"
                      (click)="openInPos(mesa)"
                      class="tactile-btn w-full rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-800 text-sm font-semibold flex items-center justify-center gap-2"
                    >
                      <lucide-icon [img]="icons.ShoppingBag" class="w-4 h-4"></lucide-icon>
                      Agregar Nueva Orden en POS
                    </button>
                  </div>
                </div>
              } @else {
                <p class="text-xs text-slate-500">
                  Esta mesa está marcada como ocupada pero no tiene cuenta pendiente sin pagar.
                </p>
                <div class="flex flex-col gap-2">
                  <button
                    type="button"
                    (click)="openInPos(mesa)"
                    class="tactile-btn w-full rounded-xl bg-[#18181B] text-white text-sm font-bold flex items-center justify-center gap-2"
                  >
                    <lucide-icon [img]="icons.ShoppingBag" class="w-4 h-4"></lucide-icon>
                    Abrir Orden en Terminal POS
                  </button>
                </div>
              }
            } @else {
              <!-- Mesa Libre o Reservada -->
              <button
                type="button"
                (click)="openInPos(mesa)"
                class="tactile-btn w-full rounded-xl bg-[#18181B] hover:bg-zinc-800 text-white text-sm font-bold flex items-center justify-center gap-2"
              >
                <lucide-icon [img]="icons.ShoppingBag" class="w-4 h-4"></lucide-icon>
                Abrir Orden en Terminal POS
              </button>

              @if (mesa.estado === 'libre') {
                <button
                  type="button"
                  (click)="openNewResModal(mesa.id)"
                  class="tactile-btn w-full rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 text-sm font-bold flex items-center justify-center gap-2"
                >
                  <lucide-icon [img]="icons.CalendarClock" class="w-4 h-4"></lucide-icon>
                  Asignar Reservación Manual
                </button>
              }
            }
          </div>
        </div>
      </div>
    }

    <!-- MODAL: CREAR RESERVACIÓN MANUAL -->
    @if (newResModalOpen()) {
      <div class="fixed inset-0 z-50 flex items-center justify-center p-4">
        <div class="fixed inset-0 bg-slate-900/45 backdrop-blur-[2px]" (click)="closeModals()"></div>
        <div class="relative z-10 w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden animate-fade-in-up">
          <div class="px-5 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
            <h3 class="text-base font-extrabold text-slate-900">Nueva Reservación Manual</h3>
            <button type="button" (click)="closeModals()" class="w-9 h-9 rounded-lg hover:bg-slate-200 flex items-center justify-center">
              <lucide-icon [img]="icons.X" class="w-4 h-4"></lucide-icon>
            </button>
          </div>
          <div class="p-5 space-y-3">
            <div>
              <label class="block text-xs font-semibold text-slate-600 mb-1">Nombre del cliente *</label>
              <input
                type="text"
                [(ngModel)]="resNombre"
                placeholder="Ej. Daniela Morales"
                class="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm"
              />
            </div>
            <div class="grid grid-cols-2 gap-3">
              <div>
                <label class="block text-xs font-semibold text-slate-600 mb-1">Teléfono *</label>
                <input
                  type="text"
                  [(ngModel)]="resTelefono"
                  placeholder="+52 55 1234 5678"
                  class="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm tabular-nums"
                />
              </div>
              <div>
                <label class="block text-xs font-semibold text-slate-600 mb-1">Personas</label>
                <input
                  type="number"
                  min="1"
                  max="12"
                  [(ngModel)]="resPersonas"
                  class="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm tabular-nums"
                />
              </div>
            </div>
            <div class="grid grid-cols-2 gap-3">
              <div>
                <label class="block text-xs font-semibold text-slate-600 mb-1">Hora hoy</label>
                <input
                  type="time"
                  [(ngModel)]="resHora"
                  class="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm tabular-nums"
                />
              </div>
              <div>
                <label class="block text-xs font-semibold text-slate-600 mb-1">Mesa</label>
                <select
                  [(ngModel)]="resMesaId"
                  class="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm bg-white"
                >
                  <option [ngValue]="null">Auto-asignar óptima</option>
                  @for (m of store.mesasLibres(); track m.id) {
                    <option [ngValue]="m.id">Mesa {{ m.numero }} ({{ m.capacidad }}p)</option>
                  }
                </select>
              </div>
            </div>
            <div>
              <label class="block text-xs font-semibold text-slate-600 mb-1">Notas (opcional)</label>
              <input
                type="text"
                [(ngModel)]="resNotas"
                placeholder="Aniversario, terraza, silla alta..."
                class="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm"
              />
            </div>

            <button
              type="button"
              (click)="saveNewReservation()"
              class="tactile-btn w-full mt-2 rounded-xl bg-[#18181B] hover:bg-zinc-800 text-white text-sm font-bold"
            >
              Confirmar Reservación
            </button>
          </div>
        </div>
      </div>
    }
  `,
})
export class TablesReservationsComponent {
  readonly store = inject(PosStoreService);

  readonly icons = {
    LayoutGrid,
    Users,
    CalendarClock,
    Plus,
    UserCheck,
    X,
    ShoppingBag,
    CheckCircle2,
    XCircle,
    MessageCircle,
    PhoneCall,
    Banknote,
    CreditCard,
    Landmark,
    BellRing,
    Split,
    Printer,
    Edit3,
  };

  readonly selectedZone = signal<string>('Todas');
  readonly selectedMesaModal = signal<Mesa | null>(null);
  readonly newResModalOpen = signal<boolean>(false);
  readonly cobroMetodo = signal<MetodoPago>('tarjeta');
  readonly cobroTipPct = signal<number>(0);

  resNombre = '';
  resTelefono = '+52 55 ';
  resPersonas = 4;
  resHora = '20:30';
  resMesaId: number | null = null;
  resNotas = '';

  readonly filteredMesas = computed(() => {
    const z = this.selectedZone();
    if (z === 'Todas') return this.store.mesas();
    return this.store.mesas().filter((m) => m.zona === z);
  });

  readonly mesaActiveOrder = computed<Orden | null>(() => {
    const mesa = this.selectedMesaModal();
    if (!mesa || !mesa.orden_activa_id) return null;
    return this.store.ordenes().find((o) => o.id === mesa.orden_activa_id) ?? null;
  });

  countEstado(estado: string): number {
    return this.store.mesas().filter((m) => m.estado === estado).length;
  }

  mesaCardClass(mesa: Mesa): string {
    if (mesa.estado === 'libre') return 'border-emerald-200 hover:border-emerald-400';
    if (mesa.estado === 'reservada') return 'border-amber-300 hover:border-amber-400 bg-amber-50/20';
    return 'border-rose-300 hover:border-rose-400 bg-rose-50/20';
  }

  mesaBadgeClass(mesa: Mesa): string {
    if (mesa.estado === 'libre') return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    if (mesa.estado === 'reservada') return 'bg-amber-50 text-amber-800 border-amber-200';
    return 'bg-rose-50 text-rose-700 border-rose-200';
  }

  mesaEstadoLabel(estado: string): string {
    if (estado === 'libre') return 'Libre';
    if (estado === 'reservada') return 'Reservada';
    return 'Ocupada';
  }

  onSelectMesa(mesa: Mesa): void {
    this.selectedMesaModal.set(mesa);
  }

  openInPos(mesa: Mesa): void {
    this.closeModals();
    this.store.openPosForTable(mesa.id, mesa.cliente_actual ?? undefined);
  }

  openNewResModal(mesaId: number | null): void {
    this.selectedMesaModal.set(null);
    this.resMesaId = mesaId;
    this.newResModalOpen.set(true);
  }

  closeModals(): void {
    this.selectedMesaModal.set(null);
    this.newResModalOpen.set(false);
  }

  async saveNewReservation(): Promise<void> {
    if (!this.resNombre.trim() || !this.resTelefono.trim()) {
      this.store.pushToast('Campos requeridos', 'Ingresa nombre y teléfono del cliente.', 'warning');
      return;
    }
    const [h, m] = (this.resHora || '20:00').split(':').map(Number);
    const dt = new Date();
    dt.setHours(h || 20, m || 0, 0, 0);

    try {
      await this.store.crearReservacionManual({
        cliente_nombre: this.resNombre.trim(),
        telefono: this.resTelefono.trim(),
        fecha_hora: dt.toISOString(),
        personas: Number(this.resPersonas) || 4,
        mesa_id: this.resMesaId,
        notas: this.resNotas.trim() || null,
      });
      this.resNombre = '';
      this.resNotas = '';
      this.closeModals();
    } catch (err: any) {
      this.store.pushToast('Error al reservar', err?.error?.detail ?? 'No se pudo crear la reservación.', 'error');
    }
  }

  totalConPropina(orden: Orden): number {
    const tip = Math.round(orden.subtotal * (this.cobroTipPct() / 100) * 100) / 100;
    return Math.round((orden.total + tip) * 100) / 100;
  }

  openEdit(orden: Orden): void {
    this.closeModals();
    this.store.openEditOrder(orden);
  }

  openSplit(orden: Orden): void {
    this.closeModals();
    this.store.openSplitBill(orden);
  }

  openTicket(orden: Orden): void {
    this.closeModals();
    this.store.openThermalTicket(orden);
  }

  async cobrarYLiberar(orden: Orden): Promise<void> {
    const tip = Math.round(orden.subtotal * (this.cobroTipPct() / 100) * 100) / 100;
    const updated = await this.store.cobrarOrden(orden.id, this.cobroMetodo(), { propina: tip });
    this.cobroTipPct.set(0);
    this.closeModals();
    this.store.openThermalTicket(updated);
  }

  async sentar(res: Reservacion): Promise<void> {
    await this.store.sentarReservacion(res, true);
  }

  async cancelar(res: Reservacion): Promise<void> {
    await this.store.cancelarReservacion(res.id);
  }
}
