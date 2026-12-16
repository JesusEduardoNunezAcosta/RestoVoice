import { Component, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  Boxes,
  Edit3,
  LucideAngularModule,
  Minus,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
  UtensilsCrossed,
  X,
} from 'lucide-angular';
import { PosStoreService } from '../../services/pos-store.service';
import { ModificadorItem, Producto } from '../../models/pos.models';

@Component({
  selector: 'app-menu-manager',
  standalone: true,
  imports: [CommonModule, FormsModule, LucideAngularModule],
  template: `
    <div class="p-4 lg:p-6 max-w-[1550px] mx-auto space-y-5">
      <!-- Header -->
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 class="text-xl font-extrabold text-slate-900 tracking-tight flex items-center gap-2.5">
            <lucide-icon [img]="icons.UtensilsCrossed" class="w-6 h-6 text-slate-900"></lucide-icon>
            Gestión de Menú, Modificadores y Stock
          </h1>
          <p class="text-xs text-slate-500 mt-0.5">
            Crea, edita o elimina platillos, define extras con precio y controla existencias por porción (sincronizado con POS y Voz IA)
          </p>
        </div>

        <button
          type="button"
          (click)="openCreateModal()"
          class="tactile-btn px-5 rounded-xl bg-[#18181B] hover:bg-zinc-800 text-white text-sm font-bold flex items-center justify-center gap-2 shadow-sm"
        >
          <lucide-icon [img]="icons.Plus" class="w-4 h-4"></lucide-icon>
          Nuevo Platillo / Bebida
        </button>
      </div>

      <!-- Search + Category Filter + Stock Summary -->
      <div class="pos-card rounded-2xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div class="relative flex-1 max-w-md">
          <lucide-icon [img]="icons.Search" class="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2"></lucide-icon>
          <input
            type="text"
            [ngModel]="search()"
            (ngModelChange)="search.set($event)"
            placeholder="Buscar platillo por nombre o categoría..."
            class="w-full h-10 pl-10 pr-3 rounded-xl border border-slate-200 bg-slate-50 text-sm focus:bg-white focus:outline-none"
          />
        </div>

        <div class="flex flex-wrap items-center gap-1.5">
          @for (cat of categories(); track cat) {
            <button
              type="button"
              (click)="selectedCat.set(cat)"
              class="px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all"
              [ngClass]="selectedCat() === cat ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'"
            >
              {{ cat }}
            </button>
          }
        </div>
      </div>

      <!-- Products Table / Cards -->
      <div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        @for (p of filteredProducts(); track p.id) {
          <article class="pos-card rounded-2xl p-4 flex flex-col justify-between gap-3" [class.opacity-70]="!p.disponible">
            <div class="space-y-2">
              <div class="flex items-start justify-between gap-2">
                <span class="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 text-[10px] font-bold uppercase tracking-wider">
                  {{ p.categoria }}
                </span>
                <div class="flex items-center gap-1">
                  <button
                    type="button"
                    (click)="openEditModal(p)"
                    title="Editar platillo y modificadores"
                    class="w-8 h-8 rounded-lg hover:bg-slate-100 text-slate-600 flex items-center justify-center"
                  >
                    <lucide-icon [img]="icons.Edit3" class="w-4 h-4"></lucide-icon>
                  </button>
                  <button
                    type="button"
                    (click)="deleteProd(p)"
                    title="Eliminar platillo"
                    class="w-8 h-8 rounded-lg hover:bg-rose-50 text-slate-400 hover:text-rose-600 flex items-center justify-center"
                  >
                    <lucide-icon [img]="icons.Trash2" class="w-4 h-4"></lucide-icon>
                  </button>
                </div>
              </div>

              <div class="flex items-baseline justify-between gap-2">
                <h3 class="text-sm font-extrabold text-slate-900 leading-snug">{{ p.nombre }}</h3>
                <span class="tabular-nums text-base font-extrabold text-slate-950 shrink-0">
                  {{ p.precio | currency : 'MXN' : 'symbol-narrow' : '1.2-2' }}
                </span>
              </div>

              <p class="text-xs text-slate-500 line-clamp-2">{{ p.descripcion }}</p>

              <!-- Modificadores Chips -->
              @if (p.modificadores && p.modificadores.length > 0) {
                <div class="flex flex-wrap gap-1 pt-1">
                  @for (m of p.modificadores; track m.nombre) {
                    <span class="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200/70 text-[10px] font-semibold">
                      {{ m.nombre }}
                      @if (m.precio_extra > 0) {
                        <span class="tabular-nums font-bold">+\${{ m.precio_extra }}</span>
                      }
                    </span>
                  }
                </div>
              }
            </div>

            <!-- Stock Control Footer -->
            <div class="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
              @if (p.controlar_stock) {
                <div class="flex items-center gap-1.5">
                  <lucide-icon [img]="icons.Boxes" class="w-3.5 h-3.5 text-slate-500"></lucide-icon>
                  <span
                    class="tabular-nums text-xs font-extrabold px-2 py-0.5 rounded-md border"
                    [ngClass]="
                      (p.stock_disponible ?? 0) === 0
                        ? 'bg-rose-50 text-rose-700 border-rose-200'
                        : (p.stock_disponible ?? 0) <= 4
                          ? 'bg-amber-50 text-amber-800 border-amber-200'
                          : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    "
                  >
                    {{ p.stock_disponible ?? 0 }} porciones
                  </span>
                </div>
                <div class="flex items-center gap-1">
                  <button
                    type="button"
                    (click)="adjustStock(p, -1)"
                    class="w-8 h-8 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 flex items-center justify-center text-slate-700"
                  >
                    <lucide-icon [img]="icons.Minus" class="w-3.5 h-3.5"></lucide-icon>
                  </button>
                  <button
                    type="button"
                    (click)="adjustStock(p, 1)"
                    class="w-8 h-8 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 flex items-center justify-center text-slate-700"
                  >
                    <lucide-icon [img]="icons.Plus" class="w-3.5 h-3.5"></lucide-icon>
                  </button>
                  <button
                    type="button"
                    (click)="adjustStock(p, 5)"
                    class="h-8 px-2 rounded-lg bg-slate-900 hover:bg-zinc-800 text-white text-[11px] font-bold tabular-nums"
                  >
                    +5
                  </button>
                </div>
              } @else {
                <span class="text-[11px] font-semibold text-slate-400">Stock ilimitado</span>
                <button
                  type="button"
                  (click)="store.toggleProductoDisponibilidad(p)"
                  class="px-3 py-1 rounded-lg text-xs font-bold border"
                  [ngClass]="
                    p.disponible
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : 'bg-rose-50 text-rose-700 border-rose-200'
                  "
                >
                  {{ p.disponible ? 'Disponible' : 'Agotado' }}
                </button>
              }
            </div>
          </article>
        }
      </div>
    </div>

    <!-- CREATE / EDIT MODAL -->
    @if (modalOpen()) {
      <div class="fixed inset-0 z-50 flex items-center justify-center p-4">
        <div class="fixed inset-0 bg-slate-900/50 backdrop-blur-[2px]" (click)="closeModal()"></div>
        <div class="relative z-10 w-full max-w-xl bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[92vh] animate-fade-in-up">
          <div class="px-5 py-4 border-b border-slate-200 bg-slate-950 text-white flex items-center justify-between">
            <h3 class="text-sm font-extrabold">
              {{ editingId() ? 'Editar Platillo / Modificadores' : 'Nuevo Platillo del Menú' }}
            </h3>
            <button type="button" (click)="closeModal()" class="w-8 h-8 rounded-lg hover:bg-slate-800 flex items-center justify-center text-slate-300">
              <lucide-icon [img]="icons.X" class="w-4 h-4"></lucide-icon>
            </button>
          </div>

          <div class="p-5 overflow-y-auto space-y-4">
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label class="block text-xs font-semibold text-slate-600 mb-1">Nombre *</label>
                <input type="text" [(ngModel)]="formNombre" placeholder="Ej. Tacos de Arrachera" class="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm" />
              </div>
              <div>
                <label class="block text-xs font-semibold text-slate-600 mb-1">Categoría *</label>
                <select [(ngModel)]="formCategoria" class="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm bg-white">
                  @for (c of defaultCategories; track c) {
                    <option [value]="c">{{ c }}</option>
                  }
                </select>
              </div>
            </div>

            <div>
              <label class="block text-xs font-semibold text-slate-600 mb-1">Descripción</label>
              <textarea [(ngModel)]="formDescripcion" rows="2" placeholder="Ingredientes y presentación..." class="w-full p-3 rounded-xl border border-slate-200 text-sm resize-none"></textarea>
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
              <div>
                <label class="block text-xs font-semibold text-slate-600 mb-1">Precio (MXN) *</label>
                <input type="number" min="1" step="5" [(ngModel)]="formPrecio" class="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm font-bold tabular-nums" />
              </div>
              <label class="flex items-center gap-2 h-10 px-3 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer">
                <input type="checkbox" [(ngModel)]="formControlarStock" class="w-4 h-4 accent-indigo-600" />
                <span class="text-xs font-bold text-slate-700">Controlar porciones</span>
              </label>
              @if (formControlarStock) {
                <div>
                  <label class="block text-xs font-semibold text-slate-600 mb-1">Porciones disponibles</label>
                  <input type="number" min="0" [(ngModel)]="formStock" class="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm font-bold tabular-nums" />
                </div>
              } @else {
                <label class="flex items-center gap-2 h-10 px-3 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer">
                  <input type="checkbox" [(ngModel)]="formDisponible" class="w-4 h-4 accent-emerald-600" />
                  <span class="text-xs font-bold text-slate-700">Disponible</span>
                </label>
              }
            </div>

            <!-- Modificadores / Extras -->
            <div class="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
              <div class="text-xs font-extrabold text-slate-800 flex items-center gap-1.5">
                <lucide-icon [img]="icons.SlidersHorizontal" class="w-4 h-4 text-indigo-600"></lucide-icon>
                Modificadores y Extras (leídos dinámicamente por POS y Voz IA)
              </div>

              <div class="flex flex-wrap gap-1.5">
                @for (m of formMods; track $index) {
                  <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-slate-800">
                    {{ m.nombre }}
                    @if (m.precio_extra > 0) {
                      <span class="text-indigo-700 font-bold tabular-nums">+\${{ m.precio_extra }}</span>
                    }
                    <button type="button" (click)="removeMod($index)" class="text-slate-400 hover:text-rose-600">
                      <lucide-icon [img]="icons.X" class="w-3 h-3"></lucide-icon>
                    </button>
                  </span>
                }
              </div>

              <div class="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  [(ngModel)]="newModNombre"
                  placeholder="Ej. Extra queso, Término medio, Sin cebolla"
                  class="flex-1 min-w-[170px] h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs"
                />
                <input
                  type="number"
                  min="0"
                  step="5"
                  [(ngModel)]="newModPrecio"
                  placeholder="+$0"
                  class="w-24 h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-bold tabular-nums"
                />
                <button
                  type="button"
                  (click)="addMod()"
                  class="h-9 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shrink-0"
                >
                  + Agregar
                </button>
              </div>
            </div>
          </div>

          <div class="p-4 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2">
            <button type="button" (click)="closeModal()" class="tactile-btn px-4 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-bold">
              Cancelar
            </button>
            <button
              type="button"
              [disabled]="saving()"
              (click)="saveProduct()"
              class="tactile-btn px-5 rounded-xl bg-[#18181B] hover:bg-zinc-800 text-white text-xs font-bold disabled:opacity-50"
            >
              {{ saving() ? 'Guardando...' : 'Guardar Platillo' }}
            </button>
          </div>
        </div>
      </div>
    }
  `,
})
export class MenuManagerComponent {
  readonly store = inject(PosStoreService);

