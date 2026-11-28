import { Injectable, computed, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import {
  ActiveView,
  AlertaTransferencia,
  AntiTrollDataset,
  ConfiguracionRestaurante,
  EstadoOrden,
  Mesa,
  MetodoPago,
  MetricasTurno,
  NotificacionEnviada,
  Orden,
  Producto,
  RegistroLlamada,
  ReporteNombreTroll,
  Reservacion,
  SimularLlamadaResponse,
  TipoOrden,
  ToastNotification,
} from '../models/pos.models';

export interface PosTablePrefill {
  mesaId: number;
  clienteNombre?: string;
  telefono?: string;
}

@Injectable({ providedIn: 'root' })
export class PosStoreService {
  private readonly http = inject(HttpClient);
  private ws: WebSocket | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private audioCtx: AudioContext | null = null;

  // Navegación y UI global
  readonly activeView = signal<ActiveView>('pos');
  readonly sidebarExpanded = signal<boolean>(true);
  readonly simulatorOpen = signal<boolean>(false);
  readonly toolsModalOpen = signal<boolean>(false);
  readonly soundEnabled = signal<boolean>(true);
  readonly wsConnected = signal<boolean>(false);
  readonly loading = signal<boolean>(true);
  readonly highlightedOrderFolio = signal<string | null>(null);
  readonly highlightedReservationId = signal<number | null>(null);
  readonly posPrefill = signal<PosTablePrefill | null>(null);
  readonly alertaTransferenciaActiva = signal<AlertaTransferencia | null>(null);

  // Datos reactivos del dominio
  readonly productos = signal<Producto[]>([]);
  readonly mesas = signal<Mesa[]>([]);
  readonly ordenes = signal<Orden[]>([]);
  readonly reservaciones = signal<Reservacion[]>([]);
  readonly llamadas = signal<RegistroLlamada[]>([]);
  readonly notificaciones = signal<NotificacionEnviada[]>([]);
  readonly configuracion = signal<ConfiguracionRestaurante | null>(null);
  readonly antiTrollDataset = signal<AntiTrollDataset | null>(null);
  readonly aiToolsSchema = signal<Record<string, unknown> | null>(null);
  readonly metricas = signal<MetricasTurno>({
    ventas_dia: 0,
    ordenes_activas: 0,
    mesas_ocupadas: 0,
    mesas_reservadas: 0,
    total_mesas: 12,
    llamadas_ia_hoy: 0,
    ordenes_ia_hoy: 0,
    ticket_promedio: 0,
  });

  readonly toasts = signal<ToastNotification[]>([]);

  // Selectores derivados (computed Signals)
  readonly ordenesActivas = computed(() =>
    this.ordenes()
      .filter((o) => o.estado === 'pendiente' || o.estado === 'preparando' || o.estado === 'lista')
      .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime())
  );

  readonly reservacionesActivas = computed(() =>
    this.reservaciones()
      .filter((r) => r.estado !== 'cancelada')
      .sort((a, b) => new Date(a.fecha_hora).getTime() - new Date(b.fecha_hora).getTime())
  );

  readonly mesasLibres = computed(() => this.mesas().filter((m) => m.estado === 'libre'));

  async init(): Promise<void> {
    this.loading.set(true);
    try {
      await Promise.all([
        this.loadProductos(),
        this.loadMesas(),
        this.loadOrdenes(),
        this.loadReservaciones(),
        this.loadLlamadas(),
        this.loadNotificaciones(),
        this.loadConfiguracion(),
        this.loadAntiTrollDataset(),
        this.loadMetricas(),
        this.loadAiToolsSchema(),
      ]);
    } catch {
      this.pushToast(
        'Sin conexión con backend',
        'Verifica que FastAPI esté ejecutándose en http://localhost:8000',
        'error'
      );
    } finally {
      this.loading.set(false);
    }
    this.connectWebSocket();
  }

  private getWsUrl(): string {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${protocol}//${window.location.host}/ws/pos`;
  }

  private connectWebSocket(): void {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    try {
      this.ws = new WebSocket(this.getWsUrl());
      this.ws.onopen = () => {
        this.wsConnected.set(true);
      };
      this.ws.onclose = () => {
        this.wsConnected.set(false);
        this.scheduleReconnect();
      };
      this.ws.onerror = () => {
        this.wsConnected.set(false);
      };
      this.ws.onmessage = (event) => {
        try {
          const payload = JSON.parse(event.data);
          this.handleWsEvent(payload.event, payload.data);
        } catch {
          // ignore malformed messages
        }
      };
    } catch {
      this.wsConnected.set(false);
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
    }
    this.reconnectTimer = setTimeout(() => this.connectWebSocket(), 3000);
  }

  private handleWsEvent(eventType: string, data: any): void {
    switch (eventType) {
      case 'nueva_orden': {
        const orden = data as Orden;
        this.upsertOrden(orden);
        if (orden.origen === 'voz_ia') {
          this.playChime();
          this.pushToast(
            `Nueva orden telefónica IA · ${orden.folio}`,
            `${orden.cliente_nombre} · ${this.formatTipo(orden.tipo)} · $${orden.total.toFixed(2)} MXN`,
            'ai',
            orden.folio
          );
        }
        break;
      }
      case 'orden_actualizada': {
        this.upsertOrden(data as Orden);
        break;
      }
      case 'mesa_actualizada': {
        const mesa = data as Mesa;
        this.mesas.update((list) => list.map((m) => (m.id === mesa.id ? mesa : m)));
        break;
      }
      case 'nueva_reservacion': {
        const res = data as Reservacion;
        this.upsertReservacion(res);
        if (res.origen === 'voz_ia') {
          this.playChime();
          this.pushToast(
            `Nueva reservación por Voz IA`,
            `${res.cliente_nombre} (${res.personas} pers.) · Mesa ${res.mesa_numero ?? 'Auto'}`,
            'ai',
            `RES-${res.id}`
          );
        }
        break;
      }
      case 'reservacion_actualizada': {
        this.upsertReservacion(data as Reservacion);
        break;
      }
      case 'producto_actualizado': {
        const prod = data as Producto;
        this.productos.update((list) => list.map((p) => (p.id === prod.id ? prod : p)));
        break;
      }
      case 'nueva_llamada': {
        const ll = data as RegistroLlamada;
        this.llamadas.update((list) => [ll, ...list.filter((x) => x.id !== ll.id)]);
        break;
      }
      case 'notificacion_enviada': {
        const notif = data as NotificacionEnviada;
        this.notificaciones.update((list) => [notif, ...list.filter((n) => n.id !== notif.id)]);
        if (notif.referencia_id) {
          this.syncWhatsappFlag(notif.referencia_id);
        }
        break;
      }
      case 'configuracion_actualizada': {
        this.configuracion.set(data as ConfiguracionRestaurante);
        break;
      }
      case 'alerta_transferencia_humano': {
        const alerta = data as AlertaTransferencia;
        this.alertaTransferenciaActiva.set(alerta);
        this.playChime(true);
        this.pushToast(
          alerta.titulo || 'Llamada entrante transferida a recepción',
          `${alerta.cliente_nombre} (${alerta.telefono}) → ${alerta.telefono_recepcion} · ${alerta.motivo}`,
          'urgent'
        );
        break;
      }
      case 'alerta_spam': {
        this.pushToast(
          data.titulo || 'Orden sospechosa rechazada (Anti-Troll)',
          `${data.telefono ?? ''} · ${data.motivo ?? ''}`,
          'warning'
        );
        void this.loadAntiTrollDataset();
        break;
      }
      case 'troll_reportado':
      case 'troll_reporte_eliminado': {
        void this.loadAntiTrollDataset();
        break;
      }
      case 'metricas_actualizadas': {
        this.metricas.set(data as MetricasTurno);
        break;
      }
    }
  }

  private syncWhatsappFlag(refId: string): void {
    if (refId.startsWith('RES-')) {
      const id = Number(refId.replace('RES-', ''));
      this.reservaciones.update((list) =>
        list.map((r) => (r.id === id ? { ...r, whatsapp_enviado: true } : r))
      );
    } else if (refId.startsWith('ORD-')) {
      this.ordenes.update((list) =>
        list.map((o) => (o.folio === refId ? { ...o, whatsapp_enviado: true } : o))
      );
    }
    this.llamadas.update((list) =>
      list.map((c) => (c.referencia_id === refId ? { ...c, whatsapp_enviado: true } : c))
    );
  }

  private upsertOrden(orden: Orden): void {
    this.ordenes.update((list) => {
      const idx = list.findIndex((o) => o.id === orden.id);
      if (idx >= 0) {
        const copy = [...list];
        copy[idx] = orden;
        return copy;
      }
      return [orden, ...list];
    });
  }

  private upsertReservacion(res: Reservacion): void {
    this.reservaciones.update((list) => {
      const idx = list.findIndex((r) => r.id === res.id);
      if (idx >= 0) {
        const copy = [...list];
        copy[idx] = res;
        return copy;
      }
      return [...list, res];
    });
  }

  // --- API Loaders ---
  async loadProductos(): Promise<void> {
    const data = await firstValueFrom(this.http.get<Producto[]>('/api/productos'));
    this.productos.set(data);
  }

  async loadMesas(): Promise<void> {
    const data = await firstValueFrom(this.http.get<Mesa[]>('/api/mesas'));
    this.mesas.set(data);
  }

  async loadOrdenes(): Promise<void> {
    const data = await firstValueFrom(this.http.get<Orden[]>('/api/ordenes'));
    this.ordenes.set(data);
  }

  async loadReservaciones(): Promise<void> {
    const data = await firstValueFrom(this.http.get<Reservacion[]>('/api/reservaciones'));
    this.reservaciones.set(data);
  }

  async loadLlamadas(): Promise<void> {
    const data = await firstValueFrom(this.http.get<RegistroLlamada[]>('/api/llamadas'));
    this.llamadas.set(data);
  }

  async loadNotificaciones(): Promise<void> {
    const data = await firstValueFrom(this.http.get<NotificacionEnviada[]>('/api/notificaciones'));
    this.notificaciones.set(data);
  }

  async loadConfiguracion(): Promise<void> {
    const data = await firstValueFrom(this.http.get<ConfiguracionRestaurante>('/api/configuracion'));
    this.configuracion.set(data);
  }

  async loadAntiTrollDataset(): Promise<void> {
    const data = await firstValueFrom(this.http.get<AntiTrollDataset>('/api/anti-troll/dataset'));
    this.antiTrollDataset.set(data);
  }

  async reportarNombreTroll(payload: {
    nombre: string;
    motivo?: string;
    telefono_origen?: string | null;
    folio_orden?: string | null;
  }): Promise<ReporteNombreTroll> {
    const created = await firstValueFrom(
      this.http.post<ReporteNombreTroll>('/api/anti-troll/reportar', {
        nombre: payload.nombre,
        motivo: payload.motivo || 'Nombre falso / albur',
        telefono_origen: payload.telefono_origen ?? null,
        folio_orden: payload.folio_orden ?? null,
      })
    );
    await this.loadAntiTrollDataset();
    this.pushToast(
      'Nombre reportado al filtro anti-albur',
      `«${created.nombre_reportado}» fue agregado al dataset (no se bloqueó ningún teléfono).`,
      'warning'
    );
    return created;
  }

  async eliminarReporteTroll(reporteId: number): Promise<void> {
    await firstValueFrom(this.http.delete(`/api/anti-troll/reportes/${reporteId}`));
    await this.loadAntiTrollDataset();
    this.pushToast('Reporte eliminado', 'El nombre fue retirado de la lista de reportes.', 'success');
  }

  async loadMetricas(): Promise<void> {
    const data = await firstValueFrom(this.http.get<MetricasTurno>('/api/metrics'));
    this.metricas.set(data);
  }

  async loadAiToolsSchema(): Promise<void> {
    const data = await firstValueFrom(this.http.get<Record<string, unknown>>('/api/ai/tools-schema'));
    this.aiToolsSchema.set(data);
  }

  // --- Configuración FAQ ---
  async updateConfiguracion(payload: Omit<ConfiguracionRestaurante, 'id' | 'updated_at'>): Promise<ConfiguracionRestaurante> {
    const updated = await firstValueFrom(
      this.http.put<ConfiguracionRestaurante>('/api/configuracion', payload)
    );
    this.configuracion.set(updated);
    this.pushToast(
      'Base de conocimiento actualizada',
      'RestoVoice AI ya responde dudas frecuentes con los nuevos datos en vivo.',
      'success'
    );
    return updated;
  }

  getNotificationForRef(refId?: string | null): NotificacionEnviada | undefined {
    if (!refId) return undefined;
    return this.notificaciones().find((n) => n.referencia_id === refId);
  }

  // --- POS Actions ---
  async toggleProductoDisponibilidad(producto: Producto): Promise<void> {
    const updated = await firstValueFrom(
      this.http.patch<Producto>(`/api/productos/${producto.id}/disponibilidad`, {
        disponible: !producto.disponible,
      })
    );
    this.productos.update((list) => list.map((p) => (p.id === updated.id ? updated : p)));
    this.pushToast(
      updated.disponible ? 'Platillo reactivado' : 'Platillo marcado como agotado',
      `${updated.nombre} ${updated.disponible ? 'ya está disponible en POS y Voz IA.' : 'se ocultó del menú de Voz IA.'}`,
      updated.disponible ? 'success' : 'warning'
    );
  }

  async crearOrdenPos(payload: {
    tipo: TipoOrden;
    mesa_id: number | null;
    cliente_nombre: string;
    telefono: string | null;
    direccion_entrega: string | null;
    metodo_pago: MetodoPago;
    iva_incluido: boolean;
    pagada: boolean;
    items: Array<{ producto_id: number; cantidad: number; notas: string | null }>;
  }): Promise<Orden> {
    const orden = await firstValueFrom(
      this.http.post<Orden>('/api/ordenes', {
        ...payload,
        origen: 'pos_manual',
      })
    );
    this.upsertOrden(orden);
    await Promise.all([this.loadMesas(), this.loadMetricas()]);
    this.pushToast(
      payload.pagada ? `Ticket ${orden.folio} cobrado` : `Comanda ${orden.folio} enviada a cocina`,
      `${orden.cliente_nombre} · Total $${orden.total.toFixed(2)} MXN`,
      'success',
      orden.folio
    );
    return orden;
  }

  async avanzarEstadoOrden(
    ordenId: number,
    estado: EstadoOrden,
    opts?: { motivo_cancelacion?: string; reportar_nombre_troll?: boolean }
  ): Promise<Orden> {
    const updated = await firstValueFrom(
      this.http.patch<Orden>(`/api/ordenes/${ordenId}/estado`, {
        estado,
        motivo_cancelacion: opts?.motivo_cancelacion ?? null,
        reportar_nombre_troll: opts?.reportar_nombre_troll ?? false,
      })
    );
    this.upsertOrden(updated);
    await Promise.all([
      this.loadMetricas(),
      this.loadMesas(),
      this.loadNotificaciones(),
      opts?.reportar_nombre_troll ? this.loadAntiTrollDataset() : Promise.resolve(),
    ]);
    return updated;
  }

  async cobrarOrden(ordenId: number, metodo_pago: MetodoPago, monto_recibido?: number): Promise<Orden> {
    const updated = await firstValueFrom(
      this.http.post<Orden>(`/api/ordenes/${ordenId}/cobrar`, {
        metodo_pago,
        monto_recibido: monto_recibido ?? null,
        cerrar_mesa: true,
      })
    );
    this.upsertOrden(updated);
    await Promise.all([this.loadMesas(), this.loadMetricas()]);
    this.pushToast(
      `Cuenta ${updated.folio} liquidada`,
      `Cobro por $${updated.total.toFixed(2)} MXN (${metodo_pago}).`,
      'success'
    );
    return updated;
  }

  async crearReservacionManual(payload: {
    cliente_nombre: string;
    telefono: string;
    fecha_hora: string;
    personas: number;
    mesa_id?: number | null;
    notas?: string | null;
  }): Promise<Reservacion> {
    const res = await firstValueFrom(
      this.http.post<Reservacion>('/api/reservaciones', {
        ...payload,
        origen: 'manual',
      })
    );
    this.upsertReservacion(res);
    await Promise.all([this.loadMesas(), this.loadMetricas()]);
    this.pushToast(
      'Reservación registrada',
      `${res.cliente_nombre} · Mesa ${res.mesa_numero} (${res.personas} pers.)`,
      'success'
    );
    return res;
  }

  async sentarReservacion(res: Reservacion, abrirPos = true): Promise<Reservacion> {
    const updated = await firstValueFrom(
      this.http.post<Reservacion>(`/api/reservaciones/${res.id}/sentar`, {})
    );
    this.upsertReservacion(updated);
    await Promise.all([this.loadMesas(), this.loadMetricas()]);
    this.pushToast(
      `Mesa ${updated.mesa_numero} abierta`,
      `${updated.cliente_nombre} sentado. Lista para tomar pedido.`,
      'success'
    );
    if (abrirPos && updated.mesa_id) {
      this.openPosForTable(updated.mesa_id, updated.cliente_nombre, updated.telefono);
    }
    return updated;
  }

  async cancelarReservacion(resId: number): Promise<void> {
    const updated = await firstValueFrom(
      this.http.post<Reservacion>(`/api/reservaciones/${resId}/cancelar`, {})
    );
    this.upsertReservacion(updated);
    await Promise.all([this.loadMesas(), this.loadMetricas(), this.loadNotificaciones()]);
    this.pushToast('Reservación cancelada', `Se liberó la reserva de ${updated.cliente_nombre} y se notificó por WhatsApp.`, 'warning');
  }

  async simularLlamadaIA(prompt: string, telefono: string, escenario?: string): Promise<SimularLlamadaResponse> {
    const resp = await firstValueFrom(
      this.http.post<SimularLlamadaResponse>('/api/ai/simular-llamada', {
        prompt,
        telefono,
        escenario: escenario ?? 'libre',
      })
    );
    await Promise.all([
      this.loadOrdenes(),
      this.loadMesas(),
      this.loadReservaciones(),
      this.loadLlamadas(),
      this.loadNotificaciones(),
      this.loadMetricas(),
    ]);
    return resp;
  }

  // --- Navegación contextual ---
  openPosForTable(mesaId: number, clienteNombre?: string, telefono?: string): void {
    this.posPrefill.set({ mesaId, clienteNombre, telefono });
    this.activeView.set('pos');
  }

  clearPosPrefill(): void {
    this.posPrefill.set(null);
  }

  dismissTransferAlert(): void {
    this.alertaTransferenciaActiva.set(null);
  }

  navigateToReference(refId?: string | null): void {
    if (!refId) return;
    if (refId.startsWith('ORD-')) {
      this.highlightedOrderFolio.set(refId);
      this.activeView.set('kds');
      setTimeout(() => this.highlightedOrderFolio.set(null), 5000);
    } else if (refId.startsWith('RES-')) {
      const id = Number(refId.replace('RES-', ''));
      if (!Number.isNaN(id)) {
        this.highlightedReservationId.set(id);
        this.activeView.set('mesas');
        setTimeout(() => this.highlightedReservationId.set(null), 5000);
      }
    }
  }

  // --- Toasts & Chime ---
  pushToast(titulo: string, mensaje: string, tipo: ToastNotification['tipo'], referencia?: string): void {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    this.toasts.update((list) => [{ id, titulo, mensaje, tipo, referencia }, ...list].slice(0, 4));
    const ttl = tipo === 'urgent' ? 9500 : 5500;
    setTimeout(() => this.dismissToast(id), ttl);
  }

  dismissToast(id: string): void {
    this.toasts.update((list) => list.filter((t) => t.id !== id));
  }

  playChime(urgent = false): void {
    if (!this.soundEnabled()) return;
    try {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      if (!this.audioCtx) {
        this.audioCtx = new Ctx();
      }
      const now = this.audioCtx.currentTime;
      const notes = urgent ? [987.77, 1318.51, 987.77, 1318.51] : [880, 1174.66];
      notes.forEach((freq, i) => {
        if (!this.audioCtx) return;
        const osc = this.audioCtx.createOscillator();
        const gain = this.audioCtx.createGain();
        osc.type = urgent ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(freq, now + i * 0.13);
        gain.gain.setValueAtTime(0.001, now + i * 0.13);
        gain.gain.exponentialRampToValueAtTime(urgent ? 0.11 : 0.09, now + i * 0.13 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.13 + 0.34);
        osc.connect(gain);
        gain.connect(this.audioCtx.destination);
        osc.start(now + i * 0.13);
        osc.stop(now + i * 0.13 + 0.36);
      });
    } catch {
      // autoplay guard
    }
  }

  formatTipo(tipo: TipoOrden): string {
    if (tipo === 'mesa') return 'En Mesa';
    if (tipo === 'recoger') return 'Para Recoger';
    return 'A Domicilio';
  }
}
