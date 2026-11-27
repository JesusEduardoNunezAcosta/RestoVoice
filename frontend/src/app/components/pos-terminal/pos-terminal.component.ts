import { Component, computed, effect, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  Banknote,
  Check,
  ChefHat,
  CreditCard,
  Landmark,
  LucideAngularModule,
  MessageSquarePlus,
  Minus,
  PackageCheck,
  Plus,
  Search,
  ShoppingBag,
  Store,
  Trash2,
  Truck,
  UtensilsCrossed,
  XCircle,
} from 'lucide-angular';
import { PosStoreService } from '../../services/pos-store.service';
import { CartItem, MetodoPago, Producto, TipoOrden } from '../../models/pos.models';

@Component({
  selector: 'app-pos-terminal',
  standalone: true,
  imports: [CommonModule, FormsModule, LucideAngularModule],
  template: `
    <div class="h-[calc(100vh-64px)] flex flex-col lg:flex-row overflow-hidden">
      <!-- LEFT PANEL (65%): PRODUCT CATALOG -->
      <section class="w-full lg:w-[65%] flex flex-col h-full overflow-hidden border-r border-[#E2E8F0]">
        <!-- Search & Category Pills -->
        <div class="p-4 lg:p-5 bg-white border-b border-[#E2E8F0] space-y-3.5 shrink-0">
          <div class="flex items-center gap-3">
            <div class="relative flex-1">
              <lucide-icon
                [img]="icons.Search"
                class="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              ></lucide-icon>
              <input
                type="text"
                [ngModel]="searchQuery()"
                (ngModelChange)="searchQuery.set($event)"
                placeholder="Buscar platillo, bebida o ingrediente..."
                class="w-full h-12 pl-10 pr-4 rounded-xl bg-slate-50 border border-slate-200 text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-400 transition-colors"
              />
            </div>
            <div class="hidden sm:flex items-center gap-2 text-xs text-slate-500 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 shrink-0 tabular-nums">
              <span class="font-semibold text-slate-800">{{ filteredProducts().length }}</span>
              <span>artículos</span>
            </div>
          </div>

          <!-- Category Pills -->
          <div class="flex items-center gap-2 overflow-x-auto pb-0.5">
            @for (cat of categories; track cat) {
              <button
                type="button"
                (click)="selectedCategory.set(cat)"
                class="min-h-[40px] px-4 rounded-full text-xs font-semibold whitespace-nowrap transition-all duration-100 active:scale-[0.98] border"
                [class.bg-[#18181B]]="selectedCategory() === cat"
                [class.text-white]="selectedCategory() === cat"
                [class.border-[#18181B]]="selectedCategory() === cat"
                [class.bg-white]="selectedCategory() !== cat"
                [class.text-slate-600]="selectedCategory() !== cat"
                [class.border-slate-200]="selectedCategory() !== cat"
                [class.hover:bg-slate-50]="selectedCategory() !== cat"
              >
                {{ cat }}
              </button>
            }
          </div>
        </div>

        <!-- Product Grid -->
        <div class="flex-1 overflow-y-auto p-4 lg:p-5 bg-[#F8FAFC]">
          @if (filteredProducts().length === 0) {
            <div class="h-64 flex flex-col items-center justify-center text-slate-400 text-center">
              <lucide-icon [img]="icons.UtensilsCrossed" class="w-10 h-10 mb-2 opacity-50"></lucide-icon>
              <p class="text-sm font-medium text-slate-600">No se encontraron platillos</p>
              <p class="text-xs mt-1">Prueba otra categoría o limpia el buscador.</p>
            </div>
          } @else {
            <div class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3.5">
              @for (prod of filteredProducts(); track prod.id) {
                <article
                  class="pos-card rounded-2xl p-4 flex flex-col justify-between transition-all duration-150"
                  [class.opacity-55]="!prod.disponible"
                  [class.bg-slate-50]="!prod.disponible"
                  [class.hover:border-slate-300]="prod.disponible"
                  [class.hover:shadow-md]="prod.disponible"
                >
                  <div>
                    <div class="flex items-start justify-between gap-2 mb-2">
                      <span class="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                        {{ prod.categoria }}
                      </span>
                      <button
                        type="button"
                        (click)="toggleDisponibilidad(prod, $event)"
                        [title]="prod.disponible ? 'Marcar como agotado' : 'Marcar como disponible'"
                        class="px-2 py-0.5 rounded-full text-[11px] font-semibold border transition-colors"
                        [class.bg-emerald-50]="prod.disponible"
                        [class.text-emerald-700]="prod.disponible"
                        [class.border-emerald-200]="prod.disponible"
                        [class.bg-rose-50]="!prod.disponible"
                        [class.text-rose-700]="!prod.disponible"
                        [class.border-rose-200]="!prod.disponible"
                      >
                        {{ prod.disponible ? 'Disponible' : 'Agotado' }}
                      </button>
                    </div>

                    <h3 class="text-[15px] font-bold text-slate-900 leading-snug">
                      {{ prod.nombre }}
                    </h3>
                    <p class="text-xs text-slate-500 mt-1 line-clamp-2 leading-relaxed">
                      {{ prod.descripcion }}
                    </p>
                  </div>

                  <div class="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                    <span class="tabular-nums text-base font-extrabold text-slate-900">
                      {{ prod.precio | currency : 'MXN' : 'symbol-narrow' : '1.2-2' }}
                    </span>

                    <button
                      type="button"
                      [disabled]="!prod.disponible"
                      (click)="addToCart(prod)"
                      class="min-w-[48px] min-h-[48px] px-3.5 rounded-xl flex items-center justify-center gap-1.5 text-sm font-semibold transition-all duration-100 active:scale-[0.98]"
                      [class.bg-[#18181B]]="prod.disponible"
                      [class.text-white]="prod.disponible"
                      [class.hover:bg-zinc-800]="prod.disponible"
                      [class.bg-slate-200]="!prod.disponible"
                      [class.text-slate-400]="!prod.disponible"
                      [class.cursor-not-allowed]="!prod.disponible"
                    >
                      @if (prod.disponible) {
                        <lucide-icon [img]="icons.Plus" class="w-4 h-4"></lucide-icon>
                        @if (qtyInCart(prod.id) > 0) {
                          <span class="tabular-nums text-xs bg-white/20 px-1.5 py-0.5 rounded-md">
                            {{ qtyInCart(prod.id) }}
                          </span>
                        }
                      } @else {
                        <lucide-icon [img]="icons.XCircle" class="w-4 h-4"></lucide-icon>
                      }
                    </button>
                  </div>
                </article>
              }
            </div>
          }
        </div>
      </section>

      <!-- RIGHT PANEL (35%): ACTIVE TICKET / CHECKOUT -->
      <aside class="w-full lg:w-[35%] bg-white flex flex-col h-full overflow-hidden">
        <!-- Ticket Header & Order Type Segment -->
        <div class="p-4 border-b border-[#E2E8F0] space-y-3 shrink-0">
          <div class="flex items-center justify-between">
            <h2 class="text-base font-bold text-slate-900 flex items-center gap-2">
              <lucide-icon [img]="icons.ShoppingBag" class="w-4 h-4 text-slate-700"></lucide-icon>
              Ticket Activo
              @if (totalItems() > 0) {
                <span class="tabular-nums text-xs font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                  {{ totalItems() }}
                </span>
              }
            </h2>
            @if (cart().length > 0) {
              <button
                type="button"
                (click)="clearCart()"
                class="text-xs font-semibold text-slate-400 hover:text-rose-600 transition-colors"
              >
                Limpiar
              </button>
            }
          </div>

          <!-- Order Type Segmented Control -->
          <div class="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 border border-slate-200/80">
            <button
              type="button"
              (click)="setOrderType('mesa')"
              class="min-h-[40px] rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all"
              [class.bg-white]="orderType() === 'mesa'"
              [class.text-slate-900]="orderType() === 'mesa'"
              [class.shadow-sm]="orderType() === 'mesa'"
              [class.text-slate-500]="orderType() !== 'mesa'"
            >
              <lucide-icon [img]="icons.UtensilsCrossed" class="w-3.5 h-3.5"></lucide-icon>
              En Mesa
            </button>
            <button
              type="button"
              (click)="setOrderType('recoger')"
              class="min-h-[40px] rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all"
              [class.bg-white]="orderType() === 'recoger'"
              [class.text-slate-900]="orderType() === 'recoger'"
              [class.shadow-sm]="orderType() === 'recoger'"
              [class.text-slate-500]="orderType() !== 'recoger'"
            >
              <lucide-icon [img]="icons.Store" class="w-3.5 h-3.5"></lucide-icon>
              Recoger
            </button>
            <button
              type="button"
              (click)="setOrderType('domicilio')"
              class="min-h-[40px] rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all"
              [class.bg-white]="orderType() === 'domicilio'"
              [class.text-slate-900]="orderType() === 'domicilio'"
              [class.shadow-sm]="orderType() === 'domicilio'"
              [class.text-slate-500]="orderType() !== 'domicilio'"
            >
              <lucide-icon [img]="icons.Truck" class="w-3.5 h-3.5"></lucide-icon>
              Domicilio
            </button>
          </div>

          <!-- Context Fields -->
          <div class="space-y-2">
            @if (orderType() === 'mesa') {
              <select
                [ngModel]="selectedMesaId()"
                (ngModelChange)="selectedMesaId.set($event ? +$event : null)"
                class="w-full h-10 px-3 rounded-xl border border-slate-200 bg-slate-50 text-sm font-medium text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900/10"
              >
                <option [ngValue]="null">Seleccionar mesa...</option>
                @for (m of store.mesas(); track m.id) {
                  <option [ngValue]="m.id">
                    Mesa {{ m.numero }} ({{ m.zona }} · {{ m.capacidad }} pers.) — {{ estadoMesaLabel(m.estado) }}
                  </option>
                }
              </select>
            }

            <div class="grid grid-cols-2 gap-2">
              <input
                type="text"
                [(ngModel)]="clienteNombre"
                placeholder="Nombre del cliente *"
                class="h-10 px-3 rounded-xl border border-slate-200 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/10"
              />
              <input
                type="text"
                [(ngModel)]="clienteTelefono"
                [placeholder]="orderType() === 'mesa' ? 'Teléfono (opcional)' : 'Teléfono *'"
                class="h-10 px-3 rounded-xl border border-slate-200 text-sm tabular-nums text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/10"
              />
            </div>

            @if (orderType() === 'domicilio') {
              <input
                type="text"
                [(ngModel)]="direccionEntrega"
                placeholder="Dirección de entrega completa *"
                class="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/10"
              />
            }
          </div>
        </div>

        <!-- Cart Items List -->
        <div class="flex-1 overflow-y-auto p-4 space-y-2.5 bg-slate-50/60">
          @if (cart().length === 0) {
            <div class="h-full min-h-[160px] flex flex-col items-center justify-center text-center text-slate-400 px-6">
              <div class="w-12 h-12 rounded-2xl bg-slate-100 flex items-center justify-center mb-3">
                <lucide-icon [img]="icons.ShoppingBag" class="w-5 h-5 text-slate-400"></lucide-icon>
              </div>
              <p class="text-sm font-semibold text-slate-600">El ticket está vacío</p>
              <p class="text-xs mt-1">Toca cualquier platillo del catálogo para agregarlo a la comanda.</p>
            </div>
          } @else {
            @for (item of cart(); track item.producto.id) {
              <div class="bg-white rounded-xl border border-slate-200 p-3 space-y-2 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
                <div class="flex items-start justify-between gap-2">
                  <div class="min-w-0">
                    <div class="text-sm font-semibold text-slate-900 truncate">{{ item.producto.nombre }}</div>
                    <div class="tabular-nums text-xs text-slate-500">
                      {{ item.producto.precio | currency : 'MXN' : 'symbol-narrow' : '1.2-2' }} c/u
                    </div>
                  </div>
                  <div class="tabular-nums text-sm font-bold text-slate-900 shrink-0">
                    {{ item.producto.precio * item.cantidad | currency : 'MXN' : 'symbol-narrow' : '1.2-2' }}
                  </div>
                </div>

                <div class="flex items-center justify-between gap-2">
                  <div class="flex items-center gap-1.5">
                    <button
                      type="button"
                      (click)="decrementItem(item.producto.id)"
                      class="w-9 h-9 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 flex items-center justify-center text-slate-700 active:scale-[0.96]"
                    >
                      <lucide-icon [img]="icons.Minus" class="w-3.5 h-3.5"></lucide-icon>
                    </button>
                    <span class="tabular-nums w-8 text-center text-sm font-bold text-slate-900">
                      {{ item.cantidad }}
                    </span>
                    <button
                      type="button"
                      (click)="addToCart(item.producto)"
                      class="w-9 h-9 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 flex items-center justify-center text-slate-700 active:scale-[0.96]"
                    >
                      <lucide-icon [img]="icons.Plus" class="w-3.5 h-3.5"></lucide-icon>
                    </button>
                  </div>

                  <div class="flex items-center gap-1">
                    <button
                      type="button"
                      (click)="toggleNotes(item.producto.id)"
                      class="h-9 px-2.5 rounded-lg text-xs font-medium flex items-center gap-1 transition-colors"
                      [class.bg-amber-50]="item.notas || item.notasOpen"
                      [class.text-amber-800]="item.notas || item.notasOpen"
                      [class.text-slate-500]="!item.notas && !item.notasOpen"
                      [class.hover:bg-slate-100]="!item.notas && !item.notasOpen"
                    >
                      <lucide-icon [img]="icons.MessageSquarePlus" class="w-3.5 h-3.5"></lucide-icon>
                      <span>{{ item.notas ? 'Nota' : 'Notas' }}</span>
                    </button>
                    <button
                      type="button"
                      (click)="removeItem(item.producto.id)"
                      class="w-9 h-9 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 flex items-center justify-center transition-colors"
                    >
                      <lucide-icon [img]="icons.Trash2" class="w-3.5 h-3.5"></lucide-icon>
                    </button>
                  </div>
                </div>

                @if (item.notasOpen) {
                  <input
                    type="text"
                    [ngModel]="item.notas"
                    (ngModelChange)="updateItemNote(item.producto.id, $event)"
                    placeholder="Ej. sin cebolla, término medio, salsa aparte..."
                    class="w-full h-9 px-3 rounded-lg bg-amber-50/70 border border-amber-200 text-xs text-amber-950 placeholder:text-amber-700/60 focus:outline-none focus:ring-2 focus:ring-amber-400/30"
                  />
                }
              </div>
            }
          }
        </div>

        <!-- Totals, Payment Method & Action Buttons -->
        <div class="p-4 border-t border-[#E2E8F0] bg-white space-y-3 shrink-0">
          <!-- Financial Breakdown -->
          <div class="space-y-1.5 text-sm">
            <div class="flex items-center justify-between text-slate-500">
              <span>Subtotal</span>
              <span class="tabular-nums font-medium text-slate-800">
                {{ financials().subtotal | currency : 'MXN' : 'symbol-narrow' : '1.2-2' }}
              </span>
            </div>
            <div class="flex items-center justify-between text-slate-500">
              <button
                type="button"
                (click)="ivaIncluido.set(!ivaIncluido())"
                class="text-xs font-medium text-slate-500 hover:text-slate-900 underline decoration-dotted underline-offset-4"
              >
                IVA 16% ({{ ivaIncluido() ? 'incluido' : 'desglosado' }})
              </button>
              <span class="tabular-nums font-medium text-slate-800">
                {{ financials().iva | currency : 'MXN' : 'symbol-narrow' : '1.2-2' }}
              </span>
            </div>
            <div class="pt-2 border-t border-slate-100 flex items-baseline justify-between">
              <span class="text-sm font-bold text-slate-900">Total</span>
              <span class="tabular-nums text-2xl font-extrabold text-slate-950 tracking-tight">
                {{ financials().total | currency : 'MXN' : 'symbol-narrow' : '1.2-2' }}
              </span>
            </div>
          </div>

          <!-- Payment Selector -->
          <div class="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              (click)="metodoPago.set('efectivo')"
              class="min-h-[40px] rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-all"
              [class.border-slate-900]="metodoPago() === 'efectivo'"
              [class.bg-slate-900]="metodoPago() === 'efectivo'"
              [class.text-white]="metodoPago() === 'efectivo'"
              [class.border-slate-200]="metodoPago() !== 'efectivo'"
              [class.text-slate-700]="metodoPago() !== 'efectivo'"
            >
              <lucide-icon [img]="icons.Banknote" class="w-3.5 h-3.5"></lucide-icon>
              Efectivo
            </button>
            <button
              type="button"
              (click)="metodoPago.set('tarjeta')"
              class="min-h-[40px] rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-all"
              [class.border-slate-900]="metodoPago() === 'tarjeta'"
              [class.bg-slate-900]="metodoPago() === 'tarjeta'"
              [class.text-white]="metodoPago() === 'tarjeta'"
              [class.border-slate-200]="metodoPago() !== 'tarjeta'"
              [class.text-slate-700]="metodoPago() !== 'tarjeta'"
            >
              <lucide-icon [img]="icons.CreditCard" class="w-3.5 h-3.5"></lucide-icon>
              Tarjeta
            </button>
            <button
              type="button"
              (click)="metodoPago.set('transferencia')"
              class="min-h-[40px] rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-all"
              [class.border-slate-900]="metodoPago() === 'transferencia'"
              [class.bg-slate-900]="metodoPago() === 'transferencia'"
              [class.text-white]="metodoPago() === 'transferencia'"
              [class.border-slate-200]="metodoPago() !== 'transferencia'"
              [class.text-slate-700]="metodoPago() !== 'transferencia'"
            >
              <lucide-icon [img]="icons.Landmark" class="w-3.5 h-3.5"></lucide-icon>
              Transfer.
            </button>
          </div>

          <!-- Cash Change Calculator -->
          @if (metodoPago() === 'efectivo' && financials().total > 0) {
            <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
              <div class="flex items-center justify-between gap-2">
                <label class="text-xs font-semibold text-slate-600">Recibido (MXN)</label>
                <div class="flex items-center gap-1">
                  @for (bill of [200, 500, 1000]; track bill) {
                    <button
                      type="button"
                      (click)="efectivoRecibido.set(bill)"
                      class="tabular-nums px-2 py-0.5 rounded-md bg-white border border-slate-200 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                    >
                      \${{ bill }}
                    </button>
                  }
                </div>
              </div>
              <div class="flex items-center justify-between gap-3">
                <input
                  type="number"
                  min="0"
                  step="10"
                  [ngModel]="efectivoRecibido()"
                  (ngModelChange)="efectivoRecibido.set($event ? +$event : null)"
                  placeholder="0.00"
                  class="w-32 h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-sm font-bold tabular-nums focus:outline-none focus:ring-2 focus:ring-slate-900/10"
                />
                <div class="text-right">
                  <div class="text-[11px] text-slate-500">Cambio a entregar</div>
                  <div
                    class="tabular-nums text-sm font-extrabold"
                    [class.text-emerald-600]="cambioEfectivo() >= 0"
                    [class.text-rose-600]="cambioEfectivo() < 0"
                  >
                    {{ cambioEfectivo() >= 0 ? (cambioEfectivo() | currency : 'MXN' : 'symbol-narrow' : '1.2-2') : 'Insuficiente' }}
                  </div>
                </div>
              </div>
            </div>
          }

          <!-- Primary & Secondary Submit Buttons -->
          <div class="space-y-2 pt-1">
            <button
              type="button"
              [disabled]="submitting() || cart().length === 0"
              (click)="submitOrder(false)"
              class="tactile-btn w-full rounded-xl bg-[#18181B] hover:bg-zinc-800 text-white text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-45 shadow-sm"
            >
              <lucide-icon [img]="icons.ChefHat" class="w-4 h-4"></lucide-icon>
              <span>{{ submitting() ? 'Enviando...' : 'Enviar a Cocina y Registrar Orden' }}</span>
            </button>

            <button
              type="button"
              [disabled]="submitting() || cart().length === 0"
              (click)="submitOrder(true)"
              class="tactile-btn w-full rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-45"
            >
              <lucide-icon [img]="icons.PackageCheck" class="w-4 h-4"></lucide-icon>
              <span>Cobrar y Cerrar Ticket</span>
            </button>
          </div>
        </div>
      </aside>
    </div>
  `,
})
export class PosTerminalComponent {
  readonly store = inject(PosStoreService);

