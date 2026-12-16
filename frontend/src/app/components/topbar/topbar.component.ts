import { Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import {
  Bell,
  BellOff,
  Flame,
  Lock,
  LucideAngularModule,
  PhoneIncoming,
  Radio,
  TrendingUp,
  UserCheck,
  Users,
} from 'lucide-angular';
import { PosStoreService } from '../../services/pos-store.service';

@Component({
  selector: 'app-topbar',
  standalone: true,
  imports: [CommonModule, LucideAngularModule],
  template: `
    <header
      class="sticky top-0 z-20 h-16 bg-white/95 backdrop-blur border-b border-[#E2E8F0] px-4 lg:px-6 flex items-center justify-between gap-4 no-print"
    >
      <!-- Left: Voice Agent Live Status -->
      <div class="flex items-center gap-2.5 min-w-0">
        <div
          class="inline-flex items-center gap-2 px-3 py-1.5 rounded-full border text-xs font-semibold shrink-0"
          [class.bg-emerald-50]="store.wsConnected()"
          [class.border-emerald-200]="store.wsConnected()"
          [class.text-emerald-800]="store.wsConnected()"
          [class.bg-amber-50]="!store.wsConnected()"
          [class.border-amber-200]="!store.wsConnected()"
          [class.text-amber-800]="!store.wsConnected()"
        >
          <span class="relative flex h-2.5 w-2.5">
            <span
              class="animate-ping absolute inline-flex h-full w-full rounded-full opacity-75"
              [class.bg-emerald-400]="store.wsConnected()"
              [class.bg-amber-400]="!store.wsConnected()"
            ></span>
            <span
              class="relative inline-flex rounded-full h-2.5 w-2.5"
              [class.bg-emerald-500]="store.wsConnected()"
              [class.bg-amber-500]="!store.wsConnected()"
            ></span>
          </span>
          <span class="hidden md:inline">
            RestoVoice AI ·
            {{ store.wsConnected() ? 'En línea' : 'Reconectando...' }}
          </span>
          <span class="md:hidden">AI Live</span>
        </div>

        <!-- Active Staff Role Pill -->
        @if (store.currentEmpleado(); as emp) {
          <button
            type="button"
            (click)="store.lockScreen()"
            title="Cambiar empleado / Bloquear pantalla (PIN)"
            class="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-slate-100 hover:bg-slate-200 border border-slate-200 text-xs font-bold text-slate-800 transition-colors"
          >
            <lucide-icon [img]="icons.UserCheck" class="w-3.5 h-3.5 text-indigo-600"></lucide-icon>
            <span class="truncate max-w-[130px] hidden sm:inline">{{ emp.nombre }}</span>
            <span class="px-1.5 py-0.5 rounded bg-slate-900 text-white text-[10px] uppercase">
              {{ emp.rol }}
            </span>
            <lucide-icon [img]="icons.Lock" class="w-3 h-3 text-slate-400"></lucide-icon>
          </button>
        }
      </div>

      <!-- Center: Live Shift Metrics -->
      <div class="hidden 2xl:flex items-center gap-2.5">
        <div class="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200/80">
          <lucide-icon [img]="icons.TrendingUp" class="w-4 h-4 text-emerald-600"></lucide-icon>
          <span class="text-xs text-slate-500">Ventas</span>
          <span class="tabular-nums text-sm font-bold text-slate-900">
            {{ store.metricas().ventas_dia | currency : 'MXN' : 'symbol-narrow' : '1.2-2' }}
          </span>
        </div>

        <div class="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200/80">
          <lucide-icon [img]="icons.Flame" class="w-4 h-4 text-amber-500"></lucide-icon>
          <span class="text-xs text-slate-500">Activas</span>
          <span class="tabular-nums text-sm font-bold text-slate-900">
            {{ store.metricas().ordenes_activas }}
          </span>
        </div>

        <div class="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200/80">
          <lucide-icon [img]="icons.Users" class="w-4 h-4 text-rose-500"></lucide-icon>
          <span class="text-xs text-slate-500">Mesas</span>
          <span class="tabular-nums text-sm font-bold text-slate-900">
            {{ store.metricas().mesas_ocupadas }}/{{ store.metricas().total_mesas }}
          </span>
        </div>

        <div class="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-indigo-50/70 border border-indigo-200/80">
          <lucide-icon [img]="icons.Radio" class="w-4 h-4 text-indigo-600"></lucide-icon>
          <span class="text-xs text-indigo-700">Llamadas IA</span>
          <span class="tabular-nums text-sm font-bold text-indigo-900">
            {{ store.metricas().llamadas_ia_hoy }}
          </span>
        </div>
      </div>

      <!-- Right: Sound Toggle & Primary AI Call Simulator CTA -->
      <div class="flex items-center gap-2 shrink-0">
        <button
          type="button"
          (click)="store.soundEnabled.set(!store.soundEnabled())"
          [title]="store.soundEnabled() ? 'Silenciar campana de comanda' : 'Activar campana de comanda'"
          class="w-11 h-11 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 flex items-center justify-center text-slate-600 active:scale-[0.98] transition-transform"
        >
          @if (store.soundEnabled()) {
            <lucide-icon [img]="icons.Bell" class="w-4 h-4"></lucide-icon>
          } @else {
            <lucide-icon [img]="icons.BellOff" class="w-4 h-4 text-slate-400"></lucide-icon>
          }
        </button>

        <button
          type="button"
          (click)="store.simulatorOpen.set(true)"
          class="tactile-btn px-4 rounded-xl ai-badge-gradient text-white text-sm font-semibold flex items-center gap-2 shadow-sm hover:opacity-95"
        >
          <lucide-icon [img]="icons.PhoneIncoming" class="w-4 h-4 animate-pulse"></lucide-icon>
          <span class="hidden sm:inline">Simular Llamada IA</span>
          <span class="sm:hidden">IA</span>
        </button>
      </div>
    </header>
  `,
})
export class TopbarComponent {
  readonly store = inject(PosStoreService);

  readonly icons = {
    TrendingUp,
    Flame,
    Users,
    Radio,
    Bell,
    BellOff,
    PhoneIncoming,
    UserCheck,
    Lock,
  };
}
