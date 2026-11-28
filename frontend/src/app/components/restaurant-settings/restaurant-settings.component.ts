import { Component, effect, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  Building2,
  Car,
  CheckCircle2,
  Clock,
  CreditCard,
  LucideAngularModule,
  MapPin,
  MessageCircle,
  PhoneForwarded,
  Plus,
  Save,
  ShieldAlert,
  Sun,
  Trash2,
  Truck,
  Wifi,
  X,
} from 'lucide-angular';
import { PosStoreService } from '../../services/pos-store.service';

@Component({
  selector: 'app-restaurant-settings',
  standalone: true,
  imports: [CommonModule, FormsModule, LucideAngularModule],
  template: `
    <div class="p-4 lg:p-6 max-w-[1400px] mx-auto space-y-6">
      <!-- Header -->
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 class="text-xl font-extrabold text-slate-900 tracking-tight flex items-center gap-2.5">
            <lucide-icon [img]="icons.Building2" class="w-6 h-6 text-slate-900"></lucide-icon>
            Configuración del Restaurante (Base de Conocimiento FAQ)
          </h1>
          <p class="text-xs text-slate-500 mt-0.5">
            Todos los cambios se sincronizan al instante con <code class="px-1.5 py-0.5 bg-slate-100 rounded text-indigo-700 font-mono">GET /api/ai/info-restaurante</code> para el Agente de Voz IA
          </p>
        </div>

        <button
          type="button"
          [disabled]="saving()"
          (click)="save()"
          class="tactile-btn px-5 rounded-xl bg-[#18181B] hover:bg-zinc-800 text-white text-sm font-bold flex items-center justify-center gap-2 shadow-sm disabled:opacity-50"
        >
          <lucide-icon [img]="icons.Save" class="w-4 h-4"></lucide-icon>
          <span>{{ saving() ? 'Guardando...' : 'Guardar Cambios en Vivo' }}</span>
        </button>
      </div>

      <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <!-- Left 7 cols: Identity, Location, Transfer Phone & Services -->
        <div class="lg:col-span-7 space-y-5">
          <!-- General & Location -->
          <div class="pos-card rounded-2xl p-5 space-y-4">
            <h2 class="text-sm font-bold text-slate-900 flex items-center gap-2 border-b border-slate-100 pb-3">
              <lucide-icon [img]="icons.MapPin" class="w-4 h-4 text-indigo-600"></lucide-icon>
              Identidad, Ubicación y Teléfono de Recepción
            </h2>

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label class="block text-xs font-semibold text-slate-600 mb-1.5">Nombre del Restaurante</label>
                <input
                  type="text"
                  [(ngModel)]="nombreRestaurante"
                  class="w-full h-11 px-3.5 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10"
                />
              </div>

              <div>
                <label class="block text-xs font-semibold text-slate-600 mb-1.5 flex items-center gap-1.5">
                  <lucide-icon [img]="icons.PhoneForwarded" class="w-3.5 h-3.5 text-rose-500"></lucide-icon>
                  Teléfono de Recepción (Transferencia Humano)
                </label>
                <input
                  type="text"
                  [(ngModel)]="telefonoRecepcion"
                  class="w-full h-11 px-3.5 rounded-xl border border-slate-200 text-sm font-semibold tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10"
                />
              </div>
            </div>

            <div>
              <label class="block text-xs font-semibold text-slate-600 mb-1.5">Dirección Completa</label>
              <input
                type="text"
                [(ngModel)]="direccionCompleta"
                class="w-full h-11 px-3.5 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10"
              />
            </div>

            <div>
              <label class="block text-xs font-semibold text-slate-600 mb-1.5">Referencia de Ubicación</label>
              <input
                type="text"
                [(ngModel)]="referenciaUbicacion"
                placeholder="Ej. Frente a Plaza Río de Janeiro, esquina con..."
                class="w-full h-11 px-3.5 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10"
              />
            </div>
          </div>

          <!-- Services Toggles -->
          <div class="pos-card rounded-2xl p-5 space-y-4">
            <h2 class="text-sm font-bold text-slate-900 border-b border-slate-100 pb-3">
              Servicios Disponibles
            </h2>

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
              @for (srv of serviceItems; track srv.key) {
                <button
                  type="button"
                  (click)="toggleService(srv.key)"
                  class="min-h-[56px] p-3.5 rounded-xl border text-left flex items-center justify-between gap-3 transition-all active:scale-[0.99]"
                  [ngClass]="
                    servicios[srv.key]
                      ? 'bg-emerald-50/70 border-emerald-300 text-emerald-950'
                      : 'bg-slate-50 border-slate-200 text-slate-500'
                  "
                >
                  <div class="flex items-center gap-3">
                    <div
                      class="w-9 h-9 rounded-lg flex items-center justify-center"
                      [ngClass]="servicios[srv.key] ? 'bg-emerald-600 text-white' : 'bg-slate-200 text-slate-500'"
                    >
                      <lucide-icon [img]="srv.icon" class="w-4 h-4"></lucide-icon>
                    </div>
                    <div>
                      <div class="text-sm font-bold">{{ srv.label }}</div>
                      <div class="text-[11px] opacity-80">{{ servicios[srv.key] ? 'Disponible' : 'No disponible' }}</div>
                    </div>
                  </div>
                  <span
                    class="w-5 h-5 rounded-full flex items-center justify-center"
                    [ngClass]="servicios[srv.key] ? 'bg-emerald-600 text-white' : 'bg-slate-300 text-white'"
                  >
                    <lucide-icon [img]="icons.CheckCircle2" class="w-3.5 h-3.5"></lucide-icon>
                  </span>
                </button>
              }
            </div>
          </div>

          <!-- Payment Methods -->
          <div class="pos-card rounded-2xl p-5 space-y-3.5">
            <h2 class="text-sm font-bold text-slate-900 flex items-center gap-2 border-b border-slate-100 pb-3">
              <lucide-icon [img]="icons.CreditCard" class="w-4 h-4 text-indigo-600"></lucide-icon>
              Métodos de Pago Aceptados
            </h2>

            <div class="flex flex-wrap gap-2">
              @for (mp of metodosPago; track $index) {
                <span class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-800">
                  {{ mp }}
                  <button
                    type="button"
                    (click)="removePaymentMethod($index)"
                    class="text-slate-400 hover:text-rose-600"
                  >
                    <lucide-icon [img]="icons.X" class="w-3.5 h-3.5"></lucide-icon>
                  </button>
                </span>
              }
            </div>

            <div class="flex items-center gap-2">
              <input
                type="text"
                [(ngModel)]="newPaymentMethod"
                (keyup.enter)="addPaymentMethod()"
                placeholder="Agregar método de pago (ej. Apple Pay, CoDi)..."
                class="flex-1 h-10 px-3 rounded-xl border border-slate-200 text-sm"
              />
              <button
                type="button"
                (click)="addPaymentMethod()"
                class="min-h-[40px] px-3.5 rounded-xl bg-slate-900 text-white text-xs font-semibold flex items-center gap-1"
              >
                <lucide-icon [img]="icons.Plus" class="w-3.5 h-3.5"></lucide-icon>
                Agregar
              </button>
            </div>
          </div>
        </div>

        <!-- Right 5 cols: Daily Hours & WhatsApp/SMS Notification Audit -->
        <div class="lg:col-span-5 space-y-5">
          <!-- Hours by Day -->
          <div class="pos-card rounded-2xl p-5 space-y-3.5">
            <h2 class="text-sm font-bold text-slate-900 flex items-center gap-2 border-b border-slate-100 pb-3">
              <lucide-icon [img]="icons.Clock" class="w-4 h-4 text-indigo-600"></lucide-icon>
              Horarios de Apertura y Cierre por Día
            </h2>

            <div class="space-y-2.5">
              @for (day of dayKeys; track day.key) {
                <div class="flex items-center justify-between gap-3">
                  <label class="text-xs font-bold text-slate-700 w-24">{{ day.label }}</label>
                  <input
                    type="text"
                    [(ngModel)]="horarios[day.key]"
                    class="flex-1 h-10 px-3 rounded-xl border border-slate-200 text-sm tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10"
                    placeholder="12:30 - 22:30"
                  />
                </div>
              }
            </div>
          </div>

          <!-- WhatsApp / SMS Twilio Audit -->
          <div class="pos-card rounded-2xl overflow-hidden">
            <div class="px-5 py-3.5 border-b border-slate-200 bg-emerald-50/70 flex items-center justify-between">
              <div class="flex items-center gap-2">
                <lucide-icon [img]="icons.MessageCircle" class="w-4 h-4 text-emerald-700"></lucide-icon>
                <h2 class="text-sm font-bold text-emerald-950">Notificaciones WhatsApp / SMS</h2>
              </div>
              <span class="tabular-nums text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200">
                {{ store.notificaciones().length }} enviadas
              </span>
            </div>

            <div class="divide-y divide-slate-100 max-h-[320px] overflow-y-auto">
              @for (n of store.notificaciones(); track n.id) {
                <div class="p-3.5 space-y-1">
                  <div class="flex items-center justify-between gap-2 text-xs">
                    <span class="font-bold text-slate-900 tabular-nums">{{ n.telefono_destino }}</span>
                    <span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                      {{ n.modo === 'twilio_live' ? 'Twilio Live' : 'Simulación' }} · {{ n.referencia_id || n.evento }}
                    </span>
                  </div>
                  <p class="text-xs text-slate-600 leading-relaxed">{{ n.mensaje }}</p>
                </div>
              } @empty {
                <div class="p-6 text-center text-xs text-slate-400">
                  Aún no hay mensajes WhatsApp/SMS registrados en este turno.
                </div>
              }
            </div>
          </div>

          <!-- Anti-Troll / Dataset de Albures (Sin bloqueo de teléfonos) -->
          @if (store.antiTrollDataset(); as ds) {
            <div class="pos-card rounded-2xl overflow-hidden">
              <div class="px-5 py-3.5 border-b border-slate-200 bg-amber-50/80 flex items-center justify-between gap-2">
                <div class="flex items-center gap-2">
                  <lucide-icon [img]="icons.ShieldAlert" class="w-4 h-4 text-amber-700"></lucide-icon>
                  <h2 class="text-sm font-bold text-amber-950">Control Anti-Troll y Dataset de Albures</h2>
                </div>
                <span class="tabular-nums text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-200">
                  {{ ds.total_base + ds.reportados.length }} patrones
                </span>
              </div>

              <div class="p-4 space-y-3.5">
                <div class="flex flex-wrap gap-1.5 text-[11px] font-semibold">
                  <span class="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700">
                    Dataset base: {{ ds.total_base }} albures/bromas
                  </span>
                  <span class="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 tabular-nums">
                    Máx. {{ ds.max_articulos_orden }} pzas · \${{ ds.max_monto_mxn }} MXN
                  </span>
                  <span class="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200">
                    Sin bloqueo de teléfonos (solo rechaza la orden)
                  </span>
                </div>

                <!-- Reportar nuevo nombre falso / albur -->
                <div class="flex items-center gap-2">
                  <input
                    type="text"
                    [(ngModel)]="newTrollName"
                    (keyup.enter)="reportNewTroll()"
                    placeholder="Reportar nombre falso o albur (ej. Rosa Melcacho)..."
                    class="flex-1 h-10 px-3 rounded-xl border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-amber-400/30"
                  />
                  <button
                    type="button"
                    (click)="reportNewTroll()"
                    class="min-h-[40px] px-3 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold flex items-center gap-1 shrink-0"
                  >
                    <lucide-icon [img]="icons.Plus" class="w-3.5 h-3.5"></lucide-icon>
                    Reportar
                  </button>
                </div>

                <!-- Lista de nombres reportados por el equipo -->
                @if (ds.reportados.length > 0) {
                  <div class="space-y-1.5 max-h-40 overflow-y-auto">
                    <div class="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                      Reportados por el personal ({{ ds.reportados.length }})
                    </div>
                    @for (rep of ds.reportados; track rep.id) {
                      <div class="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-amber-50/50 border border-amber-200/70 text-xs">
                        <div class="min-w-0">
                          <span class="font-bold text-slate-900">{{ rep.nombre_reportado }}</span>
                          <span class="text-slate-500 ml-1.5">· {{ rep.motivo }}</span>
                          @if (rep.veces_rechazado > 0) {
                            <span class="tabular-nums ml-1.5 px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 text-[10px] font-bold">
                              {{ rep.veces_rechazado }} rechazos
                            </span>
                          }
                        </div>
                        <button
                          type="button"
                          (click)="store.eliminarReporteTroll(rep.id)"
                          title="Quitar reporte"
                          class="text-slate-400 hover:text-rose-600 p-1 shrink-0"
                        >
                          <lucide-icon [img]="icons.Trash2" class="w-3.5 h-3.5"></lucide-icon>
                        </button>
                      </div>
                    }
                  </div>
                }

                <!-- Preview colapsable del dataset base -->
                <div>
                  <button
                    type="button"
                    (click)="showBaseDataset.set(!showBaseDataset())"
                    class="text-xs font-semibold text-indigo-600 hover:text-indigo-800 underline underline-offset-4"
                  >
                    {{ showBaseDataset() ? 'Ocultar dataset base de albures' : 'Ver dataset base (' + ds.total_base + ' nombres)' }}
                  </button>
                  @if (showBaseDataset()) {
                    <div class="mt-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200 max-h-36 overflow-y-auto flex flex-wrap gap-1">
                      @for (name of ds.nombres_base; track name) {
                        <span class="px-2 py-0.5 rounded bg-white border border-slate-200 text-[10px] text-slate-600">
                          {{ name }}
                        </span>
                      }
                    </div>
                  }
                </div>
              </div>
            </div>
          }
        </div>
      </div>
    </div>
  `,
})
export class RestaurantSettingsComponent {
  readonly store = inject(PosStoreService);