  readonly icons = {
    Search,
    Plus,
    Minus,
    Trash2,
    MessageSquarePlus,
    ShoppingBag,
    UtensilsCrossed,
    Store,
    Truck,
    Banknote,
    CreditCard,
    Landmark,
    ChefHat,
    PackageCheck,
    Check,
    XCircle,
  };

  readonly categories = [
    'Todos',
    'Entradas',
    'Platos Fuertes',
    'Hamburguesas y Tacos',
    'Bebidas',
    'Postres',
  ];

  readonly searchQuery = signal<string>('');
  readonly selectedCategory = signal<string>('Todos');
  readonly orderType = signal<TipoOrden>('mesa');
  readonly selectedMesaId = signal<number | null>(null);
  readonly cart = signal<CartItem[]>([]);
  readonly ivaIncluido = signal<boolean>(false);
  readonly metodoPago = signal<MetodoPago>('efectivo');
  readonly efectivoRecibido = signal<number | null>(null);
  readonly submitting = signal<boolean>(false);

  clienteNombre = '';
  clienteTelefono = '';
  direccionEntrega = '';

  constructor() {
    effect(() => {
      const prefill = this.store.posPrefill();
      if (prefill) {
        this.orderType.set('mesa');
        this.selectedMesaId.set(prefill.mesaId);
        if (prefill.clienteNombre) {
          this.clienteNombre = prefill.clienteNombre;
        }
        if (prefill.telefono) {
          this.clienteTelefono = prefill.telefono;
        }
        this.store.clearPosPrefill();
      }
    });
  }

