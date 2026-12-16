import { Component, effect, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import QRCode from 'qrcode';
import {
  ExternalLink,
  LucideAngularModule,
  Printer,
  QrCode,
  Receipt,
  X,
} from 'lucide-angular';
import { PosStoreService } from '../../services/pos-store.service';

@Component({
  selector: 'app-thermal-ticket-modal',
  standalone: true,
  imports: [CommonModule, LucideAngularModule],
  template: `
    @if (store.thermalTicketOrder(); as ord) {
      <div class="fixed inset-0 z-50 flex items-center justify-center p-4">
        <div class="fixed inset-0 bg-slate-900/60 backdrop-blur-[2px] no-print" (click)="close()"></div>

        <div class="relative z-10 w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[92vh] animate-fade-in-up">
          <!-- Controls Bar (no-print) -->
          <div class="px-4 py-3 border-b border-slate-200 bg-slate-950 text-white flex items-center justify-between gap-2 no-print">
            <div class="flex items-center gap-2">
              <lucide-icon [img]="icons.Receipt" class="w-4 h-4 text-indigo-400"></lucide-icon>
              <span class="text-sm font-bold">Ticket Térmico · {{ ord.folio }}</span>
            </div>
            <div class="flex items-center gap-1.5">
              <button
                type="button"
                (click)="paperWidth.set('58mm')"
                class="px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors"
                [ngClass]="paperWidth() === '58mm' ? 'bg-indigo-600 text-white' : 'bg-slate-800 text-slate-300'"
              >
                58mm
              </button>
              <button
                type="button"
                (click)="paperWidth.set('80mm')"
                class="px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors"
                [ngClass]="paperWidth() === '80mm' ? 'bg-indigo-600 text-white' : 'bg-slate-800 text-slate-300'"
              >
                80mm
              </button>
              <button type="button" (click)="close()" class="w-8 h-8 rounded-lg hover:bg-slate-800 flex items-center justify-center text-slate-300 ml-1">
                <lucide-icon [img]="icons.X" class="w-4 h-4"></lucide-icon>
              </button>
            </div>
          </div>

          <!-- Printable Thermal Receipt Preview -->
          <div class="flex-1 overflow-y-auto p-5 bg-slate-100 flex justify-center">
            <div
              class="print-area bg-white text-slate-950 font-mono text-[11px] leading-snug shadow-md border border-slate-200 p-4 transition-all"
              [style.width]="paperWidth() === '58mm' ? '230px' : '310px'"
            >
              <!-- Header -->
              <div class="text-center border-b border-dashed border-slate-400 pb-2.5 space-y-0.5">
                <div class="text-sm font-extrabold uppercase tracking-tight">
                  {{ store.configuracion()?.nombre_restaurante || 'RestoVoice Bistro & Grill' }}
                </div>
                <div class="text-[10px] text-slate-600">
                  {{ store.configuracion()?.direccion_completa }}
                </div>
                <div class="text-[10px] text-slate-600 tabular-nums">
                  Tel: {{ store.configuracion()?.telefono_recepcion }}
                </div>
              </div>

              <!-- Meta -->
              <div class="py-2 border-b border-dashed border-slate-400 space-y-0.5 text-[10px]">
                <div class="flex justify-between">
                  <span>FOLIO:</span>
                  <strong class="tabular-nums">{{ ord.folio }}</strong>
                </div>
                <div class="flex justify-between">
                  <span>FECHA:</span>
                  <span class="tabular-nums">{{ ord.created_at | date : 'dd/MM/yyyy HH:mm' }}</span>
                </div>
                <div class="flex justify-between">
                  <span>CLIENTE:</span>
                  <span class="truncate max-w-[140px]">{{ ord.cliente_nombre }}</span>
                </div>
                <div class="flex justify-between">
                  <span>MODALIDAD:</span>
                  <span>
                    {{ ord.tipo === 'mesa' ? 'Mesa ' + ord.mesa_numero : store.formatTipo(ord.tipo) }}
                  </span>
                </div>
                @if (ord.empleado_nombre) {
                  <div class="flex justify-between">
                    <span>ATENDIÓ:</span>
                    <span class="truncate max-w-[140px]">{{ ord.empleado_nombre }}</span>
                  </div>
                }
              </div>

              <!-- Items -->
              <div class="py-2 border-b border-dashed border-slate-400 space-y-1.5">
                <div class="flex justify-between font-bold text-[10px] border-b border-slate-200 pb-1">
                  <span>CANT / PLATILLO</span>
                  <span>IMPORTE</span>
                </div>
                @for (d of ord.detalles; track d.id) {
                  <div>
                    <div class="flex justify-between gap-2">
                      <span>{{ d.cantidad }}x {{ d.producto_nombre }}</span>
                      <span class="tabular-nums shrink-0">\${{ d.subtotal.toFixed(2) }}</span>
                    </div>
                    @if (d.modificadores && d.modificadores.length > 0) {
                      <div class="text-[9px] text-slate-600 pl-3">
                        @for (m of d.modificadores; track m.nombre) {
                          <div>+ {{ m.nombre }} {{ m.precio_extra > 0 ? '(+$' + m.precio_extra + ')' : '' }}</div>
                        }
                      </div>
                    }
                    @if (d.notas) {
                      <div class="text-[9px] text-slate-600 pl-3 italic">* {{ d.notas }}</div>
                    }
                  </div>
                }
              </div>

              <!-- Totals -->
              <div class="py-2 border-b border-dashed border-slate-400 space-y-1 text-[10px]">
                <div class="flex justify-between">
                  <span>SUBTOTAL:</span>
                  <span class="tabular-nums">\${{ ord.subtotal.toFixed(2) }}</span>
                </div>
                @if (ord.descuento > 0) {
                  <div class="flex justify-between">
                    <span>DESC ({{ ord.codigo_cupon || 'CUPÓN' }}):</span>
                    <span class="tabular-nums">-\${{ ord.descuento.toFixed(2) }}</span>
                  </div>
                }
                <div class="flex justify-between">
                  <span>IVA 16%:</span>
                  <span class="tabular-nums">\${{ ord.impuestos.toFixed(2) }}</span>
                </div>
                @if (ord.propina > 0) {
                  <div class="flex justify-between">
                    <span>PROPINA:</span>
                    <span class="tabular-nums">\${{ ord.propina.toFixed(2) }}</span>
                  </div>
                }
                <div class="flex justify-between text-sm font-extrabold pt-1 border-t border-slate-300">
                  <span>TOTAL MXN:</span>
                  <span class="tabular-nums">\${{ ord.total.toFixed(2) }}</span>
                </div>
                <div class="flex justify-between text-[10px] uppercase">
                  <span>PAGO:</span>
                  <span>{{ ord.metodo_pago }} ({{ ord.pagada ? 'PAGADO' : 'PENDIENTE' }})</span>
                </div>
              </div>

              <!-- QR Tracking Code -->
              <div class="pt-3 text-center space-y-1.5">
                <div class="text-[10px] font-bold uppercase tracking-wide">
                  Sigue tu pedido en vivo
                </div>
                @if (qrDataUrl()) {
                  <img
                    [src]="qrDataUrl()"
                    alt="QR Seguimiento"
                    class="w-28 h-28 mx-auto border border-slate-200 p-1 bg-white"
                  />
                }
                <div class="text-[9px] text-slate-500 break-all">
                  {{ trackingLink(ord.folio) }}
                </div>
                <div class="text-[10px] font-bold pt-1">¡Gracias por su preferencia!</div>
              </div>
            </div>
          </div>

          <!-- Footer Actions (no-print) -->
          <div class="p-4 border-t border-slate-200 bg-white flex items-center gap-2 no-print">
            <button
              type="button"
              (click)="store.openTrackingInNewTab(ord.folio)"
              class="tactile-btn flex-1 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-800 text-xs font-bold flex items-center justify-center gap-1.5"
            >
              <lucide-icon [img]="icons.ExternalLink" class="w-4 h-4"></lucide-icon>
              Abrir Tracking
            </button>
            <button
              type="button"
              (click)="printTicket()"
              class="tactile-btn flex-1 rounded-xl bg-[#18181B] hover:bg-zinc-800 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm"
            >
              <lucide-icon [img]="icons.Printer" class="w-4 h-4"></lucide-icon>
              Imprimir ({{ paperWidth() }})
            </button>
          </div>
        </div>
      </div>
    }
  `,
})
export class ThermalTicketModalComponent {
  readonly store = inject(PosStoreService);

  readonly icons = { Receipt, Printer, QrCode, ExternalLink, X };
  readonly paperWidth = signal<'58mm' | '80mm'>('80mm');
  readonly qrDataUrl = signal<string>('');

  constructor() {
    effect(() => {
      const ord = this.store.thermalTicketOrder();
      if (ord) {
        const url = this.trackingLink(ord.folio);
        void QRCode.toDataURL(url, { width: 160, margin: 1 })
          .then((dataUrl) => this.qrDataUrl.set(dataUrl))
          .catch(() => this.qrDataUrl.set(''));
      }
    });
  }

  trackingLink(folio: string): string {
    return `${window.location.origin}/seguimiento/${folio}`;
  }

  printTicket(): void {
    window.print();
  }

  close(): void {
    this.store.thermalTicketOrder.set(null);
  }
}