  readonly icons = { UtensilsCrossed, Plus, Search, Edit3, Trash2, Boxes, Minus, SlidersHorizontal, X };
  readonly defaultCategories = ['Entradas', 'Platos Fuertes', 'Hamburguesas y Tacos', 'Bebidas', 'Postres', 'Combos'];

  readonly search = signal<string>('');
  readonly selectedCat = signal<string>('Todos');
  readonly modalOpen = signal<boolean>(false);
  readonly editingId = signal<number | null>(null);
  readonly saving = signal<boolean>(false);

  formNombre = '';
  formCategoria = 'Platos Fuertes';
  formDescripcion = '';
  formPrecio = 150;
  formDisponible = true;
  formControlarStock = false;
  formStock = 10;
  formMods: ModificadorItem[] = [];
  newModNombre = '';
  newModPrecio = 0;

  readonly categories = computed(() => {
    const cats = new Set<string>(['Todos']);
    this.store.productos().forEach((p) => cats.add(p.categoria));
    return Array.from(cats);
  });

  readonly filteredProducts = computed(() => {
    const q = this.search().trim().toLowerCase();
    const c = this.selectedCat();
    return this.store.productos().filter((p) => {
      const okCat = c === 'Todos' || p.categoria === c;
      const okQ = !q || p.nombre.toLowerCase().includes(q) || p.categoria.toLowerCase().includes(q);
      return okCat && okQ;
    });
  });