  readonly filteredProducts = computed(() => {
    const q = this.searchQuery().trim().toLowerCase();
    const cat = this.selectedCategory();
    return this.store.productos().filter((p) => {
      const matchesCat = cat === 'Todos' || p.categoria === cat;
      const matchesQ =
        !q || p.nombre.toLowerCase().includes(q) || p.descripcion.toLowerCase().includes(q);
      return matchesCat && matchesQ;
    });
  });

  readonly totalItems = computed(() =>
    this.cart().reduce((acc, item) => acc + item.cantidad, 0)
  );

  readonly financials = computed(() => {
    const raw = this.cart().reduce((acc, item) => acc + item.producto.precio * item.cantidad, 0);
    if (this.ivaIncluido()) {
      const total = Math.round(raw * 100) / 100;
      const subtotal = Math.round((total / 1.16) * 100) / 100;
      const iva = Math.round((total - subtotal) * 100) / 100;
      return { subtotal, iva, total };
    }
    const subtotal = Math.round(raw * 100) / 100;
    const iva = Math.round(subtotal * 0.16 * 100) / 100;
    const total = Math.round((subtotal + iva) * 100) / 100;
    return { subtotal, iva, total };
  });

  readonly cambioEfectivo = computed(() => {
    const rec = this.efectivoRecibido();
    if (rec === null || rec === undefined) return 0;
    return Math.round((rec - this.financials().total) * 100) / 100;
  });