  readonly icons = {
    Building2,
    Save,
    MapPin,
    PhoneForwarded,
    CheckCircle2,
    CreditCard,
    Plus,
    X,
    Clock,
    MessageCircle,
    ShieldAlert,
    Trash2,
  };

  readonly showBaseDataset = signal<boolean>(false);
  newTrollName = '';

  readonly dayKeys = [
    { key: 'lunes', label: 'Lunes' },
    { key: 'martes', label: 'Martes' },
    { key: 'miercoles', label: 'Miércoles' },
    { key: 'jueves', label: 'Jueves' },
    { key: 'viernes', label: 'Viernes' },
    { key: 'sabado', label: 'Sábado' },
    { key: 'domingo', label: 'Domingo' },
  ];

  readonly serviceItems = [
    { key: 'terraza', label: 'Terraza Exterior', icon: Sun },
    { key: 'estacionamiento', label: 'Estacionamiento / Valet', icon: Car },
    { key: 'wifi', label: 'Wi-Fi Gratuito', icon: Wifi },
    { key: 'domicilio', label: 'Servicio a Domicilio', icon: Truck },
  ];

  readonly saving = signal<boolean>(false);

  nombreRestaurante = '';
  direccionCompleta = '';
  referenciaUbicacion = '';
  telefonoRecepcion = '';
  horarios: Record<string, string> = {};
  metodosPago: string[] = [];
  servicios: Record<string, boolean> = {
    terraza: true,
    estacionamiento: true,
    wifi: true,
    domicilio: true,
  };
  newPaymentMethod = '';