  openCreateModal(): void {
    this.editingId.set(null);
    this.formNombre = '';
    this.formCategoria = 'Platos Fuertes';
    this.formDescripcion = '';
    this.formPrecio = 150;
    this.formDisponible = true;
    this.formControlarStock = false;
    this.formStock = 10;
    this.formMods = [];
    this.modalOpen.set(true);
  }

  openEditModal(p: Producto): void {
    this.editingId.set(p.id);
    this.formNombre = p.nombre;
    this.formCategoria = p.categoria;
    this.formDescripcion = p.descripcion;
    this.formPrecio = p.precio;
    this.formDisponible = p.disponible;
    this.formControlarStock = p.controlar_stock;
    this.formStock = p.stock_disponible ?? 0;
    this.formMods = (p.modificadores || []).map((m) => ({ ...m }));
    this.modalOpen.set(true);
  }

  closeModal(): void {
    this.modalOpen.set(false);
  }

  addMod(): void {
    const n = this.newModNombre.trim();
    if (!n) return;
    this.formMods = [...this.formMods, { nombre: n, precio_extra: Math.max(0, Number(this.newModPrecio) || 0) }];
    this.newModNombre = '';
    this.newModPrecio = 0;
  }

  removeMod(idx: number): void {
    this.formMods = this.formMods.filter((_, i) => i !== idx);
  }