  qtyInCart(productId: number): number {
    return this.cart().find((c) => c.producto.id === productId)?.cantidad ?? 0;
  }

  setOrderType(type: TipoOrden): void {
    this.orderType.set(type);
  }

  addToCart(producto: Producto): void {
    if (!producto.disponible) return;
    this.cart.update((list) => {
      const idx = list.findIndex((i) => i.producto.id === producto.id);
      if (idx >= 0) {
        const copy = [...list];
        copy[idx] = { ...copy[idx], cantidad: copy[idx].cantidad + 1 };
        return copy;
      }
      return [...list, { producto, cantidad: 1, notas: '', notasOpen: false }];
    });
  }

  decrementItem(productId: number): void {
    this.cart.update((list) =>
      list
        .map((i) => (i.producto.id === productId ? { ...i, cantidad: i.cantidad - 1 } : i))
        .filter((i) => i.cantidad > 0)
    );
  }

  removeItem(productId: number): void {
    this.cart.update((list) => list.filter((i) => i.producto.id !== productId));
  }

  toggleNotes(productId: number): void {
    this.cart.update((list) =>
      list.map((i) => (i.producto.id === productId ? { ...i, notasOpen: !i.notasOpen } : i))
    );
  }

  updateItemNote(productId: number, notas: string): void {
    this.cart.update((list) =>
      list.map((i) => (i.producto.id === productId ? { ...i, notas } : i))
    );
  }

