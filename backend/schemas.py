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
    RolEmpleado,
    TipoDescuento,
    TipoOrden,
)


# --- Upsell & Configuración del Restaurante (FAQ / Base de Conocimiento) ---
class UpsellSugerencia(BaseModel):
    id: str
    titulo: str = Field(..., min_length=2, max_length=120)
    descripcion: str = Field(default="", max_length=240)
    producto_id: Optional[int] = None
    precio_sugerido: Optional[float] = None
    mensaje_ia: str = Field(..., min_length=4, max_length=280)
    activo: bool = True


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
    sugerencias_upsell: List[Dict[str, Any]] = []
    public_base_url: str = "https://restovoice-ai-pos.onrender.com"
    zona_horaria: str = "America/Hermosillo"
    aceptar_pedidos_fuera_horario: bool = False
    costo_envio_domicilio: float = 0.0
    envio_gratis_desde: Optional[float] = None
    updated_at: datetime


class ConfiguracionRestauranteUpdate(BaseModel):
    nombre_restaurante: str = Field(..., min_length=2, max_length=150)
    direccion_completa: str = Field(..., min_length=5, max_length=280)
    referencia_ubicacion: str = Field(default="", max_length=280)
    horarios_por_dia: Dict[str, str]
    telefono_recepcion: str = Field(..., min_length=7, max_length=30)
    metodos_pago_aceptados: List[str]
    servicios_disponibles: Dict[str, bool]
    sugerencias_upsell: Optional[List[Dict[str, Any]]] = None
    public_base_url: Optional[str] = None
    zona_horaria: Optional[str] = None
    aceptar_pedidos_fuera_horario: Optional[bool] = None
    costo_envio_domicilio: Optional[float] = Field(default=None, ge=0)
    envio_gratis_desde: Optional[float] = Field(default=None, ge=0)


# --- Empleados, PIN y Roles ---
class EmpleadoOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    nombre: str
    rol: RolEmpleado
    pin: str
    activo: bool
    created_at: datetime


class EmpleadoCreate(BaseModel):
    nombre: str = Field(..., min_length=2, max_length=100)
    rol: RolEmpleado = RolEmpleado.mesero
    pin: str = Field(..., min_length=4, max_length=8, pattern=r"^\d{4,8}$")


class EmpleadoUpdate(BaseModel):
    nombre: Optional[str] = Field(default=None, min_length=2, max_length=100)
    rol: Optional[RolEmpleado] = None
    pin: Optional[str] = Field(default=None, min_length=4, max_length=8, pattern=r"^\d{4,8}$")
    activo: Optional[bool] = None


class PinLoginRequest(BaseModel):
    pin: str = Field(..., min_length=4, max_length=8)


class PermisosRol(BaseModel):
    puede_pos: bool
    puede_kds: bool
    puede_mesas: bool
    puede_llamadas: bool
    puede_analitica: bool
    puede_menu: bool
    puede_config: bool
    puede_modificar_orden: bool
    puede_iniciar_preparacion: bool
    puede_marcar_lista: bool
    puede_entregar_orden: bool
    puede_cancelar_pendiente: bool
    puede_cancelar_en_preparacion: bool
    puede_cancelar_comanda: bool
    puede_corte_caja: bool
    puede_editar_precios: bool


class PinLoginResponse(BaseModel):
    ok: bool
    empleado: EmpleadoOut
    permisos: PermisosRol


# --- Cupones de Descuento ---
class CuponCreate(BaseModel):
    codigo: str = Field(..., min_length=3, max_length=40)
    descripcion: str = Field(default="", max_length=200)
    tipo: TipoDescuento = TipoDescuento.porcentaje
    valor: float = Field(..., gt=0)
    monto_minimo: float = Field(default=0.0, ge=0)
    usos_maximos: Optional[int] = Field(default=None, ge=1)
    activo: bool = True


class CuponUpdate(BaseModel):
    descripcion: Optional[str] = Field(default=None, max_length=200)
    tipo: Optional[TipoDescuento] = None
    valor: Optional[float] = Field(default=None, gt=0)
    monto_minimo: Optional[float] = Field(default=None, ge=0)
    usos_maximos: Optional[int] = None
    activo: Optional[bool] = None


class CuponOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    codigo: str
    descripcion: str
    tipo: TipoDescuento
    valor: float
    monto_minimo: float
    activo: bool
    usos_actuales: int
    usos_maximos: Optional[int] = None
    created_at: datetime


class ValidarCuponRequest(BaseModel):
    codigo: str = Field(..., min_length=2, max_length=40)
    subtotal: float = Field(..., ge=0)


class ValidarCuponResponse(BaseModel):
    valido: bool
    codigo: str
    descuento: float
    mensaje: str
    cupon: Optional[CuponOut] = None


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


# --- Productos, Modificadores & Stock ---
class ModificadorItem(BaseModel):
    nombre: str = Field(..., min_length=1, max_length=80)
    precio_extra: float = Field(default=0.0, ge=0)


class ProductoOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    nombre: str
    descripcion: str
    categoria: str
    precio: float
    disponible: bool
    controlar_stock: bool = False
    stock_disponible: Optional[int] = None
    modificadores: List[Dict[str, Any]] = []


class ProductoCreate(BaseModel):
    nombre: str = Field(..., min_length=2, max_length=120)
    descripcion: str = Field(default="", max_length=280)
    categoria: str = Field(..., min_length=2, max_length=60)
    precio: float = Field(..., gt=0)
    disponible: bool = True
    controlar_stock: bool = False
    stock_disponible: Optional[int] = Field(default=None, ge=0)
    modificadores: List[ModificadorItem] = []
    empleado_nombre: Optional[str] = None
    empleado_rol: Optional[str] = None


class ProductoUpdate(BaseModel):
    nombre: Optional[str] = Field(default=None, min_length=2, max_length=120)
    descripcion: Optional[str] = Field(default=None, max_length=280)
    categoria: Optional[str] = Field(default=None, min_length=2, max_length=60)
    precio: Optional[float] = Field(default=None, gt=0)
    disponible: Optional[bool] = None
    controlar_stock: Optional[bool] = None
    stock_disponible: Optional[int] = Field(default=None, ge=0)
    modificadores: Optional[List[ModificadorItem]] = None
    empleado_nombre: Optional[str] = None
    empleado_rol: Optional[str] = None


class ProductoDisponibilidadUpdate(BaseModel):
    disponible: bool


class ProductoStockUpdate(BaseModel):
    controlar_stock: bool = True
    stock_disponible: int = Field(..., ge=0)
    empleado_nombre: Optional[str] = None
    empleado_rol: Optional[str] = None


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
    modificadores: List[ModificadorItem] = []


class DetalleOrdenOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    producto_id: int
    producto_nombre: str
    cantidad: int
    precio_unitario: float
    notas: Optional[str] = None
    modificadores: List[Dict[str, Any]] = []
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
    propina: float = Field(default=0.0, ge=0)
    codigo_cupon: Optional[str] = None
    pago_con_efectivo: Optional[float] = Field(default=None, ge=0)
    notas_generales: Optional[str] = Field(default=None, max_length=280)
    empleado_nombre: Optional[str] = None
    empleado_rol: Optional[str] = None
    items: List[DetalleOrdenCreate] = Field(..., min_length=1)


class OrdenAIRequest(BaseModel):
    tipo: TipoOrden = TipoOrden.recoger
    mesa_id: Optional[int] = None
    cliente_nombre: str = Field(..., min_length=1, max_length=120)
    telefono: str = Field(..., min_length=7, max_length=30)
    direccion_entrega: Optional[str] = None
    metodo_pago: MetodoPago = MetodoPago.pendiente
    iva_incluido: bool = False
    propina: float = Field(default=0.0, ge=0)
    codigo_cupon: Optional[str] = None
    pago_con_efectivo: Optional[float] = Field(default=None, ge=0)
    notas_generales: Optional[str] = Field(default=None, max_length=280)
    items: List[DetalleOrdenCreate] = Field(..., min_length=1)
    registrar_llamada: bool = False
    transcripcion: Optional[List[dict[str, Any]]] = None