  async saveProduct(): Promise<void> {
    if (!this.formNombre.trim() || !this.formPrecio || this.formPrecio <= 0) {
      this.store.pushToast('Datos incompletos', 'Nombre y precio mayor a $0 son obligatorios.', 'warning');
      return;
    }
    this.saving.set(true);
    try {
      const payload = {
        nombre: this.formNombre.trim(),
        categoria: this.formCategoria,
        descripcion: this.formDescripcion.trim(),
        precio: Number(this.formPrecio),
        disponible: this.formControlarStock ? Number(this.formStock) > 0 : this.formDisponible,
        controlar_stock: this.formControlarStock,
        stock_disponible: this.formControlarStock ? Math.max(0, Number(this.formStock) || 0) : null,
        modificadores: this.formMods,
      };
      const eid = this.editingId();
      if (eid) {
        await this.store.actualizarProducto(eid, payload);
      } else {
        await this.store.crearProducto(payload);
      }
      this.closeModal();
    } catch (err: any) {
      this.store.pushToast('Error al guardar platillo', err?.error?.detail ?? 'Intenta de nuevo.', 'error');
    } finally {
      this.saving.set(false);
    }
  }

  async adjustStock(p: Producto, delta: number): Promise<void> {
    const next = Math.max(0, (p.stock_disponible ?? 0) + delta);
    await this.store.actualizarStockProducto(p.id, true, next);
  }

  async deleteProd(p: Producto): Promise<void> {
    try {
      await this.store.eliminarProducto(p.id);
    } catch (err: any) {
      this.store.pushToast('No se puede eliminar', err?.error?.detail ?? 'El producto tiene historial.', 'warning');
    }
  }
}
