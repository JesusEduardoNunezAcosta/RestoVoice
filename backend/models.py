from datetime import datetime, timezone
from decimal import Decimal
import enum
from typing import Any, List, Optional

from sqlalchemy import (
    Boolean,
    DateTime,
    Enum as SAEnum,
    ForeignKey,
    Integer,
    JSON,
    Numeric,
    String,
    Text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class EstadoMesa(str, enum.Enum):
    libre = "libre"
    ocupada = "ocupada"
    reservada = "reservada"


class OrigenReservacion(str, enum.Enum):
    voz_ia = "voz_ia"
    manual = "manual"


class EstadoReservacion(str, enum.Enum):
    confirmada = "confirmada"
    sentada = "sentada"
    cancelada = "cancelada"


class TipoOrden(str, enum.Enum):
    mesa = "mesa"
    recoger = "recoger"
    domicilio = "domicilio"


class MetodoPago(str, enum.Enum):
    efectivo = "efectivo"
    tarjeta = "tarjeta"
    transferencia = "transferencia"
    pendiente = "pendiente"


class EstadoOrden(str, enum.Enum):
    pendiente = "pendiente"
    preparando = "preparando"
    lista = "lista"
    entregada = "entregada"
    cancelada = "cancelada"


class OrigenOrden(str, enum.Enum):
    voz_ia = "voz_ia"
    pos_manual = "pos_manual"


class RolEmpleado(str, enum.Enum):
    admin = "admin"
    cajero = "cajero"
    mesero = "mesero"
    cocina = "cocina"


class TipoDescuento(str, enum.Enum):
    porcentaje = "porcentaje"
    monto_fijo = "monto_fijo"


class ConfiguracionRestaurante(Base):
    __tablename__ = "configuracion_restaurante"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    nombre_restaurante: Mapped[str] = mapped_column(String(150), nullable=False)
    direccion_completa: Mapped[str] = mapped_column(String(280), nullable=False)
    referencia_ubicacion: Mapped[str] = mapped_column(String(280), nullable=False, default="")
    horarios_por_dia: Mapped[dict[str, str]] = mapped_column(JSON, nullable=False, default=dict)
    telefono_recepcion: Mapped[str] = mapped_column(String(30), nullable=False)
    metodos_pago_aceptados: Mapped[List[str]] = mapped_column(JSON, nullable=False, default=list)
    servicios_disponibles: Mapped[dict[str, bool]] = mapped_column(JSON, nullable=False, default=dict)
    sugerencias_upsell: Mapped[List[dict[str, Any]]] = mapped_column(JSON, nullable=False, default=list)
    public_base_url: Mapped[str] = mapped_column(
        String(255), nullable=False, default="https://restovoice-ai-pos.onrender.com"
    )
    zona_horaria: Mapped[str] = mapped_column(String(60), nullable=False, default="America/Hermosillo")
    aceptar_pedidos_fuera_horario: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    costo_envio_domicilio: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False, default=Decimal("0.00"))
    envio_gratis_desde: Mapped[Optional[Decimal]] = mapped_column(Numeric(10, 2), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow)


class Empleado(Base):
    __tablename__ = "empleados"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    nombre: Mapped[str] = mapped_column(String(100), nullable=False)
    rol: Mapped[RolEmpleado] = mapped_column(
        SAEnum(RolEmpleado, native_enum=False),
        nullable=False,
        default=RolEmpleado.mesero,
    )
    pin: Mapped[str] = mapped_column(String(8), unique=True, nullable=False, index=True)
    activo: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)


class CuponDescuento(Base):
    __tablename__ = "cupones_descuento"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    codigo: Mapped[str] = mapped_column(String(40), unique=True, nullable=False, index=True)
    descripcion: Mapped[str] = mapped_column(String(200), nullable=False, default="")
    tipo: Mapped[TipoDescuento] = mapped_column(
        SAEnum(TipoDescuento, native_enum=False),
        nullable=False,
        default=TipoDescuento.porcentaje,
    )
    valor: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False)
    monto_minimo: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False, default=Decimal("0.00"))
    activo: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    usos_actuales: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    usos_maximos: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)


class Mesa(Base):
    __tablename__ = "mesas"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    numero: Mapped[int] = mapped_column(Integer, unique=True, nullable=False, index=True)
    capacidad: Mapped[int] = mapped_column(Integer, nullable=False)
    zona: Mapped[str] = mapped_column(String(50), nullable=False, default="Salón")
    estado: Mapped[EstadoMesa] = mapped_column(
        SAEnum(EstadoMesa, native_enum=False),
        nullable=False,
        default=EstadoMesa.libre,
    )

    reservaciones: Mapped[List["Reservacion"]] = relationship("Reservacion", back_populates="mesa")
    ordenes: Mapped[List["Orden"]] = relationship("Orden", back_populates="mesa")


