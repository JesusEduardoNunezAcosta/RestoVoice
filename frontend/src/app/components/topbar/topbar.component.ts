import { Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import {
  Bell,
  BellOff,
  Flame,
  LucideAngularModule,
  PhoneIncoming,
  Radio,
  TrendingUp,
  Users,
} from 'lucide-angular';
import { PosStoreService } from '../../services/pos-store.service';

@Component({
  selector: 'app-topbar',
  standalone: true,
  imports: [CommonModule, LucideAngularModule],
  template: `
    <header
      class="sticky top-0 z-20 h-16 bg-white/95 backdrop-blur border-b border-[#E2E8F0] px-4 lg:px-6 flex items-center justify-between gap-4"
    >
      <!-- Left: Voice Agent Live Status -->
      <div class="flex items-center gap-3 min-w-0">
        <div
          class="inline-flex items-center gap-2.5 px-3 py-1.5 rounded-full border text-xs font-semibold shrink-0"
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
          <span class="hidden sm:inline">
            RestoVoice AI ·
            {{ store.wsConnected() ? 'En línea • Escuchando llamadas' : 'Reconectando WebSocket...' }}
          </span>
          <span class="sm:hidden">RestoVoice AI</span>
        </div>
      </div>

      <!-- Center: Live Shift Metrics -->
      <div class="hidden xl:flex items-center gap-3">
        <div class="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200/80">
          <lucide-icon [img]="icons.TrendingUp" class="w-4 h-4 text-emerald-600"></lucide-icon>
          <span class="text-xs text-slate-500">Ventas hoy</span>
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
      <div class="flex items-center gap-2.5 shrink-0">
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
          <span>Simular Llamada IA</span>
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
  };
}
