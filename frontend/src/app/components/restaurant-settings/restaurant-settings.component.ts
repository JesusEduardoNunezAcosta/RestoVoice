import { Component, effect, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  Building2,
  Car,
  CheckCircle2,
  Clock,
  CreditCard,
  KeyRound,
  LucideAngularModule,
  MapPin,
  MessageCircle,
  PhoneForwarded,
  Plus,
  Save,
  ShieldAlert,
  Sparkles,
  Sun,
  Tag,
  Trash2,
  Truck,
  Wifi,
  X,
} from 'lucide-angular';
import { PosStoreService } from '../../services/pos-store.service';
import { RolEmpleado, TipoDescuento, UpsellSugerencia } from '../../models/pos.models';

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

            <div class="flex flex-wrap items-center gap-2">
              <input
                type="text"
                [(ngModel)]="newPaymentMethod"
                (keyup.enter)="addPaymentMethod()"
                placeholder="Agregar método de pago (ej. Apple Pay, CoDi)..."
                class="flex-1 min-w-[180px] h-10 px-3 rounded-xl border border-slate-200 text-sm"
              />
              <button
                type="button"
                (click)="addPaymentMethod()"
                class="min-h-[40px] px-3.5 rounded-xl bg-slate-900 text-white text-xs font-semibold flex items-center gap-1 shrink-0"
              >
                <lucide-icon [img]="icons.Plus" class="w-3.5 h-3.5"></lucide-icon>
                Agregar
              </button>
            </div>
          </div>

          <!-- Sugerencias de Upselling IA -->
          <div class="pos-card rounded-2xl p-5 space-y-4">
            <div class="flex items-center justify-between border-b border-slate-100 pb-3">
              <h2 class="text-sm font-bold text-slate-900 flex items-center gap-2">
                <lucide-icon [img]="icons.Sparkles" class="w-4 h-4 text-indigo-600"></lucide-icon>
                Sugerencias de Upselling IA (Combos y Bebidas/Postres del Día)
              </h2>
              <span class="text-[11px] font-semibold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-full">
                {{ sugerenciasUpsell.length }} configuradas
              </span>
            </div>

            <div class="space-y-2.5">
              @for (u of sugerenciasUpsell; track u.id; let idx = $index) {
                <div class="p-3.5 rounded-xl border flex items-start justify-between gap-3" [ngClass]="u.activo ? 'bg-indigo-50/40 border-indigo-200' : 'bg-slate-50 border-slate-200 opacity-65'">
                  <div class="min-w-0 space-y-1">
                    <div class="flex items-center gap-2">
                      <span class="text-xs font-extrabold text-slate-900">{{ u.titulo }}</span>
                      @if (u.precio_sugerido) {
                        <span class="tabular-nums px-1.5 py-0.5 rounded bg-white border border-slate-200 text-[10px] font-bold text-indigo-700">
                          \${{ u.precio_sugerido }} MXN
                        </span>
                      }
                    </div>
                    <p class="text-xs text-slate-600 italic">“{{ u.mensaje_ia }}”</p>
                  </div>
                  <div class="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      (click)="toggleUpsell(idx)"
                      class="px-2.5 py-1 rounded-lg text-[10px] font-bold border"
                      [ngClass]="u.activo ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white text-slate-600 border-slate-200'"
                    >
                      {{ u.activo ? 'Activa' : 'Pausada' }}
                    </button>
                    <button type="button" (click)="removeUpsell(idx)" class="p-1 text-slate-400 hover:text-rose-600">
                      <lucide-icon [img]="icons.Trash2" class="w-3.5 h-3.5"></lucide-icon>
                    </button>
                  </div>
                </div>
              }
            </div>

            <div class="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
              <div class="text-xs font-bold text-slate-700">Agregar nueva sugerencia de upsell</div>
              <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input type="text" [(ngModel)]="newUpsellTitulo" placeholder="Título (ej. Combo Postre)" class="sm:col-span-2 h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs" />
                <input type="number" min="0" [(ngModel)]="newUpsellPrecio" placeholder="Precio MXN" class="h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs tabular-nums" />
              </div>
              <div class="flex flex-wrap items-center gap-2">
                <input type="text" [(ngModel)]="newUpsellMensaje" placeholder="Frase que dirá la IA antes de cerrar la orden..." class="flex-1 min-w-[180px] h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs" />
                <button type="button" (click)="addUpsell()" class="h-9 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shrink-0">
                  + Agregar
                </button>
              </div>
            </div>
          </div>

          <!-- Cupones de Descuento (POS y Voz IA) -->
          <div class="pos-card rounded-2xl p-5 space-y-4">
            <h2 class="text-sm font-bold text-slate-900 flex items-center gap-2 border-b border-slate-100 pb-3">
              <lucide-icon [img]="icons.Tag" class="w-4 h-4 text-emerald-600"></lucide-icon>
              Cupones de Descuento (Caja POS y Voz IA)
            </h2>

            <div class="space-y-2">
              @for (c of store.cupones(); track c.id) {
                <div class="px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white flex items-center justify-between gap-2 text-xs">
                  <div class="min-w-0">
                    <div class="flex items-center gap-2">
                      <span class="font-mono font-extrabold text-slate-950 bg-slate-100 px-2 py-0.5 rounded">{{ c.codigo }}</span>
                      <span class="font-bold text-emerald-700 tabular-nums">
                        {{ c.tipo === 'porcentaje' ? c.valor + '% OFF' : '$' + c.valor + ' MXN OFF' }}
                      </span>
                      @if (c.monto_minimo > 0) {
                        <span class="text-[10px] text-slate-400">Mín. \${{ c.monto_minimo }}</span>
                      }
                    </div>
                    <div class="text-[11px] text-slate-500 mt-0.5">{{ c.descripcion }} · {{ c.usos_actuales }} usos</div>
                  </div>
                  <div class="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      (click)="store.toggleCupon(c)"
                      class="px-2.5 py-1 rounded-lg text-[10px] font-bold border"
                      [ngClass]="c.activo ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-slate-100 text-slate-500 border-slate-200'"
                    >
                      {{ c.activo ? 'Activo' : 'Inactivo' }}
                    </button>
                    <button type="button" (click)="store.eliminarCupon(c.id)" class="p-1 text-slate-400 hover:text-rose-600">
                      <lucide-icon [img]="icons.Trash2" class="w-3.5 h-3.5"></lucide-icon>
                    </button>
                  </div>
                </div>
              }
            </div>

            <div class="p-3.5 rounded-xl bg-slate-50 border border-slate-200 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
              <input type="text" [(ngModel)]="newCupCodigo" placeholder="CÓDIGO" class="h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-mono uppercase" />
              <select [(ngModel)]="newCupTipo" class="h-9 px-2 rounded-lg border border-slate-200 bg-white text-xs">
                <option value="porcentaje">% Porcentaje</option>
                <option value="monto_fijo">$ Monto Fijo</option>
              </select>
              <input type="number" min="1" [(ngModel)]="newCupValor" placeholder="Valor" class="h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs tabular-nums" />
              <input type="number" min="0" [(ngModel)]="newCupMinimo" placeholder="Mín. $" class="h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs tabular-nums" />
              <button type="button" (click)="addCoupon()" class="h-9 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold">
                + Crear
              </button>
            </div>
          </div>

          <!-- Personal y PINs por Rol -->
          <div class="pos-card rounded-2xl p-5 space-y-4">
            <h2 class="text-sm font-bold text-slate-900 flex items-center gap-2 border-b border-slate-100 pb-3">
              <lucide-icon [img]="icons.KeyRound" class="w-4 h-4 text-slate-700"></lucide-icon>
              Personal, Roles y PINs de Acceso
            </h2>

            <div class="space-y-2">
              @for (e of store.empleados(); track e.id) {
                <div class="px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div class="flex flex-wrap items-center gap-2">
                    <span class="px-2 py-0.5 rounded bg-slate-900 text-white text-[10px] font-bold uppercase">{{ e.rol }}</span>
                    <span class="font-bold text-slate-900">{{ e.nombre }}</span>
                    <span class="font-mono text-[11px] text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded">PIN: {{ e.pin }}</span>
                  </div>
                  <div class="flex items-center gap-1.5">
                    <button
                      type="button"
                      (click)="store.toggleEmpleado(e)"
                      class="px-2 py-1 rounded-lg text-[10px] font-bold border"
                      [ngClass]="e.activo ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-slate-100 text-slate-500 border-slate-200'"
                    >
                      {{ e.activo ? 'Activo' : 'Inactivo' }}
                    </button>
                    <button type="button" (click)="store.eliminarEmpleado(e.id)" class="p-1 text-slate-400 hover:text-rose-600">
                      <lucide-icon [img]="icons.Trash2" class="w-3.5 h-3.5"></lucide-icon>
                    </button>
                  </div>
                </div>
              }
            </div>

            <div class="p-3.5 rounded-xl bg-slate-50 border border-slate-200 grid grid-cols-1 sm:grid-cols-4 gap-2">
              <input type="text" [(ngModel)]="newEmpNombre" placeholder="Nombre empleado" class="sm:col-span-2 h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs" />
              <select [(ngModel)]="newEmpRol" class="h-9 px-2 rounded-lg border border-slate-200 bg-white text-xs">
                <option value="mesero">Mesero</option>
                <option value="cajero">Cajero</option>
                <option value="cocina">Cocina</option>
                <option value="admin">Admin</option>
              </select>
              <div class="flex items-center gap-1.5">
                <input type="text" maxlength="4" [(ngModel)]="newEmpPin" placeholder="PIN 4d" class="w-20 h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-mono tabular-nums" />
                <button type="button" (click)="addEmployee()" class="flex-1 h-9 px-2.5 rounded-lg bg-slate-900 text-white text-xs font-bold">
                  + Alta
                </button>
              </div>
            </div>
          </div>
        </div>

        <!-- Right 5 cols: Daily Hours & WhatsApp/SMS Notification Audit -->
        <div class="lg:col-span-5 space-y-5">
          <!-- Zona Horaria, Modo Fuera de Horario y Envío a Domicilio (Vapi.ai) -->
          <div class="pos-card rounded-2xl p-5 space-y-4">
            <h2 class="text-sm font-bold text-slate-900 flex items-center gap-2 border-b border-slate-100 pb-3">
              <lucide-icon [img]="icons.Clock" class="w-4 h-4 text-indigo-600"></lucide-icon>
              Horario Local Vapi.ai y Tarifa de Envío a Domicilio
            </h2>

            <div>
              <label class="block text-xs font-semibold text-slate-600 mb-1.5">Zona Horaria del Restaurante</label>
              <select
                [(ngModel)]="zonaHoraria"
                class="w-full h-11 px-3 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10"
              >
                <option value="America/Hermosillo">Pacífico / Sonora (UTC-7 · Hermosillo)</option>
                <option value="America/Mazatlan">Pacífico / Sinaloa (UTC-7 · Mazatlán)</option>
                <option value="America/Mexico_City">Centro de México (UTC-6 · CDMX)</option>
                <option value="America/Monterrey">Norte / Monterrey (UTC-6)</option>
                <option value="America/Cancun">Sureste / Quintana Roo (UTC-5 · Cancún)</option>
                <option value="America/Tijuana">Noroeste / Baja California (UTC-8 · Tijuana)</option>
              </select>
            </div>

            <button
              type="button"
              (click)="aceptarPedidosFueraHorario = !aceptarPedidosFueraHorario"
              class="w-full p-3.5 rounded-xl border text-left flex items-center justify-between gap-3 transition-all"
              [ngClass]="
                aceptarPedidosFueraHorario
                  ? 'bg-indigo-50/70 border-indigo-300 text-indigo-950'
                  : 'bg-slate-50 border-slate-200 text-slate-700'
              "
            >
              <div class="min-w-0">
                <div class="text-xs font-bold">Permitir pedidos telefónicos fuera de horario (Modo Demo)</div>
                <div class="text-[11px] opacity-80 mt-0.5">
                  {{
                    aceptarPedidosFueraHorario
                      ? 'Activo: Vapi toma pedidos a cualquier hora para pruebas y demos.'
                      : 'Estricto: fuera de horario Vapi solo responde dudas y agenda reservaciones.'
                  }}
                </div>
              </div>
              <span
                class="px-2.5 py-1 rounded-full text-[10px] font-extrabold shrink-0"
                [ngClass]="aceptarPedidosFueraHorario ? 'bg-indigo-600 text-white' : 'bg-slate-300 text-slate-700'"
              >
                {{ aceptarPedidosFueraHorario ? 'ON' : 'OFF' }}
              </span>
            </button>

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div>
                <label class="block text-xs font-semibold text-slate-600 mb-1.5">Costo Envío a Domicilio (MXN)</label>
                <input
                  type="number"
                  min="0"
                  step="5"
                  [(ngModel)]="costoEnvioDomicilio"
                  placeholder="0 = Envío gratis"
                  class="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm tabular-nums text-slate-900"
                />
              </div>
              <div>
                <label class="block text-xs font-semibold text-slate-600 mb-1.5">Envío Gratis desde (MXN, opcional)</label>
                <input
                  type="number"
                  min="0"
                  step="50"
                  [(ngModel)]="envioGratisDesde"
                  placeholder="Ej. 400 (vacío = sin tope)"
                  class="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm tabular-nums text-slate-900"
                />
              </div>
            </div>
          </div>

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
                <div class="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    [(ngModel)]="newTrollName"
                    (keyup.enter)="reportNewTroll()"
                    placeholder="Reportar nombre falso o albur (ej. Rosa Melcacho)..."
                    class="flex-1 min-w-[180px] h-10 px-3 rounded-xl border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-amber-400/30"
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
    Sparkles,
    Tag,
    KeyRound,
  };

  readonly showBaseDataset = signal<boolean>(false);
  newTrollName = '';
  sugerenciasUpsell: UpsellSugerencia[] = [];
  publicBaseUrl = 'https://restovoice-ai-pos.onrender.com';
  zonaHoraria = 'America/Hermosillo';
  aceptarPedidosFueraHorario = false;
  costoEnvioDomicilio = 0;
  envioGratisDesde: number | null = null;

  // Upsell form
  newUpsellTitulo = '';
  newUpsellPrecio = 65;
  newUpsellMensaje = '';

  // Coupon form
  newCupCodigo = '';
  newCupTipo: TipoDescuento = 'porcentaje';
  newCupValor = 10;
  newCupMinimo = 0;

  // Staff form
  newEmpNombre = '';
  newEmpRol: RolEmpleado = 'mesero';
  newEmpPin = '';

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
        this.sugerenciasUpsell = (cfg.sugerencias_upsell || []).map((u) => ({ ...u }));
        this.publicBaseUrl = cfg.public_base_url || 'https://restovoice-ai-pos.onrender.com';
        this.zonaHoraria = cfg.zona_horaria || 'America/Hermosillo';
        this.aceptarPedidosFueraHorario = !!cfg.aceptar_pedidos_fuera_horario;
        this.costoEnvioDomicilio = Number(cfg.costo_envio_domicilio || 0);
        this.envioGratisDesde = cfg.envio_gratis_desde ?? null;
      }
    });
  }

  toggleUpsell(idx: number): void {
    this.sugerenciasUpsell = this.sugerenciasUpsell.map((u, i) =>
      i === idx ? { ...u, activo: !u.activo } : u
    );
  }

  addUpsell(): void {
    if (!this.newUpsellTitulo.trim() || !this.newUpsellMensaje.trim()) return;
    this.sugerenciasUpsell = [
      ...this.sugerenciasUpsell,
      {
        id: `upsell-${Date.now()}`,
        titulo: this.newUpsellTitulo.trim(),
        descripcion: this.newUpsellTitulo.trim(),
        precio_sugerido: Number(this.newUpsellPrecio) || null,
        mensaje_ia: this.newUpsellMensaje.trim(),
        activo: true,
      },
    ];
    this.newUpsellTitulo = '';
    this.newUpsellMensaje = '';
  }

  removeUpsell(idx: number): void {
    this.sugerenciasUpsell = this.sugerenciasUpsell.filter((_, i) => i !== idx);
  }

  async addCoupon(): Promise<void> {
    if (!this.newCupCodigo.trim() || !this.newCupValor) return;
    try {
      await this.store.crearCupon({
        codigo: this.newCupCodigo.trim().toUpperCase(),
        descripcion: `${this.newCupTipo === 'porcentaje' ? this.newCupValor + '%' : '$' + this.newCupValor} de descuento promocional`,
        tipo: this.newCupTipo,
        valor: Number(this.newCupValor),
        monto_minimo: Number(this.newCupMinimo) || 0,
      });
      this.newCupCodigo = '';
    } catch (err: any) {
      this.store.pushToast('Error al crear cupón', err?.error?.detail ?? 'Verifica el código.', 'error');
    }
  }

  async addEmployee(): Promise<void> {
    if (!this.newEmpNombre.trim() || !/^\d{4}$/.test(this.newEmpPin.trim())) {
      this.store.pushToast('Datos inválidos', 'Ingresa nombre y un PIN numérico de 4 dígitos.', 'warning');
      return;
    }
    try {
      await this.store.crearEmpleado({
        nombre: this.newEmpNombre.trim(),
        rol: this.newEmpRol,
        pin: this.newEmpPin.trim(),
      });
      this.newEmpNombre = '';
      this.newEmpPin = '';
    } catch (err: any) {
      this.store.pushToast('Error al crear empleado', err?.error?.detail ?? 'PIN duplicado o inválido.', 'error');
    }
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
        sugerencias_upsell: this.sugerenciasUpsell,
        public_base_url: this.publicBaseUrl,
        zona_horaria: this.zonaHoraria,
        aceptar_pedidos_fuera_horario: this.aceptarPedidosFueraHorario,
        costo_envio_domicilio: Number(this.costoEnvioDomicilio) || 0,
        envio_gratis_desde:
          this.envioGratisDesde !== null && Number(this.envioGratisDesde) > 0
            ? Number(this.envioGratisDesde)
            : null,
      });
    } catch {
      this.store.pushToast('Error al guardar', 'No se pudo actualizar la configuración del restaurante.', 'error');
    } finally {
      this.saving.set(false);
    }
  }
}