class Producto(Base):
    __tablename__ = "productos"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    nombre: Mapped[str] = mapped_column(String(120), nullable=False, index=True)
    descripcion: Mapped[str] = mapped_column(String(280), nullable=False, default="")
    categoria: Mapped[str] = mapped_column(String(60), nullable=False, index=True)
    precio: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False)
    disponible: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    controlar_stock: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    stock_disponible: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    modificadores: Mapped[List[dict[str, Any]]] = mapped_column(JSON, nullable=False, default=list)

    detalles: Mapped[List["DetalleOrden"]] = relationship("DetalleOrden", back_populates="producto")


class Reservacion(Base):
    __tablename__ = "reservaciones"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    cliente_nombre: Mapped[str] = mapped_column(String(120), nullable=False)
    telefono: Mapped[str] = mapped_column(String(30), nullable=False, index=True)
    fecha_hora: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, index=True)
    personas: Mapped[int] = mapped_column(Integer, nullable=False)
    mesa_id: Mapped[Optional[int]] = mapped_column(ForeignKey("mesas.id"), nullable=True)
    origen: Mapped[OrigenReservacion] = mapped_column(
        SAEnum(OrigenReservacion, native_enum=False),
        nullable=False,
        default=OrigenReservacion.manual,
    )
    estado: Mapped[EstadoReservacion] = mapped_column(
        SAEnum(EstadoReservacion, native_enum=False),
        nullable=False,
        default=EstadoReservacion.confirmada,
    )
    notas: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    whatsapp_enviado: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    recordatorio_enviado: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    recordatorio_enviado_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)

    mesa: Mapped[Optional["Mesa"]] = relationship("Mesa", back_populates="reservaciones")


class Orden(Base):
    __tablename__ = "ordenes"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    folio: Mapped[str] = mapped_column(String(24), unique=True, nullable=False, index=True)
    tipo: Mapped[TipoOrden] = mapped_column(
        SAEnum(TipoOrden, native_enum=False),
        nullable=False,
        default=TipoOrden.mesa,
    )
    mesa_id: Mapped[Optional[int]] = mapped_column(ForeignKey("mesas.id"), nullable=True)
    cliente_nombre: Mapped[str] = mapped_column(String(120), nullable=False)
    telefono: Mapped[Optional[str]] = mapped_column(String(30), nullable=True, index=True)
    direccion_entrega: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    metodo_pago: Mapped[MetodoPago] = mapped_column(
        SAEnum(MetodoPago, native_enum=False),
        nullable=False,
        default=MetodoPago.pendiente,
    )
    subtotal: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False, default=Decimal("0.00"))
    descuento: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False, default=Decimal("0.00"))
    codigo_cupon: Mapped[Optional[str]] = mapped_column(String(40), nullable=True)
    impuestos: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False, default=Decimal("0.00"))
    costo_envio: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False, default=Decimal("0.00"))
    propina: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False, default=Decimal("0.00"))
    total: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False, default=Decimal("0.00"))
    pago_con_efectivo: Mapped[Optional[Decimal]] = mapped_column(Numeric(10, 2), nullable=True)
    cambio_efectivo: Mapped[Optional[Decimal]] = mapped_column(Numeric(10, 2), nullable=True)
    notas_generales: Mapped[Optional[str]] = mapped_column(String(280), nullable=True)
    iva_incluido: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    estado: Mapped[EstadoOrden] = mapped_column(
        SAEnum(EstadoOrden, native_enum=False),
        nullable=False,
        default=EstadoOrden.pendiente,
    )
    pagada: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    origen: Mapped[OrigenOrden] = mapped_column(
        SAEnum(OrigenOrden, native_enum=False),
        nullable=False,
        default=OrigenOrden.pos_manual,
    )
    whatsapp_enviado: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    empleado_nombre: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    empleado_rol: Mapped[Optional[str]] = mapped_column(String(30), nullable=True)
    cancelado_por: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    motivo_cancelacion: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)

    mesa: Mapped[Optional["Mesa"]] = relationship("Mesa", back_populates="ordenes")
    detalles: Mapped[List["DetalleOrden"]] = relationship(
        "DetalleOrden",
        back_populates="orden",
        cascade="all, delete-orphan",
    )


