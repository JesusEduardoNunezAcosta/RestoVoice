import { Injectable, computed, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import {
  ActiveView,
  AlertaTransferencia,
  AnaliticaResumen,
  AntiTrollDataset,
  ConfiguracionRestaurante,
  CorteCaja,
  CuponDescuento,
  Empleado,
  EstadoOrden,
  Mesa,
  MetodoPago,
  MetricasTurno,
  ModificadorItem,
  NotificacionEnviada,
  Orden,
  PermisosRol,
  PinLoginResponse,
  Producto,
  RegistroAuditoria,
  RegistroLlamada,
  ReporteNombreTroll,
  Reservacion,
  RolEmpleado,
  SimularLlamadaResponse,
  TipoDescuento,
  TipoOrden,
  ToastNotification,
  ValidarCuponResponse,
} from '../models/pos.models';

export interface PosTablePrefill {
  mesaId: number;
  clienteNombre?: string;
  telefono?: string;
}

const DEFAULT_ADMIN_PERMS: PermisosRol = {
  puede_pos: true,
  puede_kds: true,
  puede_mesas: true,
  puede_llamadas: true,
  puede_analitica: true,
  puede_menu: true,
  puede_config: true,
  puede_modificar_orden: true,
  puede_iniciar_preparacion: true,
  puede_marcar_lista: true,
  puede_entregar_orden: true,
  puede_cancelar_pendiente: true,
  puede_cancelar_en_preparacion: true,
  puede_cancelar_comanda: true,
  puede_corte_caja: true,
  puede_editar_precios: true,
};

@Injectable({ providedIn: 'root' })
export class PosStoreService {
  private readonly http = inject(HttpClient);
  private ws: WebSocket | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private audioCtx: AudioContext | null = null;

  // Navegación y UI global
  readonly activeView = signal<ActiveView>('pos');
  readonly sidebarExpanded = signal<boolean>(true);
  readonly mobileMenuOpen = signal<boolean>(false);
  readonly simulatorOpen = signal<boolean>(false);
  readonly toolsModalOpen = signal<boolean>(false);
  readonly soundEnabled = signal<boolean>(true);
  readonly wsConnected = signal<boolean>(false);
  readonly loading = signal<boolean>(true);
  readonly highlightedOrderFolio = signal<string | null>(null);
  readonly highlightedReservationId = signal<number | null>(null);
  readonly posPrefill = signal<PosTablePrefill | null>(null);
  readonly alertaTransferenciaActiva = signal<AlertaTransferencia | null>(null);

  // Modales globales v2.0 (Ticket Térmico QR, División de Cuenta, Edición de Pedido, PIN Lock)
  readonly thermalTicketOrder = signal<Orden | null>(null);
  readonly splitBillOrder = signal<Orden | null>(null);
  readonly editOrderTarget = signal<Orden | null>(null);
  readonly pinLockOpen = signal<boolean>(true);
  readonly currentEmpleado = signal<Empleado | null>(null);
  readonly currentPermisos = signal<PermisosRol>(DEFAULT_ADMIN_PERMS);

  // Datos reactivos del dominio
  readonly productos = signal<Producto[]>([]);
  readonly mesas = signal<Mesa[]>([]);
  readonly ordenes = signal<Orden[]>([]);
  readonly reservaciones = signal<Reservacion[]>([]);
  readonly llamadas = signal<RegistroLlamada[]>([]);
  readonly notificaciones = signal<NotificacionEnviada[]>([]);
  readonly configuracion = signal<ConfiguracionRestaurante | null>(null);
  readonly antiTrollDataset = signal<AntiTrollDataset | null>(null);
  readonly cupones = signal<CuponDescuento[]>([]);
  readonly empleados = signal<Empleado[]>([]);
  readonly analitica = signal<AnaliticaResumen | null>(null);
  readonly cortesCaja = signal<CorteCaja[]>([]);
  readonly auditoria = signal<RegistroAuditoria[]>([]);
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
    // Restaurar sesión PIN si ya se inició en esta pestaña
    try {
      const saved = sessionStorage.getItem('restovoice_staff_session');
      if (saved) {
        const parsed = JSON.parse(saved) as PinLoginResponse;
        if (parsed?.empleado && parsed?.permisos) {
          this.currentEmpleado.set(parsed.empleado);
          this.currentPermisos.set(parsed.permisos);
          this.pinLockOpen.set(false);
          this.ensureAllowedView(parsed.permisos);
        }
      }
    } catch {
      // ignore storage errors
    }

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
        this.loadCupones(),
        this.loadEmpleados(),
        this.loadAnalitica(),
        this.loadCortesCaja(),
        this.loadAuditoria(),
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
      this.ws.onopen = () => this.wsConnected.set(true);
      this.ws.onclose = () => {
        this.wsConnected.set(false);
        this.scheduleReconnect();
      };
      this.ws.onerror = () => this.wsConnected.set(false);
      this.ws.onmessage = (event) => {
        try {
          const payload = JSON.parse(event.data);
          this.handleWsEvent(payload.event, payload.data);
        } catch {
          // ignore malformed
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
        void this.loadAnalitica();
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
        void this.loadAnalitica();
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
      case 'producto_creado': {
        const prod = data as Producto;
        this.productos.update((list) => [...list.filter((p) => p.id !== prod.id), prod]);
        break;
      }
      case 'producto_actualizado': {
        const prod = data as Producto;
        this.productos.update((list) => list.map((p) => (p.id === prod.id ? prod : p)));
        break;
      }
      case 'producto_eliminado': {
        const id = Number(data?.id);
        this.productos.update((list) => list.filter((p) => p.id !== id));
        break;
      }
      case 'cupon_actualizado': {
        void this.loadCupones();
        break;
      }
      case 'corte_caja_creado': {
        void this.loadCortesCaja();
        void this.loadAuditoria();
        break;
      }
      case 'nueva_llamada': {
        const ll = data as RegistroLlamada;
        this.llamadas.update((list) => [ll, ...list.filter((x) => x.id !== ll.id)]);
        void this.loadAnalitica();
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

  // --- PIN Auth & Roles ---
  async loginWithPin(pin: string): Promise<PinLoginResponse> {
    const resp = await firstValueFrom(
      this.http.post<PinLoginResponse>('/api/auth/pin', { pin })
    );
    this.currentEmpleado.set(resp.empleado);
    this.currentPermisos.set(resp.permisos);
    this.pinLockOpen.set(false);
    try {
      sessionStorage.setItem('restovoice_staff_session', JSON.stringify(resp));
    } catch {
      // ignore
    }
    this.ensureAllowedView(resp.permisos);
    void this.loadAuditoria();
    this.pushToast(
      `Bienvenido, ${resp.empleado.nombre}`,
      `Rol activo: ${this.formatRol(resp.empleado.rol)}`,
      'success'
    );
    return resp;
  }

  lockScreen(): void {
    this.pinLockOpen.set(true);
  }

  canAccessView(view: ActiveView): boolean {
    const p = this.currentPermisos();
    switch (view) {
      case 'pos':
        return p.puede_pos;
      case 'kds':
        return p.puede_kds;
      case 'mesas':
        return p.puede_mesas;
      case 'llamadas':
        return p.puede_llamadas;
      case 'analitica':
        return p.puede_analitica;
      case 'menu':
        return p.puede_menu;
      case 'config':
        return p.puede_config;
    }
  }

  private ensureAllowedView(perms: PermisosRol): void {
    if (this.canAccessView(this.activeView())) return;
    const order: ActiveView[] = ['pos', 'kds', 'mesas', 'analitica', 'llamadas', 'menu', 'config'];
    const firstAllowed = order.find((v) => {
      if (v === 'pos') return perms.puede_pos;
      if (v === 'kds') return perms.puede_kds;
      if (v === 'mesas') return perms.puede_mesas;
      if (v === 'analitica') return perms.puede_analitica;
      if (v === 'llamadas') return perms.puede_llamadas;
      if (v === 'menu') return perms.puede_menu;
      return perms.puede_config;
    });
    if (firstAllowed) {
      this.activeView.set(firstAllowed);
    }
  }

  formatRol(rol?: string | null): string {
    if (rol === 'admin') return 'Administrador';
    if (rol === 'cajero') return 'Cajero';
    if (rol === 'mesero') return 'Mesero';
    if (rol === 'cocina') return 'Cocina (KDS)';
    return rol || 'Personal';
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

  async loadCupones(): Promise<void> {
    const data = await firstValueFrom(this.http.get<CuponDescuento[]>('/api/cupones'));
    this.cupones.set(data);
  }

  async loadEmpleados(): Promise<void> {
    const data = await firstValueFrom(this.http.get<Empleado[]>('/api/empleados'));
    this.empleados.set(data);
  }

  async loadAnalitica(): Promise<void> {
    const data = await firstValueFrom(this.http.get<AnaliticaResumen>('/api/analitica/resumen'));
    this.analitica.set(data);
  }

  async loadCortesCaja(): Promise<void> {
    const data = await firstValueFrom(this.http.get<CorteCaja[]>('/api/cortes-caja'));
    this.cortesCaja.set(data);
  }

  async loadAuditoria(): Promise<void> {
    const data = await firstValueFrom(this.http.get<RegistroAuditoria[]>('/api/auditoria'));
    this.auditoria.set(data);
  }

  async loadMetricas(): Promise<void> {
    const data = await firstValueFrom(this.http.get<MetricasTurno>('/api/metrics'));
    this.metricas.set(data);
  }

  async loadAiToolsSchema(): Promise<void> {
    const data = await firstValueFrom(this.http.get<Record<string, unknown>>('/api/ai/tools-schema'));
    this.aiToolsSchema.set(data);
  }

  // --- Menú CRUD & Stock ---
  async crearProducto(payload: {
    nombre: string;
    descripcion: string;
    categoria: string;
    precio: number;
    disponible: boolean;
    controlar_stock: boolean;
    stock_disponible: number | null;
    modificadores: ModificadorItem[];
  }): Promise<Producto> {
    const emp = this.currentEmpleado();
    const created = await firstValueFrom(
      this.http.post<Producto>('/api/productos', {
        ...payload,
        empleado_nombre: emp?.nombre,
        empleado_rol: emp?.rol,
      })
    );
    await Promise.all([this.loadProductos(), this.loadAuditoria()]);
    this.pushToast('Platillo creado', `${created.nombre} agregado al menú y disponible para Voz IA.`, 'success');
    return created;
  }

  async actualizarProducto(
    id: number,
    payload: Partial<{
      nombre: string;
      descripcion: string;
      categoria: string;
      precio: number;
      disponible: boolean;
      controlar_stock: boolean;
      stock_disponible: number | null;
      modificadores: ModificadorItem[];
    }>
  ): Promise<Producto> {
    const emp = this.currentEmpleado();
    const updated = await firstValueFrom(
      this.http.put<Producto>(`/api/productos/${id}`, {
        ...payload,
        empleado_nombre: emp?.nombre,
        empleado_rol: emp?.rol,
      })
    );
    this.productos.update((list) => list.map((p) => (p.id === updated.id ? updated : p)));
    void this.loadAuditoria();
    this.pushToast('Platillo actualizado', `${updated.nombre} sincronizado en POS y Voz IA.`, 'success');
    return updated;
  }

  async eliminarProducto(id: number): Promise<void> {
    await firstValueFrom(this.http.delete(`/api/productos/${id}`));
    this.productos.update((list) => list.filter((p) => p.id !== id));
    void this.loadAuditoria();
    this.pushToast('Platillo eliminado', 'El artículo fue retirado del catálogo.', 'warning');
  }

  async actualizarStockProducto(id: number, controlar_stock: boolean, stock_disponible: number): Promise<Producto> {
    const emp = this.currentEmpleado();
    const updated = await firstValueFrom(
      this.http.patch<Producto>(`/api/productos/${id}/stock`, {
        controlar_stock,
        stock_disponible,
        empleado_nombre: emp?.nombre,
        empleado_rol: emp?.rol,
      })
    );
    this.productos.update((list) => list.map((p) => (p.id === updated.id ? updated : p)));
    return updated;
  }

  // --- Cupones & Empleados ---
  async validarCupon(codigo: string, subtotal: number): Promise<ValidarCuponResponse> {
    return firstValueFrom(
      this.http.post<ValidarCuponResponse>('/api/cupones/validar', { codigo, subtotal })
    );
  }

  async crearCupon(payload: {
    codigo: string;
    descripcion: string;
    tipo: TipoDescuento;
    valor: number;
    monto_minimo: number;
    usos_maximos?: number | null;
  }): Promise<CuponDescuento> {
    const created = await firstValueFrom(this.http.post<CuponDescuento>('/api/cupones', payload));
    await this.loadCupones();
    this.pushToast('Cupón creado', `Código ${created.codigo} listo para caja y llamadas IA.`, 'success');
    return created;
  }

  async toggleCupon(cupon: CuponDescuento): Promise<void> {
    await firstValueFrom(this.http.patch(`/api/cupones/${cupon.id}`, { activo: !cupon.activo }));
    await this.loadCupones();
  }

  async eliminarCupon(cuponId: number): Promise<void> {
    await firstValueFrom(this.http.delete(`/api/cupones/${cuponId}`));
    await this.loadCupones();
  }

  async crearEmpleado(payload: { nombre: string; rol: RolEmpleado; pin: string }): Promise<Empleado> {
    const created = await firstValueFrom(this.http.post<Empleado>('/api/empleados', payload));
    await this.loadEmpleados();
    this.pushToast('Empleado agregado', `${created.nombre} (${this.formatRol(created.rol)})`, 'success');
    return created;
  }

  async toggleEmpleado(emp: Empleado): Promise<void> {
    await firstValueFrom(this.http.patch(`/api/empleados/${emp.id}`, { activo: !emp.activo }));
    await this.loadEmpleados();
  }

  async eliminarEmpleado(empId: number): Promise<void> {
    await firstValueFrom(this.http.delete(`/api/empleados/${empId}`));
    await this.loadEmpleados();
  }

  // --- Corte de Caja ---
  async generarCorteCaja(notas?: string): Promise<CorteCaja> {
    const emp = this.currentEmpleado();
    const created = await firstValueFrom(
      this.http.post<CorteCaja>('/api/cortes-caja', {
        empleado_nombre: emp?.nombre || 'Encargado',
        empleado_rol: emp?.rol || 'admin',
        notas: notas?.trim() || null,
      })
    );
    await Promise.all([this.loadCortesCaja(), this.loadAuditoria()]);
    this.pushToast(
      `Corte ${created.folio_corte} registrado`,
      `Ventas: $${created.total_ventas.toFixed(2)} MXN · Propinas: $${created.total_propinas.toFixed(2)}`,
      'success'
    );
    return created;
  }

  // --- Recordatorios de Reservación ---
  async ejecutarRecordatoriosReservaciones(): Promise<{ enviados: number }> {
    const resp = await firstValueFrom(
      this.http.post<{ ok: boolean; enviados: number }>('/api/reservaciones/enviar-recordatorios', {})
    );
    await Promise.all([this.loadReservaciones(), this.loadNotificaciones()]);
    this.pushToast(
      'Revisión de recordatorios completada',
      resp.enviados > 0
        ? `Se enviaron ${resp.enviados} recordatorio(s) SMS para citas próximas (≤1h).`
        : 'No hay reservaciones confirmadas pendientes dentro de la próxima hora.',
      resp.enviados > 0 ? 'success' : 'warning'
    );
    return resp;
  }

  async enviarRecordatorioIndividual(resId: number): Promise<Reservacion> {
    const updated = await firstValueFrom(
      this.http.post<Reservacion>(`/api/reservaciones/${resId}/recordatorio`, {})
    );
    this.upsertReservacion(updated);
    await this.loadNotificaciones();
    this.pushToast(
      'Recordatorio SMS enviado',
      `Se notificó a ${updated.cliente_nombre} para su Mesa ${updated.mesa_numero ?? 'asignada'}.`,
      'success'
    );
    return updated;
  }

  // --- Anti-troll ---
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

  // --- Configuración FAQ & Upsell ---
  async updateConfiguracion(payload: Omit<ConfiguracionRestaurante, 'id' | 'updated_at'>): Promise<ConfiguracionRestaurante> {
    const updated = await firstValueFrom(
      this.http.put<ConfiguracionRestaurante>('/api/configuracion', payload)
    );
    this.configuracion.set(updated);
    this.pushToast(
      'Configuración y Upsell actualizados',
      'RestoVoice AI ya usa los nuevos horarios, datos y sugerencias del día en vivo.',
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
    propina?: number;
    codigo_cupon?: string | null;
    items: Array<{ producto_id: number; cantidad: number; notas: string | null; modificadores?: ModificadorItem[] }>;
  }): Promise<Orden> {
    const emp = this.currentEmpleado();
    const orden = await firstValueFrom(
      this.http.post<Orden>('/api/ordenes', {
        ...payload,
        origen: 'pos_manual',
        empleado_nombre: emp?.nombre || null,
        empleado_rol: emp?.rol || null,
      })
    );
    this.upsertOrden(orden);
    await Promise.all([
      this.loadMesas(),
      this.loadProductos(),
      this.loadMetricas(),
      this.loadAnalitica(),
      this.loadAuditoria(),
      this.loadNotificaciones(),
    ]);
    this.pushToast(
      payload.pagada ? `Ticket ${orden.folio} cobrado` : `Comanda ${orden.folio} enviada a cocina`,
      `${orden.cliente_nombre} · Total $${orden.total.toFixed(2)} MXN`,
      'success',
      orden.folio
    );
    return orden;
  }

  async modificarOrdenItems(
    ordenId: number,
    items: Array<{ producto_id: number; cantidad: number; notas: string | null; modificadores?: ModificadorItem[] }>
  ): Promise<Orden> {
    const emp = this.currentEmpleado();
    const updated = await firstValueFrom(
      this.http.patch<Orden>(`/api/ordenes/${ordenId}/items`, {
        items,
        empleado_nombre: emp?.nombre ?? null,
        empleado_rol: emp?.rol ?? null,
      })
    );
    this.upsertOrden(updated);
    await Promise.all([
      this.loadProductos(),
      this.loadMesas(),
      this.loadMetricas(),
      this.loadAnalitica(),
      this.loadAuditoria(),
      this.loadNotificaciones(),
    ]);
    this.pushToast(
      `Pedido ${updated.folio} modificado`,
      `Se actualizaron los platillos · Nuevo total $${updated.total.toFixed(2)} MXN.`,
      'success'
    );
    return updated;
  }

  async avanzarEstadoOrden(
    ordenId: number,
    estado: EstadoOrden,
    opts?: { motivo_cancelacion?: string; reportar_nombre_troll?: boolean; pin_autorizacion?: string }
  ): Promise<Orden> {
    const emp = this.currentEmpleado();
    const updated = await firstValueFrom(
      this.http.patch<Orden>(`/api/ordenes/${ordenId}/estado`, {
        estado,
        motivo_cancelacion: opts?.motivo_cancelacion ?? null,
        reportar_nombre_troll: opts?.reportar_nombre_troll ?? false,
        empleado_nombre: emp?.nombre ?? null,
        empleado_rol: emp?.rol ?? null,
        pin_autorizacion: opts?.pin_autorizacion ?? null,
      })
    );
    this.upsertOrden(updated);
    await Promise.all([
      this.loadMetricas(),
      this.loadMesas(),
      this.loadProductos(),
      this.loadNotificaciones(),
      this.loadAnalitica(),
      this.loadAuditoria(),
      opts?.reportar_nombre_troll ? this.loadAntiTrollDataset() : Promise.resolve(),
    ]);
    return updated;
  }

  async cobrarOrden(
    ordenId: number,
    metodo_pago: MetodoPago,
    opts?: { monto_recibido?: number; propina?: number; codigo_cupon?: string | null }
  ): Promise<Orden> {
    const emp = this.currentEmpleado();
    const updated = await firstValueFrom(
      this.http.post<Orden>(`/api/ordenes/${ordenId}/cobrar`, {
        metodo_pago,
        monto_recibido: opts?.monto_recibido ?? null,
        propina: opts?.propina ?? null,
        codigo_cupon: opts?.codigo_cupon ?? null,
        cerrar_mesa: true,
        empleado_nombre: emp?.nombre ?? null,
        empleado_rol: emp?.rol ?? null,
      })
    );
    this.upsertOrden(updated);
    await Promise.all([this.loadMesas(), this.loadMetricas(), this.loadAnalitica(), this.loadAuditoria()]);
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
    this.pushToast('Reservación cancelada', `Se liberó la reserva de ${updated.cliente_nombre} y se notificó por SMS.`, 'warning');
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
      this.loadProductos(),
      this.loadMesas(),
      this.loadReservaciones(),
      this.loadLlamadas(),
      this.loadNotificaciones(),
      this.loadAnalitica(),
      this.loadMetricas(),
    ]);
    return resp;
  }

  // --- Navegación contextual y Modales ---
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

  openThermalTicket(orden: Orden): void {
    this.thermalTicketOrder.set(orden);
  }

  openSplitBill(orden: Orden): void {
    this.splitBillOrder.set(orden);
  }

  openEditOrder(orden: Orden): void {
    this.editOrderTarget.set(orden);
  }

  openTrackingInNewTab(folio: string): void {
    window.open(`/seguimiento/${encodeURIComponent(folio)}`, '_blank');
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