  clearCart(): void {
    this.cart.set([]);
    this.efectivoRecibido.set(null);
  }

  async toggleDisponibilidad(prod: Producto, ev: Event): Promise<void> {
    ev.stopPropagation();
    await this.store.toggleProductoDisponibilidad(prod);
    if (prod.disponible) {
      // Si se acaba de marcar como agotado, quitar del carrito activo
      this.removeItem(prod.id);
    }
  }

  estadoMesaLabel(estado: string): string {
    if (estado === 'libre') return 'Libre';
    if (estado === 'reservada') return 'Reservada';
    return 'Ocupada';
  }

  async submitOrder(cobrarInmediato: boolean): Promise<void> {
    if (this.cart().length === 0) return;

    const tipo = this.orderType();
    if (tipo === 'mesa' && !this.selectedMesaId()) {
      this.store.pushToast('Selecciona una mesa', 'Elige la mesa antes de enviar la comanda.', 'warning');
      return;
    }

    const nombre = this.clienteNombre.trim() || (tipo === 'mesa' ? `Mesa ${this.selectedMesaNumero()}` : '');
    if (!nombre) {
      this.store.pushToast('Nombre requerido', 'Ingresa el nombre del cliente para continuar.', 'warning');
      return;
    }

    if (tipo !== 'mesa' && !this.clienteTelefono.trim()) {
      this.store.pushToast('Teléfono obligatorio', 'Ingresa un teléfono para pedidos Recoger o Domicilio.', 'warning');
      return;
    }

    if (
      cobrarInmediato &&
      this.metodoPago() === 'efectivo' &&
      this.efectivoRecibido() !== null &&
      this.cambioEfectivo() < 0
    ) {
      this.store.pushToast('Efectivo insuficiente', 'El monto recibido es menor al total del ticket.', 'warning');
      return;
    }

    this.submitting.set(true);
    try {
      await this.store.crearOrdenPos({
        tipo,
        mesa_id: tipo === 'mesa' ? this.selectedMesaId() : null,
        cliente_nombre: nombre,
        telefono: this.clienteTelefono.trim() || null,
        direccion_entrega: tipo === 'domicilio' ? this.direccionEntrega.trim() || null : null,
        metodo_pago: cobrarInmediato ? this.metodoPago() : 'pendiente',
        iva_incluido: this.ivaIncluido(),
        pagada: cobrarInmediato,
        items: this.cart().map((c) => ({
          producto_id: c.producto.id,
          cantidad: c.cantidad,
          notas: c.notas.trim() || null,
        })),
      });

      this.clearCart();
      this.clienteNombre = '';
      this.clienteTelefono = '';
      this.direccionEntrega = '';
    } catch (err: any) {
      this.store.pushToast(
        'No se pudo registrar la orden',
        err?.error?.detail ?? 'Verifica los datos e intenta nuevamente.',
        'error'
      );
    } finally {
      this.submitting.set(false);
    }
  }

  private selectedMesaNumero(): number | string {
    const m = this.store.mesas().find((x) => x.id === this.selectedMesaId());
    return m ? m.numero : '';
  }
}
