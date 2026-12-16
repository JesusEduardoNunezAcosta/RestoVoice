export type EstadoMesa = 'libre' | 'ocupada' | 'reservada';
export type OrigenReservacion = 'voz_ia' | 'manual';
export type EstadoReservacion = 'confirmada' | 'sentada' | 'cancelada';
export type TipoOrden = 'mesa' | 'recoger' | 'domicilio';
export type MetodoPago = 'efectivo' | 'tarjeta' | 'transferencia' | 'pendiente';
export type EstadoOrden = 'pendiente' | 'preparando' | 'lista' | 'entregada' | 'cancelada';
export type OrigenOrden = 'voz_ia' | 'pos_manual';
export type RolEmpleado = 'admin' | 'cajero' | 'mesero' | 'cocina';
export type TipoDescuento = 'porcentaje' | 'monto_fijo';

export type ActiveView = 'pos' | 'kds' | 'mesas' | 'llamadas' | 'analitica' | 'menu' | 'config';

export interface UpsellSugerencia {
  id: string;
  titulo: string;
  descripcion: string;
  producto_id?: number | null;
  precio_sugerido?: number | null;
  mensaje_ia: string;
  activo: boolean;
}

export interface ConfiguracionRestaurante {
  id: number;
  nombre_restaurante: string;
  direccion_completa: string;
  referencia_ubicacion: string;
  horarios_por_dia: Record<string, string>;
  telefono_recepcion: string;
  metodos_pago_aceptados: string[];
  servicios_disponibles: Record<string, boolean>;
  sugerencias_upsell: UpsellSugerencia[];
  public_base_url: string;
  zona_horaria: string;
  aceptar_pedidos_fuera_horario: boolean;
  costo_envio_domicilio: number;
  envio_gratis_desde?: number | null;
  updated_at: string;
}

export interface Empleado {
  id: number;
  nombre: string;
  rol: RolEmpleado;
  pin: string;
  activo: boolean;
  created_at: string;
}

export interface PermisosRol {
  puede_pos: boolean;
  puede_kds: boolean;
  puede_mesas: boolean;
  puede_llamadas: boolean;
  puede_analitica: boolean;
  puede_menu: boolean;
  puede_config: boolean;
  puede_modificar_orden: boolean;
  puede_iniciar_preparacion: boolean;
  puede_marcar_lista: boolean;
  puede_entregar_orden: boolean;
  puede_cancelar_pendiente: boolean;
  puede_cancelar_en_preparacion: boolean;
  puede_cancelar_comanda: boolean;
  puede_corte_caja: boolean;
  puede_editar_precios: boolean;
}

export interface PinLoginResponse {
  ok: boolean;
  empleado: Empleado;
  permisos: PermisosRol;
}

export interface CuponDescuento {
  id: number;
  codigo: string;
  descripcion: string;
  tipo: TipoDescuento;
  valor: number;
  monto_minimo: number;
  activo: boolean;
  usos_actuales: number;
  usos_maximos?: number | null;
  created_at: string;
}

export interface ValidarCuponResponse {
  valido: boolean;
  codigo: string;
  descuento: number;
  mensaje: string;
  cupon?: CuponDescuento | null;
}

export interface ModificadorItem {
  nombre: string;
  precio_extra: number;
}

export interface NotificacionEnviada {
  id: number;
  telefono_destino: string;
  canal: string;
  evento: string;
  referencia_id?: string | null;
  mensaje: string;
  modo: string;
  estado: string;
  provider_sid?: string | null;
  created_at: string;
}

export interface AlertaTransferencia {
  titulo: string;
  telefono: string;
  cliente_nombre: string;
  motivo: string;
  telefono_recepcion: string;
  llamada_id: number;
}

export interface ReporteNombreTroll {
  id: number;
  nombre_reportado: string;
  nombre_normalizado: string;
  telefono_origen?: string | null;
  folio_orden?: string | null;
  motivo: string;
  veces_rechazado: number;
  created_at: string;
}

export interface AntiTrollDataset {
  total_base: number;
  total_palabras_ofensivas: number;
  max_articulos_orden: number;
  max_monto_mxn: number;
  max_activas_por_telefono: number;
  bloqueo_telefonos_activo: boolean;
  nombres_base: string[];
  reportados: ReporteNombreTroll[];
}

export interface Producto {
  id: number;
  nombre: string;
  descripcion: string;
  categoria: string;
  precio: number;
  disponible: boolean;
  controlar_stock: boolean;
  stock_disponible?: number | null;
  modificadores: ModificadorItem[];
}

export interface Mesa {
  id: number;
  numero: number;
  capacidad: number;
  zona: string;
  estado: EstadoMesa;
  cliente_actual?: string | null;
  consumo_acumulado: number;
  orden_activa_id?: number | null;
  orden_activa_folio?: string | null;
  reservacion_proxima?: string | null;
}

export interface DetalleOrden {
  id: number;
  producto_id: number;
  producto_nombre: string;
  cantidad: number;
  precio_unitario: number;
  notas?: string | null;
  modificadores: ModificadorItem[];
  subtotal: number;
}

