import { Component, computed, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import {
  BarChart3,
  ChefHat,
  Code2,
  LayoutGrid,
  LucideAngularModule,
  PanelLeftClose,
  PanelLeftOpen,
  PhoneCall,
  Settings,
  ShoppingBag,
  Sparkles,
  UtensilsCrossed,
  X,
} from 'lucide-angular';
import { PosStoreService } from '../../services/pos-store.service';
import { ActiveView } from '../../models/pos.models';

@Component({
  selector: 'app-sidebar',
  standalone: true,
  imports: [CommonModule, LucideAngularModule],
  template: `
    <!-- Mobile/Tablet Drawer Backdrop (< lg) -->
    @if (store.mobileMenuOpen()) {
      <div
        class="fixed inset-0 z-40 bg-slate-950/60 backdrop-blur-[2px] lg:hidden no-print"
        (click)="store.mobileMenuOpen.set(false)"
      ></div>
    }

    <aside
      class="fixed inset-y-0 left-0 z-50 lg:z-30 flex flex-col bg-[#0F172A] text-slate-200 border-r border-slate-800/80 transition-all duration-200 select-none no-print"
      [ngClass]="[
        store.mobileMenuOpen() ? 'translate-x-0 w-[260px]' : '-translate-x-full lg:translate-x-0',
        store.sidebarExpanded() ? 'lg:w-[240px]' : 'lg:w-[72px]'
      ]"
    >
      <!-- Brand Header -->
      <div class="h-16 flex items-center justify-between px-4 border-b border-slate-800/80 shrink-0">
        <div class="flex items-center gap-3 overflow-hidden">
          <div class="w-9 h-9 rounded-xl ai-badge-gradient flex items-center justify-center shrink-0 shadow-sm">
            <lucide-icon [img]="icons.Sparkles" class="w-5 h-5 text-white"></lucide-icon>
          </div>
          @if (showLabels()) {
            <div class="leading-tight truncate">
              <div class="font-bold text-white tracking-tight text-[15px]">RestoVoice</div>
              <div class="text-[11px] font-medium text-indigo-300/90">AI + POS v2.0</div>
            </div>
          }
        </div>

        <!-- Close button on Mobile/Tablet -->
        <button
          type="button"
          (click)="store.mobileMenuOpen.set(false)"
          class="lg:hidden w-9 h-9 rounded-xl hover:bg-slate-800 flex items-center justify-center text-slate-300 shrink-0"
          aria-label="Cerrar menú"
        >
          <lucide-icon [img]="icons.X" class="w-5 h-5"></lucide-icon>
        </button>
      </div>

      <!-- Role-Filtered Navigation -->
      <nav class="flex-1 py-4 px-2.5 space-y-1.5 overflow-y-auto">
        @for (item of visibleNavItems(); track item.id) {
          <button
            type="button"
            (click)="selectView(item.id)"
            [title]="item.label"
            class="w-full min-h-[48px] flex items-center gap-3 px-3 rounded-xl text-sm font-medium transition-all duration-100 active:scale-[0.98]"
            [ngClass]="[
              store.activeView() === item.id
                ? 'bg-slate-800 text-white shadow-sm'
                : 'text-slate-400 hover:bg-slate-800/60 hover:text-slate-100',
              !showLabels() ? 'lg:justify-center' : ''
            ]"
          >
            <lucide-icon [img]="item.icon" class="w-5 h-5 shrink-0"></lucide-icon>
            @if (showLabels()) {
              <span class="flex-1 text-left truncate">{{ item.label }}</span>
              @if (item.id === 'kds' && store.ordenesActivas().length > 0) {
                <span
                  class="tabular-nums px-2 py-0.5 text-xs font-semibold rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30 shrink-0"
                >
                  {{ store.ordenesActivas().length }}
                </span>
              }
              @if (item.id === 'mesas') {
                <span
                  class="tabular-nums px-2 py-0.5 text-xs font-semibold rounded-full bg-slate-700 text-slate-200 shrink-0"
                >
                  {{ store.metricas().mesas_ocupadas }}/{{ store.metricas().total_mesas }}
                </span>
              }
              @if (item.id === 'llamadas' && store.llamadas().length > 0) {
                <span
                  class="tabular-nums px-2 py-0.5 text-xs font-semibold rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 shrink-0"
                >
                  {{ store.llamadas().length }}
                </span>
              }
            }
          </button>
        }
      </nav>

      <!-- Bottom Tools & Desktop Collapse Toggle -->
      <div class="p-2.5 border-t border-slate-800/80 space-y-1.5 shrink-0">
        @if (store.currentPermisos().puede_config || store.currentPermisos().puede_llamadas) {
          <button
            type="button"
            (click)="openToolsSchema()"
            title="Ver JSON Schema OpenAI / Vapi / Retell (12 Tools)"
            class="w-full min-h-[44px] flex items-center gap-3 px-3 rounded-xl text-xs font-medium text-indigo-300 hover:bg-indigo-500/10 transition-all active:scale-[0.98]"
            [ngClass]="!showLabels() ? 'lg:justify-center' : ''"
          >
            <lucide-icon [img]="icons.Code2" class="w-4 h-4 shrink-0"></lucide-icon>
            @if (showLabels()) {
              <span class="truncate">API Tools (12)</span>
            }
          </button>
        }

        <button
          type="button"
          (click)="store.sidebarExpanded.set(!store.sidebarExpanded())"
          [title]="store.sidebarExpanded() ? 'Colapsar barra' : 'Expandir barra'"
          class="hidden lg:flex w-full min-h-[44px] items-center gap-3 px-3 rounded-xl text-xs font-medium text-slate-400 hover:bg-slate-800/70 hover:text-slate-200 transition-all active:scale-[0.98]"
          [class.justify-center]="!store.sidebarExpanded()"
        >
          @if (store.sidebarExpanded()) {
            <lucide-icon [img]="icons.PanelLeftClose" class="w-4 h-4 shrink-0"></lucide-icon>
            <span>Colapsar menú</span>
          } @else {
            <lucide-icon [img]="icons.PanelLeftOpen" class="w-4 h-4 shrink-0"></lucide-icon>
          }
        </button>
      </div>
    </aside>
  `,
})
export class SidebarComponent {
  readonly store = inject(PosStoreService);

  readonly icons = {
    Sparkles,
    Code2,
    PanelLeftClose,
    PanelLeftOpen,
    X,
  };

  readonly navItems: Array<{ id: ActiveView; label: string; icon: typeof ShoppingBag }> = [
    { id: 'pos', label: 'Terminal POS', icon: ShoppingBag },
    { id: 'kds', label: 'Monitor Cocina', icon: ChefHat },
    { id: 'mesas', label: 'Mesas y Reservas', icon: LayoutGrid },
    { id: 'analitica', label: 'Analítica y Corte', icon: BarChart3 },
    { id: 'menu', label: 'Menú y Stock', icon: UtensilsCrossed },
    { id: 'llamadas', label: 'Llamadas IA', icon: PhoneCall },
    { id: 'config', label: 'Configuración', icon: Settings },
  ];

  readonly visibleNavItems = computed(() =>
    this.navItems.filter((item) => this.store.canAccessView(item.id))
  );

  showLabels(): boolean {
    return this.store.sidebarExpanded() || this.store.mobileMenuOpen();
  }

  selectView(view: ActiveView): void {
    this.store.activeView.set(view);
    this.store.mobileMenuOpen.set(false);
  }

  openToolsSchema(): void {
    this.store.toolsModalOpen.set(true);
    this.store.mobileMenuOpen.set(false);
  }
}
