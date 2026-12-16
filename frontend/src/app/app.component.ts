import { Component, OnInit, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  LucideAngularModule,
  PhoneForwarded,
  PhoneIncoming,
  X,
} from 'lucide-angular';
import { PosStoreService } from './services/pos-store.service';
import { SidebarComponent } from './components/sidebar/sidebar.component';
import { TopbarComponent } from './components/topbar/topbar.component';
import { PosTerminalComponent } from './components/pos-terminal/pos-terminal.component';
import { KdsBoardComponent } from './components/kds-board/kds-board.component';
import { TablesReservationsComponent } from './components/tables-reservations/tables-reservations.component';
import { CallsLogComponent } from './components/calls-log/calls-log.component';
import { RestaurantSettingsComponent } from './components/restaurant-settings/restaurant-settings.component';
import { AiSimulatorDrawerComponent } from './components/ai-simulator-drawer/ai-simulator-drawer.component';
import { OrderTrackingComponent } from './components/order-tracking/order-tracking.component';
import { PinLoginComponent } from './components/pin-login/pin-login.component';
import { ThermalTicketModalComponent } from './components/thermal-ticket-modal/thermal-ticket-modal.component';
import { SplitBillModalComponent } from './components/split-bill-modal/split-bill-modal.component';
import { EditOrderModalComponent } from './components/edit-order-modal/edit-order-modal.component';
import { MenuManagerComponent } from './components/menu-manager/menu-manager.component';
import { AnalyticsCashCloseComponent } from './components/analytics-cash-close/analytics-cash-close.component';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [
    CommonModule,
    LucideAngularModule,
    SidebarComponent,
    TopbarComponent,
    PosTerminalComponent,
    KdsBoardComponent,
    TablesReservationsComponent,
    CallsLogComponent,
    RestaurantSettingsComponent,
    AiSimulatorDrawerComponent,
    OrderTrackingComponent,
    PinLoginComponent,
    ThermalTicketModalComponent,
    SplitBillModalComponent,
    EditOrderModalComponent,
    MenuManagerComponent,
    AnalyticsCashCloseComponent,
  ],
  template: `
    @if (publicTrackingFolio(); as folio) {
      <!-- PUBLIC CUSTOMER LIVE ORDER TRACKING (No Login Required) -->
      <app-order-tracking [folio]="folio"></app-order-tracking>
    } @else {
      <div class="min-h-screen bg-[#F8FAFC] text-slate-900">
        <!-- Fixed Dark Sidebar -->
        <app-sidebar></app-sidebar>

        <!-- Main Shell -->
        <div
          class="transition-all duration-200 min-h-screen flex flex-col w-full min-w-0"
          [ngClass]="store.sidebarExpanded() ? 'lg:pl-[240px]' : 'lg:pl-[72px]'"
        >
          <app-topbar></app-topbar>

          <!-- Urgent Human Transfer Live Alert Banner -->
          @if (store.alertaTransferenciaActiva(); as alerta) {
            <div class="bg-[#EF4444] text-white px-4 lg:px-6 py-3 flex flex-wrap items-center justify-between gap-3 shadow-md animate-fade-in-up no-print">
              <div class="flex items-center gap-3 min-w-0">
                <div class="w-9 h-9 rounded-xl bg-white/20 flex items-center justify-center shrink-0 animate-pulse">
                  <lucide-icon [img]="icons.PhoneForwarded" class="w-5 h-5 text-white"></lucide-icon>
                </div>
                <div class="min-w-0">
                  <div class="text-sm font-extrabold tracking-tight flex items-center gap-2">
                    <span>{{ alerta.titulo }}</span>
                    <span class="tabular-nums px-2 py-0.5 rounded-md bg-white/20 text-xs font-bold">
                      Línea recepción: {{ alerta.telefono_recepcion }}
                    </span>
                  </div>
                  <div class="text-xs text-rose-50 truncate">
                    {{ alerta.cliente_nombre }} ({{ alerta.telefono }}) · Motivo: {{ alerta.motivo }}
                  </div>
                </div>
              </div>
              <div class="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  (click)="store.activeView.set('llamadas'); store.dismissTransferAlert()"
                  class="px-3 py-1.5 rounded-lg bg-white text-rose-700 text-xs font-bold hover:bg-rose-50"
                >
                  Ver Registro
                </button>
                <button
                  type="button"
                  (click)="store.dismissTransferAlert()"
                  class="w-8 h-8 rounded-lg hover:bg-white/20 flex items-center justify-center"
                >
                  <lucide-icon [img]="icons.X" class="w-4 h-4"></lucide-icon>
                </button>
              </div>
            </div>
          }

          <main class="flex-1">
            @switch (store.activeView()) {
              @case ('pos') {
                <app-pos-terminal></app-pos-terminal>
              }
              @case ('kds') {
                <app-kds-board></app-kds-board>
              }
              @case ('mesas') {
                <app-tables-reservations></app-tables-reservations>
              }
              @case ('analitica') {
                <app-analytics-cash-close></app-analytics-cash-close>
              }
              @case ('menu') {
                <app-menu-manager></app-menu-manager>
              }
              @case ('llamadas') {
                <app-calls-log></app-calls-log>
              }
              @case ('config') {
                <app-restaurant-settings></app-restaurant-settings>
              }
            }
          </main>
        </div>

        <!-- PIN Role Login Screen -->
        <app-pin-login></app-pin-login>

        <!-- Thermal Ticket QR Modal -->
        <app-thermal-ticket-modal></app-thermal-ticket-modal>

        <!-- Split Bill Modal -->
        <app-split-bill-modal></app-split-bill-modal>

        <!-- Edit Order Items Modal (Mesero / Cajero / Admin) -->
        <app-edit-order-modal></app-edit-order-modal>

        <!-- AI Call Simulator Slide-Over Drawer -->
        <app-ai-simulator-drawer></app-ai-simulator-drawer>

        <!-- OpenAI / Vapi / Retell Tools Schema Modal -->
        @if (store.toolsModalOpen()) {
          <div class="fixed inset-0 z-50 flex items-center justify-center p-4 no-print">
            <div
              class="fixed inset-0 bg-slate-900/50 backdrop-blur-[2px]"
              (click)="store.toolsModalOpen.set(false)"
            ></div>
            <div class="relative z-10 w-full max-w-3xl bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[85vh] animate-fade-in-up">
              <div class="px-5 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-950 text-white">
                <div class="flex items-center gap-2.5">
                  <lucide-icon [img]="icons.Code2" class="w-5 h-5 text-indigo-400"></lucide-icon>
                  <div>
                    <h3 class="text-sm font-bold">OpenAI Function Calling / Vapi.ai / Retell AI Schema (12 Tools)</h3>
                    <p class="text-xs text-slate-400">Endpoint en vivo: GET /api/ai/tools-schema</p>
                  </div>
                </div>
                <div class="flex items-center gap-2">
                  <button
                    type="button"
                    (click)="copySchema()"
                    class="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    @if (copied()) {
                      <lucide-icon [img]="icons.Check" class="w-3.5 h-3.5"></lucide-icon>
                      Copiado
                    } @else {
                      <lucide-icon [img]="icons.Copy" class="w-3.5 h-3.5"></lucide-icon>
                      Copiar JSON
                    }
                  </button>
                  <button
                    type="button"
                    (click)="store.toolsModalOpen.set(false)"
                    class="w-9 h-9 rounded-lg hover:bg-slate-800 flex items-center justify-center text-slate-300"
                  >
                    <lucide-icon [img]="icons.X" class="w-4 h-4"></lucide-icon>
                  </button>
                </div>
              </div>
              <pre class="p-5 overflow-auto text-xs font-mono text-slate-200 bg-slate-900 leading-relaxed flex-1">{{ schemaJson() }}</pre>
            </div>
          </div>
        }

        <!-- Floating Real-Time Toast Notifications -->
        <div class="fixed bottom-4 right-3 left-3 sm:left-auto sm:bottom-5 sm:right-5 z-50 flex flex-col gap-2.5 sm:w-full sm:max-w-sm pointer-events-none no-print">
          @for (toast of store.toasts(); track toast.id) {
            <div
              class="pointer-events-auto rounded-2xl p-4 shadow-elevated border flex items-start gap-3 animate-fade-in-up cursor-pointer"
              [ngClass]="toastContainerClass(toast.tipo)"
              (click)="onToastClick(toast.id, toast.referencia)"
            >
              @if (toast.tipo === 'urgent') {
                <div class="w-9 h-9 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
                  <lucide-icon [img]="icons.PhoneForwarded" class="w-4 h-4 text-white animate-pulse"></lucide-icon>
                </div>
              } @else if (toast.tipo === 'ai') {
                <div class="w-9 h-9 rounded-xl ai-badge-gradient flex items-center justify-center shrink-0">
                  <lucide-icon [img]="icons.PhoneIncoming" class="w-4 h-4 text-white animate-pulse"></lucide-icon>
                </div>
              } @else if (toast.tipo === 'success') {
                <lucide-icon [img]="icons.CheckCircle2" class="w-5 h-5 text-emerald-600 shrink-0 mt-0.5"></lucide-icon>
              } @else {
                <lucide-icon
                  [img]="icons.AlertCircle"
                  class="w-5 h-5 shrink-0 mt-0.5"
                  [class.text-amber-500]="toast.tipo === 'warning'"
                  [class.text-rose-500]="toast.tipo === 'error'"
                ></lucide-icon>
              }

              <div class="flex-1 min-w-0">
                <div class="text-sm font-bold leading-snug">{{ toast.titulo }}</div>
                <div
                  class="text-xs mt-0.5 leading-relaxed"
                  [ngClass]="
                    toast.tipo === 'urgent'
                      ? 'text-rose-50'
                      : toast.tipo === 'ai'
                        ? 'text-slate-300'
                        : 'text-slate-500'
                  "
                >
                  {{ toast.mensaje }}
                </div>
              </div>

              <button
                type="button"
                (click)="store.dismissToast(toast.id); $event.stopPropagation()"
                class="p-1 rounded-lg opacity-60 hover:opacity-100"
              >
                <lucide-icon [img]="icons.X" class="w-4 h-4"></lucide-icon>
              </button>
            </div>
          }
        </div>
      </div>
    }
  `,
})
export class AppComponent implements OnInit {
  readonly store = inject(PosStoreService);
  readonly copied = signal<boolean>(false);
  readonly publicTrackingFolio = signal<string | null>(null);

  readonly icons = {
    Code2,
    Copy,
    Check,
    X,
    PhoneForwarded,
    PhoneIncoming,
    CheckCircle2,
    AlertCircle,
  };

  ngOnInit(): void {
    const match = window.location.pathname.match(/^\/seguimiento\/([^/]+)/i);
    if (match && match[1]) {
      this.publicTrackingFolio.set(decodeURIComponent(match[1]));
      return;
    }
    void this.store.init();
  }

  schemaJson(): string {
    return JSON.stringify(this.store.aiToolsSchema() ?? {}, null, 2);
  }

  toastContainerClass(tipo: string): string {
    if (tipo === 'urgent') return 'bg-[#EF4444] text-white border-rose-400';
    if (tipo === 'ai') return 'bg-slate-950 text-white border-indigo-500/40';
    return 'bg-white text-slate-900 border-slate-200';
  }

  async copySchema(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.schemaJson());
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 2000);
    } catch {
      // clipboard fallback
    }
  }

  onToastClick(toastId: string, referencia?: string): void {
    if (referencia) {
      this.store.navigateToReference(referencia);
    }
    this.store.dismissToast(toastId);
  }
}
