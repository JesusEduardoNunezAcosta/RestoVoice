import { Component, Input, OnDestroy, OnInit, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import {
  CheckCircle2,
  ChefHat,
  Clock,
  MapPin,
  PackageCheck,
  Phone,
  Receipt,
  RefreshCw,
  Sparkles,
  Store,
  Truck,
  UtensilsCrossed,
  XCircle,
} from 'lucide-angular';
import { LucideAngularModule } from 'lucide-angular';
import { PublicTrackingOrder } from '../../models/pos.models';

@Component({
  selector: 'app-order-tracking',
  standalone: true,
  imports: [CommonModule, LucideAngularModule],
  template: `
    <div class="min-h-screen bg-[#0F172A] text-slate-900 flex flex-col">
      <!-- Top Brand Bar -->
      <header class="px-4 py-4 border-b border-slate-800 bg-slate-950/90 backdrop-blur sticky top-0 z-20">
        <div class="max-w-xl mx-auto flex items-center justify-between gap-3">
          <div class="flex items-center gap-2.5">
            <div class="w-9 h-9 rounded-xl ai-badge-gradient flex items-center justify-center shadow">
              <lucide-icon [img]="icons.Sparkles" class="w-5 h-5 text-white"></lucide-icon>
            </div>
            <div>
              <div class="text-sm font-extrabold text-white tracking-tight">
                {{ order()?.restaurante || 'RestoVoice Bistro & Grill' }}
              </div>
              <div class="text-[11px] text-indigo-300 flex items-center gap-1.5">
                <span class="w-2 h-2 rounded-full" [ngClass]="wsLive() ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'"></span>
                {{ wsLive() ? 'Seguimiento en vivo conectado' : 'Actualizando en tiempo real...' }}
              </div>
            </div>
          </div>

          <button
            type="button"
            (click)="loadOrder()"
            class="h-9 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold flex items-center gap-1.5"
          >
            <lucide-icon [img]="icons.RefreshCw" class="w-3.5 h-3.5"></lucide-icon>
            Actualizar
          </button>
        </div>
      </header>

      <main class="flex-1 px-4 py-6">
        <div class="max-w-xl mx-auto space-y-4">
          @if (loading()) {
            <div class="bg-white rounded-3xl p-10 text-center space-y-3 shadow-xl">
              <div class="w-12 h-12 rounded-2xl ai-badge-gradient mx-auto flex items-center justify-center animate-pulse">
                <lucide-icon [img]="icons.ChefHat" class="w-6 h-6 text-white"></lucide-icon>
              </div>
              <p class="text-sm font-bold text-slate-800">Buscando tu pedido {{ folio }}...</p>
            </div>
          } @else if (errorMsg()) {
            <div class="bg-white rounded-3xl p-8 text-center space-y-3 shadow-xl">
              <div class="w-12 h-12 rounded-2xl bg-rose-100 mx-auto flex items-center justify-center">
                <lucide-icon [img]="icons.XCircle" class="w-6 h-6 text-rose-600"></lucide-icon>
              </div>
              <h2 class="text-lg font-extrabold text-slate-900">Pedido no encontrado</h2>
              <p class="text-xs text-slate-500">{{ errorMsg() }}</p>
            </div>
          } @else {
            @if (order(); as o) {
            <!-- Hero Live Status Card -->
            <section class="bg-white rounded-3xl p-6 shadow-xl space-y-5 animate-fade-in-up">
              <div class="flex items-start justify-between gap-3">
                <div>
                  <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200 tabular-nums">
                    Pedido {{ o.folio }}
                  </span>
                  <h1 class="text-2xl font-extrabold text-slate-950 tracking-tight mt-2">
                    {{ o.estado_titulo }}
                  </h1>
                  <p class="text-xs text-slate-500 mt-1">
                    Hola <strong class="text-slate-800">{{ o.cliente_nombre }}</strong> ·
                    @if (o.tipo === 'recoger') {
                      Para recoger en barra
                    } @else if (o.tipo === 'domicilio') {
                      Entrega a domicilio
                    } @else {
                      Servicio en Mesa {{ o.mesa_numero }}
                    }
                  </p>
                </div>

                <div class="text-right shrink-0">
                  <div class="text-[11px] font-semibold text-slate-400 uppercase">Estimado</div>
                  <div
                    class="text-sm font-extrabold mt-0.5 tabular-nums"
                    [ngClass]="o.estado === 'cancelada' ? 'text-rose-600' : o.estado === 'lista' || o.estado === 'entregada' ? 'text-emerald-600' : 'text-indigo-700'"
                  >
                    {{ o.tiempo_estimado }}
                  </div>
                  <div class="text-[11px] text-slate-400 mt-0.5 flex items-center justify-end gap-1 tabular-nums">
                    <lucide-icon [img]="icons.Clock" class="w-3 h-3"></lucide-icon>
                    Hace {{ o.minutos_transcurridos }} min
                  </div>
                </div>
              </div>

              @if (o.estado === 'cancelada') {
                <div class="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-900 text-xs space-y-1">
                  <div class="font-bold flex items-center gap-1.5">
                    <lucide-icon [img]="icons.XCircle" class="w-4 h-4 text-rose-600"></lucide-icon>
                    Este pedido fue cancelado
                  </div>
                  @if (o.motivo_cancelacion) {
                    <p class="text-rose-700">Motivo: {{ o.motivo_cancelacion }}</p>
                  }
                </div>
              } @else {
                <!-- 4-Step Live Progress Bar -->
                <div class="pt-2">
                  <div class="relative flex items-center justify-between">
                    <div class="absolute left-0 right-0 top-5 h-1.5 bg-slate-100 rounded-full"></div>
                    <div
                      class="absolute left-0 top-5 h-1.5 rounded-full ai-badge-gradient transition-all duration-500"
                      [style.width.%]="progressPercent(o.paso_actual)"
                    ></div>

                    @for (step of steps; track step.num) {
                      <div class="relative z-10 flex flex-col items-center text-center w-1/4">
                        <div
                          class="w-10 h-10 rounded-full flex items-center justify-center border-2 transition-all duration-300"
                          [ngClass]="
                            o.paso_actual >= step.num
                              ? 'bg-indigo-600 border-indigo-600 text-white shadow-md'
                              : 'bg-white border-slate-200 text-slate-400'
                          "
                        >
                          <lucide-icon [img]="step.icon" class="w-4 h-4"></lucide-icon>
                        </div>
                        <span
                          class="text-[11px] font-bold mt-2 leading-tight"
                          [ngClass]="o.paso_actual >= step.num ? 'text-slate-900' : 'text-slate-400'"
                        >
                          {{ step.label }}
                        </span>
                      </div>
                    }
                  </div>
                </div>
              }
            </section>

            <!-- Itemized Order Summary -->
            <section class="bg-white rounded-3xl p-6 shadow-xl space-y-4">
              <div class="flex items-center justify-between border-b border-slate-100 pb-3">
                <h2 class="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                  <lucide-icon [img]="icons.Receipt" class="w-4 h-4 text-indigo-600"></lucide-icon>
                  Resumen de tu pedido
                </h2>
                <span
                  class="px-2.5 py-0.5 rounded-full text-[11px] font-bold capitalize"
                  [ngClass]="o.pagada ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-amber-50 text-amber-800 border border-amber-200'"
                >
                  {{ o.pagada ? 'Pagado · ' + o.metodo_pago : 'Pago: ' + o.metodo_pago }}
                </span>
              </div>

              <div class="divide-y divide-slate-100">
                @for (it of o.items; track $index) {
                  <div class="py-2.5 flex items-start justify-between gap-3">
                    <div class="min-w-0">
                      <div class="text-sm font-bold text-slate-900">
                        <span class="tabular-nums text-indigo-600 mr-1">{{ it.cantidad }}x</span>
                        {{ it.nombre }}
                      </div>
                      @if (it.modificadores && it.modificadores.length > 0) {
                        <div class="flex flex-wrap gap-1 mt-1">
                          @for (m of it.modificadores; track m.nombre) {
                            <span class="px-2 py-0.5 rounded bg-slate-100 text-[10px] font-semibold text-slate-600">
                              + {{ m.nombre }}
                              @if (m.precio_extra > 0) {
                                (\${{ m.precio_extra }})
                              }
                            </span>
                          }
                        </div>
                      }
                      @if (it.notas) {
                        <div class="text-xs text-amber-700 mt-1">Nota: {{ it.notas }}</div>
                      }
                    </div>
                    <span class="tabular-nums text-sm font-bold text-slate-900 shrink-0">
                      {{ it.subtotal | currency : 'MXN' : 'symbol-narrow' : '1.2-2' }}
                    </span>
                  </div>
                }
              </div>

              <div class="pt-3 border-t border-slate-200 space-y-1.5 text-xs">
                <div class="flex justify-between text-slate-500">
                  <span>Subtotal</span>
                  <span class="tabular-nums font-semibold text-slate-800">{{ o.subtotal | currency : 'MXN' : 'symbol-narrow' : '1.2-2' }}</span>
                </div>
                @if (o.descuento > 0) {
                  <div class="flex justify-between text-emerald-700 font-semibold">
                    <span>Descuento ({{ o.codigo_cupon || 'Cupón' }})</span>
                    <span class="tabular-nums">-{{ o.descuento | currency : 'MXN' : 'symbol-narrow' : '1.2-2' }}</span>
                  </div>
                }
                <div class="flex justify-between text-slate-500">
                  <span>IVA (16%)</span>
                  <span class="tabular-nums font-semibold text-slate-800">{{ o.impuestos | currency : 'MXN' : 'symbol-narrow' : '1.2-2' }}</span>
                </div>
                @if (o.propina > 0) {
                  <div class="flex justify-between text-slate-500">
                    <span>Propina</span>
                    <span class="tabular-nums font-semibold text-slate-800">{{ o.propina | currency : 'MXN' : 'symbol-narrow' : '1.2-2' }}</span>
                  </div>
                }
                <div class="pt-2 border-t border-slate-100 flex justify-between items-baseline text-base font-extrabold text-slate-950">
                  <span>Total</span>
                  <span class="tabular-nums">{{ o.total | currency : 'MXN' : 'symbol-narrow' : '1.2-2' }}</span>
                </div>
              </div>
            </section>

            <!-- Restaurant Info Footer -->
            <section class="bg-slate-900 border border-slate-800 rounded-3xl p-5 text-slate-300 text-xs space-y-2">
              <div class="font-bold text-white flex items-center gap-2">
                <lucide-icon [img]="icons.MapPin" class="w-4 h-4 text-indigo-400"></lucide-icon>
                {{ o.restaurante }}
              </div>
              <p class="text-slate-400 leading-relaxed">{{ o.direccion_restaurante }}</p>
              <div class="flex items-center gap-2 pt-1 text-indigo-300 font-semibold tabular-nums">
                <lucide-icon [img]="icons.Phone" class="w-3.5 h-3.5"></lucide-icon>
                <span>¿Dudas con tu pedido? {{ o.telefono_restaurante }}</span>
              </div>
            </section>
            }
          }
        </div>
      </main>
    </div>
  `,
})
export class OrderTrackingComponent implements OnInit, OnDestroy {
  @Input({ required: true }) folio!: string;

  private readonly http = inject(HttpClient);
  private ws: WebSocket | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;

  readonly loading = signal<boolean>(true);
  readonly errorMsg = signal<string | null>(null);
  readonly wsLive = signal<boolean>(false);
  readonly order = signal<PublicTrackingOrder | null>(null);

  readonly icons = {
    Sparkles,
    ChefHat,
    Clock,
    CheckCircle2,
    PackageCheck,
    XCircle,
    Receipt,
    MapPin,
    Phone,
    RefreshCw,
    Store,
    Truck,
    UtensilsCrossed,
  };

  readonly steps = [
    { num: 1, label: 'Recibida', icon: Receipt },
    { num: 2, label: 'En Cocina', icon: ChefHat },
    { num: 3, label: 'Lista', icon: PackageCheck },
    { num: 4, label: 'Entregada', icon: CheckCircle2 },
  ];

  ngOnInit(): void {
    void this.loadOrder();
    this.connectWs();
    this.pollTimer = setInterval(() => void this.loadOrder(true), 20000);
  }

  ngOnDestroy(): void {
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
    }
  }

  progressPercent(step: number): number {
    if (step <= 1) return 12;
    if (step === 2) return 45;
    if (step === 3) return 78;
    return 100;
  }

  async loadOrder(silent = false): Promise<void> {
    if (!silent) this.loading.set(true);
    try {
      const data = await firstValueFrom(
        this.http.get<PublicTrackingOrder>(`/api/public/seguimiento/${encodeURIComponent(this.folio)}`)
      );
      this.order.set(data);
      this.errorMsg.set(null);
    } catch (err: any) {
      if (!silent) {
        this.errorMsg.set(err?.error?.detail || 'No pudimos encontrar ese folio de pedido.');
      }
    } finally {
      if (!silent) this.loading.set(false);
    }
  }

  private connectWs(): void {
    try {
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${proto}//${window.location.host}/ws/seguimiento/${encodeURIComponent(this.folio)}`;
      this.ws = new WebSocket(url);
      this.ws.onopen = () => this.wsLive.set(true);
      this.ws.onclose = () => this.wsLive.set(false);
      this.ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          if (msg.event === 'seguimiento_actualizado' && msg.data) {
            this.order.set(msg.data as PublicTrackingOrder);
            this.loading.set(false);
          }
        } catch {
          // ignore
        }
      };
    } catch {
      this.wsLive.set(false);
    }
  }
}
