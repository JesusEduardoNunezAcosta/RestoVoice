export type EstadoMesa = 'libre' | 'ocupada' | 'reservada';
export type OrigenReservacion = 'voz_ia' | 'manual';
export type EstadoReservacion = 'confirmada' | 'sentada' | 'cancelada';
export type TipoOrden = 'mesa' | 'recoger' | 'domicilio';
export type MetodoPago = 'efectivo' | 'tarjeta' | 'transferencia' | 'pendiente';
export type EstadoOrden = 'pendiente' | 'preparando' | 'lista' | 'entregada' | 'cancelada';
export type OrigenOrden = 'voz_ia' | 'pos_manual';

export type ActiveView = 'pos' | 'kds' | 'mesas' | 'llamadas' | 'config';

export interface ConfiguracionRestaurante {
  id: number;
  nombre_restaurante: string;
  direccion_completa: string;
  referencia_ubicacion: string;
  horarios_por_dia: Record<string, string>;
  telefono_recepcion: string;
  metodos_pago_aceptados: string[];
  servicios_disponibles: Record<string, boolean>;
  updated_at: string;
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
  impuestos: number;
  total: number;
  iva_incluido: boolean;
  estado: EstadoOrden;
  pagada: boolean;
  origen: OrigenOrden;
  whatsapp_enviado: boolean;
  created_at: string;
  detalles: DetalleOrden[];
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

export interface CartItem {
  producto: Producto;
  cantidad: number;
  notas: string;
  notasOpen: boolean;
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
