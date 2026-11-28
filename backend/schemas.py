from datetime import datetime
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, ConfigDict, Field

from models import (
    EstadoMesa,
    EstadoOrden,
    EstadoReservacion,
    MetodoPago,
    OrigenOrden,
    OrigenReservacion,
    TipoOrden,
)


# --- Configuración del Restaurante (FAQ / Base de Conocimiento) ---
class ConfiguracionRestauranteOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    nombre_restaurante: str
    direccion_completa: str
    referencia_ubicacion: str
    horarios_por_dia: Dict[str, str]
    telefono_recepcion: str
    metodos_pago_aceptados: List[str]
    servicios_disponibles: Dict[str, bool]
    updated_at: datetime


class ConfiguracionRestauranteUpdate(BaseModel):
    nombre_restaurante: str = Field(..., min_length=2, max_length=150)
    direccion_completa: str = Field(..., min_length=5, max_length=280)
    referencia_ubicacion: str = Field(default="", max_length=280)
    horarios_por_dia: Dict[str, str]
    telefono_recepcion: str = Field(..., min_length=7, max_length=30)
    metodos_pago_aceptados: List[str]
    servicios_disponibles: Dict[str, bool]


# --- Notificaciones WhatsApp / SMS ---
class NotificacionEnviadaOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    telefono_destino: str
    canal: str
    evento: str
    referencia_id: Optional[str] = None
    mensaje: str
    modo: str
    estado: str
    provider_sid: Optional[str] = None
    created_at: datetime


# --- Productos ---
class ProductoOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    nombre: str
    descripcion: str
    categoria: str
    precio: float
    disponible: bool


class ProductoDisponibilidadUpdate(BaseModel):
    disponible: bool


# --- Mesas ---
class MesaUpdate(BaseModel):
    estado: EstadoMesa


class MesaOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    numero: int
    capacidad: int
    zona: str
    estado: EstadoMesa
    cliente_actual: Optional[str] = None
    consumo_acumulado: float = 0.0
    orden_activa_id: Optional[int] = None
    orden_activa_folio: Optional[str] = None
    reservacion_proxima: Optional[str] = None


# --- Detalle de Orden & Órdenes ---
class DetalleOrdenCreate(BaseModel):
    producto_id: Optional[int] = None
    nombre_producto: Optional[str] = None
    cantidad: int = Field(..., ge=1, le=50)
    notas: Optional[str] = None


class DetalleOrdenOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    producto_id: int
    producto_nombre: str
    cantidad: int
    precio_unitario: float
    notas: Optional[str] = None
    subtotal: float


class OrdenCreate(BaseModel):
    tipo: TipoOrden = TipoOrden.mesa
    mesa_id: Optional[int] = None
    cliente_nombre: str = Field(..., min_length=1, max_length=120)
    telefono: Optional[str] = None
    direccion_entrega: Optional[str] = None
    metodo_pago: MetodoPago = MetodoPago.pendiente
    iva_incluido: bool = False
    pagada: bool = False
    origen: OrigenOrden = OrigenOrden.pos_manual
    items: List[DetalleOrdenCreate] = Field(..., min_length=1)


class OrdenAIRequest(BaseModel):
    tipo: TipoOrden = TipoOrden.recoger
    mesa_id: Optional[int] = None
    cliente_nombre: str = Field(..., min_length=1, max_length=120)
    telefono: str = Field(..., min_length=7, max_length=30)
    direccion_entrega: Optional[str] = None
    metodo_pago: MetodoPago = MetodoPago.pendiente
    iva_incluido: bool = False
    items: List[DetalleOrdenCreate] = Field(..., min_length=1)
    registrar_llamada: bool = False
    transcripcion: Optional[List[dict[str, Any]]] = None


class OrdenEstadoUpdate(BaseModel):
    estado: EstadoOrden
    motivo_cancelacion: Optional[str] = None
    reportar_nombre_troll: bool = False


class ReporteNombreTrollCreate(BaseModel):
    nombre: str = Field(..., min_length=2, max_length=120)
    telefono_origen: Optional[str] = None
    folio_orden: Optional[str] = None
    motivo: str = Field(default="Nombre falso / albur", max_length=200)


class ReporteNombreTrollOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    nombre_reportado: str
    nombre_normalizado: str
    telefono_origen: Optional[str] = None
    folio_orden: Optional[str] = None
    motivo: str
    veces_rechazado: int
    created_at: datetime


class OrdenCobroRequest(BaseModel):
    metodo_pago: MetodoPago
    monto_recibido: Optional[float] = None
    cerrar_mesa: bool = True


class OrdenOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    folio: str
    tipo: TipoOrden
    mesa_id: Optional[int] = None
    mesa_numero: Optional[int] = None
    cliente_nombre: str
    telefono: Optional[str] = None
    direccion_entrega: Optional[str] = None
    metodo_pago: MetodoPago
    subtotal: float
    impuestos: float
    total: float
    iva_incluido: bool
    estado: EstadoOrden
    pagada: bool
    origen: OrigenOrden
    whatsapp_enviado: bool = False
    created_at: datetime
    detalles: List[DetalleOrdenOut] = []


# --- Reservaciones ---
class ReservacionCreate(BaseModel):
    cliente_nombre: str = Field(..., min_length=1, max_length=120)
    telefono: str = Field(..., min_length=7, max_length=30)
    fecha_hora: datetime
    personas: int = Field(..., ge=1, le=20)
    mesa_id: Optional[int] = None
    notas: Optional[str] = None
    origen: OrigenReservacion = OrigenReservacion.manual


class ReservacionAIRequest(BaseModel):
    cliente_nombre: str = Field(..., min_length=1, max_length=120)
    telefono: str = Field(..., min_length=7, max_length=30)
    fecha_hora: datetime
    personas: int = Field(..., ge=1, le=20)
    notas: Optional[str] = None
    registrar_llamada: bool = False
    transcripcion: Optional[List[dict[str, Any]]] = None


class ReservacionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    cliente_nombre: str
    telefono: str
    fecha_hora: datetime
    personas: int
    mesa_id: Optional[int] = None
    mesa_numero: Optional[int] = None
    mesa_zona: Optional[str] = None
    origen: OrigenReservacion
    estado: EstadoReservacion
    notas: Optional[str] = None
    whatsapp_enviado: bool = False
    created_at: datetime


# --- Transferencia a Humano ---
class TransferirHumanoRequest(BaseModel):
    telefono: str = Field(..., min_length=7, max_length=30)
    motivo: str = Field(default="Solicitud directa del cliente para hablar con recepción", max_length=300)
    cliente_nombre: Optional[str] = None
    resumen_conversacion: Optional[str] = None
    transcripcion: Optional[List[dict[str, Any]]] = None


class TransferirHumanoResponse(BaseModel):
    ok: bool
    accion: str
    telefono_recepcion: str
    nombre_restaurante: str
    alerta_emitida: str
    llamada_id: int


# --- Llamadas IA & Simulador ---
class RegistroLlamadaOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    telefono: str
    duracion_segundos: int
    intencion: str
    transcripcion: List[dict[str, Any]]
    herramientas_usadas: List[str]
    referencia_id: Optional[str] = None
    whatsapp_enviado: bool = False
    escalada_humano: bool = False
    created_at: datetime


class SimularLlamadaRequest(BaseModel):
    prompt: str = Field(..., min_length=2, max_length=600)
    telefono: str = "+52 55 4821 9034"
    escenario: Optional[str] = None


class SimularLlamadaResponse(BaseModel):
    ok: bool
    intencion: str
    herramientas_usadas: List[str]
    referencia_id: Optional[str] = None
    resumen_accion: str
    llamada: RegistroLlamadaOut
    datos_creados: Optional[dict[str, Any]] = None


# --- Métricas ---
class MetricasTurnoOut(BaseModel):
    ventas_dia: float
    ordenes_activas: int
    mesas_ocupadas: int
    mesas_reservadas: int
    total_mesas: int
    llamadas_ia_hoy: int
    ordenes_ia_hoy: int
    ticket_promedio: float
