import { Component, computed, effect, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  Banknote,
  Boxes,
  Check,
  ChefHat,
  CreditCard,
  Landmark,
  LucideAngularModule,
  MessageSquarePlus,
  Minus,
  PackageCheck,
  Plus,
  Printer,
  Search,
  ShoppingBag,
  SlidersHorizontal,
  Store,
  Tag,
  Trash2,
  Truck,
  UtensilsCrossed,
  X,
  XCircle,
} from 'lucide-angular';
import { PosStoreService } from '../../services/pos-store.service';
import { CartItem, MetodoPago, ModificadorItem, Orden, Producto, TipoOrden } from '../../models/pos.models';

@Component({
  selector: 'app-pos-terminal',
  standalone: true,
  imports: [CommonModule, FormsModule, LucideAngularModule],
  template: `
    <!-- Mobile / Tablet View Switcher (< lg) -->
    <div class="lg:hidden sticky top-16 z-10 bg-white border-b border-slate-200 px-3 py-2 flex items-center gap-2">
      <button
        type="button"
        (click)="mobileTab.set('catalog')"
        class="flex-1 min-h-[42px] px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all"
        [ngClass]="mobileTab() === 'catalog' ? 'bg-[#18181B] text-white shadow-sm' : 'bg-slate-100 text-slate-600'"
      >
        <lucide-icon [img]="icons.UtensilsCrossed" class="w-3.5 h-3.5"></lucide-icon>
        <span>Catálogo ({{ filteredProducts().length }})</span>
      </button>
      <button
        type="button"
        (click)="mobileTab.set('ticket')"
        class="flex-1 min-h-[42px] px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all"
        [ngClass]="mobileTab() === 'ticket' ? 'bg-[#18181B] text-white shadow-sm' : 'bg-slate-100 text-slate-600'"
      >
        <lucide-icon [img]="icons.ShoppingBag" class="w-3.5 h-3.5"></lucide-icon>
        <span>Ticket ({{ totalItems() }})</span>
        @if (financials().total > 0) {
          <span class="tabular-nums px-1.5 py-0.5 rounded bg-emerald-500 text-white text-[10px]">
            \${{ financials().total.toFixed(0) }}
          </span>
        }
      </button>
    </div>

    <div class="min-h-[calc(100vh-120px)] lg:h-[calc(100vh-64px)] flex flex-col lg:flex-row lg:overflow-hidden">
      <!-- LEFT PANEL (62% desktop): PRODUCT CATALOG -->
      <section
        class="w-full lg:w-[62%] xl:w-[63%] flex-col lg:h-full lg:overflow-hidden lg:border-r border-[#E2E8F0] min-w-0"
        [ngClass]="mobileTab() === 'catalog' ? 'flex' : 'hidden lg:flex'"
      >
        <!-- Search & Category Pills -->
        <div class="p-3 sm:p-4 lg:p-5 bg-white border-b border-[#E2E8F0] space-y-3 shrink-0">
          <div class="flex flex-wrap items-center gap-2.5">
            <div class="relative flex-1 min-w-[200px]">
              <lucide-icon
                [img]="icons.Search"
                class="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              ></lucide-icon>
              <input
                type="text"
                [ngModel]="searchQuery()"
                (ngModelChange)="searchQuery.set($event)"
                placeholder="Buscar platillo, bebida o ingrediente..."
                class="w-full h-11 sm:h-12 pl-10 pr-4 rounded-xl bg-slate-50 border border-slate-200 text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-400 transition-colors"
              />
            </div>

            @if (lastCreatedOrder(); as lastOrd) {
              <button
                type="button"
                (click)="store.openThermalTicket(lastOrd)"
                class="h-11 sm:h-12 px-3 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 text-xs font-bold flex items-center gap-1.5 shrink-0"
              >
                <lucide-icon [img]="icons.Printer" class="w-4 h-4"></lucide-icon>
                <span>Ticket {{ lastOrd.folio }}</span>
              </button>
            }

            <div class="hidden sm:flex items-center gap-2 text-xs text-slate-500 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 shrink-0 tabular-nums">
              <span class="font-semibold text-slate-800">{{ filteredProducts().length }}</span>
              <span>artículos</span>
            </div>
          </div>

          <!-- Category Pills -->
          <div class="flex items-center gap-2 overflow-x-auto pb-1">
            @for (cat of categories(); track cat) {
              <button
                type="button"
                (click)="selectedCategory.set(cat)"
                class="min-h-[38px] px-3.5 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 transition-all duration-100 active:scale-[0.98] border"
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
        <div class="flex-1 lg:overflow-y-auto p-3 sm:p-4 lg:p-5 bg-[#F8FAFC] pb-24 lg:pb-5">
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
                  class="pos-card rounded-2xl p-4 flex flex-col justify-between transition-all duration-150 min-w-0"
                  [class.opacity-55]="!prod.disponible"
                  [class.bg-slate-50]="!prod.disponible"
                  [class.hover:border-slate-300]="prod.disponible"
                  [class.hover:shadow-md]="prod.disponible"
                >
                  <div>
                    <div class="flex flex-wrap items-center justify-between gap-1.5 mb-2">
                      <span class="text-[11px] font-semibold uppercase tracking-wide text-slate-400 truncate max-w-[55%]">
                        {{ prod.categoria }}
                      </span>
                      <div class="flex items-center gap-1 shrink-0">
                        @if (prod.controlar_stock) {
                          <span
                            class="tabular-nums px-2 py-0.5 rounded-full text-[10px] font-bold border inline-flex items-center gap-1"
                            [ngClass]="
                              (prod.stock_disponible ?? 0) === 0
                                ? 'bg-rose-50 text-rose-700 border-rose-200'
                                : (prod.stock_disponible ?? 0) <= 4
                                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                                  : 'bg-slate-100 text-slate-700 border-slate-200'
                            "
                          >
                            <lucide-icon [img]="icons.Boxes" class="w-2.5 h-2.5"></lucide-icon>
                            {{ prod.stock_disponible ?? 0 }}
                          </span>
                        }
                        <button
                          type="button"
                          (click)="toggleDisponibilidad(prod, $event)"
                          [title]="prod.disponible ? 'Marcar como agotado' : 'Marcar como disponible'"
                          class="px-2 py-0.5 rounded-full text-[11px] font-semibold border transition-colors whitespace-nowrap"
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
                    </div>

                    <h3 class="text-[15px] font-bold text-slate-900 leading-snug">
                      {{ prod.nombre }}
                    </h3>
                    <p class="text-xs text-slate-500 mt-1 line-clamp-2 leading-relaxed">
                      {{ prod.descripcion }}
                    </p>
                    @if (prod.modificadores && prod.modificadores.length > 0) {
                      <div class="mt-2 inline-flex items-center gap-1 text-[10px] font-semibold text-indigo-600">
                        <lucide-icon [img]="icons.SlidersHorizontal" class="w-3 h-3"></lucide-icon>
                        {{ prod.modificadores.length }} extras / opciones
                      </div>
                    }
                  </div>

                  <div class="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                    <span class="tabular-nums text-base font-extrabold text-slate-900">
                      {{ prod.precio | currency : 'MXN' : 'symbol-narrow' : '1.2-2' }}
                    </span>

                    <button
                      type="button"
                      [disabled]="!prod.disponible"
                      (click)="onProductClick(prod)"
                      class="min-w-[48px] min-h-[46px] px-3.5 rounded-xl flex items-center justify-center gap-1.5 text-sm font-semibold transition-all duration-100 active:scale-[0.98] shrink-0"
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

        <!-- Sticky Mobile Floating Checkout Bar -->
        @if (cart().length > 0) {
          <div class="lg:hidden fixed bottom-3 left-3 right-3 z-20">
            <button
              type="button"
              (click)="mobileTab.set('ticket')"
              class="w-full min-h-[52px] px-4 rounded-2xl bg-[#18181B] text-white shadow-xl flex items-center justify-between gap-3 active:scale-[0.99]"
            >
              <span class="flex items-center gap-2 text-xs font-bold">
                <span class="px-2 py-0.5 rounded-md bg-white/20 tabular-nums">{{ totalItems() }}</span>
                Ver Ticket Activo
              </span>
              <span class="tabular-nums text-sm font-extrabold text-emerald-400">
                {{ financials().total | currency : 'MXN' : 'symbol-narrow' : '1.2-2' }} →
              </span>
            </button>
          </div>
        }
      </section>

      <!-- RIGHT PANEL (38% desktop): ACTIVE TICKET / CHECKOUT -->
      <aside
        class="w-full lg:w-[38%] xl:w-[37%] bg-white flex-col lg:h-full lg:overflow-hidden min-w-0"
        [ngClass]="mobileTab() === 'ticket' ? 'flex' : 'hidden lg:flex'"
      >
        <!-- Ticket Header & Order Type Segment -->
        <div class="p-3.5 border-b border-[#E2E8F0] space-y-2.5 shrink-0">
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
              class="min-h-[38px] rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all"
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
              class="min-h-[38px] rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all"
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
              class="min-h-[38px] rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all"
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
                class="w-full h-9 px-3 rounded-xl border border-slate-200 bg-slate-50 text-xs font-medium text-slate-800 focus:bg-white focus:outline-none"
              >
                <option [ngValue]="null">Seleccionar mesa...</option>
                @for (m of store.mesas(); track m.id) {
                  <option [ngValue]="m.id">
                    Mesa {{ m.numero }} ({{ m.zona }} · {{ m.capacidad }} pers.) — {{ estadoMesaLabel(m.estado) }}
                  </option>
                }
              </select>
            }

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                [(ngModel)]="clienteNombre"
                placeholder="Nombre del cliente *"
                class="w-full h-9 px-3 rounded-xl border border-slate-200 text-xs text-slate-900 placeholder:text-slate-400"
              />
              <input
                type="text"
                [(ngModel)]="clienteTelefono"
                [placeholder]="orderType() === 'mesa' ? 'Teléfono (SMS tracking)' : 'Teléfono *'"
                class="w-full h-9 px-3 rounded-xl border border-slate-200 text-xs tabular-nums text-slate-900 placeholder:text-slate-400"
              />
            </div>

            @if (orderType() === 'domicilio') {
              <input
                type="text"
                [(ngModel)]="direccionEntrega"
                placeholder="Dirección de entrega completa *"
                class="w-full h-9 px-3 rounded-xl border border-slate-200 text-xs text-slate-900"
              />
            }
          </div>
        </div>

        <!-- Cart Items List -->
        <div class="flex-1 overflow-y-auto p-3.5 space-y-2 bg-slate-50/60">
          @if (cart().length === 0) {
            <div class="h-full min-h-[120px] flex flex-col items-center justify-center text-center text-slate-400 px-6">
              <div class="w-11 h-11 rounded-2xl bg-slate-100 flex items-center justify-center mb-2">
                <lucide-icon [img]="icons.ShoppingBag" class="w-5 h-5 text-slate-400"></lucide-icon>
              </div>
              <p class="text-sm font-semibold text-slate-600">El ticket está vacío</p>
              <p class="text-xs mt-1">Toca un platillo para elegir extras o agregarlo.</p>
            </div>
          } @else {
            @for (item of cart(); track item.key) {
              <div class="bg-white rounded-xl border border-slate-200 p-2.5 space-y-1.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
                <div class="flex items-start justify-between gap-2">
                  <div class="min-w-0">
                    <div class="text-xs font-bold text-slate-900 truncate">{{ item.producto.nombre }}</div>
                    @if (item.modificadores.length > 0) {
                      <div class="flex flex-wrap gap-1 mt-0.5">
                        @for (m of item.modificadores; track m.nombre) {
                          <span class="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[10px] font-semibold">
                            + {{ m.nombre }}{{ m.precio_extra > 0 ? ' +$' + m.precio_extra : '' }}
                          </span>
                        }
                      </div>
                    }
                    <div class="tabular-nums text-[11px] text-slate-500 mt-0.5">
                      {{ itemUnitPrice(item) | currency : 'MXN' : 'symbol-narrow' : '1.2-2' }} c/u
                    </div>
                  </div>
                  <div class="tabular-nums text-xs font-extrabold text-slate-900 shrink-0">
                    {{ itemUnitPrice(item) * item.cantidad | currency : 'MXN' : 'symbol-narrow' : '1.2-2' }}
                  </div>
                </div>

                <div class="flex items-center justify-between gap-2">
                  <div class="flex items-center gap-1">
                    <button
                      type="button"
                      (click)="decrementItem(item.key)"
                      class="w-8 h-8 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 flex items-center justify-center text-slate-700"
                    >
                      <lucide-icon [img]="icons.Minus" class="w-3 h-3"></lucide-icon>
                    </button>
                    <span class="tabular-nums w-7 text-center text-xs font-bold text-slate-900">
                      {{ item.cantidad }}
                    </span>
                    <button
                      type="button"
                      (click)="incrementItem(item.key)"
                      class="w-8 h-8 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 flex items-center justify-center text-slate-700"
                    >
                      <lucide-icon [img]="icons.Plus" class="w-3 h-3"></lucide-icon>
                    </button>
                  </div>

                  <div class="flex items-center gap-1">
                    <button
                      type="button"
                      (click)="toggleNotes(item.key)"
                      class="h-8 px-2 rounded-lg text-[11px] font-medium flex items-center gap-1"
                      [class.bg-amber-50]="item.notas || item.notasOpen"
                      [class.text-amber-800]="item.notas || item.notasOpen"
                      [class.text-slate-500]="!item.notas && !item.notasOpen"
                    >
                      <lucide-icon [img]="icons.MessageSquarePlus" class="w-3 h-3"></lucide-icon>
                      <span>{{ item.notas ? 'Nota' : 'Notas' }}</span>
                    </button>
                    <button
                      type="button"
                      (click)="removeItem(item.key)"
                      class="w-8 h-8 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 flex items-center justify-center"
                    >
                      <lucide-icon [img]="icons.Trash2" class="w-3.5 h-3.5"></lucide-icon>
                    </button>
                  </div>
                </div>

                @if (item.notasOpen) {
                  <input
                    type="text"
                    [ngModel]="item.notas"
                    (ngModelChange)="updateItemNote(item.key, $event)"
                    placeholder="Ej. sin cebolla, salsa aparte..."
                    class="w-full h-8 px-2.5 rounded-lg bg-amber-50/70 border border-amber-200 text-xs text-amber-950"
                  />
                }
              </div>
            }
          }
        </div>

        <!-- Totals, Coupon, Tip, Payment Method & Action Buttons -->
        <div class="p-3.5 border-t border-[#E2E8F0] bg-white space-y-2.5 shrink-0 lg:overflow-y-auto lg:max-h-[54%]">
          <!-- Coupon & Tip Controls -->
          <div class="grid grid-cols-1 gap-2">
            <div class="flex flex-wrap items-center gap-1.5">
              <div class="relative flex-1 min-w-[160px]">
                <lucide-icon [img]="icons.Tag" class="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2"></lucide-icon>
                <input
                  type="text"
                  [(ngModel)]="couponInput"
                  (keyup.enter)="applyCoupon()"
                  placeholder="Cupón (ej. BIENVENIDO10, RESTO50)"
                  class="w-full h-9 pl-8 pr-2.5 rounded-lg border border-slate-200 text-xs uppercase font-semibold"
                />
              </div>
              @if (appliedCouponCode()) {
                <button
                  type="button"
                  (click)="clearCoupon()"
                  class="h-9 px-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-bold shrink-0"
                >
                  Quitar
                </button>
              } @else {
                <button
                  type="button"
                  (click)="applyCoupon()"
                  class="h-9 px-3 rounded-lg bg-slate-900 text-white text-[11px] font-bold shrink-0"
                >
                  Aplicar
                </button>
              }
            </div>

            <!-- Propina sugerida -->
            <div class="flex flex-wrap items-center justify-between gap-2">
              <span class="text-[11px] font-semibold text-slate-500">Propina:</span>
              <div class="flex flex-wrap items-center gap-1.5">
                @for (pct of [0, 10, 15]; track pct) {
                  <button
                    type="button"
                    (click)="setTipPct(pct)"
                    class="px-2.5 py-1 rounded-md text-[11px] font-bold border tabular-nums"
                    [ngClass]="tipPct() === pct && customTip() === null ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-slate-50 text-slate-600 border-slate-200'"
                  >
                    {{ pct }}%
                  </button>
                }
                <input
                  type="number"
                  min="0"
                  step="5"
                  [ngModel]="customTip()"
                  (ngModelChange)="onCustomTipChange($event)"
                  placeholder="Otra $"
                  class="w-20 h-7 px-2 rounded-md border border-slate-200 text-[11px] font-bold tabular-nums"
                />
              </div>
            </div>
          </div>

          <!-- Financial Breakdown -->
          <div class="space-y-1 text-xs">
            <div class="flex items-center justify-between text-slate-500">
              <span>Subtotal</span>
              <span class="tabular-nums font-medium text-slate-800">
                {{ financials().subtotal | currency : 'MXN' : 'symbol-narrow' : '1.2-2' }}
              </span>
            </div>
            @if (financials().descuento > 0) {
              <div class="flex items-center justify-between text-emerald-700 font-semibold">
                <span>Descuento ({{ appliedCouponCode() }})</span>
                <span class="tabular-nums">-{{ financials().descuento | currency : 'MXN' : 'symbol-narrow' : '1.2-2' }}</span>
              </div>
            }
            <div class="flex items-center justify-between text-slate-500">
              <button
                type="button"
                (click)="ivaIncluido.set(!ivaIncluido())"
                class="text-[11px] font-medium text-slate-500 hover:text-slate-900 underline decoration-dotted underline-offset-4"
              >
                IVA 16% ({{ ivaIncluido() ? 'incluido' : 'desglosado' }})
              </button>
              <span class="tabular-nums font-medium text-slate-800">
                {{ financials().iva | currency : 'MXN' : 'symbol-narrow' : '1.2-2' }}
              </span>
            </div>
            @if (financials().propina > 0) {
              <div class="flex items-center justify-between text-slate-500">
                <span>Propina</span>
                <span class="tabular-nums font-medium text-slate-800">
                  {{ financials().propina | currency : 'MXN' : 'symbol-narrow' : '1.2-2' }}
                </span>
              </div>
            }
            <div class="pt-1.5 border-t border-slate-100 flex items-baseline justify-between">
              <span class="text-sm font-bold text-slate-900">Total</span>
              <span class="tabular-nums text-xl font-extrabold text-slate-950 tracking-tight">
                {{ financials().total | currency : 'MXN' : 'symbol-narrow' : '1.2-2' }}
              </span>
            </div>
          </div>

          <!-- Payment Selector -->
          <div class="grid grid-cols-3 gap-1.5">
            @for (mp of [{id:'efectivo',label:'Efectivo',icon:icons.Banknote},{id:'tarjeta',label:'Tarjeta',icon:icons.CreditCard},{id:'transferencia',label:'Transfer.',icon:icons.Landmark}]; track mp.id) {
              <button
                type="button"
                (click)="metodoPago.set($any(mp.id))"
                class="min-h-[36px] rounded-xl border text-xs font-semibold flex items-center justify-center gap-1 transition-all"
                [class.border-slate-900]="metodoPago() === mp.id"
                [class.bg-slate-900]="metodoPago() === mp.id"
                [class.text-white]="metodoPago() === mp.id"
                [class.border-slate-200]="metodoPago() !== mp.id"
                [class.text-slate-700]="metodoPago() !== mp.id"
              >
                <lucide-icon [img]="mp.icon" class="w-3.5 h-3.5"></lucide-icon>
                {{ mp.label }}
              </button>
            }
          </div>

          <!-- Cash Change Calculator -->
          @if (metodoPago() === 'efectivo' && financials().total > 0) {
            <div class="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div class="flex flex-wrap items-center gap-1.5">
                <input
                  type="number"
                  min="0"
                  step="10"
                  [ngModel]="efectivoRecibido()"
                  (ngModelChange)="efectivoRecibido.set($event ? +$event : null)"
                  placeholder="Recibido $"
                  class="w-24 h-8 px-2 rounded-lg border border-slate-200 bg-white text-xs font-bold tabular-nums"
                />
                @for (bill of [200, 500, 1000]; track bill) {
                  <button
                    type="button"
                    (click)="efectivoRecibido.set(bill)"
                    class="tabular-nums px-2 py-1 rounded bg-white border border-slate-200 text-[10px] font-bold text-slate-700"
                  >
                    \${{ bill }}
                  </button>
                }
              </div>
              <div class="text-right ml-auto">
                <div class="text-[10px] text-slate-400">Cambio</div>
                <div
                  class="tabular-nums text-xs font-extrabold"
                  [class.text-emerald-600]="cambioEfectivo() >= 0"
                  [class.text-rose-600]="cambioEfectivo() < 0"
                >
                  {{ cambioEfectivo() >= 0 ? (cambioEfectivo() | currency : 'MXN' : 'symbol-narrow' : '1.2-2') : 'Falta' }}
                </div>
              </div>
            </div>
          }

          <!-- Primary & Secondary Submit Buttons -->
          <div class="grid grid-cols-1 gap-1.5 pt-0.5">
            <button
              type="button"
              [disabled]="submitting() || cart().length === 0"
              (click)="submitOrder(false)"
              class="tactile-btn w-full rounded-xl bg-[#18181B] hover:bg-zinc-800 text-white text-xs font-bold flex items-center justify-center gap-2 disabled:opacity-45 shadow-sm"
            >
              <lucide-icon [img]="icons.ChefHat" class="w-4 h-4"></lucide-icon>
              <span>{{ submitting() ? 'Enviando...' : 'Enviar a Cocina y Registrar' }}</span>
            </button>

            <button
              type="button"
              [disabled]="submitting() || cart().length === 0"
              (click)="submitOrder(true)"
              class="tactile-btn w-full rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-2 disabled:opacity-45"
            >
              <lucide-icon [img]="icons.PackageCheck" class="w-4 h-4"></lucide-icon>
              <span>Cobrar, Cerrar e Imprimir Ticket QR</span>
            </button>
          </div>
        </div>
      </aside>
    </div>

    <!-- MODIFIER / EXTRAS PICKER MODAL -->
    @if (modifierProduct(); as mp) {
      <div class="fixed inset-0 z-50 flex items-center justify-center p-4">
        <div class="fixed inset-0 bg-slate-900/50 backdrop-blur-[2px]" (click)="closeModifierModal()"></div>
        <div class="relative z-10 w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden animate-fade-in-up">
          <div class="px-5 py-4 border-b border-slate-200 bg-slate-950 text-white flex items-center justify-between">
            <div>
              <h3 class="text-sm font-extrabold">{{ mp.nombre }}</h3>
              <p class="text-xs text-slate-400">
                Base {{ mp.precio | currency : 'MXN' : 'symbol-narrow' : '1.2-2' }} · Selecciona modificadores o extras
              </p>
            </div>
            <button type="button" (click)="closeModifierModal()" class="w-8 h-8 rounded-lg hover:bg-slate-800 flex items-center justify-center text-slate-300">
              <lucide-icon [img]="icons.X" class="w-4 h-4"></lucide-icon>
            </button>
          </div>

          <div class="p-5 space-y-4">
            <div class="space-y-2 max-h-60 overflow-y-auto">
              @for (m of mp.modificadores; track m.nombre) {
                <button
                  type="button"
                  (click)="toggleSelectedMod(m)"
                  class="w-full px-3.5 py-2.5 rounded-xl border text-left flex items-center justify-between transition-all"
                  [ngClass]="
                    isModSelected(m.nombre)
                      ? 'bg-indigo-50 border-indigo-400 text-indigo-950'
                      : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                  "
                >
                  <span class="text-xs font-bold">{{ m.nombre }}</span>
                  <span class="tabular-nums text-xs font-extrabold" [ngClass]="m.precio_extra > 0 ? 'text-indigo-700' : 'text-slate-400'">
                    {{ m.precio_extra > 0 ? '+$' + m.precio_extra.toFixed(2) : 'Sin costo' }}
                  </span>
                </button>
              }
            </div>

            <div>
              <label class="block text-xs font-semibold text-slate-600 mb-1">Nota adicional para cocina (opcional)</label>
              <input
                type="text"
                [(ngModel)]="modifierNote"
                placeholder="Ej. bien dorado, sin sal..."
                class="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs"
              />
            </div>

            <div class="flex items-center gap-2 pt-1">
              <button
                type="button"
                (click)="closeModifierModal()"
                class="tactile-btn flex-1 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-bold"
              >
                Cancelar
              </button>
              <button
                type="button"
                (click)="confirmAddWithModifiers()"
                class="tactile-btn flex-1 rounded-xl bg-[#18181B] hover:bg-zinc-800 text-white text-xs font-bold"
              >
                Agregar ({{ modifierPreviewTotal() | currency : 'MXN' : 'symbol-narrow' : '1.2-2' }})
              </button>
            </div>
          </div>
        </div>
      </div>
    }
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
    Boxes,
    SlidersHorizontal,
    Tag,
    Printer,
    X,
  };

  readonly searchQuery = signal<string>('');
  readonly selectedCategory = signal<string>('Todos');
  readonly mobileTab = signal<'catalog' | 'ticket'>('catalog');
  readonly orderType = signal<TipoOrden>('mesa');
  readonly selectedMesaId = signal<number | null>(null);
  readonly cart = signal<CartItem[]>([]);
  readonly ivaIncluido = signal<boolean>(false);
  readonly metodoPago = signal<MetodoPago>('efectivo');
  readonly efectivoRecibido = signal<number | null>(null);
  readonly submitting = signal<boolean>(false);
  readonly lastCreatedOrder = signal<Orden | null>(null);

  // Coupon & Tip state
  couponInput = '';
  readonly appliedCouponCode = signal<string | null>(null);
  readonly appliedDiscount = signal<number>(0);
  readonly tipPct = signal<number>(0);
  readonly customTip = signal<number | null>(null);

  // Modifier modal state
  readonly modifierProduct = signal<Producto | null>(null);
  readonly selectedMods = signal<ModificadorItem[]>([]);
  modifierNote = '';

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

  readonly categories = computed(() => {
    const cats = new Set<string>(['Todos']);
    this.store.productos().forEach((p) => cats.add(p.categoria));
    return Array.from(cats);
  });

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

  itemUnitPrice(item: CartItem): number {
    const extra = item.modificadores.reduce((s, m) => s + (Number(m.precio_extra) || 0), 0);
    return Math.round((item.producto.precio + extra) * 100) / 100;
  }

  readonly financials = computed(() => {
    const raw = this.cart().reduce((acc, item) => acc + this.itemUnitPrice(item) * item.cantidad, 0);
    const desc = Math.min(raw, this.appliedDiscount());
    const netRaw = Math.max(0, raw - desc);
    const propina =
      this.customTip() !== null
        ? Math.max(0, this.customTip()!)
        : Math.round(netRaw * (this.tipPct() / 100) * 100) / 100;

    if (this.ivaIncluido()) {
      const subtotal = Math.round((netRaw / 1.16) * 100) / 100;
      const iva = Math.round((netRaw - subtotal) * 100) / 100;
      const total = Math.round((netRaw + propina) * 100) / 100;
      return { subtotal, descuento: desc, iva, propina, total };
    }
    const subtotal = Math.round(raw * 100) / 100;
    const iva = Math.round(netRaw * 0.16 * 100) / 100;
    const total = Math.round((netRaw + iva + propina) * 100) / 100;
    return { subtotal, descuento: desc, iva, propina, total };
  });

  readonly cambioEfectivo = computed(() => {
    const rec = this.efectivoRecibido();
    if (rec === null || rec === undefined) return 0;
    return Math.round((rec - this.financials().total) * 100) / 100;
  });

  readonly modifierPreviewTotal = computed(() => {
    const p = this.modifierProduct();
    if (!p) return 0;
    const extra = this.selectedMods().reduce((s, m) => s + m.precio_extra, 0);
    return p.precio + extra;
  });

  qtyInCart(productId: number): number {
    return this.cart()
      .filter((c) => c.producto.id === productId)
      .reduce((acc, c) => acc + c.cantidad, 0);
  }

  setOrderType(type: TipoOrden): void {
    this.orderType.set(type);
  }

  onProductClick(producto: Producto): void {
    if (!producto.disponible) return;
    if (producto.modificadores && producto.modificadores.length > 0) {
      this.modifierProduct.set(producto);
      this.selectedMods.set([]);
      this.modifierNote = '';
      return;
    }
    this.addToCart(producto, [], '');
  }

  toggleSelectedMod(mod: ModificadorItem): void {
    this.selectedMods.update((list) => {
      const exists = list.some((m) => m.nombre === mod.nombre);
      if (exists) return list.filter((m) => m.nombre !== mod.nombre);
      return [...list, { ...mod }];
    });
  }

  isModSelected(nombre: string): boolean {
    return this.selectedMods().some((m) => m.nombre === nombre);
  }

  closeModifierModal(): void {
    this.modifierProduct.set(null);
  }

  confirmAddWithModifiers(): void {
    const p = this.modifierProduct();
    if (!p) return;
    this.addToCart(p, this.selectedMods(), this.modifierNote.trim());
    this.closeModifierModal();
  }

  addToCart(producto: Producto, mods: ModificadorItem[] = [], nota = ''): void {
    if (!producto.disponible) return;
    if (producto.controlar_stock && producto.stock_disponible !== null && producto.stock_disponible !== undefined) {
      if (this.qtyInCart(producto.id) >= producto.stock_disponible) {
        this.store.pushToast(
          'Límite de stock alcanzado',
          `Solo quedan ${producto.stock_disponible} porciones de ${producto.nombre}.`,
          'warning'
        );
        return;
      }
    }
    const modKey = mods
      .map((m) => m.nombre)
      .sort()
      .join('|');
    const key = `${producto.id}::${modKey}::${nota}`;
    this.cart.update((list) => {
      const idx = list.findIndex((i) => i.key === key);
      if (idx >= 0) {
        const copy = [...list];
        copy[idx] = { ...copy[idx], cantidad: copy[idx].cantidad + 1 };
        return copy;
      }
      return [...list, { key, producto, cantidad: 1, notas: nota, notasOpen: Boolean(nota), modificadores: mods }];
    });
  }

  incrementItem(key: string): void {
    const item = this.cart().find((c) => c.key === key);
    if (!item) return;
    this.addToCart(item.producto, item.modificadores, item.notas);
  }

  decrementItem(key: string): void {
    this.cart.update((list) =>
      list
        .map((i) => (i.key === key ? { ...i, cantidad: i.cantidad - 1 } : i))
        .filter((i) => i.cantidad > 0)
    );
  }

  removeItem(key: string): void {
    this.cart.update((list) => list.filter((i) => i.key !== key));
  }

  toggleNotes(key: string): void {
    this.cart.update((list) =>
      list.map((i) => (i.key === key ? { ...i, notasOpen: !i.notasOpen } : i))
    );
  }

  updateItemNote(key: string, notas: string): void {
    this.cart.update((list) =>
      list.map((i) => (i.key === key ? { ...i, notas } : i))
    );
  }

  clearCart(): void {
    this.cart.set([]);
    this.efectivoRecibido.set(null);
    this.clearCoupon();
    this.tipPct.set(0);
    this.customTip.set(null);
  }

  async applyCoupon(): Promise<void> {
    const code = this.couponInput.trim().toUpperCase();
    if (!code) return;
    const raw = this.cart().reduce((acc, item) => acc + this.itemUnitPrice(item) * item.cantidad, 0);
    try {
      const resp = await this.store.validarCupon(code, raw);
      if (resp.valido) {
        this.appliedCouponCode.set(resp.codigo);
        this.appliedDiscount.set(resp.descuento);
        this.store.pushToast('Cupón aplicado', resp.mensaje, 'success');
      } else {
        this.store.pushToast('Cupón no válido', resp.mensaje, 'warning');
      }
    } catch {
      this.store.pushToast('Error validando cupón', 'No se pudo consultar el cupón.', 'error');
    }
  }

  clearCoupon(): void {
    this.couponInput = '';
    this.appliedCouponCode.set(null);
    this.appliedDiscount.set(0);
  }

  setTipPct(pct: number): void {
    this.tipPct.set(pct);
    this.customTip.set(null);
  }

  onCustomTipChange(val: any): void {
    if (val === null || val === '' || val === undefined) {
      this.customTip.set(null);
      return;
    }
    this.customTip.set(Math.max(0, Number(val) || 0));
  }

  async toggleDisponibilidad(prod: Producto, ev: Event): Promise<void> {
    ev.stopPropagation();
    await this.store.toggleProductoDisponibilidad(prod);
    if (prod.disponible) {
      this.cart.update((list) => list.filter((i) => i.producto.id !== prod.id));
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
      const created = await this.store.crearOrdenPos({
        tipo,
        mesa_id: tipo === 'mesa' ? this.selectedMesaId() : null,
        cliente_nombre: nombre,
        telefono: this.clienteTelefono.trim() || null,
        direccion_entrega: tipo === 'domicilio' ? this.direccionEntrega.trim() || null : null,
        metodo_pago: cobrarInmediato ? this.metodoPago() : 'pendiente',
        iva_incluido: this.ivaIncluido(),
        pagada: cobrarInmediato,
        propina: this.financials().propina,
        codigo_cupon: this.appliedCouponCode(),
        items: this.cart().map((c) => ({
          producto_id: c.producto.id,
          cantidad: c.cantidad,
          notas: c.notas.trim() || null,
          modificadores: c.modificadores,
        })),
      });

      this.lastCreatedOrder.set(created);
      if (cobrarInmediato) {
        this.store.openThermalTicket(created);
      }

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