export interface Orden {
  id: number;
  folio: string;
  tipo: TipoOrden;
  mesa_id?: number | null;
  mesa_numero?: number | null;
  cliente_nombre: string;
  telefono?: string | null;
  direccion_entrega?: string | null;
  metodo_pago: MetodoPago;
  subtotal: number;
  descuento: number;
  codigo_cupon?: string | null;
  impuestos: number;
  costo_envio?: number;
  propina: number;
  total: number;
  pago_con_efectivo?: number | null;
  cambio_efectivo?: number | null;
  notas_generales?: string | null;
  iva_incluido: boolean;
  estado: EstadoOrden;
  pagada: boolean;
  origen: OrigenOrden;
  whatsapp_enviado: boolean;
  empleado_nombre?: string | null;
  empleado_rol?: string | null;
  cancelado_por?: string | null;
  motivo_cancelacion?: string | null;
  tracking_url?: string | null;
  created_at: string;
  detalles: DetalleOrden[];
}

export interface PublicTrackingOrder {
  folio: string;
  restaurante: string;
  direccion_restaurante: string;
  telefono_restaurante: string;
  cliente_nombre: string;
  tipo: TipoOrden;
  mesa_numero?: number | null;
  estado: EstadoOrden;
  paso_actual: number;
  estado_titulo: string;
  tiempo_estimado: string;
  minutos_transcurridos: number;
  metodo_pago: MetodoPago;
  pagada: boolean;
  subtotal: number;
  descuento: number;
  codigo_cupon?: string | null;
  impuestos: number;
  propina: number;
  total: number;
  motivo_cancelacion?: string | null;
  created_at: string;
  items: Array<{
    cantidad: number;
    nombre: string;
    precio_unitario: number;
    subtotal: number;
    notas?: string | null;
    modificadores: ModificadorItem[];
  }>;
}

export interface Reservacion {
  id: number;
  cliente_nombre: string;
  telefono: string;
  fecha_hora: string;
  personas: number;
  mesa_id?: number | null;
  mesa_numero?: number | null;
  mesa_zona?: string | null;
  origen: OrigenReservacion;
  estado: EstadoReservacion;
  notas?: string | null;
  whatsapp_enviado: boolean;
  recordatorio_enviado: boolean;
  recordatorio_enviado_at?: string | null;
  created_at: string;
}

export interface MensajeTranscripcion {
  rol: 'cliente' | 'ia' | 'tool';
  texto: string;
  hora?: string;
  tool_name?: string;
  tool_result?: Record<string, unknown>;
}

export interface RegistroLlamada {
  id: number;
  telefono: string;
  duracion_segundos: number;
  intencion: string;
  transcripcion: MensajeTranscripcion[];
  herramientas_usadas: string[];
  referencia_id?: string | null;
  whatsapp_enviado: boolean;
  escalada_humano: boolean;
  resumen_llamada?: string | null;
  sentimiento?: string | null;
  grabacion_url?: string | null;
  vapi_call_id?: string | null;
  motivo_fin?: string | null;
  created_at: string;
}

export interface MetricasTurno {
  ventas_dia: number;
  ordenes_activas: number;
  mesas_ocupadas: number;
  mesas_reservadas: number;
  total_mesas: number;
  llamadas_ia_hoy: number;
  ordenes_ia_hoy: number;
  ticket_promedio: number;
}

export interface AnaliticaResumen {
  totales_turno: {
    ventas_totales: number;
    ventas_pagadas: number;
    por_cobrar: number;
    propinas: number;
    descuentos: number;
    total_ordenes: number;
    ordenes_pagadas: number;
    ordenes_canceladas: number;
    ticket_promedio: number;
    llamadas_ia: number;
    tasa_conversion_ia: number;
  };
  por_metodo_pago: Array<{ metodo: string; label: string; total: number; ordenes: number }>;
  origen_ordenes: {
    voz_ia: { ordenes: number; ingresos: number; porcentaje: number };
    pos_manual: { ordenes: number; ingresos: number; porcentaje: number };
  };
  ventas_por_hora: Array<{ hora: string; hora_num: number; ventas: number; ordenes: number }>;
  top_platillos: Array<{ producto_id: number; nombre: string; categoria: string; unidades: number; ingresos: number }>;
}

export interface CorteCaja {
  id: number;
  folio_corte: string;
  empleado_nombre: string;
  empleado_rol: string;
  total_ventas: number;
  total_propinas: number;
  total_descuentos: number;
  total_efectivo: number;
  total_tarjeta: number;
  total_transferencia: number;
  ordenes_pagadas: number;
  ordenes_canceladas: number;
  ordenes_ia: number;
  ordenes_pos: number;
  notas?: string | null;
  created_at: string;
}

export interface RegistroAuditoria {
  id: number;
  empleado_nombre: string;
  empleado_rol: string;
  accion: string;
  entidad: string;
  referencia_id?: string | null;
  detalle: string;
  created_at: string;
}

export interface CartItem {
  key: string;
  producto: Producto;
  cantidad: number;
  notas: string;
  notasOpen: boolean;
  modificadores: ModificadorItem[];
}

export interface ToastNotification {
  id: string;
  titulo: string;
  mensaje: string;
  tipo: 'ai' | 'success' | 'warning' | 'error' | 'urgent';
  referencia?: string;
}

export interface SimularLlamadaResponse {
  ok: boolean;
  intencion: string;
  herramientas_usadas: string[];
  referencia_id?: string | null;
  resumen_accion: string;
  llamada: RegistroLlamada;
  datos_creados?: Record<string, unknown> | null;
}
