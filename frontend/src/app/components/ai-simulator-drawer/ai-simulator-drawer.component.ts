import { Component, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  AlertCircle,
  ArrowUpRight,
  Bot,
  CheckCircle2,
  Cpu,
  LucideAngularModule,
  Mic,
  PhoneCall,
  Send,
  Sparkles,
  User,
  X,
} from 'lucide-angular';
import { PosStoreService } from '../../services/pos-store.service';
import { SimularLlamadaResponse } from '../../models/pos.models';

interface PresetScenario {
  id: string;
  titulo: string;
  subtitulo: string;
  escenario: string;
  prompt: string;
  telefono: string;
}

@Component({
  selector: 'app-ai-simulator-drawer',
  standalone: true,
  imports: [CommonModule, FormsModule, LucideAngularModule],
  template: `
    @if (store.simulatorOpen()) {
      <div class="fixed inset-0 z-50 flex justify-end">
        <!-- Backdrop -->
        <div
          class="fixed inset-0 bg-slate-900/40 backdrop-blur-[2px] transition-opacity"
          (click)="close()"
        ></div>

        <!-- Drawer Panel -->
        <section
          class="relative z-10 w-full max-w-lg bg-white h-full shadow-2xl border-l border-slate-200 flex flex-col animate-slide-in-right"
        >
          <!-- Header -->
          <div class="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-950 text-white">
            <div class="flex items-center gap-3">
              <div class="w-10 h-10 rounded-xl ai-badge-gradient flex items-center justify-center shadow">
                <lucide-icon [img]="icons.PhoneCall" class="w-5 h-5 text-white"></lucide-icon>
              </div>
              <div>
                <h2 class="text-base font-bold tracking-tight flex items-center gap-2">
                  Simulador de Llamada IA
                  <span class="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold rounded-full bg-indigo-500/20 text-indigo-200 border border-indigo-400/30">
                    <span class="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
                    Function Calling Live
                  </span>
                </h2>
                <p class="text-xs text-slate-400">
                  Invoca los endpoints reales de voz y actualiza el POS vía WebSocket
                </p>
              </div>
            </div>
            <button
              type="button"
              (click)="close()"
              class="w-10 h-10 rounded-xl hover:bg-slate-800 flex items-center justify-center text-slate-300"
            >
              <lucide-icon [img]="icons.X" class="w-5 h-5"></lucide-icon>
            </button>
          </div>

          <!-- Body -->
          <div class="flex-1 overflow-y-auto p-5 space-y-5 bg-[#F8FAFC]">
            <!-- One-click Scenarios -->
            <div>
              <div class="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2.5 flex items-center gap-1.5">
                <lucide-icon [img]="icons.Sparkles" class="w-3.5 h-3.5 text-indigo-500"></lucide-icon>
                Escenarios rápidos de demostración (1 clic)
              </div>
              <div class="space-y-2">
                @for (sc of scenarios(); track sc.id) {
                  <button
                    type="button"
                    [disabled]="running()"
                    (click)="runScenario(sc)"
                    class="w-full text-left p-3.5 rounded-xl bg-white border border-slate-200 hover:border-indigo-400 hover:shadow-sm transition-all active:scale-[0.99] disabled:opacity-60"
                  >
                    <div class="flex items-center justify-between gap-2">
                      <span class="text-sm font-semibold text-slate-900">{{ sc.titulo }}</span>
                      <span class="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 shrink-0">
                        Probar
                      </span>
                    </div>
                    <p class="text-xs text-slate-500 mt-1 line-clamp-2">“{{ sc.prompt }}”</p>
                  </button>
                }
              </div>
            </div>

            <!-- Custom Free Prompt -->
            <div class="pos-card rounded-2xl p-4 space-y-3">
              <div class="text-xs font-semibold uppercase tracking-wider text-slate-500">
                O dicta un mensaje libre del cliente
              </div>
              <div>
                <label class="block text-xs font-medium text-slate-600 mb-1">Teléfono entrante</label>
                <input
                  type="text"
                  [(ngModel)]="customPhone"
                  class="w-full h-10 px-3 rounded-lg border border-slate-200 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                  placeholder="+52 55 4821 9034"
                />
              </div>
              <div>
                <label class="block text-xs font-medium text-slate-600 mb-1">¿Qué dice el cliente por teléfono?</label>
                <textarea
                  [(ngModel)]="customPrompt"
                  rows="3"
                  class="w-full p-3 rounded-lg border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 resize-none"
                  placeholder="Ej. Hola, quiero 2 tacos de rib-eye y 2 horchatas a domicilio a nombre de Sofía..."
                ></textarea>
              </div>
              <button
                type="button"
                [disabled]="running() || !customPrompt.trim()"
                (click)="runCustomPrompt()"
                class="tactile-btn w-full rounded-xl bg-[#18181B] hover:bg-zinc-800 text-white text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <lucide-icon [img]="icons.Send" class="w-4 h-4"></lucide-icon>
                <span>{{ running() ? 'Procesando llamada con IA...' : 'Ejecutar Llamada Simulada' }}</span>
              </button>
            </div>

            <!-- Live Call Progress -->
            @if (running()) {
              <div class="pos-card rounded-2xl p-5 border-indigo-200 bg-indigo-50/40 flex items-center gap-4">
                <div class="w-11 h-11 rounded-full ai-badge-gradient flex items-center justify-center shrink-0 animate-pulse">
                  <lucide-icon [img]="icons.Mic" class="w-5 h-5 text-white"></lucide-icon>
                </div>
                <div>
                  <div class="text-sm font-bold text-indigo-950">Llamada telefónica en curso...</div>
                  <div class="text-xs text-indigo-700 mt-0.5">
                    RestoVoice AI está invocando herramientas del backend y emitiendo eventos WebSocket.
                  </div>
                </div>
              </div>
            }

            <!-- Result Transcript & Tools Executed -->
            @if (lastResult(); as res) {
              <div class="pos-card rounded-2xl overflow-hidden animate-fade-in-up">
                <div
                  class="px-4 py-3 border-b flex items-center justify-between gap-2"
                  [class.bg-emerald-50]="res.ok"
                  [class.border-emerald-200]="res.ok"
                  [class.bg-amber-50]="!res.ok"
                  [class.border-amber-200]="!res.ok"
                >
                  <div class="flex items-center gap-2 min-w-0">
                    @if (res.ok) {
                      <lucide-icon [img]="icons.CheckCircle2" class="w-4 h-4 text-emerald-600 shrink-0"></lucide-icon>
                    } @else {
                      <lucide-icon [img]="icons.AlertCircle" class="w-4 h-4 text-amber-600 shrink-0"></lucide-icon>
                    }
                    <span class="text-xs font-bold truncate" [class.text-emerald-900]="res.ok" [class.text-amber-900]="!res.ok">
                      {{ res.intencion }}
                      @if (res.referencia_id) {
                        · {{ res.referencia_id }}
                      }
                    </span>
                  </div>

                  @if (res.referencia_id) {
                    <button
                      type="button"
                      (click)="goToRef(res.referencia_id)"
                      class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-slate-800 hover:bg-slate-50 shrink-0"
                    >
                      Ver en POS
                      <lucide-icon [img]="icons.ArrowUpRight" class="w-3.5 h-3.5"></lucide-icon>
                    </button>
                  }
                </div>

                <!-- Tools pills -->
                <div class="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center gap-1.5">
                  <span class="text-[11px] font-semibold text-slate-500 mr-1">Tools ejecutadas:</span>
                  @for (tool of res.herramientas_usadas; track tool) {
                    <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-100 text-indigo-800 font-mono text-[11px] font-semibold">
                      <lucide-icon [img]="icons.Cpu" class="w-3 h-3"></lucide-icon>
                      {{ tool }}
                    </span>
                  }
                </div>

                <!-- Chat Transcript -->
                <div class="p-4 space-y-3 bg-white max-h-[340px] overflow-y-auto">
                  @for (msg of res.llamada.transcripcion; track $index) {
                    @if (msg.rol === 'tool') {
                      <div class="px-3 py-2 rounded-lg bg-indigo-50/80 border border-indigo-200/80 text-xs text-indigo-900 font-mono flex items-start gap-2">
                        <lucide-icon [img]="icons.Cpu" class="w-3.5 h-3.5 text-indigo-600 mt-0.5 shrink-0"></lucide-icon>
                        <span>{{ msg.texto }}</span>
                      </div>
                    } @else if (msg.rol === 'cliente') {
                      <div class="flex justify-end gap-2">
                        <div class="max-w-[85%] rounded-2xl rounded-tr-sm px-3.5 py-2.5 bg-slate-900 text-white text-xs leading-relaxed">
                          <div class="text-[10px] text-slate-400 mb-0.5 flex items-center justify-end gap-1">
                            Cliente · {{ msg.hora }}
                          </div>
                          {{ msg.texto }}
                        </div>
                        <div class="w-7 h-7 rounded-full bg-slate-200 flex items-center justify-center shrink-0 mt-1">
                          <lucide-icon [img]="icons.User" class="w-3.5 h-3.5 text-slate-700"></lucide-icon>
                        </div>
                      </div>
                    } @else {
                      <div class="flex justify-start gap-2">
                        <div class="w-7 h-7 rounded-full ai-badge-gradient flex items-center justify-center shrink-0 mt-1">
                          <lucide-icon [img]="icons.Bot" class="w-3.5 h-3.5 text-white"></lucide-icon>
                        </div>
                        <div class="max-w-[85%] rounded-2xl rounded-tl-sm px-3.5 py-2.5 bg-slate-100 text-slate-800 text-xs leading-relaxed border border-slate-200/70">
                          <div class="text-[10px] text-indigo-600 font-semibold mb-0.5">
                            RestoVoice AI · {{ msg.hora }}
                          </div>
                          {{ msg.texto }}
                        </div>
                      </div>
                    }
                  }
                </div>
              </div>
            }
          </div>
        </section>
      </div>
    }
  `,
})
export class AiSimulatorDrawerComponent {
  readonly store = inject(PosStoreService);