class CotizarOrdenAIRequest(BaseModel):
    tipo: TipoOrden = TipoOrden.recoger
    codigo_cupon: Optional[str] = None
    propina: float = Field(default=0.0, ge=0)
    pago_con_efectivo: Optional[float] = Field(default=None, ge=0)
    items: List[DetalleOrdenCreate] = Field(..., min_length=1)


class CancelarOrdenAIRequest(BaseModel):
    telefono: Optional[str] = None
    cliente_nombre: Optional[str] = None
    motivo: str = Field(default="Cancelada por el cliente vía telefónica", max_length=240)


class ReagendarReservacionAIRequest(BaseModel):
    fecha_hora: datetime
    personas: Optional[int] = Field(default=None, ge=1, le=20)
    notas: Optional[str] = Field(default=None, max_length=255)


class OrdenModificarAIRequest(BaseModel):
    agregar_items: List[DetalleOrdenCreate] = []
    quitar_productos: List[str] = []
    actualizar_notas: Optional[str] = None
    codigo_cupon: Optional[str] = None


class OrdenModificarPOSRequest(BaseModel):
    items: List[DetalleOrdenCreate] = Field(..., min_length=1)
    empleado_nombre: Optional[str] = None
    empleado_rol: Optional[str] = None


class OrdenEstadoUpdate(BaseModel):
    estado: EstadoOrden
    motivo_cancelacion: Optional[str] = None
    reportar_nombre_troll: bool = False
    empleado_nombre: Optional[str] = None
    empleado_rol: Optional[str] = None
    pin_autorizacion: Optional[str] = None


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
    propina: Optional[float] = Field(default=None, ge=0)
    codigo_cupon: Optional[str] = None
    cerrar_mesa: bool = True
    empleado_nombre: Optional[str] = None
    empleado_rol: Optional[str] = None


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
    descuento: float = 0.0
    codigo_cupon: Optional[str] = None
    impuestos: float
    costo_envio: float = 0.0
    propina: float = 0.0
    total: float
    pago_con_efectivo: Optional[float] = None
    cambio_efectivo: Optional[float] = None
    notas_generales: Optional[str] = None
    iva_incluido: bool
    estado: EstadoOrden
    pagada: bool
    origen: OrigenOrden
    whatsapp_enviado: bool = False
    empleado_nombre: Optional[str] = None
    empleado_rol: Optional[str] = None
    cancelado_por: Optional[str] = None
    motivo_cancelacion: Optional[str] = None
    tracking_url: Optional[str] = None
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
    recordatorio_enviado: bool = False
    recordatorio_enviado_at: Optional[datetime] = None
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
    resumen_llamada: Optional[str] = None
    sentimiento: Optional[str] = None
    grabacion_url: Optional[str] = None
    vapi_call_id: Optional[str] = None
    motivo_fin: Optional[str] = None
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


# --- Métricas, Analítica, Corte de Caja y Auditoría ---
class MetricasTurnoOut(BaseModel):
    ventas_dia: float
    ordenes_activas: int
    mesas_ocupadas: int
    mesas_reservadas: int
    total_mesas: int
    llamadas_ia_hoy: int
    ordenes_ia_hoy: int
    ticket_promedio: float


class CorteCajaCreate(BaseModel):
    empleado_nombre: str = Field(default="Encargado", min_length=2, max_length=100)
    empleado_rol: str = Field(default="admin", max_length=30)
    notas: Optional[str] = Field(default=None, max_length=300)


class CorteCajaOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    folio_corte: str
    empleado_nombre: str
    empleado_rol: str
    total_ventas: float
    total_propinas: float
    total_descuentos: float
    total_efectivo: float
    total_tarjeta: float
    total_transferencia: float
    ordenes_pagadas: int
    ordenes_canceladas: int
    ordenes_ia: int
    ordenes_pos: int
    notas: Optional[str] = None
    created_at: datetime


class RegistroAuditoriaOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    empleado_nombre: str
    empleado_rol: str
    accion: str
    entidad: str
    referencia_id: Optional[str] = None
    detalle: str
    created_at: datetime