class DetalleOrden(Base):
    __tablename__ = "detalles_orden"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    orden_id: Mapped[int] = mapped_column(ForeignKey("ordenes.id", ondelete="CASCADE"), nullable=False, index=True)
    producto_id: Mapped[int] = mapped_column(ForeignKey("productos.id"), nullable=False)
    cantidad: Mapped[int] = mapped_column(Integer, nullable=False)
    precio_unitario: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False)
    notas: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    modificadores: Mapped[List[dict[str, Any]]] = mapped_column(JSON, nullable=False, default=list)
    subtotal: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False)

    orden: Mapped["Orden"] = relationship("Orden", back_populates="detalles")
    producto: Mapped["Producto"] = relationship("Producto", back_populates="detalles")


class RegistroLlamada(Base):
    __tablename__ = "registros_llamada"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    telefono: Mapped[str] = mapped_column(String(30), nullable=False, index=True)
    duracion_segundos: Mapped[int] = mapped_column(Integer, nullable=False, default=45)
    intencion: Mapped[str] = mapped_column(String(80), nullable=False)
    transcripcion: Mapped[List[dict[str, Any]]] = mapped_column(JSON, nullable=False, default=list)
    herramientas_usadas: Mapped[List[str]] = mapped_column(JSON, nullable=False, default=list)
    referencia_id: Mapped[Optional[str]] = mapped_column(String(60), nullable=True)
    whatsapp_enviado: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    escalada_humano: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    resumen_llamada: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    sentimiento: Mapped[Optional[str]] = mapped_column(String(30), nullable=True)
    grabacion_url: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    vapi_call_id: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)
    motivo_fin: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)


class NotificacionEnviada(Base):
    __tablename__ = "notificaciones_enviadas"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    telefono_destino: Mapped[str] = mapped_column(String(30), nullable=False, index=True)
    canal: Mapped[str] = mapped_column(String(20), nullable=False, default="whatsapp")
    evento: Mapped[str] = mapped_column(String(50), nullable=False)
    referencia_id: Mapped[Optional[str]] = mapped_column(String(60), nullable=True, index=True)
    mensaje: Mapped[str] = mapped_column(Text, nullable=False)
    modo: Mapped[str] = mapped_column(String(20), nullable=False, default="simulacion")
    estado: Mapped[str] = mapped_column(String(20), nullable=False, default="simulado")
    provider_sid: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)


class ReporteNombreTroll(Base):
    __tablename__ = "reportes_nombres_troll"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    nombre_reportado: Mapped[str] = mapped_column(String(120), nullable=False, index=True)
    nombre_normalizado: Mapped[str] = mapped_column(String(120), unique=True, nullable=False, index=True)
    telefono_origen: Mapped[Optional[str]] = mapped_column(String(30), nullable=True)
    folio_orden: Mapped[Optional[str]] = mapped_column(String(24), nullable=True)
    motivo: Mapped[str] = mapped_column(String(200), nullable=False, default="Nombre falso / albur")
    veces_rechazado: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)


class CorteCaja(Base):
    __tablename__ = "cortes_caja"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    folio_corte: Mapped[str] = mapped_column(String(24), unique=True, nullable=False, index=True)
    empleado_nombre: Mapped[str] = mapped_column(String(100), nullable=False)
    empleado_rol: Mapped[str] = mapped_column(String(30), nullable=False, default="admin")
    total_ventas: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False, default=Decimal("0.00"))
    total_propinas: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False, default=Decimal("0.00"))
    total_descuentos: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False, default=Decimal("0.00"))
    total_efectivo: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False, default=Decimal("0.00"))
    total_tarjeta: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False, default=Decimal("0.00"))
    total_transferencia: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False, default=Decimal("0.00"))
    ordenes_pagadas: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    ordenes_canceladas: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    ordenes_ia: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    ordenes_pos: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    notas: Mapped[Optional[str]] = mapped_column(String(300), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)


class RegistroAuditoria(Base):
    __tablename__ = "registros_auditoria"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    empleado_nombre: Mapped[str] = mapped_column(String(100), nullable=False)
    empleado_rol: Mapped[str] = mapped_column(String(30), nullable=False)
    accion: Mapped[str] = mapped_column(String(80), nullable=False)
    entidad: Mapped[str] = mapped_column(String(50), nullable=False)
    referencia_id: Mapped[Optional[str]] = mapped_column(String(60), nullable=True)
    detalle: Mapped[str] = mapped_column(String(300), nullable=False, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)