  readonly icons = {
    PhoneCall,
    X,
    Sparkles,
    Send,
    Mic,
    CheckCircle2,
    AlertCircle,
    ArrowUpRight,
    Cpu,
    User,
    Bot,
  };

  customPhone = '+52 55 4821 9034';
  customPrompt = '';
  readonly running = signal<boolean>(false);
  readonly lastResult = signal<SimularLlamadaResponse | null>(null);

  readonly scenarios = computed<PresetScenario[]>(() => {
    const latestFolio = this.store.ordenes()[0]?.folio ?? 'ORD-101';
    const numOnly = latestFolio.replace('ORD-', '');
    const activeResPhone =
      this.store.reservacionesActivas()[0]?.telefono ?? '+52 55 3910 2284';
    return [
      {
        id: 'cotizar',
        titulo: 'Cotización Previa en Pesos Mexicanos + Cambio Efectivo',
        subtitulo: 'Calcula total exacto hablado MXN, envío y cambio para billete de $500 antes de confirmar',
        escenario: 'cotizar_orden',
        prompt: 'Hola, ¿me puedes cotizar 2 hamburguesas y unas papas trufadas a domicilio? Pago con billete de 500',
        telefono: '+52 55 4821 9034',
      },
      {
        id: 'buscar_menu',
        titulo: 'Búsqueda Inteligente en Menú (Sin Mariscos / < $200)',
        subtitulo: 'Filtra por alergias, dieta o presupuesto máximo devolviendo opciones habladas',
        escenario: 'buscar_menu',
        prompt: 'Tengo alergia a los mariscos, ¿qué tienes sin mariscos de menos de 200 pesos?',
        telefono: '+52 55 4821 9034',
      },
      {
        id: 'tiempo_espera',
        titulo: 'Tiempo de Espera Dinámico según Carga Real de Cocina',
        subtitulo: 'Consulta comandas activas en KDS y horario abierto/cerrado',
        escenario: 'tiempo_espera',
        prompt: '¿Están abiertos ahorita y cuánto tarda un pedido a domicilio?',
        telefono: '+52 55 4821 9034',
      },
      {
        id: 'pickup',
        titulo: 'Pedido Pickup con Cupón BIENVENIDO10 + Upsell',
        subtitulo: 'Valida cupón, descuenta stock, genera tracking SMS y ofrece upsell',
        escenario: 'pedido_pickup',
        prompt: 'Pedir 2 hamburguesas término medio sin cebolla y unas papas trufadas para recoger a nombre de Carlos con cupón BIENVENIDO10 pagando con tarjeta',
        telefono: '+52 55 4821 9034',
      },
      {
        id: 'recurrente',
        titulo: 'Memoria de Cliente Recurrente (Carlos Morales)',
        subtitulo: 'Consulta historial por teléfono y ofrece repetir último pedido',
        escenario: 'cliente_recurrente',
        prompt: 'Hola, quiero repetir lo mismo de siempre de mi último pedido',
        telefono: '+52 55 4412 8890',
      },
      {
        id: 'modificar',
        titulo: 'Modificar Pedido Activo Pendiente por Llamada',
        subtitulo: 'Agrega una horchata y nota a una comanda en estado pendiente',
        escenario: 'modificar_orden',
        prompt: 'Hola, quiero modificar mi orden pendiente y agregar 2 aguas de horchata por favor',
        telefono: '+52 55 4821 9034',
      },
      {
        id: 'reserva',
        titulo: 'Reservar Mesa para 4 Personas (+ WhatsApp)',
        subtitulo: 'Asigna mesa óptima libre y bloquea mapa',
        escenario: 'reservacion',
        prompt: 'Reservar mesa para 4 personas hoy a las 8:00 PM a nombre de Camila Torres',
        telefono: '+52 55 9214 3301',
      },
      {
        id: 'faq',
        titulo: 'FAQ: Horarios, Ubicación y Servicios',
        subtitulo: 'Lee la Base de Conocimiento editable en vivo',
        escenario: 'faq_restaurante',
        prompt: '¿Cuál es su dirección, horarios y cuentan con estacionamiento, terraza y Wi-Fi?',
        telefono: '+52 55 3011 4520',
      },
      {
        id: 'cancel_res',
        titulo: 'Cancelar Reservación por Teléfono',
        subtitulo: 'Libera la mesa a Libre + WS + WhatsApp',
        escenario: 'cancelar_reservacion',
        prompt: 'Hola, necesito cancelar mi reservación de hoy por favor',
        telefono: activeResPhone,
      },
      {
        id: 'transfer',
        titulo: 'Transferir a Humano (Alerta Recepción)',
        subtitulo: 'Emite alerta urgente en POS y devuelve línea directa',
        escenario: 'transferir_humano',
        prompt: 'Quiero hablar con el gerente o recepción para cotizar un evento privado de 35 personas',
        telefono: '+52 55 7711 2233',
      },
      {
        id: 'status',
        titulo: `Consultar Estado de Orden #${numOnly}`,
        subtitulo: 'Lee el estado real en cocina',
        escenario: 'consultar_orden',
        prompt: `Hola, quiero consultar el estado de mi orden #${numOnly}`,
        telefono: '+52 55 4412 8890',
      },
      {
        id: 'agotado',
        titulo: 'Validación de Platillo Agotado (Rib-Eye)',
        subtitulo: 'Demuestra bloqueo automático en API IA',
        escenario: 'pedido_pickup',
        prompt: 'Quiero pedir un Rib-Eye a la parrilla para recoger a nombre de Héctor',
        telefono: '+52 55 6120 7788',
      },
      {
        id: 'troll',
        titulo: 'Filtro Anti-Troll / Albur (Elver Galarga)',
        subtitulo: 'Rechaza la orden sin bloquear el teléfono',
        escenario: 'pedido_pickup',
        prompt: 'Quiero pedir 2 hamburguesas para recoger a nombre de Elver Galarga',
        telefono: '+52 55 4821 9034',
      },
    ];
  });

  close(): void {
    this.store.simulatorOpen.set(false);
  }

  async runScenario(sc: PresetScenario): Promise<void> {
    this.customPhone = sc.telefono;
    this.customPrompt = sc.prompt;
    await this.executeSimulation(sc.prompt, sc.telefono, sc.escenario);
  }

  async runCustomPrompt(): Promise<void> {
    if (!this.customPrompt.trim()) return;
    await this.executeSimulation(this.customPrompt.trim(), this.customPhone.trim() || '+52 55 4821 9034', 'libre');
  }

  private async executeSimulation(prompt: string, telefono: string, escenario: string): Promise<void> {
    this.running.set(true);
    try {
      const result = await this.store.simularLlamadaIA(prompt, telefono, escenario);
      this.lastResult.set(result);
    } catch {
      this.store.pushToast('Error al simular llamada', 'No se pudo completar la llamada con el servidor.', 'error');
    } finally {
      this.running.set(false);
    }
  }

  goToRef(refId?: string | null): void {
    this.store.navigateToReference(refId);
    this.close();
  }
}