  constructor() {
    effect(() => {
      const cfg = this.store.configuracion();
      if (cfg) {
        this.nombreRestaurante = cfg.nombre_restaurante;
        this.direccionCompleta = cfg.direccion_completa;
        this.referenciaUbicacion = cfg.referencia_ubicacion;
        this.telefonoRecepcion = cfg.telefono_recepcion;
        this.horarios = { ...cfg.horarios_por_dia };
        this.metodosPago = [...cfg.metodos_pago_aceptados];
        this.servicios = { ...cfg.servicios_disponibles };
      }
    });
  }

  toggleService(key: string): void {
    this.servicios[key] = !this.servicios[key];
  }

  addPaymentMethod(): void {
    const val = this.newPaymentMethod.trim();
    if (!val) return;
    this.metodosPago = [...this.metodosPago, val];
    this.newPaymentMethod = '';
  }

  removePaymentMethod(index: number): void {
    this.metodosPago = this.metodosPago.filter((_, i) => i !== index);
  }

  async reportNewTroll(): Promise<void> {
    const nombre = this.newTrollName.trim();
    if (!nombre) return;
    await this.store.reportarNombreTroll({ nombre, motivo: 'Reportado manualmente (albur / broma)' });
    this.newTrollName = '';
  }

  async save(): Promise<void> {
    if (!this.nombreRestaurante.trim() || !this.direccionCompleta.trim() || !this.telefonoRecepcion.trim()) {
      this.store.pushToast('Campos requeridos', 'Nombre, dirección y teléfono de recepción son obligatorios.', 'warning');
      return;
    }
    this.saving.set(true);
    try {
      await this.store.updateConfiguracion({
        nombre_restaurante: this.nombreRestaurante.trim(),
        direccion_completa: this.direccionCompleta.trim(),
        referencia_ubicacion: this.referenciaUbicacion.trim(),
        horarios_por_dia: { ...this.horarios },
        telefono_recepcion: this.telefonoRecepcion.trim(),
        metodos_pago_aceptados: [...this.metodosPago],
        servicios_disponibles: { ...this.servicios },
      });
    } catch {
      this.store.pushToast('Error al guardar', 'No se pudo actualizar la configuración del restaurante.', 'error');
    } finally {
      this.saving.set(false);
    }
  }
}
