import { Component, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import {
  ArrowUpRight,
  Bot,
  Clock,
  Code2,
  Cpu,
  LucideAngularModule,
  MessageCircle,
  PhoneCall,
  PhoneForwarded,
  PhoneIncoming,
  Sparkles,
  User,
  Volume2,
} from 'lucide-angular';
import { PosStoreService } from '../../services/pos-store.service';
import { RegistroLlamada } from '../../models/pos.models';

@Component({
  selector: 'app-calls-log',
  standalone: true,
  imports: [CommonModule, LucideAngularModule],
  template: `
    <div class="p-4 lg:p-6 max-w-[1600px] mx-auto space-y-5">
      <!-- Header -->
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 class="text-xl font-extrabold text-slate-900 tracking-tight flex items-center gap-2.5">
            <lucide-icon [img]="icons.PhoneCall" class="w-6 h-6 text-indigo-600"></lucide-icon>
            Registro de Llamadas IA y Transcripciones
          </h1>
          <p class="text-xs text-slate-500 mt-0.5">
            Auditoría en vivo de llamadas atendidas por RestoVoice AI, herramientas ejecutadas y órdenes vinculadas
          </p>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <button
            type="button"
            (click)="store.toolsModalOpen.set(true)"
            class="min-h-[42px] px-3.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 flex items-center gap-2 active:scale-[0.98]"
          >
            <lucide-icon [img]="icons.Code2" class="w-4 h-4 text-indigo-600 shrink-0"></lucide-icon>
            <span>Function Calling Schema</span>
          </button>
          <button
            type="button"
            (click)="store.simulatorOpen.set(true)"
            class="min-h-[42px] px-3.5 rounded-xl ai-badge-gradient text-white text-xs font-semibold flex items-center gap-2 active:scale-[0.98]"
          >
            <lucide-icon [img]="icons.PhoneIncoming" class="w-4 h-4 shrink-0"></lucide-icon>
            <span>Nueva Simulación</span>
          </button>
        </div>
      </div>

      <!-- Master-Detail Layout -->
      <div class="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <!-- Call List (5 cols) -->
        <div class="lg:col-span-5 pos-card rounded-2xl overflow-hidden">
          <div class="px-4 py-3 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between">
            <span class="text-xs font-bold uppercase tracking-wider text-slate-500">
              Historial ({{ store.llamadas().length }})
            </span>
            <span class="inline-flex items-center gap-1.5 text-[11px] font-semibold text-indigo-700">
              <span class="w-2 h-2 rounded-full bg-indigo-500 animate-pulse"></span>
              Tiempo real
            </span>
          </div>

          <div class="divide-y divide-slate-100 max-h-[calc(100vh-230px)] overflow-y-auto">
            @for (ll of store.llamadas(); track ll.id) {
              <button
                type="button"
                (click)="selectedCallId.set(ll.id)"
                class="w-full text-left p-4 transition-colors hover:bg-slate-50 space-y-2"
                [ngClass]="activeCall()?.id === ll.id ? 'bg-indigo-50/60 border-l-4 border-l-indigo-600' : ''"
              >
                <div class="flex items-center justify-between gap-2">
                  <span class="tabular-nums text-sm font-bold text-slate-900">{{ ll.telefono }}</span>
                  <span class="tabular-nums text-[11px] text-slate-400">
                    {{ ll.created_at | date : 'dd/MM HH:mm' }}
                  </span>
                </div>

                <div class="flex flex-wrap items-center justify-between gap-2">
                  <div class="flex flex-wrap items-center gap-1.5">
                    <span
                      class="px-2.5 py-0.5 rounded-full text-[11px] font-bold"
                      [ngClass]="intentBadgeClass(ll.intencion)"
                    >
                      {{ ll.intencion }}
                    </span>
                    @if (ll.sentimiento) {
                      <span
                        class="px-2 py-0.5 rounded-full text-[10px] font-bold capitalize border"
                        [ngClass]="sentimentBadgeClass(ll.sentimiento)"
                      >
                        {{ ll.sentimiento }}
                      </span>
                    }
                  </div>

                  <span class="tabular-nums text-xs text-slate-500 inline-flex items-center gap-1">
                    <lucide-icon [img]="icons.Clock" class="w-3 h-3"></lucide-icon>
                    {{ formatDuration(ll.duracion_segundos) }}
                  </span>
                </div>

                <div class="flex flex-wrap items-center gap-1.5 pt-0.5">
                  @if (ll.whatsapp_enviado) {
                    <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold">
                      <lucide-icon [img]="icons.MessageCircle" class="w-2.5 h-2.5"></lucide-icon>
                      WhatsApp Enviado
                    </span>
                  }
                  @if (ll.escalada_humano) {
                    <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-bold">
                      <lucide-icon [img]="icons.PhoneForwarded" class="w-2.5 h-2.5"></lucide-icon>
                      Escalada a Recepción
                    </span>
                  }
                  @for (tool of ll.herramientas_usadas; track tool) {
                    <span class="px-2 py-0.5 rounded bg-slate-100 text-slate-600 font-mono text-[10px] font-semibold">
                      {{ tool }}
                    </span>
                  }
                  @if (ll.referencia_id) {
                    <span class="ml-auto tabular-nums text-[11px] font-bold text-indigo-700">
                      {{ ll.referencia_id }}
                    </span>
                  }
                </div>
              </button>
            }
          </div>
        </div>

        <!-- Transcript Detail (7 cols) -->
        <div class="lg:col-span-7 pos-card rounded-2xl overflow-hidden">
          @if (activeCall(); as call) {
            <div class="px-5 py-4 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div class="flex flex-wrap items-center gap-2">
                  <span class="tabular-nums text-base font-extrabold text-slate-900">{{ call.telefono }}</span>
                  <span class="px-2.5 py-0.5 rounded-full text-[11px] font-bold" [ngClass]="intentBadgeClass(call.intencion)">
                    {{ call.intencion }}
                  </span>
                  @if (call.whatsapp_enviado) {
                    <span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-bold">
                      <lucide-icon [img]="icons.MessageCircle" class="w-3 h-3"></lucide-icon>
                      WhatsApp Enviado
                    </span>
                  }
                  @if (call.escalada_humano) {
                    <span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-[11px] font-bold">
                      <lucide-icon [img]="icons.PhoneForwarded" class="w-3 h-3"></lucide-icon>
                      Transferida a Recepción
                    </span>
                  }
                </div>
                <div class="text-xs text-slate-500 mt-0.5 tabular-nums">
                  {{ call.created_at | date : 'dd/MM/yyyy · HH:mm:ss' }} · Duración {{ formatDuration(call.duracion_segundos) }}
                </div>
              </div>

              @if (call.referencia_id) {
                <button
                  type="button"
                  (click)="store.navigateToReference(call.referencia_id)"
                  class="min-h-[42px] px-3.5 rounded-xl bg-[#18181B] hover:bg-zinc-800 text-white text-xs font-bold inline-flex items-center gap-1.5 active:scale-[0.98]"
                >
                  Abrir {{ call.referencia_id }}
                  <lucide-icon [img]="icons.ArrowUpRight" class="w-3.5 h-3.5"></lucide-icon>
                </button>
              }
            </div>

            <!-- Tools Bar -->
            <div class="px-5 py-2.5 bg-white border-b border-slate-100 flex flex-wrap items-center gap-2">
              <span class="text-xs font-semibold text-slate-500">Herramientas invocadas:</span>
              @for (tool of call.herramientas_usadas; track tool) {
                <span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-800 border border-indigo-200/70 font-mono text-xs font-semibold">
                  <lucide-icon [img]="icons.Cpu" class="w-3.5 h-3.5"></lucide-icon>
                  {{ tool }}
                </span>
              }
            </div>

            <!-- Post-Call AI Summary, Sentiment & Audio Recording -->
            @if (call.resumen_llamada || call.sentimiento || call.grabacion_url) {
              <div class="px-5 py-3.5 bg-indigo-50/40 border-b border-slate-200 space-y-2.5">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <span class="inline-flex items-center gap-1.5 text-xs font-extrabold text-indigo-950">
                    <lucide-icon [img]="icons.Sparkles" class="w-3.5 h-3.5 text-indigo-600"></lucide-icon>
                    Análisis Post-Llamada Vapi.ai
                  </span>
                  <div class="flex flex-wrap items-center gap-1.5">
                    @if (call.sentimiento) {
                      <span
                        class="px-2.5 py-0.5 rounded-full text-[11px] font-bold capitalize border"
                        [ngClass]="sentimentBadgeClass(call.sentimiento)"
                      >
                        Sentimiento: {{ call.sentimiento }}
                      </span>
                    }
                    @if (call.motivo_fin) {
                      <span class="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-[10px] font-mono text-slate-600">
                        {{ call.motivo_fin }}
                      </span>
                    }
                  </div>
                </div>

                @if (call.resumen_llamada) {
                  <p class="text-xs text-slate-700 leading-relaxed bg-white/90 rounded-xl px-3 py-2 border border-indigo-100">
                    {{ call.resumen_llamada }}
                  </p>
                }

                @if (call.grabacion_url || call.vapi_call_id) {
                  <div class="space-y-1.5 pt-0.5">
                    <div class="flex flex-wrap items-center gap-2.5">
                      <span class="inline-flex items-center gap-1 text-[11px] font-bold text-slate-700">
                        <lucide-icon [img]="icons.Volume2" class="w-3.5 h-3.5 text-indigo-600"></lucide-icon>
                        Grabación:
                      </span>
                      <audio
                        controls
                        preload="none"
                        [src]="audioProxyUrl(call)"
                        (error)="onAudioError(call.id)"
                        (loadedmetadata)="clearAudioError(call.id)"
                        class="h-8 flex-1 min-w-[200px] max-w-md"
                      ></audio>
                      <a
                        [href]="audioProxyUrl(call)"
                        target="_blank"
                        rel="noopener noreferrer"
                        class="text-[11px] font-bold text-indigo-700 hover:underline inline-flex items-center gap-1"
                      >
                        Abrir audio
                        <lucide-icon [img]="icons.ArrowUpRight" class="w-3 h-3"></lucide-icon>
                      </a>
                    </div>
                    @if (audioErrorCallId() === call.id) {
                      <div class="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                        El audio privado de Vapi no pudo cargarse todavía. Verifica que <code class="font-mono font-bold">VAPI_API_KEY</code> esté configurada en las variables de entorno de Render para descargarlo automáticamente.
                      </div>
                    }
                  </div>
                }
              </div>
            }

            <!-- Chat Transcript -->
            <div class="p-5 space-y-3.5 bg-[#F8FAFC] max-h-[calc(100vh-300px)] overflow-y-auto">
              @for (msg of call.transcripcion; track $index) {
                @if (msg.rol === 'tool') {
                  <div class="mx-auto max-w-xl px-3.5 py-2.5 rounded-xl bg-indigo-50 border border-indigo-200 text-xs text-indigo-950 font-mono flex items-start gap-2">
                    <lucide-icon [img]="icons.Cpu" class="w-4 h-4 text-indigo-600 mt-0.5 shrink-0"></lucide-icon>
                    <div>
                      <div class="font-bold text-indigo-700 text-[11px] uppercase">{{ msg.tool_name ?? 'tool_call' }}</div>
                      <div class="mt-0.5">{{ msg.texto }}</div>
                    </div>
                  </div>
                } @else if (msg.rol === 'cliente') {
                  <div class="flex justify-end gap-2.5">
                    <div class="max-w-[80%] rounded-2xl rounded-tr-sm px-4 py-3 bg-[#18181B] text-white text-sm leading-relaxed shadow-sm">
                      <div class="text-[11px] text-zinc-400 mb-1 flex items-center justify-end gap-1.5">
                        Cliente · <span class="tabular-nums">{{ msg.hora }}</span>
                      </div>
                      {{ msg.texto }}
                    </div>
                    <div class="w-8 h-8 rounded-full bg-slate-200 flex items-center justify-center shrink-0 mt-1">
                      <lucide-icon [img]="icons.User" class="w-4 h-4 text-slate-700"></lucide-icon>
                    </div>
                  </div>
                } @else {
                  <div class="flex justify-start gap-2.5">
                    <div class="w-8 h-8 rounded-full ai-badge-gradient flex items-center justify-center shrink-0 mt-1 shadow-sm">
                      <lucide-icon [img]="icons.Bot" class="w-4 h-4 text-white"></lucide-icon>
                    </div>
                    <div class="max-w-[80%] rounded-2xl rounded-tl-sm px-4 py-3 bg-white text-slate-800 text-sm leading-relaxed border border-slate-200 shadow-card">
                      <div class="text-[11px] text-indigo-600 font-bold mb-1 flex items-center gap-1.5">
                        RestoVoice AI · <span class="tabular-nums text-slate-400 font-normal">{{ msg.hora }}</span>
                      </div>
                      {{ msg.texto }}
                    </div>
                  </div>
                }
              }
            </div>
          } @else {
            <div class="p-12 text-center text-sm text-slate-400">
              Selecciona una llamada para inspeccionar su transcripción completa.
            </div>
          }
        </div>
      </div>
    </div>
  `,
})
export class CallsLogComponent {
  readonly store = inject(PosStoreService);

  readonly icons = {
    PhoneCall,
    PhoneIncoming,
    Code2,
    Clock,
    Cpu,
    ArrowUpRight,
    Bot,
    User,
    MessageCircle,
    PhoneForwarded,
    Sparkles,
    Volume2,
  };

  readonly selectedCallId = signal<number | null>(null);
  readonly audioErrorCallId = signal<number | null>(null);

  audioProxyUrl(call: RegistroLlamada): string {
    return `/api/llamadas/${call.id}/audio`;
  }

  onAudioError(callId: number): void {
    this.audioErrorCallId.set(callId);
  }

  clearAudioError(callId: number): void {
    if (this.audioErrorCallId() === callId) {
      this.audioErrorCallId.set(null);
    }
  }

  readonly activeCall = computed<RegistroLlamada | null>(() => {
    const list = this.store.llamadas();
    if (list.length === 0) return null;
    const id = this.selectedCallId();
    return list.find((c) => c.id === id) ?? list[0];
  });

  formatDuration(seconds: number): string {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  intentBadgeClass(intencion: string): string {
    const lower = intencion.toLowerCase();
    if (lower.includes('transfer')) return 'bg-rose-100 text-rose-800';
    if (lower.includes('cancel')) return 'bg-rose-50 text-rose-700';
    if (lower.includes('reserv') || lower.includes('reagend')) return 'bg-amber-100 text-amber-800';
    if (lower.includes('pedido') || lower.includes('cotiz')) return 'bg-indigo-100 text-indigo-800';
    return 'bg-emerald-100 text-emerald-800';
  }

  sentimentBadgeClass(sentimiento: string): string {
    const s = sentimiento.toLowerCase();
    if (s.includes('positiv')) return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    if (s.includes('negativ')) return 'bg-rose-50 text-rose-700 border-rose-200';
    return 'bg-slate-100 text-slate-700 border-slate-200';
  }
}
