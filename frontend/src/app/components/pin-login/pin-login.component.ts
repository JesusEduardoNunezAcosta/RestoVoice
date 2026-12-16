import { Component, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import {
  Delete,
  KeyRound,
  Lock,
  LucideAngularModule,
  ShieldCheck,
  Sparkles,
  UserCheck,
} from 'lucide-angular';
import { PosStoreService } from '../../services/pos-store.service';

@Component({
  selector: 'app-pin-login',
  standalone: true,
  imports: [CommonModule, LucideAngularModule],
  template: `
    @if (store.pinLockOpen()) {
      <div class="fixed inset-0 z-50 bg-[#0F172A]/95 backdrop-blur-md flex items-center justify-center p-4">
        <div class="w-full max-w-md max-h-[94vh] overflow-y-auto bg-white rounded-3xl shadow-2xl border border-slate-200 animate-fade-in-up">
          <!-- Brand Banner -->
          <div class="px-6 py-5 bg-slate-950 text-white flex items-center justify-between">
            <div class="flex items-center gap-3">
              <div class="w-10 h-10 rounded-xl ai-badge-gradient flex items-center justify-center shadow">
                <lucide-icon [img]="icons.Sparkles" class="w-5 h-5 text-white"></lucide-icon>
              </div>
              <div>
                <h2 class="text-base font-extrabold tracking-tight">Acceso por PIN · RestoVoice</h2>
                <p class="text-xs text-slate-400">Control de roles y auditoría del turno</p>
              </div>
            </div>
            <lucide-icon [img]="icons.Lock" class="w-5 h-5 text-indigo-400"></lucide-icon>
          </div>

          <div class="p-6 space-y-5">
            <!-- PIN Dots -->
            <div class="text-center space-y-2">
              <div class="text-xs font-semibold text-slate-500">Ingresa tu PIN de 4 dígitos</div>
              <div class="flex items-center justify-center gap-3 py-1">
                @for (slot of [0, 1, 2, 3]; track slot) {
                  <div
                    class="w-12 h-12 rounded-2xl border-2 flex items-center justify-center text-xl font-extrabold transition-all"
                    [ngClass]="
                      pin().length > slot
                        ? 'border-indigo-600 bg-indigo-50 text-indigo-700'
                        : 'border-slate-200 bg-slate-50 text-slate-300'
                    "
                  >
                    {{ pin().length > slot ? '•' : '' }}
                  </div>
                }
              </div>
              @if (errorMsg()) {
                <div class="text-xs font-bold text-rose-600">{{ errorMsg() }}</div>
              }
            </div>

            <!-- Tactile Keypad -->
            <div class="grid grid-cols-3 gap-2.5">
              @for (digit of ['1','2','3','4','5','6','7','8','9']; track digit) {
                <button
                  type="button"
                  [disabled]="submitting()"
                  (click)="appendDigit(digit)"
                  class="h-14 rounded-2xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-lg font-extrabold text-slate-900 tabular-nums active:scale-[0.96] transition-transform"
                >
                  {{ digit }}
                </button>
              }
              <button
                type="button"
                (click)="clearPin()"
                class="h-14 rounded-2xl bg-slate-100 hover:bg-slate-200 text-xs font-bold text-slate-600 active:scale-[0.96]"
              >
                Limpiar
              </button>
              <button
                type="button"
                [disabled]="submitting()"
                (click)="appendDigit('0')"
                class="h-14 rounded-2xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-lg font-extrabold text-slate-900 tabular-nums active:scale-[0.96]"
              >
                0
              </button>
              <button
                type="button"
                (click)="backspace()"
                class="h-14 rounded-2xl bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-700 active:scale-[0.96]"
              >
                <lucide-icon [img]="icons.Delete" class="w-5 h-5"></lucide-icon>
              </button>
            </div>

            <!-- Quick Demo Role Chips (1-tap login) -->
            <div class="pt-3 border-t border-slate-100 space-y-2">
              <div class="text-[11px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                <lucide-icon [img]="icons.ShieldCheck" class="w-3.5 h-3.5 text-indigo-500"></lucide-icon>
                Acceso rápido por rol (Demo)
              </div>
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                @for (preset of quickRoles; track preset.pin) {
                  <button
                    type="button"
                    [disabled]="submitting()"
                    (click)="loginImmediate(preset.pin)"
                    class="px-3 py-2 rounded-xl border border-slate-200 hover:border-indigo-400 hover:bg-indigo-50/50 text-left transition-all flex items-center justify-between gap-2"
                  >
                    <div>
                      <div class="text-xs font-bold text-slate-900">{{ preset.label }}</div>
                      <div class="text-[10px] text-slate-500">{{ preset.desc }}</div>
                    </div>
                    <span class="tabular-nums px-2 py-0.5 rounded-md bg-slate-900 text-white text-[10px] font-bold">
                      {{ preset.pin }}
                    </span>
                  </button>
                }
              </div>
            </div>
          </div>
        </div>
      </div>
    }
  `,
})
export class PinLoginComponent {
  readonly store = inject(PosStoreService);

  readonly icons = { Sparkles, Lock, Delete, ShieldCheck, KeyRound, UserCheck };
  readonly pin = signal<string>('');
  readonly errorMsg = signal<string | null>(null);
  readonly submitting = signal<boolean>(false);

  readonly quickRoles = [
    { label: 'Admin', desc: 'Control total (cancela todo)', pin: '1234' },
    { label: 'Cajero', desc: 'Cobra, corte, cancela pend.', pin: '2222' },
    { label: 'Mesero', desc: 'Toma, edita y entrega', pin: '3333' },
    { label: 'Chef / Cocina', desc: 'Solo preparar y marcar lista', pin: '4444' },
  ];

  appendDigit(d: string): void {
    if (this.pin().length >= 4 || this.submitting()) return;
    this.errorMsg.set(null);
    const next = this.pin() + d;
    this.pin.set(next);
    if (next.length === 4) {
      void this.loginImmediate(next);
    }
  }

  backspace(): void {
    this.pin.update((v) => v.slice(0, -1));
    this.errorMsg.set(null);
  }

  clearPin(): void {
    this.pin.set('');
    this.errorMsg.set(null);
  }

  async loginImmediate(code: string): Promise<void> {
    this.submitting.set(true);
    this.errorMsg.set(null);
    this.pin.set(code);
    try {
      await this.store.loginWithPin(code);
      this.pin.set('');
    } catch (err: any) {
      this.errorMsg.set(err?.error?.detail || 'PIN inválido');
      this.pin.set('');
    } finally {
      this.submitting.set(false);
    }
  }
}
