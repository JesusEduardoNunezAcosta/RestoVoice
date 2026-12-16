from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP
from difflib import SequenceMatcher
import re
import unicodedata
from typing import Any, List, Optional

from fastapi import BackgroundTasks, Depends, FastAPI, HTTPException, Query, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import PlainTextResponse
from sqlalchemy import desc, func
from sqlalchemy.orm import Session, joinedload

from database import DATABASE_URL, SessionLocal, get_db, init_db
from models import (
    ConfiguracionRestaurante,
    CorteCaja,
    CuponDescuento,
    DetalleOrden,
    Empleado,
    EstadoMesa,
    EstadoOrden,
    EstadoReservacion,
    Mesa,
    MetodoPago,
    NotificacionEnviada,
    Orden,
    OrigenOrden,
    OrigenReservacion,
    Producto,
    RegistroAuditoria,
    RegistroLlamada,
    ReporteNombreTroll,
    Reservacion,
    RolEmpleado,
    TipoDescuento,
    TipoOrden,
)
from notifications import notification_service
from schemas import (
    CancelarOrdenAIRequest,
    ConfiguracionRestauranteOut,
    ConfiguracionRestauranteUpdate,
    CorteCajaCreate,
    CorteCajaOut,
    CotizarOrdenAIRequest,
    CuponCreate,
    CuponOut,
    CuponUpdate,
    DetalleOrdenOut,
    EmpleadoCreate,
    EmpleadoOut,
    EmpleadoUpdate,
    MesaOut,
    MesaUpdate,
    MetricasTurnoOut,
    NotificacionEnviadaOut,
    OrdenAIRequest,
    OrdenCobroRequest,
    OrdenCreate,
    OrdenEstadoUpdate,
    OrdenModificarAIRequest,
    OrdenModificarPOSRequest,
    OrdenOut,
    PinLoginRequest,
    PinLoginResponse,
    ProductoCreate,
    ProductoDisponibilidadUpdate,
    ProductoOut,
    ProductoStockUpdate,
    ProductoUpdate,
    ReagendarReservacionAIRequest,
    RegistroAuditoriaOut,
    RegistroLlamadaOut,
    ReporteNombreTrollCreate,
    ReporteNombreTrollOut,
    ReservacionAIRequest,
    ReservacionCreate,
    ReservacionOut,
    SimularLlamadaRequest,
    SimularLlamadaResponse,
    TransferirHumanoRequest,
    TransferirHumanoResponse,
    ValidarCuponRequest,
    ValidarCuponResponse,
)
from seed import seed_database, seed_default_config
from services_v2 import (
    build_corte_csv,
    compute_analytics_summary,
    consume_stock_for_item,
    evaluate_coupon,
    get_permisos_rol,
    log_auditoria,
    next_corte_folio,
    restore_stock_for_order,
    serialize_public_tracking,
)
from spanish_speech import (
    folio_to_spanish,
    get_local_restaurant_status,
    int_to_spanish,
    minutes_range_to_spanish,
    normalize_text_for_speech,
    percent_to_spanish,
    phone_to_spanish,
    price_to_spanish,
    time_to_spanish,
)


# ---------------------------------------------------------------------------
# WebSocket Connection Manager
# ---------------------------------------------------------------------------
class ConnectionManager:
    def __init__(self) -> None:
        self.active_connections: list[WebSocket] = []
        self.tracking_connections: dict[str, list[WebSocket]] = {}

    async def connect(self, websocket: WebSocket) -> None:
        await websocket.accept()
        self.active_connections.append(websocket)

    def disconnect(self, websocket: WebSocket) -> None:
        if websocket in self.active_connections:
            self.active_connections.remove(websocket)

    async def connect_tracking(self, folio: str, websocket: WebSocket) -> None:
        key = folio.strip().upper()
        await websocket.accept()
        self.tracking_connections.setdefault(key, []).append(websocket)

    def disconnect_tracking(self, folio: str, websocket: WebSocket) -> None:
        key = folio.strip().upper()
        conns = self.tracking_connections.get(key)
        if conns and websocket in conns:
            conns.remove(websocket)
            if not conns:
                self.tracking_connections.pop(key, None)

    async def broadcast(self, event_type: str, payload: dict[str, Any]) -> None:
        message = {
            "event": event_type,
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "data": payload,
        }
        stale: list[WebSocket] = []
        for ws in list(self.active_connections):
            try:
                await ws.send_json(message)
            except Exception:
                stale.append(ws)
        for ws in stale:
            self.disconnect(ws)

    async def broadcast_tracking(self, folio: str, tracking_payload: dict[str, Any]) -> None:
        key = folio.strip().upper()
        conns = list(self.tracking_connections.get(key, []))
        if not conns:
            return
        message = {
            "event": "seguimiento_actualizado",
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "data": tracking_payload,
        }
        stale: list[WebSocket] = []
        for ws in conns:
            try:
                await ws.send_json(message)
            except Exception:
                stale.append(ws)
        for ws in stale:
            self.disconnect_tracking(key, ws)


ws_manager = ConnectionManager()


async def _dispatch_upcoming_reservation_reminders() -> list[dict[str, Any]]:
    """Envía recordatorios SMS automáticos a reservaciones confirmadas dentro de la próxima hora."""
    sent_items: list[dict[str, Any]] = []
    now = datetime.now(timezone.utc)
    horizon = now + timedelta(minutes=65)
    with SessionLocal() as db:
        cfg = _get_or_init_config(db)
        upcoming = (
            db.query(Reservacion)
            .options(joinedload(Reservacion.mesa))
            .filter(
                Reservacion.estado == EstadoReservacion.confirmada,
                Reservacion.recordatorio_enviado == False,  # noqa: E712
            )
            .all()
        )
        for res in upcoming:
            fh = res.fecha_hora.replace(tzinfo=timezone.utc) if res.fecha_hora.tzinfo is None else res.fecha_hora
            if now - timedelta(minutes=5) <= fh <= horizon:
                ref_id = f"RES-{res.id}"
                notif = notification_service.send_reservation_reminder(
                    referencia_id=ref_id,
                    cliente_nombre=res.cliente_nombre,
                    telefono=res.telefono,
                    fecha_hora_legible=fh.strftime("%d/%m/%Y %H:%M"),
                    personas=res.personas,
                    mesa_numero=res.mesa.numero if res.mesa else None,
                    restaurante=cfg.nombre_restaurante,
                )
                res.recordatorio_enviado = True
                res.recordatorio_enviado_at = now
                res.whatsapp_enviado = True
                db.commit()
                db.refresh(res)
                out = _serialize_reservacion(res)
                await ws_manager.broadcast("notificacion_enviada", notif)
                await ws_manager.broadcast("reservacion_actualizada", out.model_dump(mode="json"))
                sent_items.append({"reservacion_id": res.id, "cliente_nombre": res.cliente_nombre, "notificacion": notif})
    return sent_items


async def _reminder_scheduler_loop() -> None:
    while True:
        try:
            await asyncio.sleep(60)
            await _dispatch_upcoming_reservation_reminders()
        except asyncio.CancelledError:
            break
        except Exception:
            await asyncio.sleep(60)


# ---------------------------------------------------------------------------
# Lifespan & FastAPI App
# ---------------------------------------------------------------------------
@asynccontextmanager
async def lifespan(_: FastAPI):
    init_db()
    with SessionLocal() as db:
        seed_database(db, force=False)
    reminder_task = asyncio.create_task(_reminder_scheduler_loop())
    try:
        yield
    finally:
        reminder_task.cancel()


app = FastAPI(
    title="RestoVoice AI + POS API",
    version="2.0.0",
    description="API REST, WebSockets (POS + Tracking Público), Roles PIN, Analítica/Corte de Caja, Menú/Stock y 12 Tools de Function Calling para RestoVoice AI + POS.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ---------------------------------------------------------------------------
# Background Notification Helpers (async so they can broadcast WS too)
# ---------------------------------------------------------------------------
async def _bg_send_reservation_confirmation(
    *,
    referencia_id: str,
    cliente_nombre: str,
    telefono: str,
    fecha_hora_legible: str,
    personas: int,
    mesa_numero: Optional[int],
    restaurante: str,
) -> None:
    notif = notification_service.send_reservation_confirmation(
        referencia_id=referencia_id,
        cliente_nombre=cliente_nombre,
        telefono=telefono,
        fecha_hora_legible=fecha_hora_legible,
        personas=personas,
        mesa_numero=mesa_numero,
        restaurante=restaurante,
    )
    await ws_manager.broadcast("notificacion_enviada", notif)


async def _bg_send_reservation_cancellation(
    *,
    referencia_id: str,
    cliente_nombre: str,
    telefono: str,
    restaurante: str,
) -> None:
    notif = notification_service.send_reservation_cancellation(
        referencia_id=referencia_id,
        cliente_nombre=cliente_nombre,
        telefono=telefono,
        restaurante=restaurante,
    )
    await ws_manager.broadcast("notificacion_enviada", notif)


async def _bg_send_order_confirmation(
    *,
    folio: str,
    cliente_nombre: str,
    telefono: str,
    tipo: str,
    resumen_items: str,
    total: float,
    restaurante: str,
    tracking_url: Optional[str] = None,
) -> None:
    notif = notification_service.send_order_confirmation(
        folio=folio,
        cliente_nombre=cliente_nombre,
        telefono=telefono,
        tipo=tipo,
        resumen_items=resumen_items,
        total=total,
        restaurante=restaurante,
        tracking_url=tracking_url,
    )
    await ws_manager.broadcast("notificacion_enviada", notif)


async def _bg_send_order_status_update(
    *,
    folio: str,
    cliente_nombre: str,
    telefono: str,
    estado: str,
    tipo: str,
    restaurante: str,
    motivo: Optional[str] = None,
    tracking_url: Optional[str] = None,
) -> None:
    notif = notification_service.send_order_status_update(
        folio=folio,
        cliente_nombre=cliente_nombre,
        telefono=telefono,
        estado=estado,
        tipo=tipo,
        restaurante=restaurante,
        motivo=motivo,
        tracking_url=tracking_url,
    )
    await ws_manager.broadcast("notificacion_enviada", notif)


# ---------------------------------------------------------------------------
# Escudo Anti-Spam / Anti-Troll (Sin bloquear teléfonos: solo rechaza la orden)
# ---------------------------------------------------------------------------
import json as _json_module
from pathlib import Path as _DatasetPath

MAX_AI_ORDER_ITEMS = 15
MAX_AI_SINGLE_ITEM_QTY = 10
MAX_AI_ORDER_TOTAL_MXN = Decimal("3500.00")
MAX_ACTIVE_UNPAID_PER_PHONE = 2


def _norm_basic(text: str) -> str:
    s = unicodedata.normalize("NFKD", text.lower().strip())
    s = "".join(ch for ch in s if not unicodedata.combining(ch))
    s = re.sub(r"[^a-z0-9\s]", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def _load_anti_troll_dataset() -> tuple[list[str], list[str]]:
    ds_file = _DatasetPath(__file__).resolve().parent / "anti_troll_dataset.json"
    if not ds_file.is_file():
        return [], []
    with open(ds_file, "r", encoding="utf-8") as f:
        data = _json_module.load(f)
    nombres = [_norm_basic(x) for x in data.get("nombres_albur_y_broma", []) if _norm_basic(x)]
    palabras = [_norm_basic(x) for x in data.get("palabras_ofensivas_o_spam", []) if _norm_basic(x)]
    return nombres, palabras


ANTI_TROLL_BASE_NAMES, ANTI_TROLL_BASE_WORDS = _load_anti_troll_dataset()


def _phone_key(phone: Optional[str]) -> str:
    d = _digits(phone)
    return d[-10:] if len(d) >= 10 else d


def _report_troll_name_in_db(
    db: Session,
    *,
    nombre: str,
    telefono_origen: Optional[str] = None,
    folio_orden: Optional[str] = None,
    motivo: str = "Nombre falso / albur",
) -> ReporteNombreTroll:
    norm_name = _norm(nombre)
    if len(norm_name) < 2:
        raise HTTPException(status_code=400, detail="Ingresa un nombre válido para reportar.")
    existing = db.query(ReporteNombreTroll).filter(ReporteNombreTroll.nombre_normalizado == norm_name).first()
    if existing:
        existing.motivo = motivo.strip() or existing.motivo
        if telefono_origen:
            existing.telefono_origen = telefono_origen
        if folio_orden:
            existing.folio_orden = folio_orden
        db.commit()
        db.refresh(existing)
        return existing

    entry = ReporteNombreTroll(
        nombre_reportado=nombre.strip(),
        nombre_normalizado=norm_name,
        telefono_origen=telefono_origen.strip() if telefono_origen else None,
        folio_orden=folio_orden,
        motivo=motivo.strip() or "Nombre falso / albur",
    )
    db.add(entry)
    db.commit()
    db.refresh(entry)
    return entry


def _match_troll_or_albur(db: Session, cliente_nombre: str) -> tuple[bool, Optional[str], Optional[ReporteNombreTroll]]:
    norm_name = _norm(cliente_nombre)
    if not norm_name:
        return False, None, None

    # 1. Revisar nombres reportados por el personal en BD
    reported_rows = db.query(ReporteNombreTroll).all()
    for rep in reported_rows:
        rn = rep.nombre_normalizado
        if rn and (rn == norm_name or rn in norm_name or SequenceMatcher(None, rn, norm_name).ratio() >= 0.86):
            return True, f"Nombre previamente reportado ('{rep.nombre_reportado}')", rep

    # 2. Revisar dataset base de albures y bromas mexicanas
    for base_name in ANTI_TROLL_BASE_NAMES:
        if base_name == norm_name or base_name in norm_name:
            return True, f"Coincide con dataset anti-albur ('{base_name}')", None
        if len(base_name) >= 7 and SequenceMatcher(None, base_name, norm_name).ratio() >= 0.85:
            return True, f"Coincidencia difusa con dataset anti-albur ('{base_name}')", None

    # 3. Revisar palabras ofensivas o de spam
    tokens = norm_name.split()
    for bad in ANTI_TROLL_BASE_WORDS:
        if any(bad in tok for tok in tokens):
            return True, f"Contiene término ofensivo o de broma ('{bad}')", None

    return False, None, None


async def _validate_anti_spam_ai_order(
    db: Session,
    *,
    telefono: str,
    cliente_nombre: str,
    items: list[dict[str, Any]],
) -> None:
    key = _phone_key(telefono)

    # 1. Detector de nombres falsos / albures (NO bloquea el número, solo rechaza esta orden)
    is_troll, reason_detail, rep_row = _match_troll_or_albur(db, cliente_nombre)
    if is_troll:
        if rep_row is not None:
            rep_row.veces_rechazado += 1
            db.commit()
        await ws_manager.broadcast(
            "alerta_spam",
            {
                "titulo": "Orden no tomada: nombre falso o albur detectado",
                "telefono": telefono,
                "motivo": f"Nombre '{cliente_nombre}' · {reason_detail}",
            },
        )
        raise HTTPException(
            status_code=400,
            detail="No pudimos registrar la orden con ese nombre porque parece ser una broma o albur. Por favor indícanos tu nombre real para tomar tu pedido.",
        )

    # 2. Límites de cantidad de artículos anti-troll (sin bloquear número)
    total_qty = sum(int(i.get("cantidad", 1)) for i in items)
    max_single = max((int(i.get("cantidad", 1)) for i in items), default=0)
    if total_qty > MAX_AI_ORDER_ITEMS or max_single > MAX_AI_SINGLE_ITEM_QTY:
        await ws_manager.broadcast(
            "alerta_spam",
            {
                "titulo": "Orden no tomada: cantidad inusual (Anti-Troll)",
                "telefono": telefono,
                "motivo": f"Intentó ordenar {total_qty} artículos en un solo pedido telefónico.",
            },
        )
        raise HTTPException(
            status_code=400,
            detail=f"Por seguridad, pedidos telefónicos de más de {MAX_AI_ORDER_ITEMS} artículos requieren confirmación directa con un encargado en recepción.",
        )

    # 3. Límite de monto máximo telefónico sin pago previo
    estimated_sum = Decimal("0.00")
    for raw_item in items:
        prod = _resolve_producto(db, raw_item.get("producto_id"), raw_item.get("nombre_producto"))
        estimated_sum += Decimal(prod.precio) * int(raw_item.get("cantidad", 1))
    estimated_total = _q2(estimated_sum * (Decimal("1.00") + IVA_RATE))
    if estimated_total > MAX_AI_ORDER_TOTAL_MXN:
        await ws_manager.broadcast(
            "alerta_spam",
            {
                "titulo": "Orden no tomada: monto superior al límite telefónico",
                "telefono": telefono,
                "motivo": f"Monto estimado ${estimated_total:.2f} MXN supera el tope (${MAX_AI_ORDER_TOTAL_MXN:.2f}).",
            },
        )
        raise HTTPException(
            status_code=400,
            detail=f"Por seguridad, pedidos telefónicos mayores a ${MAX_AI_ORDER_TOTAL_MXN:.0f} MXN requieren validación con recepción.",
        )

    # 4. Control anti-flood: máximo 2 órdenes activas sin pagar simultáneas (sin bloquear número)
    active_orders = (
        db.query(Orden)
        .filter(
            Orden.pagada == False,  # noqa: E712
            Orden.estado.in_([EstadoOrden.pendiente, EstadoOrden.preparando, EstadoOrden.lista]),
        )
        .all()
    )
    same_phone_active = [o for o in active_orders if key and _phone_key(o.telefono) == key]
    if len(same_phone_active) >= MAX_ACTIVE_UNPAID_PER_PHONE:
        await ws_manager.broadcast(
            "alerta_spam",
            {
                "titulo": "Orden no tomada: límite de pedidos activos alcanzado",
                "telefono": telefono,
                "motivo": f"Ya tiene {len(same_phone_active)} órdenes activas sin pagar en cocina.",
            },
        )
        raise HTTPException(
            status_code=429,
            detail=f"Ya tienes {len(same_phone_active)} pedidos activos en cocina en este momento. Espera a que sean entregados o comunícate con recepción para agregar más.",
        )


# ---------------------------------------------------------------------------
# Helpers de negocio, normalización y serialización
# ---------------------------------------------------------------------------
IVA_RATE = Decimal("0.16")


def _norm(text: str) -> str:
    s = unicodedata.normalize("NFKD", text.lower().strip())
    s = "".join(ch for ch in s if not unicodedata.combining(ch))
    s = re.sub(r"[^a-z0-9\s]", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def _digits(text: Optional[str]) -> str:
    return re.sub(r"\D", "", text or "")


def _q2(val: Decimal) -> Decimal:
    return val.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def _get_or_init_config(db: Session) -> ConfiguracionRestaurante:
    cfg = db.query(ConfiguracionRestaurante).first()
    if not cfg:
        cfg = seed_default_config(db)
        db.commit()
        db.refresh(cfg)
    return cfg


def _next_folio(db: Session) -> str:
    folios = [row[0] for row in db.query(Orden.folio).all()]
    max_num = 100
    for f in folios:
        m = re.search(r"(\d+)$", f or "")
        if m:
            max_num = max(max_num, int(m.group(1)))
    return f"ORD-{max_num + 1}"


def _serialize_orden(orden: Orden, base_url: Optional[str] = None) -> OrdenOut:
    detalles_out = [
        DetalleOrdenOut(
            id=d.id,
            producto_id=d.producto_id,
            producto_nombre=d.producto.nombre if d.producto else f"Producto #{d.producto_id}",
            cantidad=d.cantidad,
            precio_unitario=float(d.precio_unitario),
            notas=d.notas,
            modificadores=d.modificadores or [],
            subtotal=float(d.subtotal),
        )
        for d in orden.detalles
    ]
    return OrdenOut(
        id=orden.id,
        folio=orden.folio,
        tipo=orden.tipo,
        mesa_id=orden.mesa_id,
        mesa_numero=orden.mesa.numero if orden.mesa else None,
        cliente_nombre=orden.cliente_nombre,
        telefono=orden.telefono,
        direccion_entrega=orden.direccion_entrega,
        metodo_pago=orden.metodo_pago,
        subtotal=float(orden.subtotal),
        descuento=float(orden.descuento or 0),
        codigo_cupon=orden.codigo_cupon,
        impuestos=float(orden.impuestos),
        costo_envio=float(orden.costo_envio or 0),
        propina=float(orden.propina or 0),
        total=float(orden.total),
        pago_con_efectivo=float(orden.pago_con_efectivo) if orden.pago_con_efectivo is not None else None,
        cambio_efectivo=float(orden.cambio_efectivo) if orden.cambio_efectivo is not None else None,
        notas_generales=orden.notas_generales,
        iva_incluido=orden.iva_incluido,
        estado=orden.estado,
        pagada=orden.pagada,
        origen=orden.origen,
        whatsapp_enviado=orden.whatsapp_enviado,
        empleado_nombre=orden.empleado_nombre,
        empleado_rol=orden.empleado_rol,
        cancelado_por=orden.cancelado_por,
        motivo_cancelacion=orden.motivo_cancelacion,
        tracking_url=notification_service.build_tracking_url(orden.folio, base_url=base_url),
        created_at=orden.created_at,
        detalles=detalles_out,
    )


def _serialize_reservacion(res: Reservacion) -> ReservacionOut:
    return ReservacionOut(
        id=res.id,
        cliente_nombre=res.cliente_nombre,
        telefono=res.telefono,
        fecha_hora=res.fecha_hora,
        personas=res.personas,
        mesa_id=res.mesa_id,
        mesa_numero=res.mesa.numero if res.mesa else None,
        mesa_zona=res.mesa.zona if res.mesa else None,
        origen=res.origen,
        estado=res.estado,
        notas=res.notas,
        whatsapp_enviado=res.whatsapp_enviado,
        recordatorio_enviado=bool(res.recordatorio_enviado),
        recordatorio_enviado_at=res.recordatorio_enviado_at,
        created_at=res.created_at,
    )


def _serialize_mesa(db: Session, mesa: Mesa) -> MesaOut:
    active_orders = (
        db.query(Orden)
        .filter(
            Orden.mesa_id == mesa.id,
            Orden.pagada == False,  # noqa: E712
            Orden.estado != EstadoOrden.cancelada,
        )
        .order_by(desc(Orden.created_at))
        .all()
    )
    consumo = sum((float(o.total) for o in active_orders), 0.0)
    latest_order = active_orders[0] if active_orders else None

    next_res = (
        db.query(Reservacion)
        .filter(
            Reservacion.mesa_id == mesa.id,
            Reservacion.estado == EstadoReservacion.confirmada,
        )
        .order_by(Reservacion.fecha_hora.asc())
        .first()
    )

    cliente_actual: Optional[str] = None
    if latest_order:
        cliente_actual = latest_order.cliente_nombre
    elif next_res and mesa.estado == EstadoMesa.reservada:
        cliente_actual = next_res.cliente_nombre

    return MesaOut(
        id=mesa.id,
        numero=mesa.numero,
        capacidad=mesa.capacidad,
        zona=mesa.zona,
        estado=mesa.estado,
        cliente_actual=cliente_actual,
        consumo_acumulado=round(consumo, 2),
        orden_activa_id=latest_order.id if latest_order else None,
        orden_activa_folio=latest_order.folio if latest_order else None,
        reservacion_proxima=next_res.fecha_hora.isoformat() if next_res else None,
    )


def _compute_metrics(db: Session) -> MetricasTurnoOut:
    today_start = datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
    ordenes_hoy = (
        db.query(Orden)
        .filter(Orden.estado != EstadoOrden.cancelada, Orden.created_at >= today_start - timedelta(hours=12))
        .all()
    )
    ventas_dia = sum((float(o.total) for o in ordenes_hoy if o.pagada or o.estado != EstadoOrden.cancelada), 0.0)
    ordenes_activas = sum(
        1 for o in ordenes_hoy if o.estado in (EstadoOrden.pendiente, EstadoOrden.preparando, EstadoOrden.lista)
    )
    ordenes_ia_hoy = sum(1 for o in ordenes_hoy if o.origen == OrigenOrden.voz_ia)
    ticket_promedio = round(ventas_dia / len(ordenes_hoy), 2) if ordenes_hoy else 0.0

    mesas = db.query(Mesa).all()
    mesas_ocupadas = sum(1 for m in mesas if m.estado == EstadoMesa.ocupada)
    mesas_reservadas = sum(1 for m in mesas if m.estado == EstadoMesa.reservada)
    llamadas_ia_hoy = db.query(func.count(RegistroLlamada.id)).scalar() or 0

    return MetricasTurnoOut(
        ventas_dia=round(ventas_dia, 2),
        ordenes_activas=ordenes_activas,
        mesas_ocupadas=mesas_ocupadas,
        mesas_reservadas=mesas_reservadas,
        total_mesas=len(mesas),
        llamadas_ia_hoy=int(llamadas_ia_hoy),
        ordenes_ia_hoy=ordenes_ia_hoy,
        ticket_promedio=ticket_promedio,
    )


def _resolve_producto(db: Session, producto_id: Optional[int], nombre_producto: Optional[str]) -> Producto:
    if producto_id is not None:
        prod = db.query(Producto).filter(Producto.id == producto_id).first()
        if not prod:
            raise HTTPException(status_code=404, detail=f"Producto con ID {producto_id} no encontrado.")
        return prod

    if not nombre_producto:
        raise HTTPException(status_code=400, detail="Debes especificar 'producto_id' o 'nombre_producto'.")

    productos = db.query(Producto).all()
    query_norm = _norm(nombre_producto)
    query_tokens = set(query_norm.split())

    synonyms = {
        "hamburguesa": "hamburguesa brasa clasica",
        "hamburguesas": "hamburguesa brasa clasica",
        "burger": "hamburguesa brasa clasica",
        "burgers": "hamburguesa brasa clasica",
        "smash": "hamburguesa doble smash trufa",
        "papas": "papas gajo trufadas",
        "limonada": "limonada mineral con hierbabuena",
        "limonadas": "limonada mineral con hierbabuena",
        "horchata": "agua de horchata artesanal",
        "cerveza": "cerveza artesanal pale ale",
        "cervezas": "cerveza artesanal pale ale",
        "chela": "cerveza artesanal pale ale",
        "margarita": "margarita de mezcal maracuya",
        "margaritas": "margarita de mezcal maracuya",
        "mezcal": "margarita de mezcal maracuya",
        "guacamole": "guacamole tradicional",
        "queso": "queso fundido con chorizo",
        "arrachera": "arrachera nortena 300g",
        "salmon": "salmon al grill con esparragos",
        "enchiladas": "enchiladas suizas de pollo",
        "tacos de rib eye": "tacos de rib eye 3 pzas",
        "tacos rib eye": "tacos de rib eye 3 pzas",
        "tacos de camaron": "tacos gobernador de camaron 3 pzas",
        "tacos gobernador": "tacos gobernador de camaron 3 pzas",
        "tacos": "tacos de rib eye 3 pzas",
        "pastel": "pastel de chocolate volcan",
        "chocolate": "pastel de chocolate volcan",
        "cheesecake": "cheesecake de guayaba rosa",
        "churros": "churros con cajeta de celaya",
        "rib eye": "rib eye a la parrilla 400g",
        "ribeye": "rib eye a la parrilla 400g",
    }
    target = synonyms.get(query_norm, query_norm)
    target_tokens = set(target.split())

    best_prod: Optional[Producto] = None
    best_score = 0.0

    for p in productos:
        p_norm = _norm(p.nombre)
        if target == p_norm:
            return p
        score = SequenceMatcher(None, target, p_norm).ratio()
        if target in p_norm or p_norm in target:
            score += 0.35
        p_tokens = set(p_norm.split())
        overlap = len(target_tokens & p_tokens) + len(query_tokens & p_tokens)
        if overlap:
            score += 0.18 * overlap
        if p.disponible:
            score += 0.03
        if score > best_score:
            best_score = score
            best_prod = p

    if not best_prod or best_score < 0.42:
        raise HTTPException(
            status_code=404,
            detail=f"No se encontró un platillo coincidente con '{nombre_producto}' en el menú.",
        )
    return best_prod


def _select_optimal_table(db: Session, personas: int, mesa_id: Optional[int] = None) -> Optional[Mesa]:
    if mesa_id is not None:
        mesa = db.query(Mesa).filter(Mesa.id == mesa_id).first()
        if not mesa:
            raise HTTPException(status_code=404, detail=f"Mesa {mesa_id} no encontrada.")
        return mesa

    candidates = (
        db.query(Mesa)
        .filter(Mesa.estado == EstadoMesa.libre, Mesa.capacidad >= personas)
        .order_by(Mesa.capacidad.asc(), Mesa.numero.asc())
        .all()
    )
    return candidates[0] if candidates else None


def _resolve_item_modifiers(prod: Producto, raw_mods: Optional[list[dict[str, Any]]]) -> tuple[list[dict[str, Any]], Decimal]:
    """Resuelve modificadores seleccionados contra el catálogo del producto o extras enviados."""
    if not raw_mods:
        return [], Decimal("0.00")
    catalog_by_norm = {_norm(m.get("nombre", "")): m for m in (prod.modificadores or []) if m.get("nombre")}
    resolved: list[dict[str, Any]] = []
    extra_sum = Decimal("0.00")
    for rm in raw_mods:
        if isinstance(rm, str):
            m_name = rm.strip()
            m_price = Decimal("0.00")
        else:
            m_name = str(rm.get("nombre") or "").strip()
            m_price = Decimal(str(rm.get("precio_extra") or 0))
        if not m_name:
            continue
        cat_match = catalog_by_norm.get(_norm(m_name))
        if cat_match is not None:
            m_name = str(cat_match.get("nombre") or m_name)
            m_price = Decimal(str(cat_match.get("precio_extra") or 0))
        m_price = _q2(max(Decimal("0.00"), m_price))
        extra_sum += m_price
        resolved.append({"nombre": m_name, "precio_extra": float(m_price)})
    return resolved, _q2(extra_sum)


def _compute_delivery_fee(cfg: ConfiguracionRestaurante, tipo: TipoOrden, net_after_discount: Decimal) -> tuple[Decimal, bool, Optional[Decimal]]:
    """Calcula tarifa de envío a domicilio. Retorna (costo_envio, envio_gratis_aplicado, faltante_para_gratis)."""
    if tipo != TipoOrden.domicilio:
        return Decimal("0.00"), False, None
    base_fee = _q2(Decimal(cfg.costo_envio_domicilio or 0))
    if base_fee <= Decimal("0.00"):
        return Decimal("0.00"), False, None
    threshold = Decimal(cfg.envio_gratis_desde) if cfg.envio_gratis_desde is not None else None
    if threshold is not None and threshold > Decimal("0.00"):
        if net_after_discount >= threshold:
            return Decimal("0.00"), True, Decimal("0.00")
        return base_fee, False, _q2(threshold - net_after_discount)
    return base_fee, False, None


def _compute_dynamic_kitchen_eta(db: Session, tipo: str = "recoger") -> dict[str, Any]:
    """Calcula tiempo estimado dinámico en base a la carga real de órdenes activas en el KDS."""
    active_orders = (
        db.query(Orden)
        .options(joinedload(Orden.detalles))
        .filter(Orden.estado.in_([EstadoOrden.pendiente, EstadoOrden.preparando]))
        .all()
    )
    ordenes_en_cola = len(active_orders)
    platillos_en_cola = sum(sum(int(d.cantidad) for d in o.detalles) for o in active_orders)
    prep_min = min(55, 15 + ordenes_en_cola * 3 + (platillos_en_cola // 3))
    prep_max = prep_min + 5

    t_norm = (tipo or "recoger").strip().lower()
    if t_norm == "domicilio":
        min_m = prep_min + 15
        max_m = prep_max + 20
    else:
        min_m = prep_min
        max_m = prep_max

    carga = "baja" if ordenes_en_cola <= 2 else ("media" if ordenes_en_cola <= 5 else "alta")
    return {
        "tipo": t_norm,
        "ordenes_en_cola": ordenes_en_cola,
        "platillos_en_cola": platillos_en_cola,
        "carga_cocina": carga,
        "min_minutos": min_m,
        "max_minutos": max_m,
        "tiempo_estimado_hablado": minutes_range_to_spanish(min_m, max_m),
    }


def _recalculate_order_totals(
    *,
    raw_sum: Decimal,
    iva_incluido: bool,
    descuento: Decimal,
    propina: Decimal,
    costo_envio: Decimal = Decimal("0.00"),
) -> tuple[Decimal, Decimal, Decimal, Decimal]:
    """Retorna (subtotal, descuento, impuestos, total)."""
    desc_clamped = _q2(min(raw_sum, max(Decimal("0.00"), descuento)))
    net_raw = _q2(max(Decimal("0.00"), raw_sum - desc_clamped))
    prop = _q2(max(Decimal("0.00"), propina))
    envio = _q2(max(Decimal("0.00"), costo_envio))
    if iva_incluido:
        subtotal = _q2(net_raw / (Decimal("1.00") + IVA_RATE))
        impuestos = _q2(net_raw - subtotal)
        total = _q2(net_raw + prop + envio)
    else:
        subtotal = _q2(raw_sum)
        impuestos = _q2(net_raw * IVA_RATE)
        total = _q2(net_raw + impuestos + prop + envio)
    return subtotal, desc_clamped, impuestos, total


def _build_and_save_order(
    db: Session,
    *,
    tipo: TipoOrden,
    mesa_id: Optional[int],
    cliente_nombre: str,
    telefono: Optional[str],
    direccion_entrega: Optional[str],
    metodo_pago: MetodoPago,
    iva_incluido: bool,
    pagada: bool,
    origen: OrigenOrden,
    items: list[dict[str, Any]],
    propina: float = 0.0,
    codigo_cupon: Optional[str] = None,
    pago_con_efectivo: Optional[float] = None,
    notas_generales: Optional[str] = None,
    empleado_nombre: Optional[str] = None,
    empleado_rol: Optional[str] = None,
) -> tuple[Orden, list[Producto]]:
    if tipo == TipoOrden.mesa:
        if not mesa_id:
            raise HTTPException(status_code=400, detail="Selecciona una mesa para órdenes 'En Mesa'.")
        mesa = db.query(Mesa).filter(Mesa.id == mesa_id).first()
        if not mesa:
            raise HTTPException(status_code=404, detail="La mesa seleccionada no existe.")
    else:
        mesa = None
        if not telefono or not telefono.strip():
            raise HTTPException(
                status_code=400,
                detail="El teléfono del cliente es obligatorio para pedidos Para Recoger o A Domicilio.",
            )

    if tipo == TipoOrden.domicilio and (not direccion_entrega or not direccion_entrega.strip()):
        direccion_entrega = "Dirección confirmada por teléfono"

    detalles: list[DetalleOrden] = []
    raw_sum = Decimal("0.00")
    touched_products: list[Producto] = []

    for raw_item in items:
        prod = _resolve_producto(db, raw_item.get("producto_id"), raw_item.get("nombre_producto"))
        if not prod.disponible:
            raise HTTPException(
                status_code=400,
                detail=f"El producto '{prod.nombre}' se encuentra agotado actualmente.",
            )
        qty = int(raw_item.get("cantidad", 1))
        if qty < 1:
            raise HTTPException(status_code=400, detail="La cantidad debe ser al menos 1.")
        if consume_stock_for_item(prod, qty):
            touched_products.append(prod)

        mods_resolved, extra_unit = _resolve_item_modifiers(prod, raw_item.get("modificadores"))
        unit_price = _q2(Decimal(prod.precio) + extra_unit)
        line_sub = _q2(unit_price * qty)
        raw_sum += line_sub
        detalles.append(
            DetalleOrden(
                producto_id=prod.id,
                cantidad=qty,
                precio_unitario=unit_price,
                notas=raw_item.get("notas"),
                modificadores=mods_resolved,
                subtotal=line_sub,
            )
        )

    # Validar cupón si fue proporcionado
    descuento_amt = Decimal("0.00")
    cupon_aplicado: Optional[str] = None
    if codigo_cupon and codigo_cupon.strip():
        valido, desc_calc, msg_cup, cupon_obj = evaluate_coupon(db, codigo_cupon, raw_sum)
        if not valido or cupon_obj is None:
            raise HTTPException(status_code=400, detail=msg_cup)
        descuento_amt = desc_calc
        cupon_aplicado = cupon_obj.codigo
        cupon_obj.usos_actuales += 1

    cfg = _get_or_init_config(db)
    net_after_discount = _q2(max(Decimal("0.00"), raw_sum - descuento_amt))
    costo_envio_dec, _, _ = _compute_delivery_fee(cfg, tipo, net_after_discount)

    propina_dec = _q2(Decimal(str(propina or 0)))
    subtotal, descuento_amt, impuestos, total = _recalculate_order_totals(
        raw_sum=raw_sum,
        iva_incluido=iva_incluido,
        descuento=descuento_amt,
        propina=propina_dec,
        costo_envio=costo_envio_dec,
    )

    pago_ef_dec: Optional[Decimal] = None
    cambio_ef_dec: Optional[Decimal] = None
    nota_final = (notas_generales or "").strip() or None
    if pago_con_efectivo is not None and float(pago_con_efectivo) > 0:
        pago_ef_dec = _q2(Decimal(str(pago_con_efectivo)))
        if pago_ef_dec >= total:
            cambio_ef_dec = _q2(pago_ef_dec - total)
            aviso_cambio = f"Paga con ${float(pago_ef_dec):.2f} MXN · Llevar cambio de ${float(cambio_ef_dec):.2f} MXN"
        else:
            aviso_cambio = f"Indicó billete de ${float(pago_ef_dec):.2f} MXN"
        nota_final = f"{nota_final} · {aviso_cambio}" if nota_final else aviso_cambio

    folio = _next_folio(db)
    orden = Orden(
        folio=folio,
        tipo=tipo,
        mesa_id=mesa.id if mesa else None,
        cliente_nombre=cliente_nombre.strip(),
        telefono=telefono.strip() if telefono else None,
        direccion_entrega=direccion_entrega.strip() if direccion_entrega else None,
        metodo_pago=metodo_pago,
        subtotal=subtotal,
        descuento=descuento_amt,
        codigo_cupon=cupon_aplicado,
        impuestos=impuestos,
        costo_envio=costo_envio_dec,
        propina=propina_dec,
        total=total,
        pago_con_efectivo=pago_ef_dec,
        cambio_efectivo=cambio_ef_dec,
        notas_generales=nota_final,
        iva_incluido=iva_incluido,
        estado=EstadoOrden.pendiente,
        pagada=pagada,
        origen=origen,
        empleado_nombre=(empleado_nombre or ("RestoVoice AI" if origen == OrigenOrden.voz_ia else None)),
        empleado_rol=(empleado_rol or ("ia" if origen == OrigenOrden.voz_ia else None)),
        detalles=detalles,
    )
    db.add(orden)

    if mesa:
        mesa.estado = EstadoMesa.ocupada

    log_auditoria(
        db,
        empleado_nombre=orden.empleado_nombre or "Sistema POS",
        empleado_rol=orden.empleado_rol or "pos",
        accion="crear_orden",
        entidad="orden",
        referencia_id=folio,
        detalle=f"Orden {folio} ({tipo.value}) · ${float(total):.2f} MXN" + (f" · Cupón {cupon_aplicado}" if cupon_aplicado else ""),
    )

    db.commit()
    db.refresh(orden)
    orden = (
        db.query(Orden)
        .options(joinedload(Orden.detalles).joinedload(DetalleOrden.producto), joinedload(Orden.mesa))
        .filter(Orden.id == orden.id)
        .first()
    )
    assert orden is not None
    return orden, touched_products


async def _cancel_reservation_and_release_table(
    db: Session,
    res_id: int,
    background_tasks: BackgroundTasks,
) -> ReservacionOut:
    res = db.query(Reservacion).options(joinedload(Reservacion.mesa)).filter(Reservacion.id == res_id).first()
    if not res:
        raise HTTPException(status_code=404, detail=f"Reservación #{res_id} no encontrada.")

    res.estado = EstadoReservacion.cancelada
    mesa_to_emit: Optional[Mesa] = None
    if res.mesa and res.mesa.estado == EstadoMesa.reservada:
        other_confirmed = (
            db.query(Reservacion)
            .filter(
                Reservacion.mesa_id == res.mesa.id,
                Reservacion.id != res.id,
                Reservacion.estado == EstadoReservacion.confirmada,
            )
            .count()
        )
        if other_confirmed == 0:
            res.mesa.estado = EstadoMesa.libre
            mesa_to_emit = res.mesa

    res.whatsapp_enviado = True
    db.commit()
    db.refresh(res)
    out = _serialize_reservacion(res)

    cfg = _get_or_init_config(db)
    background_tasks.add_task(
        _bg_send_reservation_cancellation,
        referencia_id=f"RES-{res.id}",
        cliente_nombre=res.cliente_nombre,
        telefono=res.telefono,
        restaurante=cfg.nombre_restaurante,
    )

    await ws_manager.broadcast("reservacion_actualizada", out.model_dump(mode="json"))
    if mesa_to_emit:
        await ws_manager.broadcast("mesa_actualizada", _serialize_mesa(db, mesa_to_emit).model_dump(mode="json"))
    await ws_manager.broadcast("metricas_actualizadas", _compute_metrics(db).model_dump(mode="json"))
    return out


# ---------------------------------------------------------------------------
# WebSocket Endpoint
# ---------------------------------------------------------------------------
@app.websocket("/ws/pos")
async def websocket_pos(websocket: WebSocket):
    await ws_manager.connect(websocket)
    try:
        await websocket.send_json(
            {
                "event": "conectado",
                "timestamp": datetime.now(timezone.utc).isoformat(),
                "data": {"status": "online", "agent": "RestoVoice AI"},
            }
        )
        while True:
            msg = await websocket.receive_text()
            if msg == "ping":
                await websocket.send_json({"event": "pong", "timestamp": datetime.now(timezone.utc).isoformat()})
    except WebSocketDisconnect:
        ws_manager.disconnect(websocket)
    except Exception:
        ws_manager.disconnect(websocket)


@app.websocket("/ws/seguimiento/{folio}")
async def websocket_tracking(websocket: WebSocket, folio: str):
    key = folio.strip().upper()
    await ws_manager.connect_tracking(key, websocket)
    try:
        with SessionLocal() as db:
            orden = (
                db.query(Orden)
                .options(joinedload(Orden.detalles).joinedload(DetalleOrden.producto), joinedload(Orden.mesa))
                .filter(func.upper(Orden.folio) == key)
                .first()
            )
            if orden:
                cfg = _get_or_init_config(db)
                await websocket.send_json(
                    {
                        "event": "seguimiento_actualizado",
                        "timestamp": datetime.now(timezone.utc).isoformat(),
                        "data": serialize_public_tracking(orden, cfg),
                    }
                )
        while True:
            msg = await websocket.receive_text()
            if msg == "ping":
                await websocket.send_json({"event": "pong", "timestamp": datetime.now(timezone.utc).isoformat()})
    except WebSocketDisconnect:
        ws_manager.disconnect_tracking(key, websocket)
    except Exception:
        ws_manager.disconnect_tracking(key, websocket)


@app.get("/api/public/seguimiento/{folio}")
def get_public_order_tracking(folio: str, db: Session = Depends(get_db)):
    """Vista pública sin autenticación para seguimiento en vivo estilo Uber Eats / Domino's."""
    raw = folio.strip().upper().replace("#", "")
    if raw.isdigit():
        raw = f"ORD-{raw}"
    orden = (
        db.query(Orden)
        .options(joinedload(Orden.detalles).joinedload(DetalleOrden.producto), joinedload(Orden.mesa))
        .filter(func.upper(Orden.folio) == raw)
        .first()
    )
    if not orden:
        raise HTTPException(status_code=404, detail=f"No encontramos el pedido '{folio}'. Verifica tu folio.")
    cfg = _get_or_init_config(db)
    return serialize_public_tracking(orden, cfg)


# ---------------------------------------------------------------------------
# Salud, Métricas, Configuración Restaurante y Notificaciones
# ---------------------------------------------------------------------------
@app.get("/api/health")
def health_check():
    return {
        "status": "ok",
        "version": "2.1.0",
        "service": "RestoVoice AI + POS",
        "database_driver": "postgresql" if DATABASE_URL.startswith("postgresql") else "sqlite",
        "ai_voice_agent": "online",
        "twilio_mode": "twilio_live" if notification_service.is_live_enabled else "simulacion",
    }


@app.get("/api/metrics", response_model=MetricasTurnoOut)
def get_metrics(db: Session = Depends(get_db)):
    return _compute_metrics(db)


@app.get("/api/configuracion", response_model=ConfiguracionRestauranteOut)
def get_configuracion(db: Session = Depends(get_db)):
    return _get_or_init_config(db)


@app.put("/api/configuracion", response_model=ConfiguracionRestauranteOut)
async def update_configuracion(body: ConfiguracionRestauranteUpdate, db: Session = Depends(get_db)):
    cfg = _get_or_init_config(db)
    cfg.nombre_restaurante = body.nombre_restaurante.strip()
    cfg.direccion_completa = body.direccion_completa.strip()
    cfg.referencia_ubicacion = body.referencia_ubicacion.strip()
    cfg.horarios_por_dia = body.horarios_por_dia
    cfg.telefono_recepcion = body.telefono_recepcion.strip()
    cfg.metodos_pago_aceptados = [m.strip() for m in body.metodos_pago_aceptados if m.strip()]
    cfg.servicios_disponibles = body.servicios_disponibles
    if body.sugerencias_upsell is not None:
        cfg.sugerencias_upsell = body.sugerencias_upsell
    if body.public_base_url is not None and body.public_base_url.strip():
        cfg.public_base_url = body.public_base_url.strip().rstrip("/")
    if body.zona_horaria is not None and body.zona_horaria.strip():
        cfg.zona_horaria = body.zona_horaria.strip()
    if body.aceptar_pedidos_fuera_horario is not None:
        cfg.aceptar_pedidos_fuera_horario = bool(body.aceptar_pedidos_fuera_horario)
    if body.costo_envio_domicilio is not None:
        cfg.costo_envio_domicilio = _q2(Decimal(str(body.costo_envio_domicilio)))
    if "envio_gratis_desde" in body.model_fields_set:
        cfg.envio_gratis_desde = (
            _q2(Decimal(str(body.envio_gratis_desde)))
            if body.envio_gratis_desde is not None and body.envio_gratis_desde > 0
            else None
        )
    db.commit()
    db.refresh(cfg)
    out = ConfiguracionRestauranteOut.model_validate(cfg)
    await ws_manager.broadcast("configuracion_actualizada", out.model_dump(mode="json"))
    return out


# ---------------------------------------------------------------------------
# Acceso por PIN, Personal, Roles y Auditoría
# ---------------------------------------------------------------------------
@app.post("/api/auth/pin", response_model=PinLoginResponse)
def login_por_pin(body: PinLoginRequest, db: Session = Depends(get_db)):
    emp = (
        db.query(Empleado)
        .filter(Empleado.pin == body.pin.strip(), Empleado.activo == True)  # noqa: E712
        .first()
    )
    if not emp:
        raise HTTPException(status_code=401, detail="PIN incorrecto o usuario inactivo.")
    log_auditoria(
        db,
        empleado_nombre=emp.nombre,
        empleado_rol=emp.rol.value,
        accion="login_pin",
        entidad="empleado",
        referencia_id=str(emp.id),
        detalle=f"Acceso autorizado como {emp.rol.value}.",
    )
    db.commit()
    return PinLoginResponse(
        ok=True,
        empleado=EmpleadoOut.model_validate(emp),
        permisos=get_permisos_rol(emp.rol),
    )


@app.get("/api/empleados", response_model=List[EmpleadoOut])
def list_empleados(db: Session = Depends(get_db)):
    return db.query(Empleado).order_by(Empleado.id.asc()).all()


@app.post("/api/empleados", response_model=EmpleadoOut, status_code=201)
async def create_empleado(body: EmpleadoCreate, db: Session = Depends(get_db)):
    exists = db.query(Empleado).filter(Empleado.pin == body.pin.strip()).first()
    if exists:
        raise HTTPException(status_code=409, detail="Ese PIN ya está asignado a otro empleado.")
    emp = Empleado(nombre=body.nombre.strip(), rol=body.rol, pin=body.pin.strip(), activo=True)
    db.add(emp)
    log_auditoria(
        db,
        empleado_nombre="Administrador",
        empleado_rol="admin",
        accion="crear_empleado",
        entidad="empleado",
        detalle=f"Alta de {emp.nombre} ({emp.rol.value})",
    )
    db.commit()
    db.refresh(emp)
    return emp


@app.patch("/api/empleados/{empleado_id}", response_model=EmpleadoOut)
async def update_empleado(empleado_id: int, body: EmpleadoUpdate, db: Session = Depends(get_db)):
    emp = db.query(Empleado).filter(Empleado.id == empleado_id).first()
    if not emp:
        raise HTTPException(status_code=404, detail="Empleado no encontrado.")
    if body.pin is not None and body.pin.strip() != emp.pin:
        dup = db.query(Empleado).filter(Empleado.pin == body.pin.strip(), Empleado.id != emp.id).first()
        if dup:
            raise HTTPException(status_code=409, detail="Ese PIN ya está asignado a otro empleado.")
        emp.pin = body.pin.strip()
    if body.nombre is not None:
        emp.nombre = body.nombre.strip()
    if body.rol is not None:
        emp.rol = body.rol
    if body.activo is not None:
        emp.activo = body.activo
    db.commit()
    db.refresh(emp)
    return emp


@app.delete("/api/empleados/{empleado_id}")
async def delete_empleado(empleado_id: int, db: Session = Depends(get_db)):
    emp = db.query(Empleado).filter(Empleado.id == empleado_id).first()
    if not emp:
        raise HTTPException(status_code=404, detail="Empleado no encontrado.")
    if emp.rol == RolEmpleado.admin and db.query(Empleado).filter(Empleado.rol == RolEmpleado.admin, Empleado.activo == True).count() <= 1:  # noqa: E712
        raise HTTPException(status_code=400, detail="Debe existir al menos un administrador activo.")
    db.delete(emp)
    db.commit()
    return {"ok": True, "id": empleado_id}


@app.get("/api/auditoria", response_model=List[RegistroAuditoriaOut])
def list_auditoria(limit: int = Query(default=60, ge=1, le=200), db: Session = Depends(get_db)):
    return db.query(RegistroAuditoria).order_by(desc(RegistroAuditoria.created_at)).limit(limit).all()


# ---------------------------------------------------------------------------
# Cupones de Descuento
# ---------------------------------------------------------------------------
@app.get("/api/cupones", response_model=List[CuponOut])
def list_cupones(db: Session = Depends(get_db)):
    return db.query(CuponDescuento).order_by(desc(CuponDescuento.created_at)).all()


@app.post("/api/cupones", response_model=CuponOut, status_code=201)
async def create_cupon(body: CuponCreate, db: Session = Depends(get_db)):
    code = body.codigo.strip().upper().replace(" ", "")
    if db.query(CuponDescuento).filter(CuponDescuento.codigo == code).first():
        raise HTTPException(status_code=409, detail=f"Ya existe un cupón con el código '{code}'.")
    cupon = CuponDescuento(
        codigo=code,
        descripcion=body.descripcion.strip(),
        tipo=body.tipo,
        valor=Decimal(str(body.valor)),
        monto_minimo=Decimal(str(body.monto_minimo)),
        usos_maximos=body.usos_maximos,
        activo=body.activo,
    )
    db.add(cupon)
    db.commit()
    db.refresh(cupon)
    out = CuponOut.model_validate(cupon)
    await ws_manager.broadcast("cupon_actualizado", out.model_dump(mode="json"))
    return out


@app.patch("/api/cupones/{cupon_id}", response_model=CuponOut)
async def update_cupon(cupon_id: int, body: CuponUpdate, db: Session = Depends(get_db)):
    cupon = db.query(CuponDescuento).filter(CuponDescuento.id == cupon_id).first()
    if not cupon:
        raise HTTPException(status_code=404, detail="Cupón no encontrado.")
    if body.descripcion is not None:
        cupon.descripcion = body.descripcion.strip()
    if body.tipo is not None:
        cupon.tipo = body.tipo
    if body.valor is not None:
        cupon.valor = Decimal(str(body.valor))
    if body.monto_minimo is not None:
        cupon.monto_minimo = Decimal(str(body.monto_minimo))
    if body.usos_maximos is not None:
        cupon.usos_maximos = body.usos_maximos
    if body.activo is not None:
        cupon.activo = body.activo
    db.commit()
    db.refresh(cupon)
    out = CuponOut.model_validate(cupon)
    await ws_manager.broadcast("cupon_actualizado", out.model_dump(mode="json"))
    return out


@app.delete("/api/cupones/{cupon_id}")
async def delete_cupon(cupon_id: int, db: Session = Depends(get_db)):
    cupon = db.query(CuponDescuento).filter(CuponDescuento.id == cupon_id).first()
    if not cupon:
        raise HTTPException(status_code=404, detail="Cupón no encontrado.")
    db.delete(cupon)
    db.commit()
    return {"ok": True, "id": cupon_id}


@app.post("/api/cupones/validar", response_model=ValidarCuponResponse)
def validar_cupon_endpoint(body: ValidarCuponRequest, db: Session = Depends(get_db)):
    valido, desc_amt, msg, cupon = evaluate_coupon(db, body.codigo, Decimal(str(body.subtotal)))
    return ValidarCuponResponse(
        valido=valido,
        codigo=body.codigo.strip().upper(),
        descuento=float(desc_amt),
        mensaje=msg,
        cupon=CuponOut.model_validate(cupon) if cupon else None,
    )


# ---------------------------------------------------------------------------
# Analítica y Corte de Caja (PDF / CSV)
# ---------------------------------------------------------------------------
@app.get("/api/analitica/resumen")
def get_analitica_resumen(db: Session = Depends(get_db)):
    return compute_analytics_summary(db)


@app.get("/api/cortes-caja", response_model=List[CorteCajaOut])
def list_cortes_caja(db: Session = Depends(get_db)):
    return db.query(CorteCaja).order_by(desc(CorteCaja.created_at)).limit(30).all()


@app.post("/api/cortes-caja", response_model=CorteCajaOut, status_code=201)
async def create_corte_caja(body: CorteCajaCreate, db: Session = Depends(get_db)):
    summary = compute_analytics_summary(db)
    t = summary["totales_turno"]
    mp_map = {m["metodo"]: m["total"] for m in summary["por_metodo_pago"]}
    orig = summary["origen_ordenes"]
    folio = next_corte_folio(db)

    corte = CorteCaja(
        folio_corte=folio,
        empleado_nombre=body.empleado_nombre.strip(),
        empleado_rol=body.empleado_rol.strip(),
        total_ventas=Decimal(str(t["ventas_totales"])),
        total_propinas=Decimal(str(t["propinas"])),
        total_descuentos=Decimal(str(t["descuentos"])),
        total_efectivo=Decimal(str(mp_map.get("efectivo", 0.0))),
        total_tarjeta=Decimal(str(mp_map.get("tarjeta", 0.0))),
        total_transferencia=Decimal(str(mp_map.get("transferencia", 0.0))),
        ordenes_pagadas=int(t["ordenes_pagadas"]),
        ordenes_canceladas=int(t["ordenes_canceladas"]),
        ordenes_ia=int(orig["voz_ia"]["ordenes"]),
        ordenes_pos=int(orig["pos_manual"]["ordenes"]),
        notas=body.notas.strip() if body.notas else None,
    )
    db.add(corte)
    log_auditoria(
        db,
        empleado_nombre=corte.empleado_nombre,
        empleado_rol=corte.empleado_rol,
        accion="corte_caja",
        entidad="corte_caja",
        referencia_id=folio,
        detalle=f"Corte {folio} · Ventas ${t['ventas_totales']:.2f} MXN · Propinas ${t['propinas']:.2f}",
    )
    db.commit()
    db.refresh(corte)
    out = CorteCajaOut.model_validate(corte)
    await ws_manager.broadcast("corte_caja_creado", out.model_dump(mode="json"))
    return out


@app.get("/api/cortes-caja/export.csv")
def export_corte_caja_csv(db: Session = Depends(get_db)):
    csv_text = build_corte_csv(db)
    filename = f"RestoVoice_CorteCaja_{datetime.now().strftime('%Y%m%d_%H%M')}.csv"
    return PlainTextResponse(
        content=csv_text,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@app.get("/api/notificaciones", response_model=List[NotificacionEnviadaOut])
def list_notificaciones(db: Session = Depends(get_db)):
    return db.query(NotificacionEnviada).order_by(desc(NotificacionEnviada.created_at)).limit(50).all()


# ---------------------------------------------------------------------------
# Control Anti-Troll / Dataset de Nombres Falsos y Albures (Sin bloqueo de teléfonos)
# ---------------------------------------------------------------------------
@app.get("/api/anti-troll/dataset")
def get_anti_troll_dataset(db: Session = Depends(get_db)):
    reportes = db.query(ReporteNombreTroll).order_by(desc(ReporteNombreTroll.created_at)).all()
    return {
        "total_base": len(ANTI_TROLL_BASE_NAMES),
        "total_palabras_ofensivas": len(ANTI_TROLL_BASE_WORDS),
        "max_articulos_orden": MAX_AI_ORDER_ITEMS,
        "max_monto_mxn": float(MAX_AI_ORDER_TOTAL_MXN),
        "max_activas_por_telefono": MAX_ACTIVE_UNPAID_PER_PHONE,
        "bloqueo_telefonos_activo": False,
        "nombres_base": ANTI_TROLL_BASE_NAMES,
        "reportados": [ReporteNombreTrollOut.model_validate(r).model_dump(mode="json") for r in reportes],
    }


@app.post("/api/anti-troll/reportar", response_model=ReporteNombreTrollOut, status_code=201)
async def reportar_nombre_troll(body: ReporteNombreTrollCreate, db: Session = Depends(get_db)):
    entry = _report_troll_name_in_db(
        db,
        nombre=body.nombre,
        telefono_origen=body.telefono_origen,
        folio_orden=body.folio_orden,
        motivo=body.motivo,
    )
    out = ReporteNombreTrollOut.model_validate(entry)
    await ws_manager.broadcast("troll_reportado", out.model_dump(mode="json"))
    return out


@app.delete("/api/anti-troll/reportes/{reporte_id}")
async def eliminar_reporte_troll(reporte_id: int, db: Session = Depends(get_db)):
    entry = db.query(ReporteNombreTroll).filter(ReporteNombreTroll.id == reporte_id).first()
    if not entry:
        raise HTTPException(status_code=404, detail="Reporte no encontrado.")
    nombre = entry.nombre_reportado
    db.delete(entry)
    db.commit()
    await ws_manager.broadcast("troll_reporte_eliminado", {"id": reporte_id, "nombre": nombre})
    return {"ok": True, "id": reporte_id, "nombre": nombre}


# ---------------------------------------------------------------------------
# POS Endpoints: Productos
# ---------------------------------------------------------------------------
@app.get("/api/productos", response_model=List[ProductoOut])
def list_productos(
    categoria: Optional[str] = None,
    q: Optional[str] = None,
    solo_disponibles: bool = False,
    db: Session = Depends(get_db),
):
    query = db.query(Producto)
    if categoria and categoria.lower() != "todos":
        query = query.filter(Producto.categoria == categoria)
    if solo_disponibles:
        query = query.filter(Producto.disponible == True)  # noqa: E712
    productos = query.order_by(Producto.categoria.asc(), Producto.nombre.asc()).all()
    if q:
        qn = _norm(q)
        productos = [p for p in productos if qn in _norm(p.nombre) or qn in _norm(p.descripcion)]
    return productos


@app.post("/api/productos", response_model=ProductoOut, status_code=201)
async def create_producto(body: ProductoCreate, db: Session = Depends(get_db)):
    stock_val = body.stock_disponible if body.controlar_stock else None
    disp_val = body.disponible
    if body.controlar_stock and (stock_val is None or stock_val <= 0):
        stock_val = 0
        disp_val = False
    prod = Producto(
        nombre=body.nombre.strip(),
        descripcion=body.descripcion.strip(),
        categoria=body.categoria.strip(),
        precio=Decimal(str(body.precio)),
        disponible=disp_val,
        controlar_stock=body.controlar_stock,
        stock_disponible=stock_val,
        modificadores=[m.model_dump() for m in body.modificadores],
    )
    db.add(prod)
    log_auditoria(
        db,
        empleado_nombre=body.empleado_nombre or "Administrador",
        empleado_rol=body.empleado_rol or "admin",
        accion="crear_producto",
        entidad="producto",
        detalle=f"Alta platillo '{prod.nombre}' (${float(prod.precio):.2f} MXN)",
    )
    db.commit()
    db.refresh(prod)
    out = ProductoOut.model_validate(prod)
    await ws_manager.broadcast("producto_creado", out.model_dump(mode="json"))
    return out


@app.put("/api/productos/{producto_id}", response_model=ProductoOut)
async def update_producto(producto_id: int, body: ProductoUpdate, db: Session = Depends(get_db)):
    prod = db.query(Producto).filter(Producto.id == producto_id).first()
    if not prod:
        raise HTTPException(status_code=404, detail="Producto no encontrado.")
    if body.nombre is not None:
        prod.nombre = body.nombre.strip()
    if body.descripcion is not None:
        prod.descripcion = body.descripcion.strip()
    if body.categoria is not None:
        prod.categoria = body.categoria.strip()
    if body.precio is not None:
        prod.precio = Decimal(str(body.precio))
    if body.disponible is not None:
        prod.disponible = body.disponible
    if body.controlar_stock is not None:
        prod.controlar_stock = body.controlar_stock
    if body.stock_disponible is not None:
        prod.stock_disponible = body.stock_disponible
    if prod.controlar_stock:
        if prod.stock_disponible is None:
            prod.stock_disponible = 0
        prod.disponible = prod.stock_disponible > 0
    if body.modificadores is not None:
        prod.modificadores = [m.model_dump() for m in body.modificadores]
    log_auditoria(
        db,
        empleado_nombre=body.empleado_nombre or "Administrador",
        empleado_rol=body.empleado_rol or "admin",
        accion="editar_producto",
        entidad="producto",
        referencia_id=str(prod.id),
        detalle=f"Editó '{prod.nombre}' · ${float(prod.precio):.2f} MXN · stock={prod.stock_disponible}",
    )
    db.commit()
    db.refresh(prod)
    out = ProductoOut.model_validate(prod)
    await ws_manager.broadcast("producto_actualizado", out.model_dump(mode="json"))
    return out


@app.delete("/api/productos/{producto_id}")
async def delete_producto(producto_id: int, db: Session = Depends(get_db)):
    prod = db.query(Producto).filter(Producto.id == producto_id).first()
    if not prod:
        raise HTTPException(status_code=404, detail="Producto no encontrado.")
    used_count = db.query(DetalleOrden).filter(DetalleOrden.producto_id == producto_id).count()
    if used_count > 0:
        raise HTTPException(
            status_code=409,
            detail="Este platillo ya tiene historial de ventas en órdenes. Márcalo como Agotado en lugar de eliminarlo.",
        )
    nombre = prod.nombre
    db.delete(prod)
    log_auditoria(
        db,
        empleado_nombre="Administrador",
        empleado_rol="admin",
        accion="eliminar_producto",
        entidad="producto",
        referencia_id=str(producto_id),
        detalle=f"Eliminó platillo '{nombre}' del menú.",
    )
    db.commit()
    await ws_manager.broadcast("producto_eliminado", {"id": producto_id, "nombre": nombre})
    return {"ok": True, "id": producto_id, "nombre": nombre}


@app.patch("/api/productos/{producto_id}/disponibilidad", response_model=ProductoOut)
async def toggle_producto_disponibilidad(
    producto_id: int,
    body: ProductoDisponibilidadUpdate,
    db: Session = Depends(get_db),
):
    prod = db.query(Producto).filter(Producto.id == producto_id).first()
    if not prod:
        raise HTTPException(status_code=404, detail="Producto no encontrado.")
    prod.disponible = body.disponible
    if prod.controlar_stock and body.disponible and (prod.stock_disponible is None or prod.stock_disponible <= 0):
        prod.stock_disponible = 5
    db.commit()
    db.refresh(prod)
    out = ProductoOut.model_validate(prod)
    await ws_manager.broadcast("producto_actualizado", out.model_dump(mode="json"))
    return out


@app.patch("/api/productos/{producto_id}/stock", response_model=ProductoOut)
async def update_producto_stock(
    producto_id: int,
    body: ProductoStockUpdate,
    db: Session = Depends(get_db),
):
    prod = db.query(Producto).filter(Producto.id == producto_id).first()
    if not prod:
        raise HTTPException(status_code=404, detail="Producto no encontrado.")
    prod.controlar_stock = body.controlar_stock
    prod.stock_disponible = body.stock_disponible if body.controlar_stock else None
    if body.controlar_stock:
        prod.disponible = body.stock_disponible > 0
    log_auditoria(
        db,
        empleado_nombre=body.empleado_nombre or "Personal POS",
        empleado_rol=body.empleado_rol or "admin",
        accion="actualizar_stock",
        entidad="producto",
        referencia_id=str(prod.id),
        detalle=f"Stock de '{prod.nombre}' actualizado a {prod.stock_disponible} porciones.",
    )
    db.commit()
    db.refresh(prod)
    out = ProductoOut.model_validate(prod)
    await ws_manager.broadcast("producto_actualizado", out.model_dump(mode="json"))
    return out


# ---------------------------------------------------------------------------
# POS Endpoints: Mesas
# ---------------------------------------------------------------------------
@app.get("/api/mesas", response_model=List[MesaOut])
def list_mesas(db: Session = Depends(get_db)):
    mesas = db.query(Mesa).order_by(Mesa.numero.asc()).all()
    return [_serialize_mesa(db, m) for m in mesas]


@app.patch("/api/mesas/{mesa_id}", response_model=MesaOut)
async def update_mesa(mesa_id: int, body: MesaUpdate, db: Session = Depends(get_db)):
    mesa = db.query(Mesa).filter(Mesa.id == mesa_id).first()
    if not mesa:
        raise HTTPException(status_code=404, detail="Mesa no encontrada.")
    mesa.estado = body.estado
    db.commit()
    db.refresh(mesa)
    out = _serialize_mesa(db, mesa)
    await ws_manager.broadcast("mesa_actualizada", out.model_dump(mode="json"))
    await ws_manager.broadcast("metricas_actualizadas", _compute_metrics(db).model_dump(mode="json"))
    return out


# ---------------------------------------------------------------------------
# POS Endpoints: Órdenes
# ---------------------------------------------------------------------------
@app.get("/api/ordenes", response_model=List[OrdenOut])
def list_ordenes(
    activas: bool = False,
    mesa_id: Optional[int] = None,
    db: Session = Depends(get_db),
):
    query = db.query(Orden).options(
        joinedload(Orden.detalles).joinedload(DetalleOrden.producto),
        joinedload(Orden.mesa),
    )
    if activas:
        query = query.filter(Orden.estado.in_([EstadoOrden.pendiente, EstadoOrden.preparando, EstadoOrden.lista]))
    if mesa_id is not None:
        query = query.filter(Orden.mesa_id == mesa_id)
    ordenes = query.order_by(Orden.created_at.asc() if activas else Orden.created_at.desc()).all()
    return [_serialize_orden(o) for o in ordenes]


@app.get("/api/ordenes/{orden_id}", response_model=OrdenOut)
def get_orden(orden_id: int, db: Session = Depends(get_db)):
    orden = (
        db.query(Orden)
        .options(joinedload(Orden.detalles).joinedload(DetalleOrden.producto), joinedload(Orden.mesa))
        .filter(Orden.id == orden_id)
        .first()
    )
    if not orden:
        raise HTTPException(status_code=404, detail="Orden no encontrada.")
    return _serialize_orden(orden)


@app.post("/api/ordenes", response_model=OrdenOut, status_code=201)
async def create_orden_pos(
    body: OrdenCreate,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
):
    orden, touched_products = _build_and_save_order(
        db,
        tipo=body.tipo,
        mesa_id=body.mesa_id,
        cliente_nombre=body.cliente_nombre,
        telefono=body.telefono,
        direccion_entrega=body.direccion_entrega,
        metodo_pago=body.metodo_pago,
        iva_incluido=body.iva_incluido,
        pagada=body.pagada,
        origen=body.origen,
        items=[i.model_dump() for i in body.items],
        propina=body.propina,
        codigo_cupon=body.codigo_cupon,
        pago_con_efectivo=body.pago_con_efectivo,
        notas_generales=body.notas_generales,
        empleado_nombre=body.empleado_nombre,
        empleado_rol=body.empleado_rol,
    )
    cfg = _get_or_init_config(db)
    out = _serialize_orden(orden, base_url=cfg.public_base_url)

    # Si el cliente proporcionó teléfono en caja, mandar confirmación + link de tracking
    if orden.telefono:
        resumen_items = ", ".join(f"{d.cantidad}x {d.producto_nombre}" for d in out.detalles)
        orden.whatsapp_enviado = True
        db.commit()
        out.whatsapp_enviado = True
        background_tasks.add_task(
            _bg_send_order_confirmation,
            folio=orden.folio,
            cliente_nombre=orden.cliente_nombre,
            telefono=orden.telefono,
            tipo=orden.tipo.value,
            resumen_items=resumen_items,
            total=float(orden.total),
            restaurante=cfg.nombre_restaurante,
            tracking_url=out.tracking_url,
        )

    await ws_manager.broadcast("nueva_orden", out.model_dump(mode="json"))
    for tp in touched_products:
        await ws_manager.broadcast("producto_actualizado", ProductoOut.model_validate(tp).model_dump(mode="json"))
    if orden.mesa:
        await ws_manager.broadcast("mesa_actualizada", _serialize_mesa(db, orden.mesa).model_dump(mode="json"))
    await ws_manager.broadcast("metricas_actualizadas", _compute_metrics(db).model_dump(mode="json"))
    return out


@app.patch("/api/ordenes/{orden_id}/items", response_model=OrdenOut)
async def update_orden_items(
    orden_id: int,
    body: OrdenModificarPOSRequest,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
):
    """Permite a Mesero, Cajero o Admin modificar un pedido activo (agregar, editar notas/modificadores o borrar platillos sin cancelar la orden)."""
    actor_nombre = (body.empleado_nombre or "Personal POS").strip()
    actor_rol = (body.empleado_rol or "").strip().lower()
    if actor_rol == "cocina":
        raise HTTPException(
            status_code=403,
            detail="Cocina (Chef) no puede modificar los platillos del pedido. Solicítalo a un Mesero, Cajero o Administrador.",
        )

    orden = (
        db.query(Orden)
        .options(joinedload(Orden.detalles).joinedload(DetalleOrden.producto), joinedload(Orden.mesa))
        .filter(Orden.id == orden_id)
        .first()
    )
    if not orden:
        raise HTTPException(status_code=404, detail="Orden no encontrada.")
    if orden.estado in (EstadoOrden.entregada, EstadoOrden.cancelada):
        raise HTTPException(
            status_code=400,
            detail=f"No se puede modificar una orden en estado '{orden.estado.value}'.",
        )
    if not body.items:
        raise HTTPException(
            status_code=400,
            detail="No puedes dejar el pedido sin platillos. Para cancelar la orden completa, debe hacerlo Caja (si está pendiente) o Administración.",
        )

    touched_products: list[Producto] = []

    # 1. Restaurar temporalmente el stock de los detalles anteriores
    for old_det in list(orden.detalles):
        if old_det.producto and old_det.producto.controlar_stock:
            old_det.producto.stock_disponible = int(old_det.producto.stock_disponible or 0) + int(old_det.cantidad)
            if old_det.producto.stock_disponible > 0:
                old_det.producto.disponible = True
            touched_products.append(old_det.producto)

    # 2. Construir nuevos detalles validando disponibilidad y descontando stock actualizado
    new_detalles: list[DetalleOrden] = []
    raw_sum = Decimal("0.00")
    for raw_item in body.items:
        prod = _resolve_producto(db, raw_item.producto_id, raw_item.nombre_producto)
        if not prod.disponible and not prod.controlar_stock:
            raise HTTPException(status_code=400, detail=f"El producto '{prod.nombre}' está agotado.")
        if consume_stock_for_item(prod, raw_item.cantidad):
            touched_products.append(prod)
        mods_resolved, extra_unit = _resolve_item_modifiers(prod, [m.model_dump() for m in raw_item.modificadores])
        unit_price = _q2(Decimal(prod.precio) + extra_unit)
        line_sub = _q2(unit_price * raw_item.cantidad)
        raw_sum += line_sub
        new_detalles.append(
            DetalleOrden(
                producto_id=prod.id,
                cantidad=raw_item.cantidad,
                precio_unitario=unit_price,
                notas=raw_item.notas.strip() if raw_item.notas else None,
                modificadores=mods_resolved,
                subtotal=line_sub,
            )
        )

    orden.detalles.clear()
    db.flush()
    for nd in new_detalles:
        orden.detalles.append(nd)

    descuento_amt = Decimal(orden.descuento or 0)
    if orden.codigo_cupon:
        valido, desc_calc, _, _ = evaluate_coupon(db, orden.codigo_cupon, raw_sum)
        descuento_amt = desc_calc if valido else Decimal("0.00")

    subtotal, descuento_amt, impuestos, total = _recalculate_order_totals(
        raw_sum=raw_sum,
        iva_incluido=orden.iva_incluido,
        descuento=descuento_amt,
        propina=Decimal(orden.propina or 0),
    )
    orden.subtotal = subtotal
    orden.descuento = descuento_amt
    orden.impuestos = impuestos
    orden.total = total

    log_auditoria(
        db,
        empleado_nombre=actor_nombre,
        empleado_rol=actor_rol or "pos",
        accion="modificar_orden",
        entidad="orden",
        referencia_id=orden.folio,
        detalle=f"Editó platillos de {orden.folio} ({len(new_detalles)} líneas) · Nuevo total ${float(total):.2f} MXN",
    )

    cfg = _get_or_init_config(db)
    db.commit()
    db.refresh(orden)
    orden = (
        db.query(Orden)
        .options(joinedload(Orden.detalles).joinedload(DetalleOrden.producto), joinedload(Orden.mesa))
        .filter(Orden.id == orden.id)
        .first()
    )
    assert orden is not None
    out = _serialize_orden(orden, base_url=cfg.public_base_url)

    if orden.telefono:
        background_tasks.add_task(
            _bg_send_order_status_update,
            folio=orden.folio,
            cliente_nombre=orden.cliente_nombre,
            telefono=orden.telefono,
            estado="modificada",
            tipo=orden.tipo.value,
            restaurante=cfg.nombre_restaurante,
            tracking_url=out.tracking_url,
        )

    await ws_manager.broadcast("orden_actualizada", out.model_dump(mode="json"))
    await ws_manager.broadcast_tracking(orden.folio, serialize_public_tracking(orden, cfg))
    unique_touched = {p.id: p for p in touched_products}.values()
    for tp in unique_touched:
        await ws_manager.broadcast("producto_actualizado", ProductoOut.model_validate(tp).model_dump(mode="json"))
    if orden.mesa:
        await ws_manager.broadcast("mesa_actualizada", _serialize_mesa(db, orden.mesa).model_dump(mode="json"))
    await ws_manager.broadcast("metricas_actualizadas", _compute_metrics(db).model_dump(mode="json"))
    return out


@app.patch("/api/ordenes/{orden_id}/estado", response_model=OrdenOut)
async def update_orden_estado(
    orden_id: int,
    body: OrdenEstadoUpdate,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
):
    orden = (
        db.query(Orden)
        .options(joinedload(Orden.detalles).joinedload(DetalleOrden.producto), joinedload(Orden.mesa))
        .filter(Orden.id == orden_id)
        .first()
    )
    if not orden:
        raise HTTPException(status_code=404, detail="Orden no encontrada.")

    prev_estado = orden.estado
    actor_nombre = body.empleado_nombre or "Personal POS"
    actor_rol = (body.empleado_rol or "").strip().lower()

    # --- REGLAS ESTRICTAS DE PERMISOS POR ROL ---
    if actor_rol:
        if body.estado == EstadoOrden.preparando and actor_rol not in ("cocina", "admin"):
            raise HTTPException(
                status_code=403,
                detail="Solo Cocina (Chef) o Administrador puede marcar 'Iniciar Preparación'.",
            )
        if body.estado == EstadoOrden.lista and actor_rol not in ("cocina", "admin"):
            raise HTTPException(
                status_code=403,
                detail="Solo Cocina (Chef) o Administrador puede marcar una orden como 'Lista'.",
            )
        if body.estado == EstadoOrden.entregada and actor_rol not in ("mesero", "cajero", "admin"):
            raise HTTPException(
                status_code=403,
                detail="Cocina solo puede iniciar preparación y marcar lista. La entrega corresponde a Mesero, Cajero o Administrador.",
            )
        if body.estado == EstadoOrden.cancelada:
            if prev_estado == EstadoOrden.entregada:
                raise HTTPException(status_code=400, detail="Una orden ya entregada no puede cancelarse.")
            if actor_rol in ("mesero", "cocina"):
                raise HTTPException(
                    status_code=403,
                    detail="El Mesero y Cocina no pueden cancelar pedidos. Solo Cajero (si está pendiente) o Administrador puede cancelar.",
                )
            if prev_estado in (EstadoOrden.preparando, EstadoOrden.lista) and actor_rol != "admin":
                raise HTTPException(
                    status_code=403,
                    detail="Este pedido ya está en preparación o listo. Únicamente el Administrador puede cancelarlo.",
                )

    orden.estado = body.estado

    # Si se cancela, restaurar porciones de stock y liberar mesa si aplica
    mesa_actualizada: Optional[Mesa] = None
    restored_products: list[Producto] = []
    if body.estado == EstadoOrden.cancelada and prev_estado != EstadoOrden.cancelada:
        orden.cancelado_por = actor_nombre
        orden.motivo_cancelacion = body.motivo_cancelacion or "Cancelada en cocina"
        restored_products = restore_stock_for_order(orden)
        if orden.mesa:
            other_unpaid = (
                db.query(Orden)
                .filter(
                    Orden.mesa_id == orden.mesa.id,
                    Orden.id != orden.id,
                    Orden.pagada == False,  # noqa: E712
                    Orden.estado != EstadoOrden.cancelada,
                )
                .count()
            )
            if other_unpaid == 0:
                orden.mesa.estado = EstadoMesa.libre
                mesa_actualizada = orden.mesa

    # Opción 1-clic desde KDS: reportar nombre falso/albur al dataset anti-troll (sin bloquear el teléfono)
    if body.estado == EstadoOrden.cancelada and body.reportar_nombre_troll and orden.cliente_nombre:
        entry = _report_troll_name_in_db(
            db,
            nombre=orden.cliente_nombre,
            telefono_origen=orden.telefono,
            folio_orden=orden.folio,
            motivo=body.motivo_cancelacion or f"Nombre falso / albur reportado en KDS ({orden.folio})",
        )
        await ws_manager.broadcast(
            "troll_reportado",
            ReporteNombreTrollOut.model_validate(entry).model_dump(mode="json"),
        )

    cfg = _get_or_init_config(db)
    tracking_url = notification_service.build_tracking_url(orden.folio, base_url=cfg.public_base_url)

    # Notificar automáticamente por SMS al cliente en cada cambio de estado (si tiene teléfono y no fue reportada como broma)
    if orden.telefono and prev_estado != body.estado and not body.reportar_nombre_troll:
        orden.whatsapp_enviado = True
        background_tasks.add_task(
            _bg_send_order_status_update,
            folio=orden.folio,
            cliente_nombre=orden.cliente_nombre,
            telefono=orden.telefono,
            estado=body.estado.value,
            tipo=orden.tipo.value,
            restaurante=cfg.nombre_restaurante,
            motivo=body.motivo_cancelacion,
            tracking_url=tracking_url,
        )

    log_auditoria(
        db,
        empleado_nombre=actor_nombre,
        empleado_rol=actor_rol or "pos",
        accion=f"orden_{body.estado.value}",
        entidad="orden",
        referencia_id=orden.folio,
        detalle=f"Cambió {orden.folio} de {prev_estado.value} a {body.estado.value}" + (f" · {body.motivo_cancelacion}" if body.motivo_cancelacion else ""),
    )

    db.commit()
    db.refresh(orden)
    out = _serialize_orden(orden, base_url=cfg.public_base_url)
    await ws_manager.broadcast("orden_actualizada", out.model_dump(mode="json"))
    await ws_manager.broadcast_tracking(orden.folio, serialize_public_tracking(orden, cfg))
    for rp in restored_products:
        await ws_manager.broadcast("producto_actualizado", ProductoOut.model_validate(rp).model_dump(mode="json"))
    if mesa_actualizada:
        await ws_manager.broadcast("mesa_actualizada", _serialize_mesa(db, mesa_actualizada).model_dump(mode="json"))
    await ws_manager.broadcast("metricas_actualizadas", _compute_metrics(db).model_dump(mode="json"))
    return out


@app.post("/api/ordenes/{orden_id}/cobrar", response_model=OrdenOut)
async def cobrar_orden(orden_id: int, body: OrdenCobroRequest, db: Session = Depends(get_db)):
    orden = (
        db.query(Orden)
        .options(joinedload(Orden.detalles).joinedload(DetalleOrden.producto), joinedload(Orden.mesa))
        .filter(Orden.id == orden_id)
        .first()
    )
    if not orden:
        raise HTTPException(status_code=404, detail="Orden no encontrada.")

    # Si se agrega propina o cupón al momento del cobro, recalcular totales
    raw_sum = sum((Decimal(d.subtotal) for d in orden.detalles), Decimal("0.00"))
    descuento_amt = Decimal(orden.descuento or 0)
    if body.codigo_cupon and body.codigo_cupon.strip() and body.codigo_cupon.strip().upper() != (orden.codigo_cupon or ""):
        valido, desc_calc, msg_cup, cupon_obj = evaluate_coupon(db, body.codigo_cupon, raw_sum)
        if not valido or cupon_obj is None:
            raise HTTPException(status_code=400, detail=msg_cup)
        descuento_amt = desc_calc
        orden.codigo_cupon = cupon_obj.codigo
        cupon_obj.usos_actuales += 1

    propina_dec = _q2(Decimal(str(body.propina))) if body.propina is not None else Decimal(orden.propina or 0)
    subtotal, descuento_amt, impuestos, total = _recalculate_order_totals(
        raw_sum=raw_sum,
        iva_incluido=orden.iva_incluido,
        descuento=descuento_amt,
        propina=propina_dec,
    )
    orden.subtotal = subtotal
    orden.descuento = descuento_amt
    orden.impuestos = impuestos
    orden.propina = propina_dec
    orden.total = total

    if body.metodo_pago == MetodoPago.efectivo and body.monto_recibido is not None:
        if Decimal(str(body.monto_recibido)) < orden.total:
            raise HTTPException(status_code=400, detail="El monto recibido es menor al total de la cuenta.")

    orden.metodo_pago = body.metodo_pago
    orden.pagada = True
    if orden.estado == EstadoOrden.lista:
        orden.estado = EstadoOrden.entregada

    mesa_actualizada: Optional[Mesa] = None
    if orden.mesa and body.cerrar_mesa:
        other_unpaid = (
            db.query(Orden)
            .filter(
                Orden.mesa_id == orden.mesa.id,
                Orden.id != orden.id,
                Orden.pagada == False,  # noqa: E712
                Orden.estado != EstadoOrden.cancelada,
            )
            .count()
        )
        if other_unpaid == 0:
            orden.mesa.estado = EstadoMesa.libre
            mesa_actualizada = orden.mesa

    log_auditoria(
        db,
        empleado_nombre=body.empleado_nombre or "Caja POS",
        empleado_rol=body.empleado_rol or "cajero",
        accion="cobrar_orden",
        entidad="orden",
        referencia_id=orden.folio,
        detalle=f"Cobro {orden.folio} · ${float(orden.total):.2f} MXN ({body.metodo_pago.value}, propina ${float(orden.propina):.2f})",
    )

    cfg = _get_or_init_config(db)
    db.commit()
    db.refresh(orden)
    out = _serialize_orden(orden, base_url=cfg.public_base_url)
    await ws_manager.broadcast("orden_actualizada", out.model_dump(mode="json"))
    await ws_manager.broadcast_tracking(orden.folio, serialize_public_tracking(orden, cfg))
    if mesa_actualizada:
        await ws_manager.broadcast("mesa_actualizada", _serialize_mesa(db, mesa_actualizada).model_dump(mode="json"))
    await ws_manager.broadcast("metricas_actualizadas", _compute_metrics(db).model_dump(mode="json"))
    return out


# ---------------------------------------------------------------------------
# POS Endpoints: Reservaciones
# ---------------------------------------------------------------------------
@app.get("/api/reservaciones", response_model=List[ReservacionOut])
def list_reservaciones(db: Session = Depends(get_db)):
    reservas = (
        db.query(Reservacion)
        .options(joinedload(Reservacion.mesa))
        .order_by(Reservacion.fecha_hora.asc())
        .all()
    )
    return [_serialize_reservacion(r) for r in reservas]


@app.post("/api/reservaciones", response_model=ReservacionOut, status_code=201)
async def create_reservacion_pos(body: ReservacionCreate, db: Session = Depends(get_db)):
    mesa = _select_optimal_table(db, body.personas, body.mesa_id)
    if not mesa:
        raise HTTPException(
            status_code=409,
            detail=f"No hay mesas libres con capacidad para {body.personas} personas en este momento.",
        )

    res = Reservacion(
        cliente_nombre=body.cliente_nombre.strip(),
        telefono=body.telefono.strip(),
        fecha_hora=body.fecha_hora,
        personas=body.personas,
        mesa_id=mesa.id,
        origen=body.origen,
        estado=EstadoReservacion.confirmada,
        notas=body.notas,
    )
    mesa.estado = EstadoMesa.reservada
    db.add(res)
    db.commit()
    db.refresh(res)
    res = db.query(Reservacion).options(joinedload(Reservacion.mesa)).filter(Reservacion.id == res.id).first()
    assert res is not None

    out = _serialize_reservacion(res)
    await ws_manager.broadcast("nueva_reservacion", out.model_dump(mode="json"))
    await ws_manager.broadcast("mesa_actualizada", _serialize_mesa(db, mesa).model_dump(mode="json"))
    await ws_manager.broadcast("metricas_actualizadas", _compute_metrics(db).model_dump(mode="json"))
    return out


@app.post("/api/reservaciones/{res_id}/sentar", response_model=ReservacionOut)
async def sentar_reservacion(res_id: int, db: Session = Depends(get_db)):
    res = db.query(Reservacion).options(joinedload(Reservacion.mesa)).filter(Reservacion.id == res_id).first()
    if not res:
        raise HTTPException(status_code=404, detail="Reservación no encontrada.")
    if res.estado == EstadoReservacion.cancelada:
        raise HTTPException(status_code=400, detail="No se puede sentar una reservación cancelada.")

    mesa = res.mesa or _select_optimal_table(db, res.personas)
    if not mesa:
        raise HTTPException(status_code=409, detail="No hay mesa disponible para sentar a este grupo.")

    res.mesa_id = mesa.id
    res.estado = EstadoReservacion.sentada
    mesa.estado = EstadoMesa.ocupada
    db.commit()
    db.refresh(res)
    res = db.query(Reservacion).options(joinedload(Reservacion.mesa)).filter(Reservacion.id == res.id).first()
    assert res is not None

    out = _serialize_reservacion(res)
    await ws_manager.broadcast("reservacion_actualizada", out.model_dump(mode="json"))
    await ws_manager.broadcast("mesa_actualizada", _serialize_mesa(db, mesa).model_dump(mode="json"))
    await ws_manager.broadcast("metricas_actualizadas", _compute_metrics(db).model_dump(mode="json"))
    return out


@app.post("/api/reservaciones/{res_id}/cancelar", response_model=ReservacionOut)
async def cancelar_reservacion(
    res_id: int,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
):
    return await _cancel_reservation_and_release_table(db, res_id, background_tasks)


@app.post("/api/reservaciones/enviar-recordatorios")
async def trigger_reservation_reminders():
    """Ejecuta de inmediato la revisión de recordatorios SMS para reservaciones en la próxima hora."""
    sent = await _dispatch_upcoming_reservation_reminders()
    return {"ok": True, "enviados": len(sent), "detalle": sent}


@app.post("/api/reservaciones/{res_id}/recordatorio", response_model=ReservacionOut)
async def send_single_reservation_reminder(res_id: int, db: Session = Depends(get_db)):
    """Envía manualmente un SMS de recordatorio a una reservación confirmada específica."""
    res = db.query(Reservacion).options(joinedload(Reservacion.mesa)).filter(Reservacion.id == res_id).first()
    if not res:
        raise HTTPException(status_code=404, detail="Reservación no encontrada.")
    if res.estado != EstadoReservacion.confirmada:
        raise HTTPException(status_code=400, detail="Solo se pueden enviar recordatorios a reservaciones confirmadas.")
    cfg = _get_or_init_config(db)
    notif = notification_service.send_reservation_reminder(
        referencia_id=f"RES-{res.id}",
        cliente_nombre=res.cliente_nombre,
        telefono=res.telefono,
        fecha_hora_legible=res.fecha_hora.strftime("%d/%m/%Y %H:%M"),
        personas=res.personas,
        mesa_numero=res.mesa.numero if res.mesa else None,
        restaurante=cfg.nombre_restaurante,
    )
    res.recordatorio_enviado = True
    res.recordatorio_enviado_at = datetime.now(timezone.utc)
    res.whatsapp_enviado = True
    db.commit()
    db.refresh(res)
    out = _serialize_reservacion(res)
    await ws_manager.broadcast("notificacion_enviada", notif)
    await ws_manager.broadcast("reservacion_actualizada", out.model_dump(mode="json"))
    return out


# ---------------------------------------------------------------------------
# POS Endpoints: Historial de Llamadas IA
# ---------------------------------------------------------------------------
@app.get("/api/llamadas", response_model=List[RegistroLlamadaOut])
def list_llamadas(db: Session = Depends(get_db)):
    return db.query(RegistroLlamada).order_by(desc(RegistroLlamada.created_at)).all()


RECORDINGS_DIR = _DatasetPath(__file__).resolve().parent / "recordings"


def _cached_recording_path(llamada_id: int) -> Optional[_DatasetPath]:
    for ext in (".wav", ".mp3", ".ogg"):
        p = RECORDINGS_DIR / f"call_{llamada_id}{ext}"
        if p.is_file() and p.stat().st_size > 256:
            return p
    return None


def _is_valid_audio_response(resp: Any) -> bool:
    if resp.status_code != 200 or not resp.content or len(resp.content) < 256:
        return False
    ct = (resp.headers.get("content-type") or "").lower()
    if any(bad in ct for bad in ("xml", "html", "json", "text/plain")):
        return False
    head = resp.content[:32].lstrip()
    if head.startswith(b"<?xml") or head.startswith(b"<Error") or head.startswith(b"<html"):
        return False
    return True


def _download_vapi_audio_to_cache(
    llamada_id: int,
    recording_url: Optional[str],
    vapi_call_id: Optional[str] = None,
) -> Optional[_DatasetPath]:
    """Descarga y cachea localmente el audio de la llamada de Vapi (evita expiración y errores R2/CORS)."""
    existing = _cached_recording_path(llamada_id)
    if existing:
        return existing

    import httpx as _httpx
    import os as _env_os

    candidate_urls: list[str] = []
    if recording_url and recording_url.strip().startswith(("http://", "https://")):
        candidate_urls.append(recording_url.strip())

    vapi_key = (_env_os.getenv("VAPI_API_KEY") or _env_os.getenv("VAPI_PRIVATE_API_KEY") or "").strip()
    RECORDINGS_DIR.mkdir(parents=True, exist_ok=True)

    with _httpx.Client(follow_redirects=True, timeout=25.0) as plain_client:
        # 1. Intentar descarga directa (por si la URL es pública / storage.vapi.ai / presignada válida)
        for url in candidate_urls:
            try:
                r = plain_client.get(url)
                if _is_valid_audio_response(r):
                    ct = (r.headers.get("content-type") or "").lower()
                    ext = ".mp3" if ("mpeg" in ct or "mp3" in url.lower()) else (".ogg" if "ogg" in ct else ".wav")
                    out_p = RECORDINGS_DIR / f"call_{llamada_id}{ext}"
                    out_p.write_bytes(r.content)
                    return out_p
            except Exception:
                pass

        # 2. Fallback oficial de Vapi para buckets privados (hipaa-recordings en R2):
        #    Pedir 302 a /call/{id}/mono-recording y /stereo-recording SIN reenviar Authorization a R2.
        if vapi_key and vapi_call_id:
            vapi_headers = {"Authorization": f"Bearer {vapi_key}"}
            with _httpx.Client(follow_redirects=False, timeout=20.0) as auth_client:
                for endpoint_suffix in ("mono-recording", "stereo-recording", "recording"):
                    try:
                        r_redir = auth_client.get(
                            f"https://api.vapi.ai/call/{vapi_call_id}/{endpoint_suffix}",
                            headers=vapi_headers,
                        )
                        if r_redir.status_code in (301, 302, 303, 307, 308) and r_redir.headers.get("location"):
                            signed_url = r_redir.headers["location"]
                            r_audio = plain_client.get(signed_url)
                            if _is_valid_audio_response(r_audio):
                                ct = (r_audio.headers.get("content-type") or "").lower()
                                ext = ".mp3" if ("mpeg" in ct or "mp3" in signed_url.lower()) else ".wav"
                                out_p = RECORDINGS_DIR / f"call_{llamada_id}{ext}"
                                out_p.write_bytes(r_audio.content)
                                return out_p
                        elif _is_valid_audio_response(r_redir):
                            ct = (r_redir.headers.get("content-type") or "").lower()
                            ext = ".mp3" if "mpeg" in ct else ".wav"
                            out_p = RECORDINGS_DIR / f"call_{llamada_id}{ext}"
                            out_p.write_bytes(r_redir.content)
                            return out_p
                    except Exception:
                        pass

                # 3. Último respaldo: consultar GET /call/{id} para obtener URL firmada más reciente
                try:
                    rc = auth_client.get(f"https://api.vapi.ai/call/{vapi_call_id}", headers=vapi_headers)
                    if rc.status_code == 200:
                        cdata = rc.json()
                        art = cdata.get("artifact") or {}
                        fresh_urls = [
                            art.get("recordingUrl"),
                            cdata.get("recordingUrl"),
                            art.get("stereoRecordingUrl"),
                            cdata.get("stereoRecordingUrl"),
                            (art.get("recording") or {}).get("mono", {}).get("combinedUrl"),
                            (art.get("recording") or {}).get("stereoUrl"),
                        ]
                        for fu in fresh_urls:
                            if not fu or not str(fu).startswith(("http://", "https://")):
                                continue
                            r2 = plain_client.get(str(fu))
                            if _is_valid_audio_response(r2):
                                ct = (r2.headers.get("content-type") or "").lower()
                                ext = ".mp3" if ("mpeg" in ct or "mp3" in str(fu).lower()) else ".wav"
                                out_p = RECORDINGS_DIR / f"call_{llamada_id}{ext}"
                                out_p.write_bytes(r2.content)
                                return out_p
                except Exception:
                    pass

    return None


@app.get("/api/llamadas/{llamada_id}/audio")
def get_llamada_audio(llamada_id: int, db: Session = Depends(get_db)):
    """Proxy y caché local para reproducir grabaciones de Vapi.ai directo en el reproductor del POS."""
    ll = db.query(RegistroLlamada).filter(RegistroLlamada.id == llamada_id).first()
    if not ll:
        raise HTTPException(status_code=404, detail="Llamada no encontrada.")
    if not ll.grabacion_url and not ll.vapi_call_id:
        raise HTTPException(status_code=404, detail="Esta llamada no tiene grabación de audio asociada.")

    cached = _download_vapi_audio_to_cache(ll.id, ll.grabacion_url, ll.vapi_call_id)
    if not cached:
        raise HTTPException(
            status_code=502,
            detail=(
                "No se pudo descargar el audio desde Vapi/R2 (URL privada o expirada). "
                "Agrega la variable VAPI_API_KEY en Render para habilitar la descarga autenticada automática."
            ),
        )

    mime = "audio/mpeg" if cached.suffix == ".mp3" else ("audio/ogg" if cached.suffix == ".ogg" else "audio/wav")
    return _FileResponse(cached, media_type=mime, filename=f"llamada_{ll.id}{cached.suffix}")


# ---------------------------------------------------------------------------
# AI VOICE / FUNCTION CALLING TOOLS ENDPOINTS (12 Tools — OpenAI / Vapi / Retell)
# ---------------------------------------------------------------------------
@app.get("/api/ai/tools-schema")
def get_ai_tools_schema():
    """JSON Schema oficial con las 17 Tools listo para OpenAI Function Calling, Vapi.ai y Retell AI."""
    return {
        "provider_compatibility": ["OpenAI Function Calling", "Vapi.ai", "Retell AI"],
        "base_url_hint": "http://localhost:8000",
        "tools": [
            {
                "type": "function",
                "function": {
                    "name": "consultar_info_restaurante",
                    "description": "Obtiene la información actualizada del restaurante (nombre, dirección, referencias, horarios por día, estado abierto/cerrado ahora, saludo según hora local, métodos de pago, tarifa de envío a domicilio, teléfono de recepción, servicios y sugerencias de upsell).",
                    "endpoint": {"method": "GET", "path": "/api/ai/info-restaurante"},
                    "parameters": {"type": "object", "properties": {}, "additionalProperties": False},
                },
            },
            {
                "type": "function",
                "function": {
                    "name": "consultar_menu",
                    "description": "Obtiene únicamente los platillos y bebidas disponibles actualmente con precios hablados en pesos mexicanos, stock por porciones, modificadores/extras, sugerencias de upselling del día y cupones vigentes.",
                    "endpoint": {"method": "GET", "path": "/api/ai/menu"},
                    "parameters": {"type": "object", "properties": {}, "additionalProperties": False},
                },
            },
            {
                "type": "function",
                "function": {
                    "name": "buscar_en_menu",
                    "description": "Filtra el menú disponible por antojo, categoría, dieta (vegetariano, sin mariscos, picante, postres, bebidas, niños), presupuesto máximo en MXN o ingrediente/alérgeno a excluir, devolviendo máximo 6 opciones listas para decir en voz alta.",
                    "endpoint": {"method": "GET", "path": "/api/ai/menu/buscar"},
                    "parameters": {
                        "type": "object",
                        "properties": {
                            "consulta": {
                                "type": "string",
                                "description": "Antojo, dieta o palabra clave (ej. vegetariano, sin mariscos, hamburguesa, postre, picante).",
                            },
                            "precio_maximo": {
                                "type": "number",
                                "description": "Presupuesto máximo por platillo en pesos mexicanos.",
                            },
                            "categoria": {
                                "type": "string",
                                "description": "Categoría opcional (Entradas, Platos Fuertes, Hamburguesas, Tacos, Bebidas, Postres).",
                            },
                            "excluir_ingrediente": {
                                "type": "string",
                                "description": "Alérgeno o ingrediente a evitar (ej. camarón, mariscos, queso, chorizo, nuez).",
                            },
                        },
                        "additionalProperties": False,
                    },
                },
            },
            {
                "type": "function",
                "function": {
                    "name": "consultar_historial_cliente",
                    "description": "Consulta si el número telefónico que llama pertenece a un cliente recurrente con órdenes previas completadas, devolviendo su nombre, número de visitas y su último pedido para saludarlo de forma personalizada y ofrecerle repetir su orden.",
                    "endpoint": {"method": "GET", "path": "/api/ai/clientes/{telefono}/historial"},
                    "parameters": {
                        "type": "object",
                        "properties": {
                            "telefono": {
                                "type": "string",
                                "description": "Número telefónico del cliente que llama.",
                            }
                        },
                        "required": ["telefono"],
                        "additionalProperties": False,
                    },
                },
            },
            {
                "type": "function",
                "function": {
                    "name": "consultar_tiempo_espera",
                    "description": "Calcula el tiempo estimado actual de preparación o entrega a domicilio en base a la carga real de comandas en cocina (KDS) y confirma si el restaurante está abierto en este momento.",
                    "endpoint": {"method": "GET", "path": "/api/ai/tiempo-espera"},
                    "parameters": {
                        "type": "object",
                        "properties": {
                            "tipo": {
                                "type": "string",
                                "enum": ["recoger", "domicilio"],
                                "description": "Modalidad del pedido para estimar tiempo (recoger o domicilio).",
                            }
                        },
                        "additionalProperties": False,
                    },
                },
            },
            {
                "type": "function",
                "function": {
                    "name": "consultar_disponibilidad",
                    "description": "Verifica aforo y mesas libres disponibles para una fecha/hora y número de personas.",
                    "endpoint": {"method": "GET", "path": "/api/ai/disponibilidad"},
                    "parameters": {
                        "type": "object",
                        "properties": {
                            "fecha_hora": {
                                "type": "string",
                                "format": "date-time",
                                "description": "Fecha y hora solicitada en formato ISO-8601 (ej. 2026-11-23T20:00:00Z).",
                            },
                            "personas": {
                                "type": "integer",
                                "minimum": 1,
                                "maximum": 20,
                                "description": "Número de comensales.",
                            },
                        },
                        "required": ["fecha_hora", "personas"],
                        "additionalProperties": False,
                    },
                },
            },
            {
                "type": "function",
                "function": {
                    "name": "crear_reservacion",
                    "description": "Registra una reservación telefónica, asigna automáticamente la mesa óptima libre, envía confirmación por SMS y programa recordatorio automático 1 hora antes.",
                    "endpoint": {"method": "POST", "path": "/api/ai/reservaciones"},
                    "parameters": {
                        "type": "object",
                        "properties": {
                            "cliente_nombre": {"type": "string", "description": "Nombre completo del cliente."},
                            "telefono": {"type": "string", "description": "Teléfono del cliente para confirmación y recordatorio por SMS."},
                            "fecha_hora": {"type": "string", "format": "date-time", "description": "Fecha y hora ISO-8601."},
                            "personas": {"type": "integer", "minimum": 1, "maximum": 20},
                            "notas": {"type": "string", "description": "Preferencias especiales (terraza, silla alta, aniversario)."},
                        },
                        "required": ["cliente_nombre", "telefono", "fecha_hora", "personas"],
                        "additionalProperties": False,
                    },
                },
            },
            {
                "type": "function",
                "function": {
                    "name": "consultar_reservacion",
                    "description": "Consulta las reservaciones activas de un cliente buscando por su número telefónico.",
                    "endpoint": {"method": "GET", "path": "/api/ai/reservaciones/{telefono}"},
                    "parameters": {
                        "type": "object",
                        "properties": {
                            "telefono": {
                                "type": "string",
                                "description": "Número telefónico del cliente (puede incluir o no lada).",
                            }
                        },
                        "required": ["telefono"],
                        "additionalProperties": False,
                    },
                },
            },
            {
                "type": "function",
                "function": {
                    "name": "reagendar_reservacion",
                    "description": "Reagenda una reservación confirmada existente en un solo paso (cambia fecha/hora, número de personas o notas y reasigna mesa óptima si es necesario) sin tener que cancelarla.",
                    "endpoint": {"method": "PATCH", "path": "/api/ai/reservaciones/{reservacion_id}/reagendar"},
                    "parameters": {
                        "type": "object",
                        "properties": {
                            "reservacion_id": {
                                "type": "integer",
                                "description": "ID numérico de la reservación (obtenido previamente con consultar_reservacion).",
                            },
                            "fecha_hora": {
                                "type": "string",
                                "format": "date-time",
                                "description": "Nueva fecha y hora solicitada en formato ISO-8601.",
                            },
                            "personas": {
                                "type": "integer",
                                "minimum": 1,
                                "maximum": 20,
                                "description": "Nuevo número de personas si el cliente lo cambia.",
                            },
                            "notas": {
                                "type": "string",
                                "description": "Notas actualizadas opcionales.",
                            },
                        },
                        "required": ["reservacion_id", "fecha_hora"],
                        "additionalProperties": False,
                    },
                },
            },
            {
                "type": "function",
                "function": {
                    "name": "cancelar_reservacion",
                    "description": "Cancela una reservación existente por su ID, libera la mesa asignada regresándola a estado libre, notifica al POS vía WebSocket y envía confirmación de cancelación por SMS.",
                    "endpoint": {"method": "PATCH", "path": "/api/ai/reservaciones/{reservacion_id}/cancelar"},
                    "parameters": {
                        "type": "object",
                        "properties": {
                            "reservacion_id": {
                                "type": "integer",
                                "description": "ID numérico de la reservación a cancelar (obtenido previamente con consultar_reservacion).",
                            }
                        },
                        "required": ["reservacion_id"],
                        "additionalProperties": False,
                    },
                },
            },
            {
                "type": "function",
                "function": {
                    "name": "validar_cupon",
                    "description": "Valida un código de cupón de descuento dictado por el cliente (ej. BIENVENIDO10, RESTO50) contra un subtotal estimado antes de confirmar la orden.",
                    "endpoint": {"method": "POST", "path": "/api/ai/validar-cupon"},
                    "parameters": {
                        "type": "object",
                        "properties": {
                            "codigo": {"type": "string", "description": "Código promocional dictado por el cliente."},
                            "subtotal": {"type": "number", "description": "Subtotal estimado en MXN del pedido."},
                        },
                        "required": ["codigo", "subtotal"],
                        "additionalProperties": False,
                    },
                },
            },
            {
                "type": "function",
                "function": {
                    "name": "cotizar_orden",
                    "description": "Calcula una cotización exacta (subtotal, cupón, IVA, costo de envío a domicilio, propina, total en pesos mexicanos, cambio para billete en efectivo y tiempo estimado de cocina) ANTES de crear la orden para que el cliente confirme.",
                    "endpoint": {"method": "POST", "path": "/api/ai/cotizar-orden"},
                    "parameters": {
                        "type": "object",
                        "properties": {
                            "tipo": {"type": "string", "enum": ["recoger", "domicilio", "mesa"]},
                            "codigo_cupon": {"type": "string", "description": "Código de cupón opcional."},
                            "propina": {"type": "number", "description": "Propina opcional en MXN."},
                            "pago_con_efectivo": {"type": "number", "description": "Denominación del billete si paga en efectivo (ej. 500) para calcular su cambio."},
                            "items": {
                                "type": "array",
                                "minItems": 1,
                                "items": {
                                    "type": "object",
                                    "properties": {
                                        "producto_id": {"type": "integer"},
                                        "nombre_producto": {"type": "string"},
                                        "cantidad": {"type": "integer", "minimum": 1},
                                        "notas": {"type": "string"},
                                        "modificadores": {
                                            "type": "array",
                                            "items": {
                                                "type": "object",
                                                "properties": {
                                                    "nombre": {"type": "string"},
                                                    "precio_extra": {"type": "number"},
                                                },
                                                "required": ["nombre"],
                                            },
                                        },
                                    },
                                    "required": ["cantidad"],
                                },
                            },
                        },
                        "required": ["tipo", "items"],
                        "additionalProperties": False,
                    },
                },
            },
            {
                "type": "function",
                "function": {
                    "name": "crear_orden",
                    "description": "Crea una orden telefónica (para recoger o a domicilio), valida horario abierto y disponibilidad/stock, aplica cupón, envío y cambio en efectivo si aplica, calcula totales con IVA en servidor, envía SMS con enlace de seguimiento en vivo y la manda directo al monitor de cocina.",
                    "endpoint": {"method": "POST", "path": "/api/ai/ordenes"},
                    "parameters": {
                        "type": "object",
                        "properties": {
                            "tipo": {"type": "string", "enum": ["recoger", "domicilio", "mesa"]},
                            "cliente_nombre": {"type": "string"},
                            "telefono": {"type": "string"},
                            "direccion_entrega": {"type": "string", "description": "Requerida si tipo es 'domicilio'."},
                            "metodo_pago": {
                                "type": "string",
                                "enum": ["efectivo", "tarjeta", "transferencia"],
                                "description": "Método de pago elegido por el cliente (efectivo, tarjeta o transferencia).",
                            },
                            "pago_con_efectivo": {
                                "type": "number",
                                "description": "Monto del billete con el que pagará en efectivo (ej. 500) para mandar cambio en la comanda.",
                            },
                            "notas_generales": {
                                "type": "string",
                                "description": "Indicaciones generales de entrega o alergias importantes para cocina/repartidor.",
                            },
                            "codigo_cupon": {"type": "string", "description": "Código de cupón de descuento opcional (ej. BIENVENIDO10)."},
                            "propina": {"type": "number", "description": "Propina opcional en MXN."},
                            "items": {
                                "type": "array",
                                "minItems": 1,
                                "items": {
                                    "type": "object",
                                    "properties": {
                                        "producto_id": {"type": "integer"},
                                        "nombre_producto": {"type": "string", "description": "Nombre del platillo si no se conoce el ID exacto."},
                                        "cantidad": {"type": "integer", "minimum": 1},
                                        "notas": {"type": "string", "description": "Indicaciones de cocina (ej. sin cebolla, término medio)."},
                                        "modificadores": {
                                            "type": "array",
                                            "description": "Extras o modificadores elegidos (ej. Extra queso cheddar).",
                                            "items": {
                                                "type": "object",
                                                "properties": {
                                                    "nombre": {"type": "string"},
                                                    "precio_extra": {"type": "number"},
                                                },
                                                "required": ["nombre"],
                                            },
                                        },
                                    },
                                    "required": ["cantidad"],
                                },
                            },
                        },
                        "required": ["tipo", "cliente_nombre", "telefono", "metodo_pago", "items"],
                        "additionalProperties": False,
                    },
                },
            },
            {
                "type": "function",
                "function": {
                    "name": "modificar_orden",
                    "description": "Modifica un pedido activo por llamada (agregar platillos, quitar platillos o actualizar notas) únicamente mientras la orden siga en estado 'pendiente'. Recalcula totales, actualiza stock y notifica al KDS.",
                    "endpoint": {"method": "PATCH", "path": "/api/ai/ordenes/{folio}/modificar"},
                    "parameters": {
                        "type": "object",
                        "properties": {
                            "folio": {"type": "string", "description": "Folio de la orden pendiente (ej. ORD-102)."},
                            "agregar_items": {
                                "type": "array",
                                "description": "Platillos adicionales a sumar al pedido.",
                                "items": {
                                    "type": "object",
                                    "properties": {
                                        "nombre_producto": {"type": "string"},
                                        "cantidad": {"type": "integer", "minimum": 1},
                                        "notas": {"type": "string"},
                                    },
                                    "required": ["nombre_producto", "cantidad"],
                                },
                            },
                            "quitar_productos": {
                                "type": "array",
                                "description": "Nombres de platillos a eliminar del pedido.",
                                "items": {"type": "string"},
                            },
                            "actualizar_notas": {"type": "string", "description": "Nota adicional de cocina para el pedido."},
                            "codigo_cupon": {"type": "string", "description": "Código de cupón opcional para aplicar."},
                        },
                        "required": ["folio"],
                        "additionalProperties": False,
                    },
                },
            },
            {
                "type": "function",
                "function": {
                    "name": "cancelar_orden",
                    "description": "Cancela un pedido telefónico ÚNICAMENTE si sigue en estado 'pendiente' y se valida el folio junto con el teléfono o nombre del titular. Si ya está en preparación o lista, indica que solo el administrador en recepción puede autorizar la cancelación.",
                    "endpoint": {"method": "PATCH", "path": "/api/ai/ordenes/{folio}/cancelar"},
                    "parameters": {
                        "type": "object",
                        "properties": {
                            "folio": {"type": "string", "description": "Folio de la orden a cancelar (ej. ORD-104 o 104)."},
                            "telefono": {"type": "string", "description": "Teléfono del titular para verificación de seguridad."},
                            "cliente_nombre": {"type": "string", "description": "Nombre del titular si llama desde otro teléfono."},
                            "motivo": {"type": "string", "description": "Motivo breve de la cancelación."},
                        },
                        "required": ["folio"],
                        "additionalProperties": False,
                    },
                },
            },
            {
                "type": "function",
                "function": {
                    "name": "consultar_estado_orden",
                    "description": "Consulta el estatus en vivo de una orden en cocina usando su folio (ej. ORD-101) o teléfono del cliente.",
                    "endpoint": {"method": "GET", "path": "/api/ai/ordenes/{folio_o_telefono}"},
                    "parameters": {
                        "type": "object",
                        "properties": {
                            "folio_o_telefono": {
                                "type": "string",
                                "description": "Folio de orden (ORD-101 o 101) o número telefónico del cliente.",
                            }
                        },
                        "required": ["folio_o_telefono"],
                        "additionalProperties": False,
                    },
                },
            },
            {
                "type": "function",
                "function": {
                    "name": "transferir_humano",
                    "description": "Escala y transfiere la llamada a recepción cuando el cliente solicita hablar con una persona, presenta una queja, solicita evento privado o existe un problema técnico. Emite alerta urgente en el POS y devuelve el número de recepción.",
                    "endpoint": {"method": "POST", "path": "/api/ai/transferir-humano"},
                    "parameters": {
                        "type": "object",
                        "properties": {
                            "telefono": {"type": "string", "description": "Teléfono del cliente que llama."},
                            "motivo": {"type": "string", "description": "Razón breve por la cual se transfiere a un humano."},
                            "cliente_nombre": {"type": "string", "description": "Nombre del cliente si lo proporcionó."},
                            "resumen_conversacion": {"type": "string", "description": "Contexto rápido para recepción."},
                        },
                        "required": ["telefono", "motivo"],
                        "additionalProperties": False,
                    },
                },
            },
        ],
    }


@app.get("/api/ai/info-restaurante")
def ai_get_info_restaurante(db: Session = Depends(get_db)):
    """Herramienta FAQ: devuelve la base de conocimiento en vivo + estado de horario local hablado."""
    cfg = _get_or_init_config(db)
    upsells_activos = [u for u in (cfg.sugerencias_upsell or []) if u.get("activo", True)]
    status_horario = get_local_restaurant_status(cfg.horarios_por_dia or {}, cfg.zona_horaria or "America/Hermosillo")
    envio_dec = Decimal(cfg.costo_envio_domicilio or 0)
    gratis_dec = Decimal(cfg.envio_gratis_desde) if cfg.envio_gratis_desde is not None else None
    return {
        "nombre_restaurante": cfg.nombre_restaurante,
        "direccion_completa": cfg.direccion_completa,
        "referencia_ubicacion": cfg.referencia_ubicacion,
        "horarios_por_dia": cfg.horarios_por_dia,
        "horarios_hablados": status_horario["horarios_hablados"],
        "estado_horario": status_horario,
        "aceptar_pedidos_fuera_horario": bool(cfg.aceptar_pedidos_fuera_horario),
        "telefono_recepcion": cfg.telefono_recepcion,
        "telefono_recepcion_hablado": phone_to_spanish(cfg.telefono_recepcion),
        "metodos_pago_aceptados": [normalize_text_for_speech(m) for m in (cfg.metodos_pago_aceptados or [])],
        "servicios_disponibles": cfg.servicios_disponibles,
        "costo_envio_domicilio": float(envio_dec),
        "costo_envio_hablado": "sin costo" if envio_dec <= 0 else price_to_spanish(envio_dec),
        "envio_gratis_desde": float(gratis_dec) if gratis_dec is not None else None,
        "envio_gratis_desde_hablado": price_to_spanish(gratis_dec) if gratis_dec and gratis_dec > 0 else None,
        "sugerencias_upsell": upsells_activos,
    }


@app.get("/api/ai/menu")
def ai_get_menu(db: Session = Depends(get_db)):
    disponibles = (
        db.query(Producto)
        .filter(Producto.disponible == True)  # noqa: E712
        .order_by(Producto.categoria.asc(), Producto.nombre.asc())
        .all()
    )
    cfg = _get_or_init_config(db)
    status_horario = get_local_restaurant_status(cfg.horarios_por_dia or {}, cfg.zona_horaria or "America/Hermosillo")
    agrupado: dict[str, list[dict[str, Any]]] = {}
    for p in disponibles:
        item_dict: dict[str, Any] = {
            "id": p.id,
            "nombre": p.nombre,
            "nombre_hablado": normalize_text_for_speech(p.nombre),
            "descripcion": normalize_text_for_speech(p.descripcion),
            "precio_mxn": float(p.precio),
            "precio_hablado": price_to_spanish(p.precio, include_mxn=False),
        }
        if p.controlar_stock and p.stock_disponible is not None:
            item_dict["porciones_disponibles"] = p.stock_disponible
            item_dict["porciones_hablado"] = f"{int_to_spanish(p.stock_disponible, feminine=True)} {'porción' if p.stock_disponible == 1 else 'porciones'}"
        if p.modificadores:
            item_dict["modificadores"] = [
                {
                    "nombre": m.get("nombre"),
                    "precio_extra": float(m.get("precio_extra") or 0),
                    "precio_extra_hablado": (
                        "sin costo extra"
                        if float(m.get("precio_extra") or 0) <= 0
                        else price_to_spanish(m.get("precio_extra") or 0, include_mxn=False)
                    ),
                }
                for m in p.modificadores
            ]
        agrupado.setdefault(p.categoria, []).append(item_dict)

    upsells_activos = [u for u in (cfg.sugerencias_upsell or []) if u.get("activo", True)]
    cupones_activos = db.query(CuponDescuento).filter(CuponDescuento.activo == True).all()  # noqa: E712
    return {
        "restaurante": cfg.nombre_restaurante,
        "moneda": "pesos mexicanos",
        "abierto_ahora": status_horario["abierto_ahora"],
        "saludo_dinamico": status_horario["saludo_dinamico"],
        "total_disponibles": len(disponibles),
        "horarios_hablados": status_horario["horarios_hablados"],
        "categorias": agrupado,
        "sugerencias_upsell_dia": [
            {
                "titulo": u.get("titulo"),
                "mensaje_sugerido": normalize_text_for_speech(u.get("mensaje_ia")),
                "precio_hablado": price_to_spanish(u.get("precio_sugerido") or 0, include_mxn=False),
            }
            for u in upsells_activos
        ],
        "cupones_vigentes": [
            {"codigo": c.codigo, "descripcion": normalize_text_for_speech(c.descripcion)}
            for c in cupones_activos
        ],
    }


@app.get("/api/ai/menu/buscar")
def ai_buscar_en_menu(
    consulta: Optional[str] = Query(default=None),
    precio_maximo: Optional[float] = Query(default=None, ge=1),
    categoria: Optional[str] = Query(default=None),
    excluir_ingrediente: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
):
    """Herramienta Voz IA: filtra platillos disponibles por dieta, alergias, antojo o presupuesto."""
    disponibles = (
        db.query(Producto)
        .filter(Producto.disponible == True)  # noqa: E712
        .order_by(Producto.precio.asc(), Producto.nombre.asc())
        .all()
    )

    q_norm = _norm(consulta if isinstance(consulta, str) else "")
    cat_norm = _norm(categoria if isinstance(categoria, str) else "")
    excl_norm = _norm(excluir_ingrediente if isinstance(excluir_ingrediente, str) else "")
    if not isinstance(precio_maximo, (int, float)):
        precio_maximo = None

    meat_terms = ("res", "carne", "pollo", "arrachera", "rib eye", "ribeye", "chorizo", "tocino", "hamburguesa", "smash", "camaron", "salmon", "marisco", "pescado", "bife")
    seafood_terms = ("camaron", "salmon", "marisco", "pescado", "atun", "pulpo", "calamar")
    spicy_terms = ("picante", "chile", "habanero", "chipotle", "jalapeno", "salsa verde", "diabla", "serrano")
    kids_terms = ("hamburguesa", "papas", "churros", "pastel", "queso", "horchata", "limonada", "enchiladas")

    wants_veg = any(k in q_norm for k in ("vegetarian", "vegano", "sin carne", "verde"))
    wants_no_seafood = "sin marisco" in q_norm or "alergia a marisco" in q_norm or "sin camaron" in q_norm or "sin pescado" in q_norm
    wants_spicy = any(k in q_norm for k in ("picante", "picoso", "enchiloso", "chile"))
    wants_kids = any(k in q_norm for k in ("nino", "ninos", "infantil", "peque", "chiquito"))
    wants_cheap = any(k in q_norm for k in ("barato", "economico", "accesible"))

    excl_tokens = [t for t in excl_norm.split() if len(t) >= 3]
    if wants_no_seafood:
        excl_tokens.extend(seafood_terms)

    scored: list[tuple[float, Producto]] = []
    for p in disponibles:
        if precio_maximo is not None and float(p.precio) > precio_maximo:
            continue
        if cat_norm and cat_norm not in _norm(p.categoria):
            continue

        blob = _norm(f"{p.nombre} {p.descripcion} {p.categoria}")
        if wants_veg and any(mt in blob for mt in meat_terms):
            continue
        if excl_tokens and any(et in blob for et in excl_tokens):
            continue

        score = 1.0
        if wants_spicy:
            if not any(st in blob for st in spicy_terms):
                continue
            score += 2.0
        elif wants_kids:
            if any(kt in blob for kt in kids_terms):
                score += 2.0
            else:
                continue
        elif wants_cheap:
            score += max(0.0, (400.0 - float(p.precio)) / 100.0)
        elif q_norm and not wants_veg and not wants_no_seafood:
            q_tokens = [t for t in q_norm.split() if len(t) >= 3 and t not in ("algo", "tienes", "quiero", "para", "como", "menos", "pesos")]
            if q_tokens:
                hits = sum(1 for tok in q_tokens if tok in blob)
                if hits == 0 and SequenceMatcher(None, q_norm, blob).ratio() < 0.25:
                    continue
                score += hits * 1.5

        scored.append((score, p))

    scored.sort(key=lambda pair: (-pair[0], float(pair[1].precio)))
    top = [p for _, p in scored[:6]]

    resultados = [
        {
            "id": p.id,
            "nombre": p.nombre,
            "nombre_hablado": normalize_text_for_speech(p.nombre),
            "categoria": p.categoria,
            "descripcion": normalize_text_for_speech(p.descripcion),
            "precio_mxn": float(p.precio),
            "precio_hablado": price_to_spanish(p.precio, include_mxn=False),
        }
        for p in top
    ]

    if resultados:
        lista_hablada = "; ".join(f"{r['nombre_hablado']} en {r['precio_hablado']}" for r in resultados[:4])
        resumen = f"Encontré {int_to_spanish(len(resultados), feminine=True)} opciones disponibles: {lista_hablada}."
    else:
        resumen = "No encontré platillos con esos filtros exactos, pero puedo ofrecerte otras opciones de la carta o comunicarte con cocina para confirmar ingredientes."

    return {
        "total_coincidencias": len(resultados),
        "resultados": resultados,
        "resumen_hablado": resumen,
    }


@app.get("/api/ai/tiempo-espera")
def ai_get_tiempo_espera(
    tipo: str = Query(default="recoger"),
    db: Session = Depends(get_db),
):
    """Herramienta Voz IA: tiempo estimado dinámico basado en la carga actual de cocina (KDS)."""
    cfg = _get_or_init_config(db)
    status_horario = get_local_restaurant_status(cfg.horarios_por_dia or {}, cfg.zona_horaria or "America/Hermosillo")
    eta = _compute_dynamic_kitchen_eta(db, tipo=tipo)
    modalidad_txt = "para envío a domicilio" if eta["tipo"] == "domicilio" else "para recoger en restaurante"
    if not status_horario["abierto_ahora"] and not cfg.aceptar_pedidos_fuera_horario:
        prox = status_horario["proxima_apertura_hablada"] or "en nuestro próximo horario"
        msg = f"En este momento nuestra cocina está cerrada; abrimos {prox}. Con gusto puedo agendarte una reservación."
    else:
        msg = f"Ahorita el tiempo estimado {modalidad_txt} es {eta['tiempo_estimado_hablado']}."
    return {
        **eta,
        "abierto_ahora": status_horario["abierto_ahora"],
        "saludo_dinamico": status_horario["saludo_dinamico"],
        "horario_hoy_hablado": status_horario["horario_hoy_hablado"],
        "mensaje_hablado": msg,
    }


@app.post("/api/ai/cotizar-orden")
def ai_cotizar_orden(body: CotizarOrdenAIRequest, db: Session = Depends(get_db)):
    """Herramienta Voz IA: cotiza un pedido (subtotal, cupón, IVA, envío, propina, cambio y ETA) sin crearlo aún."""
    cfg = _get_or_init_config(db)
    raw_sum = Decimal("0.00")
    lineas: list[dict[str, Any]] = []
    for raw_item in body.items:
        prod = _resolve_producto(db, raw_item.producto_id, raw_item.nombre_producto)
        if not prod.disponible:
            raise HTTPException(
                status_code=400,
                detail=f"El platillo {normalize_text_for_speech(prod.nombre)} está agotado por el momento.",
            )
        if prod.controlar_stock and prod.stock_disponible is not None and prod.stock_disponible < raw_item.cantidad:
            raise HTTPException(
                status_code=400,
                detail=f"De {normalize_text_for_speech(prod.nombre)} solo quedan {int_to_spanish(prod.stock_disponible, feminine=True)} porciones disponibles.",
            )
        mods_resolved, extra_unit = _resolve_item_modifiers(prod, [m.model_dump() for m in raw_item.modificadores])
        unit_price = _q2(Decimal(prod.precio) + extra_unit)
        line_sub = _q2(unit_price * raw_item.cantidad)
        raw_sum += line_sub
        lineas.append(
            {
                "producto_id": prod.id,
                "nombre": prod.nombre,
                "nombre_hablado": normalize_text_for_speech(prod.nombre),
                "cantidad": raw_item.cantidad,
                "precio_unitario": float(unit_price),
                "precio_unitario_hablado": price_to_spanish(unit_price, include_mxn=False),
                "subtotal": float(line_sub),
                "subtotal_hablado": price_to_spanish(line_sub, include_mxn=False),
                "modificadores": mods_resolved,
            }
        )

    descuento_amt = Decimal("0.00")
    cupon_msg: Optional[str] = None
    cupon_codigo: Optional[str] = None
    if body.codigo_cupon and body.codigo_cupon.strip():
        valido, desc_calc, msg_cup, cupon_obj = evaluate_coupon(db, body.codigo_cupon, raw_sum)
        if not valido:
            cupon_msg = normalize_text_for_speech(msg_cup)
        else:
            descuento_amt = desc_calc
            cupon_codigo = cupon_obj.codigo if cupon_obj else body.codigo_cupon.strip().upper()
            cupon_msg = f"Cupón {cupon_codigo} aplicado con descuento de {price_to_spanish(descuento_amt, include_mxn=False)}."

    net_after_discount = _q2(max(Decimal("0.00"), raw_sum - descuento_amt))
    costo_envio_dec, envio_gratis, faltante_gratis = _compute_delivery_fee(cfg, body.tipo, net_after_discount)
    propina_dec = _q2(Decimal(str(body.propina or 0)))

    subtotal, descuento_amt, impuestos, total = _recalculate_order_totals(
        raw_sum=raw_sum,
        iva_incluido=False,
        descuento=descuento_amt,
        propina=propina_dec,
        costo_envio=costo_envio_dec,
    )

    cambio_dec: Optional[Decimal] = None
    cambio_hablado: Optional[str] = None
    if body.pago_con_efectivo is not None and body.pago_con_efectivo > 0:
        billete = _q2(Decimal(str(body.pago_con_efectivo)))
        if billete >= total:
            cambio_dec = _q2(billete - total)
            cambio_hablado = f"Si pagas con {price_to_spanish(billete, include_mxn=False)}, tu cambio será de {price_to_spanish(cambio_dec, include_mxn=False)}."
        else:
            cambio_hablado = f"El billete de {price_to_spanish(billete, include_mxn=False)} no cubre el total de {price_to_spanish(total, include_mxn=True)}."

    eta = _compute_dynamic_kitchen_eta(db, tipo=body.tipo.value)

    partes = [f"Tu subtotal es de {price_to_spanish(subtotal, include_mxn=False)}"]
    if descuento_amt > 0:
        partes.append(f"menos {price_to_spanish(descuento_amt, include_mxn=False)} de descuento")
    partes.append(f"más {price_to_spanish(impuestos, include_mxn=False)} de iva")
    if costo_envio_dec > 0:
        partes.append(f"más {price_to_spanish(costo_envio_dec, include_mxn=False)} de envío")
    elif body.tipo == TipoOrden.domicilio and envio_gratis:
        partes.append("con envío gratis")
    if propina_dec > 0:
        partes.append(f"más {price_to_spanish(propina_dec, include_mxn=False)} de propina")

    resumen_hablado = f"{', '.join(partes)}, para un total de {price_to_spanish(total, include_mxn=True)}. El tiempo estimado es {eta['tiempo_estimado_hablado']}."
    if cambio_hablado:
        resumen_hablado = f"{resumen_hablado} {cambio_hablado}"

    return {
        "tipo": body.tipo.value,
        "items": lineas,
        "subtotal": float(subtotal),
        "subtotal_hablado": price_to_spanish(subtotal, include_mxn=False),
        "descuento": float(descuento_amt),
        "descuento_hablado": price_to_spanish(descuento_amt, include_mxn=False) if descuento_amt > 0 else "cero pesos",
        "codigo_cupon": cupon_codigo,
        "mensaje_cupon": cupon_msg,
        "impuestos": float(impuestos),
        "impuestos_hablado": price_to_spanish(impuestos, include_mxn=False),
        "costo_envio": float(costo_envio_dec),
        "costo_envio_hablado": "sin costo" if costo_envio_dec <= 0 else price_to_spanish(costo_envio_dec, include_mxn=False),
        "envio_gratis_aplicado": envio_gratis,
        "faltante_envio_gratis_hablado": price_to_spanish(faltante_gratis, include_mxn=False) if faltante_gratis and faltante_gratis > 0 else None,
        "propina": float(propina_dec),
        "total": float(total),
        "total_hablado_mxn": price_to_spanish(total, include_mxn=True),
        "cambio_efectivo": float(cambio_dec) if cambio_dec is not None else None,
        "cambio_hablado": cambio_hablado,
        "tiempo_estimado_hablado": eta["tiempo_estimado_hablado"],
        "resumen_hablado_mxn": resumen_hablado,
    }


@app.get("/api/ai/clientes/{telefono}/historial")
def ai_get_cliente_historial(telefono: str, db: Session = Depends(get_db)):
    """Herramienta Voz IA: Memoria de cliente recurrente por teléfono (órdenes y reservaciones, sin bloquear)."""
    key = _phone_key(telefono)
    if len(key) < 4:
        return {"es_recurrente": False, "telefono": telefono, "visitas": 0, "mensaje_saludo": None}

    ordenes = (
        db.query(Orden)
        .options(joinedload(Orden.detalles).joinedload(DetalleOrden.producto))
        .filter(Orden.estado != EstadoOrden.cancelada)
        .order_by(desc(Orden.created_at))
        .all()
    )
    matches = [o for o in ordenes if o.telefono and _phone_key(o.telefono) == key]

    if matches:
        ultima = matches[0]
        ultimo_items = [
            {
                "producto_id": d.producto_id,
                "nombre_producto": d.producto.nombre if d.producto else "",
                "cantidad": d.cantidad,
                "notas": d.notas,
            }
            for d in ultima.detalles
        ]
        resumen_ultimo = ", ".join(
            f"{int_to_spanish(it['cantidad'], apocope=True)} {normalize_text_for_speech(it['nombre_producto'])}"
            for it in ultimo_items
        )
        return {
            "es_recurrente": True,
            "telefono": telefono,
            "cliente_nombre": ultima.cliente_nombre,
            "visitas": len(matches),
            "ultimo_folio": ultima.folio,
            "ultimo_tipo": ultima.tipo.value,
            "ultimo_metodo_pago": ultima.metodo_pago.value,
            "ultimo_pedido_items": ultimo_items,
            "resumen_ultimo_pedido": resumen_ultimo,
            "saludo_sugerido": f"¡Hola de nuevo {ultima.cliente_nombre}! Qué gusto escucharte otra vez. ¿Deseas repetir tu último pedido de {resumen_ultimo} o pedir algo diferente hoy?",
        }

    # También buscar en reservaciones activas/pasadas para reconocer su nombre aunque no haya pedido comida aún
    reservas = (
        db.query(Reservacion)
        .filter(Reservacion.estado != EstadoReservacion.cancelada)
        .order_by(desc(Reservacion.created_at))
        .all()
    )
    res_matches = [r for r in reservas if r.telefono and _phone_key(r.telefono) == key]
    if res_matches:
        ult_res = res_matches[0]
        return {
            "es_recurrente": True,
            "telefono": telefono,
            "cliente_nombre": ult_res.cliente_nombre,
            "visitas": len(res_matches),
            "ultimo_folio": f"RES-{ult_res.id}",
            "ultimo_tipo": "reservacion",
            "ultimo_metodo_pago": None,
            "ultimo_pedido_items": [],
            "resumen_ultimo_pedido": None,
            "saludo_sugerido": f"¡Hola de nuevo {ult_res.cliente_nombre}! Qué gusto escucharte otra vez. ¿En qué te puedo ayudar hoy?",
        }

    return {"es_recurrente": False, "telefono": telefono, "visitas": 0, "mensaje_saludo": None}


@app.post("/api/ai/validar-cupon", response_model=ValidarCuponResponse)
def ai_validar_cupon(body: ValidarCuponRequest, db: Session = Depends(get_db)):
    valido, desc_amt, msg, cupon = evaluate_coupon(db, body.codigo, Decimal(str(body.subtotal)))
    return ValidarCuponResponse(
        valido=valido,
        codigo=body.codigo.strip().upper(),
        descuento=float(desc_amt),
        mensaje=msg,
        cupon=CuponOut.model_validate(cupon) if cupon else None,
    )


@app.patch("/api/ai/ordenes/{folio}/modificar", response_model=OrdenOut)
async def ai_modificar_orden(
    folio: str,
    body: OrdenModificarAIRequest,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
):
    """Herramienta Voz IA: modifica una orden activa mientras siga en estado 'pendiente'."""
    raw = folio.strip().upper().replace("#", "")
    if raw.isdigit():
        raw = f"ORD-{raw}"
    orden = (
        db.query(Orden)
        .options(joinedload(Orden.detalles).joinedload(DetalleOrden.producto), joinedload(Orden.mesa))
        .filter(func.upper(Orden.folio) == raw)
        .first()
    )
    if not orden:
        raise HTTPException(status_code=404, detail=f"No se encontró la orden '{folio}'.")
    if orden.estado != EstadoOrden.pendiente:
        raise HTTPException(
            status_code=409,
            detail=f"La orden {orden.folio} ya está en estado '{orden.estado.value}' y no puede modificarse automáticamente. Te puedo comunicar con recepción.",
        )

    touched_products: list[Producto] = []

    # 1. Quitar productos solicitados
    for rem_name in body.quitar_productos:
        rn = _norm(rem_name)
        for det in list(orden.detalles):
            p_name = _norm(det.producto.nombre if det.producto else "")
            if rn and (rn in p_name or p_name in rn):
                if det.producto and det.producto.controlar_stock:
                    det.producto.stock_disponible = int(det.producto.stock_disponible or 0) + int(det.cantidad)
                    det.producto.disponible = True
                    touched_products.append(det.producto)
                orden.detalles.remove(det)
                break

    # 2. Agregar nuevos artículos
    for add_item in body.agregar_items:
        prod = _resolve_producto(db, add_item.producto_id, add_item.nombre_producto)
        if not prod.disponible:
            raise HTTPException(status_code=400, detail=f"El producto '{prod.nombre}' se encuentra agotado.")
        if consume_stock_for_item(prod, add_item.cantidad):
            touched_products.append(prod)
        mods_resolved, extra_unit = _resolve_item_modifiers(prod, [m.model_dump() for m in add_item.modificadores])
        unit_price = _q2(Decimal(prod.precio) + extra_unit)
        line_sub = _q2(unit_price * add_item.cantidad)
        orden.detalles.append(
            DetalleOrden(
                producto_id=prod.id,
                cantidad=add_item.cantidad,
                precio_unitario=unit_price,
                notas=add_item.notas,
                modificadores=mods_resolved,
                subtotal=line_sub,
            )
        )

    if not orden.detalles:
        raise HTTPException(status_code=400, detail="La orden no puede quedar sin platillos.")

    # 3. Actualizar notas generales en primer platillo si se solicitó
    if body.actualizar_notas and body.actualizar_notas.strip():
        first_det = orden.detalles[0]
        prev_nota = (first_det.notas or "").strip()
        first_det.notas = f"{prev_nota} · {body.actualizar_notas.strip()}" if prev_nota else body.actualizar_notas.strip()

    raw_sum = sum((Decimal(d.subtotal) for d in orden.detalles), Decimal("0.00"))
    descuento_amt = Decimal(orden.descuento or 0)
    if body.codigo_cupon and body.codigo_cupon.strip():
        valido, desc_calc, msg_cup, cupon_obj = evaluate_coupon(db, body.codigo_cupon, raw_sum)
        if not valido or cupon_obj is None:
            raise HTTPException(status_code=400, detail=msg_cup)
        descuento_amt = desc_calc
        orden.codigo_cupon = cupon_obj.codigo
        cupon_obj.usos_actuales += 1
    elif orden.codigo_cupon:
        valido, desc_calc, _, _ = evaluate_coupon(db, orden.codigo_cupon, raw_sum)
        descuento_amt = desc_calc if valido else Decimal("0.00")

    cfg = _get_or_init_config(db)
    net_after_discount = _q2(max(Decimal("0.00"), raw_sum - descuento_amt))
    costo_envio_dec, _, _ = _compute_delivery_fee(cfg, orden.tipo, net_after_discount)

    subtotal, descuento_amt, impuestos, total = _recalculate_order_totals(
        raw_sum=raw_sum,
        iva_incluido=orden.iva_incluido,
        descuento=descuento_amt,
        propina=Decimal(orden.propina or 0),
        costo_envio=costo_envio_dec,
    )
    orden.subtotal = subtotal
    orden.descuento = descuento_amt
    orden.impuestos = impuestos
    orden.costo_envio = costo_envio_dec
    orden.total = total
    if orden.pago_con_efectivo is not None and Decimal(orden.pago_con_efectivo) >= total:
        orden.cambio_efectivo = _q2(Decimal(orden.pago_con_efectivo) - total)

    log_auditoria(
        db,
        empleado_nombre="RestoVoice AI",
        empleado_rol="ia",
        accion="modificar_orden",
        entidad="orden",
        referencia_id=orden.folio,
        detalle=f"Modificación telefónica de {orden.folio} · Nuevo total ${float(total):.2f} MXN",
    )

    db.commit()
    db.refresh(orden)
    orden = (
        db.query(Orden)
        .options(joinedload(Orden.detalles).joinedload(DetalleOrden.producto), joinedload(Orden.mesa))
        .filter(Orden.id == orden.id)
        .first()
    )
    assert orden is not None
    out = _serialize_orden(orden, base_url=cfg.public_base_url)

    if orden.telefono:
        background_tasks.add_task(
            _bg_send_order_status_update,
            folio=orden.folio,
            cliente_nombre=orden.cliente_nombre,
            telefono=orden.telefono,
            estado="modificada",
            tipo=orden.tipo.value,
            restaurante=cfg.nombre_restaurante,
            tracking_url=out.tracking_url,
        )

    await ws_manager.broadcast("orden_actualizada", out.model_dump(mode="json"))
    await ws_manager.broadcast_tracking(orden.folio, serialize_public_tracking(orden, cfg))
    for tp in touched_products:
        await ws_manager.broadcast("producto_actualizado", ProductoOut.model_validate(tp).model_dump(mode="json"))
    await ws_manager.broadcast("metricas_actualizadas", _compute_metrics(db).model_dump(mode="json"))
    return out


@app.get("/api/ai/disponibilidad")
def ai_check_disponibilidad(
    fecha_hora: str = Query(..., description="Fecha y hora ISO-8601"),
    personas: int = Query(..., ge=1, le=20),
    db: Session = Depends(get_db),
):
    mesas_libres = (
        db.query(Mesa)
        .filter(Mesa.estado == EstadoMesa.libre, Mesa.capacidad >= personas)
        .order_by(Mesa.capacidad.asc(), Mesa.numero.asc())
        .all()
    )
    aforo_libre_total = sum(
        m.capacidad for m in db.query(Mesa).filter(Mesa.estado == EstadoMesa.libre).all()
    )
    optima = mesas_libres[0] if mesas_libres else None
    return {
        "disponible": optima is not None,
        "fecha_hora_solicitada": fecha_hora,
        "personas": personas,
        "aforo_libre_total": aforo_libre_total,
        "mesa_recomendada": (
            {"id": optima.id, "numero": optima.numero, "capacidad": optima.capacidad, "zona": optima.zona}
            if optima
            else None
        ),
        "mesas_compatibles": [
            {"id": m.id, "numero": m.numero, "capacidad": m.capacidad, "zona": m.zona}
            for m in mesas_libres
        ],
    }


@app.get("/api/ai/reservaciones/{telefono}")
def ai_get_reservaciones_por_telefono(telefono: str, db: Session = Depends(get_db)):
    """Herramienta Voz IA: consulta reservas activas (confirmadas/sentadas) por número telefónico."""
    target_digits = _digits(telefono)
    if len(target_digits) < 4:
        raise HTTPException(status_code=400, detail="Proporciona al menos 4 dígitos del teléfono del cliente.")

    reservas = (
        db.query(Reservacion)
        .options(joinedload(Reservacion.mesa))
        .filter(Reservacion.estado.in_([EstadoReservacion.confirmada, EstadoReservacion.sentada]))
        .order_by(Reservacion.fecha_hora.asc())
        .all()
    )

    matches = []
    for r in reservas:
        r_digits = _digits(r.telefono)
        if r_digits and (
            target_digits == r_digits
            or r_digits.endswith(target_digits)
            or target_digits.endswith(r_digits)
        ):
            matches.append(_serialize_reservacion(r).model_dump(mode="json"))

    return {
        "telefono_consultado": telefono,
        "total_activas": len(matches),
        "reservaciones": matches,
    }


@app.patch("/api/ai/ordenes/{folio}/cancelar", response_model=OrdenOut)
async def ai_cancelar_orden(
    folio: str,
    body: CancelarOrdenAIRequest,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
):
    """Herramienta Voz IA: cancela una orden telefónica SOLO si está pendiente y se valida titularidad."""
    raw = folio.strip().upper().replace("#", "")
    if raw.isdigit():
        raw = f"ORD-{raw}"
    orden = (
        db.query(Orden)
        .options(joinedload(Orden.detalles).joinedload(DetalleOrden.producto), joinedload(Orden.mesa))
        .filter(func.upper(Orden.folio) == raw)
        .first()
    )
    if not orden:
        raise HTTPException(
            status_code=404,
            detail=f"No encontré ninguna orden con el folio {folio_to_spanish(raw)}.",
        )
    if orden.estado == EstadoOrden.cancelada:
        raise HTTPException(status_code=400, detail=f"La {folio_to_spanish(orden.folio)} ya estaba cancelada.")
    if orden.estado == EstadoOrden.entregada:
        raise HTTPException(status_code=400, detail=f"La {folio_to_spanish(orden.folio)} ya fue entregada y no puede cancelarse.")
    if orden.estado != EstadoOrden.pendiente:
        raise HTTPException(
            status_code=409,
            detail=(
                f"La {folio_to_spanish(orden.folio)} ya está en preparación en cocina y por seguridad "
                "solo el administrador en recepción puede autorizar la cancelación. ¿Te comunico con recepción?"
            ),
        )

    # Verificación de seguridad: teléfono coincidente O nombre del titular
    verified = False
    ord_phone_key = _phone_key(orden.telefono)
    req_phone_key = _phone_key(body.telefono)
    if ord_phone_key and req_phone_key and (
        ord_phone_key == req_phone_key
        or ord_phone_key.endswith(req_phone_key[-7:])
        or req_phone_key.endswith(ord_phone_key[-7:])
    ):
        verified = True

    if not verified and body.cliente_nombre and body.cliente_nombre.strip():
        rn = _norm(body.cliente_nombre)
        on = _norm(orden.cliente_nombre)
        if rn and on and (rn in on or on in rn or SequenceMatcher(None, rn, on).ratio() >= 0.72):
            verified = True

    if not verified:
        raise HTTPException(
            status_code=403,
            detail=(
                "Por seguridad, para cancelar esta orden necesito confirmar el nombre del titular "
                "o que llames desde el teléfono registrado en el pedido. Si gustas te comunico con recepción."
            ),
        )

    orden.estado = EstadoOrden.cancelada
    orden.cancelado_por = "Cliente vía RestoVoice AI"
    orden.motivo_cancelacion = body.motivo.strip() if body.motivo else "Cancelada por el cliente vía telefónica"
    touched_products = restore_stock_for_order(orden)

    log_auditoria(
        db,
        empleado_nombre="RestoVoice AI",
        empleado_rol="ia",
        accion="cancelar_orden_ia",
        entidad="orden",
        referencia_id=orden.folio,
        detalle=f"Cancelación telefónica verificada de {orden.folio} · {orden.motivo_cancelacion}",
    )

    cfg = _get_or_init_config(db)
    db.commit()
    db.refresh(orden)
    out = _serialize_orden(orden, base_url=cfg.public_base_url)

    if orden.telefono:
        background_tasks.add_task(
            _bg_send_order_status_update,
            folio=orden.folio,
            cliente_nombre=orden.cliente_nombre,
            telefono=orden.telefono,
            estado="cancelada",
            tipo=orden.tipo.value,
            restaurante=cfg.nombre_restaurante,
            motivo=orden.motivo_cancelacion,
            tracking_url=out.tracking_url,
        )

    await ws_manager.broadcast("orden_actualizada", out.model_dump(mode="json"))
    await ws_manager.broadcast_tracking(orden.folio, serialize_public_tracking(orden, cfg))
    for tp in touched_products:
        await ws_manager.broadcast("producto_actualizado", ProductoOut.model_validate(tp).model_dump(mode="json"))
    await ws_manager.broadcast("metricas_actualizadas", _compute_metrics(db).model_dump(mode="json"))
    return out


@app.patch("/api/ai/reservaciones/{reservacion_id}/reagendar", response_model=ReservacionOut)
async def ai_reagendar_reservacion(
    reservacion_id: int,
    body: ReagendarReservacionAIRequest,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
):
    """Herramienta Voz IA: reagenda fecha/hora/personas de una reservación activa en un solo paso."""
    res = db.query(Reservacion).options(joinedload(Reservacion.mesa)).filter(Reservacion.id == reservacion_id).first()
    if not res:
        raise HTTPException(
            status_code=404,
            detail=f"No encontré la reservación número {int_to_spanish(reservacion_id)}.",
        )
    if res.estado == EstadoReservacion.cancelada:
        raise HTTPException(
            status_code=400,
            detail="Esa reservación ya fue cancelada; con gusto te creo una nueva.",
        )

    new_personas = body.personas if body.personas is not None else res.personas
    old_mesa = res.mesa
    new_mesa = old_mesa
    mesas_to_emit: list[Mesa] = []

    # Si cambió el número de personas y la mesa actual no alcanza, buscar mesa óptima
    if not old_mesa or old_mesa.capacidad < new_personas:
        candidate = _select_optimal_table(db, new_personas)
        if not candidate:
            raise HTTPException(
                status_code=409,
                detail=f"Lo siento, por el momento no tenemos mesa disponible para {int_to_spanish(new_personas)} personas en ese horario.",
            )
        if old_mesa and old_mesa.id != candidate.id and old_mesa.estado == EstadoMesa.reservada:
            other_confirmed = (
                db.query(Reservacion)
                .filter(
                    Reservacion.mesa_id == old_mesa.id,
                    Reservacion.id != res.id,
                    Reservacion.estado == EstadoReservacion.confirmada,
                )
                .count()
            )
            if other_confirmed == 0:
                old_mesa.estado = EstadoMesa.libre
                mesas_to_emit.append(old_mesa)
        candidate.estado = EstadoMesa.reservada
        res.mesa_id = candidate.id
        new_mesa = candidate
        mesas_to_emit.append(candidate)

    res.fecha_hora = body.fecha_hora
    res.personas = new_personas
    if body.notas is not None:
        res.notas = body.notas.strip() or res.notas
    res.recordatorio_enviado = False
    res.recordatorio_enviado_at = None
    res.whatsapp_enviado = True

    log_auditoria(
        db,
        empleado_nombre="RestoVoice AI",
        empleado_rol="ia",
        accion="reagendar_reservacion",
        entidad="reservacion",
        referencia_id=f"RES-{res.id}",
        detalle=f"Reservación RES-{res.id} reagendada para {res.fecha_hora.strftime('%d/%m/%Y %H:%M')} ({res.personas} personas)",
    )

    db.commit()
    db.refresh(res)
    res = db.query(Reservacion).options(joinedload(Reservacion.mesa)).filter(Reservacion.id == res.id).first()
    assert res is not None

    cfg = _get_or_init_config(db)
    background_tasks.add_task(
        _bg_send_reservation_confirmation,
        referencia_id=f"RES-{res.id}",
        cliente_nombre=res.cliente_nombre,
        telefono=res.telefono,
        fecha_hora_legible=res.fecha_hora.strftime("%d/%m/%Y %H:%M"),
        personas=res.personas,
        mesa_numero=new_mesa.numero if new_mesa else None,
        restaurante=cfg.nombre_restaurante,
    )

    out = _serialize_reservacion(res)
    await ws_manager.broadcast("reservacion_actualizada", out.model_dump(mode="json"))
    for m in mesas_to_emit:
        await ws_manager.broadcast("mesa_actualizada", _serialize_mesa(db, m).model_dump(mode="json"))
    await ws_manager.broadcast("metricas_actualizadas", _compute_metrics(db).model_dump(mode="json"))
    return out


@app.patch("/api/ai/reservaciones/{reservacion_id}/cancelar", response_model=ReservacionOut)
async def ai_cancelar_reservacion(
    reservacion_id: int,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
):
    """Herramienta Voz IA: cancela la reservación, libera la mesa a 'libre', emite WS y manda WhatsApp."""
    return await _cancel_reservation_and_release_table(db, reservacion_id, background_tasks)


@app.post("/api/ai/reservaciones", response_model=ReservacionOut, status_code=201)
async def ai_create_reservacion(
    body: ReservacionAIRequest,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
):
    mesa = _select_optimal_table(db, body.personas)
    if not mesa:
        raise HTTPException(
            status_code=409,
            detail=f"Lo sentimos, por el momento no tenemos mesas libres con capacidad para {body.personas} personas.",
        )

    res = Reservacion(
        cliente_nombre=body.cliente_nombre.strip(),
        telefono=body.telefono.strip(),
        fecha_hora=body.fecha_hora,
        personas=body.personas,
        mesa_id=mesa.id,
        origen=OrigenReservacion.voz_ia,
        estado=EstadoReservacion.confirmada,
        notas=body.notas,
        whatsapp_enviado=True,
    )
    mesa.estado = EstadoMesa.reservada
    db.add(res)
    db.commit()
    db.refresh(res)
    res = db.query(Reservacion).options(joinedload(Reservacion.mesa)).filter(Reservacion.id == res.id).first()
    assert res is not None

    cfg = _get_or_init_config(db)
    ref_id = f"RES-{res.id}"
    background_tasks.add_task(
        _bg_send_reservation_confirmation,
        referencia_id=ref_id,
        cliente_nombre=res.cliente_nombre,
        telefono=res.telefono,
        fecha_hora_legible=res.fecha_hora.strftime("%d/%m/%Y %H:%M"),
        personas=res.personas,
        mesa_numero=mesa.numero,
        restaurante=cfg.nombre_restaurante,
    )

    out = _serialize_reservacion(res)
    await ws_manager.broadcast("nueva_reservacion", out.model_dump(mode="json"))
    await ws_manager.broadcast("mesa_actualizada", _serialize_mesa(db, mesa).model_dump(mode="json"))

    if body.registrar_llamada:
        ll = RegistroLlamada(
            telefono=body.telefono,
            duracion_segundos=52,
            intencion="Reservación",
            herramientas_usadas=["consultar_disponibilidad", "crear_reservacion"],
            referencia_id=ref_id,
            whatsapp_enviado=True,
            transcripcion=body.transcripcion or [],
        )
        db.add(ll)
        db.commit()
        db.refresh(ll)
        await ws_manager.broadcast("nueva_llamada", RegistroLlamadaOut.model_validate(ll).model_dump(mode="json"))

    await ws_manager.broadcast("metricas_actualizadas", _compute_metrics(db).model_dump(mode="json"))
    return out


@app.post("/api/ai/ordenes", response_model=OrdenOut, status_code=201)
async def ai_create_orden(
    body: OrdenAIRequest,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
):
    cfg = _get_or_init_config(db)
    status_horario = get_local_restaurant_status(cfg.horarios_por_dia or {}, cfg.zona_horaria or "America/Hermosillo")
    if not status_horario["abierto_ahora"] and not cfg.aceptar_pedidos_fuera_horario:
        prox = status_horario["proxima_apertura_hablada"] or "en nuestro siguiente horario de servicio"
        raise HTTPException(
            status_code=400,
            detail=(
                f"Por el momento nuestra cocina se encuentra cerrada. Abrimos {prox}. "
                "Con mucho gusto puedo responder dudas del menú o agendarte una reservación."
            ),
        )

    await _validate_anti_spam_ai_order(
        db,
        telefono=body.telefono,
        cliente_nombre=body.cliente_nombre,
        items=[i.model_dump() for i in body.items],
    )
    orden, touched_products = _build_and_save_order(
        db,
        tipo=body.tipo,
        mesa_id=body.mesa_id,
        cliente_nombre=body.cliente_nombre,
        telefono=body.telefono,
        direccion_entrega=body.direccion_entrega,
        metodo_pago=body.metodo_pago,
        iva_incluido=body.iva_incluido,
        pagada=False,
        origen=OrigenOrden.voz_ia,
        items=[i.model_dump() for i in body.items],
        propina=body.propina,
        codigo_cupon=body.codigo_cupon,
        pago_con_efectivo=body.pago_con_efectivo,
        notas_generales=body.notas_generales,
        empleado_nombre="RestoVoice AI",
        empleado_rol="ia",
    )
    orden.whatsapp_enviado = True
    db.commit()
    db.refresh(orden)

    cfg = _get_or_init_config(db)
    out = _serialize_orden(orden, base_url=cfg.public_base_url)
    resumen_items = ", ".join(f"{d.cantidad}x {d.producto_nombre}" for d in out.detalles)
    background_tasks.add_task(
        _bg_send_order_confirmation,
        folio=orden.folio,
        cliente_nombre=orden.cliente_nombre,
        telefono=body.telefono,
        tipo=orden.tipo.value,
        resumen_items=resumen_items,
        total=float(orden.total),
        restaurante=cfg.nombre_restaurante,
        tracking_url=out.tracking_url,
    )

    await ws_manager.broadcast("nueva_orden", out.model_dump(mode="json"))
    for tp in touched_products:
        await ws_manager.broadcast("producto_actualizado", ProductoOut.model_validate(tp).model_dump(mode="json"))
    if orden.mesa:
        await ws_manager.broadcast("mesa_actualizada", _serialize_mesa(db, orden.mesa).model_dump(mode="json"))

    if body.registrar_llamada:
        ll = RegistroLlamada(
            telefono=body.telefono,
            duracion_segundos=68,
            intencion="Pedido Pickup" if body.tipo == TipoOrden.recoger else "Pedido Domicilio",
            herramientas_usadas=["consultar_menu", "crear_orden"],
            referencia_id=orden.folio,
            whatsapp_enviado=True,
            transcripcion=body.transcripcion or [],
        )
        db.add(ll)
        db.commit()
        db.refresh(ll)
        await ws_manager.broadcast("nueva_llamada", RegistroLlamadaOut.model_validate(ll).model_dump(mode="json"))

    await ws_manager.broadcast("metricas_actualizadas", _compute_metrics(db).model_dump(mode="json"))
    return out


@app.get("/api/ai/ordenes/{folio_o_telefono}")
def ai_get_orden_status(folio_o_telefono: str, db: Session = Depends(get_db)):
    raw = folio_o_telefono.strip().upper().replace("#", "")
    digits = _digits(raw)

    query = db.query(Orden).options(
        joinedload(Orden.detalles).joinedload(DetalleOrden.producto),
        joinedload(Orden.mesa),
    )

    orden: Optional[Orden] = None
    if raw.startswith("ORD-"):
        orden = query.filter(func.upper(Orden.folio) == raw).first()
    elif digits and len(digits) <= 4:
        orden = query.filter(func.upper(Orden.folio) == f"ORD-{digits}").first()

    if not orden and digits:
        for candidate in query.order_by(desc(Orden.created_at)).all():
            cand_digits = _digits(candidate.telefono)
            if cand_digits and (digits in cand_digits or cand_digits.endswith(digits)):
                orden = candidate
                break

    if not orden:
        raise HTTPException(
            status_code=404,
            detail=f"No se encontró ninguna orden activa o reciente con la referencia '{folio_o_telefono}'.",
        )

    estado_legible = {
        EstadoOrden.pendiente: "recibida en cocina (en espera de iniciar preparación)",
        EstadoOrden.preparando: "en preparación en cocina",
        EstadoOrden.lista: "lista para entrega / recoger en barra",
        EstadoOrden.entregada: "ya entregada",
        EstadoOrden.cancelada: "cancelada",
    }[orden.estado]

    mins = max(1, int((datetime.now(timezone.utc) - orden.created_at.replace(tzinfo=timezone.utc)).total_seconds() // 60))
    return {
        "encontrada": True,
        "folio": orden.folio,
        "cliente_nombre": orden.cliente_nombre,
        "tipo": orden.tipo.value,
        "estado": orden.estado.value,
        "estado_descripcion": estado_legible,
        "minutos_transcurridos": mins,
        "total_mxn": float(orden.total),
        "pagada": orden.pagada,
        "items": [
            {"producto": d.producto.nombre if d.producto else "", "cantidad": d.cantidad, "notas": d.notas}
            for d in orden.detalles
        ],
    }


@app.post("/api/ai/transferir-humano", response_model=TransferirHumanoResponse)
async def ai_transferir_humano(body: TransferirHumanoRequest, db: Session = Depends(get_db)):
    """Registra escalamiento a recepción, emite alerta urgente por WebSocket y devuelve el teléfono de recepción."""
    cfg = _get_or_init_config(db)
    hora_actual = datetime.now().strftime("%H:%M")

    transcripcion = body.transcripcion or [
        {"rol": "cliente", "texto": body.resumen_conversacion or body.motivo, "hora": hora_actual},
        {
            "rol": "tool",
            "tool_name": "transferir_humano",
            "texto": f"POST /api/ai/transferir-humano → Alerta urgente emitida a recepción ({cfg.telefono_recepcion}).",
            "hora": hora_actual,
        },
        {
            "rol": "ia",
            "texto": f"Con mucho gusto, te transfiero en este momento con nuestro equipo de recepción en {cfg.nombre_restaurante}. Un segundo por favor.",
            "hora": hora_actual,
        },
    ]

    ll = RegistroLlamada(
        telefono=body.telefono.strip(),
        duracion_segundos=39,
        intencion="Transferencia a Humano",
        herramientas_usadas=["transferir_humano"],
        referencia_id=None,
        whatsapp_enviado=False,
        escalada_humano=True,
        transcripcion=transcripcion,
    )
    db.add(ll)
    db.commit()
    db.refresh(ll)

    ll_out = RegistroLlamadaOut.model_validate(ll)
    alerta_texto = "Llamada entrante transferida a recepción"

    await ws_manager.broadcast(
        "alerta_transferencia_humano",
        {
            "titulo": alerta_texto,
            "telefono": body.telefono.strip(),
            "cliente_nombre": body.cliente_nombre or "Cliente en línea",
            "motivo": body.motivo,
            "telefono_recepcion": cfg.telefono_recepcion,
            "llamada_id": ll.id,
        },
    )
    await ws_manager.broadcast("nueva_llamada", ll_out.model_dump(mode="json"))
    await ws_manager.broadcast("metricas_actualizadas", _compute_metrics(db).model_dump(mode="json"))

    return TransferirHumanoResponse(
        ok=True,
        accion="transferir_llamada",
        telefono_recepcion=cfg.telefono_recepcion,
        nombre_restaurante=cfg.nombre_restaurante,
        alerta_emitida=alerta_texto,
        llamada_id=ll.id,
    )


# ---------------------------------------------------------------------------
# Simulador de Llamada IA integrado (soporta las 9 Tools + WebSocket)
# ---------------------------------------------------------------------------
SPANISH_NUMBERS = {
    "un": 1, "una": 1, "uno": 1,
    "dos": 2, "tres": 3, "cuatro": 4, "cinco": 5,
    "seis": 6, "siete": 7, "ocho": 8, "nueve": 9, "diez": 10,
}

PRODUCT_KEYWORDS = [
    ("hamburguesa doble smash trufa", ["smash", "doble smash", "hamburguesa de trufa"]),
    ("hamburguesa brasa clasica", ["hamburguesa", "hamburguesas", "burger", "burgers"]),
    ("papas gajo trufadas", ["papas", "papa", "gajo", "trufadas"]),
    ("tacos gobernador de camaron (3 pzas)", ["tacos gobernador", "gobernador", "camaron", "tacos de camaron"]),
    ("tacos de rib-eye (3 pzas)", ["tacos de rib", "tacos rib", "tacos"]),
    ("rib-eye a la parrilla 400g", ["rib-eye a la parrilla", "rib eye a la parrilla", "corte rib eye", "rib-eye", "rib eye", "ribeye"]),
    ("arrachera nortena 300g", ["arrachera"]),
    ("salmon al grill con esparragos", ["salmon", "salmón"]),
    ("enchiladas suizas de pollo", ["enchiladas", "suizas"]),
    ("guacamole tradicional", ["guacamole"]),
    ("queso fundido con chorizo", ["queso fundido", "queso"]),
    ("limonada mineral con hierbabuena", ["limonada", "limonadas"]),
    ("agua de horchata artesanal", ["horchata", "horchatas"]),
    ("cerveza artesanal pale ale", ["cerveza", "cervezas", "pale ale", "chela"]),
    ("margarita de mezcal maracuya", ["margarita", "margaritas", "mezcal"]),
    ("pastel de chocolate volcan", ["pastel", "volcan", "chocolate"]),
    ("cheesecake de guayaba rosa", ["cheesecake", "guayaba"]),
    ("churros con cajeta de celaya", ["churros", "churro", "cajeta"]),
]


def _extract_client_name(prompt: str, default: str = "Cliente Telefónico") -> str:
    patterns = [
        r"(?:a nombre de|nombre es|soy|para)\s+([A-ZÁÉÍÓÚÑ][a-záéíóúñ]+(?:\s+[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+){0,2})",
        r"(?:a nombre de|nombre es|soy)\s+([a-záéíóúñ]+(?:\s+[a-záéíóúñ]+){0,2})",
    ]
    blacklist = {"recoger", "llevar", "domicilio", "hoy", "manana", "mañana", "personas", "mesa", "las", "el", "la"}
    for pat in patterns:
        m = re.search(pat, prompt, flags=re.IGNORECASE)
        if m:
            cand = m.group(1).strip()
            first = _norm(cand.split()[0])
            if first not in blacklist and not first.isdigit():
                return " ".join(w.capitalize() for w in cand.split()[:3])
    return default


def _extract_time_for_reservation(prompt: str) -> datetime:
    now = datetime.now(timezone.utc)
    hour = 20
    minute = 0
    m = re.search(r"(\d{1,2})(?::(\d{2}))?\s*(am|pm|hrs|horas)?", prompt, flags=re.IGNORECASE)
    if m:
        h = int(m.group(1))
        mins = int(m.group(2) or 0)
        ampm = (m.group(3) or "").lower()
        if ampm == "pm" and h < 12:
            h += 12
        elif ampm == "am" and h == 12:
            h = 0
        elif not ampm and 1 <= h <= 11:
            h += 12
        if 0 <= h <= 23 and 0 <= mins <= 59:
            hour, minute = h, mins
    target = now.replace(hour=hour, minute=minute, second=0, microsecond=0)
    if "mañana" in prompt.lower() or "manana" in prompt.lower():
        target += timedelta(days=1)
    elif target <= now:
        target = now + timedelta(hours=2)
    return target


def _extract_order_items(prompt: str) -> list[dict[str, Any]]:
    norm_p = _norm(prompt)
    found: list[dict[str, Any]] = []
    used_canonical: set[str] = set()

    notas_detectadas: list[str] = []
    for note_pat in [
        r"sin\s+[a-záéíóúñ]+",
        r"termino\s+(?:medio|tres cuartos|bien cocido|rojo)",
        r"término\s+(?:medio|tres cuartos|bien cocido|rojo)",
        r"extra\s+[a-záéíóúñ]+",
        r"salsa\s+aparte",
        r"poco\s+hielo",
    ]:
        for nm in re.finditer(note_pat, prompt, flags=re.IGNORECASE):
            val = nm.group(0).strip()
            if val.lower() not in [x.lower() for x in notas_detectadas]:
                notas_detectadas.append(val)
    nota_str = ", ".join(notas_detectadas) if notas_detectadas else None

    for canonical, keywords in PRODUCT_KEYWORDS:
        for kw in keywords:
            kw_norm = _norm(kw)
            pattern = rf"(?:(\d+|un|una|uno|dos|tres|cuatro|cinco|seis|siete|ocho)\s+)?\b{re.escape(kw_norm)}\b"
            match = re.search(pattern, norm_p)
            if match and canonical not in used_canonical:
                raw_qty = match.group(1)
                if raw_qty:
                    qty = int(raw_qty) if raw_qty.isdigit() else SPANISH_NUMBERS.get(raw_qty, 1)
                else:
                    qty = 1
                used_canonical.add(canonical)
                found.append(
                    {
                        "nombre_producto": canonical,
                        "cantidad": max(1, min(qty, 20)),
                        "notas": nota_str if len(found) == 0 else None,
                    }
                )
                break

    if not found:
        found = [
            {"nombre_producto": "Hamburguesa Brasa Clásica", "cantidad": 2, "notas": nota_str},
            {"nombre_producto": "Papas Gajo Trufadas", "cantidad": 1, "notas": None},
        ]
    return found


@app.post("/api/ai/simular-llamada", response_model=SimularLlamadaResponse)
async def ai_simular_llamada(
    body: SimularLlamadaRequest,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
):
    prompt = body.prompt.strip()
    p_norm = _norm(prompt)
    hora_actual = datetime.now().strftime("%H:%M")
    cfg = _get_or_init_config(db)

    status_horario = get_local_restaurant_status(cfg.horarios_por_dia or {}, cfg.zona_horaria or "America/Hermosillo")
    transcripcion: list[dict[str, Any]] = [
        {
            "rol": "ia",
            "texto": f"{status_horario['saludo_dinamico']}, gracias por llamar a {cfg.nombre_restaurante}, te atiende nuestro asistente de voz IA. ¿En qué te ayudo hoy?",
            "hora": hora_actual,
        },
        {"rol": "cliente", "texto": prompt, "hora": hora_actual},
    ]

    escenario = body.escenario
    if not escenario or escenario == "libre":
        if any(k in p_norm for k in ["humano", "persona", "gerente", "recepcion", "encargado", "queja", "evento privado", "pasame con"]):
            escenario = "transferir_humano"
        elif any(k in p_norm for k in ["cuanto tarda", "tiempo de espera", "cuanto demora", "cuantos minutos", "estan abiertos", "abierto"]):
            escenario = "tiempo_espera"
        elif any(k in p_norm for k in ["cotiza", "cotizar", "cuanto seria", "cuanto me saldria", "cuanto cuesta todo"]):
            escenario = "cotizar_orden"
        elif any(k in p_norm for k in ["vegetariano", "sin mariscos", "alergia", "picante", "menos de", "para ninos", "economico"]):
            escenario = "buscar_menu"
        elif any(k in p_norm for k in ["reagendar", "cambiar la hora de mi reserva", "mover mi reserva", "cambiar mi reservacion"]):
            escenario = "reagendar_reservacion"
        elif any(k in p_norm for k in ["cancelar", "cancela"]) and any(k in p_norm for k in ["orden", "pedido", "ord"]):
            escenario = "cancelar_orden"
        elif any(k in p_norm for k in ["modificar", "agregale", "agrega a mi orden", "cambiar mi pedido", "quitar de mi orden"]):
            escenario = "modificar_orden"
        elif any(k in p_norm for k in ["repetir", "lo mismo de siempre", "ultimo pedido", "cliente frecuente"]):
            escenario = "cliente_recurrente"
        elif any(k in p_norm for k in ["cancelar", "cancela"]) and any(k in p_norm for k in ["reserva", "reservacion", "mesa"]):
            escenario = "cancelar_reservacion"
        elif any(k in p_norm for k in ["direccion", "ubicacion", "donde estan", "estacionamiento", "wifi", "wi fi", "terraza", "horario", "horarios", "metodos de pago", "aceptan tarjeta"]):
            escenario = "faq_restaurante"
        elif any(k in p_norm for k in ["estado", "estatus", "como va", "consultar orden", "folio", "ord ", "ord-", "#10"]):
            escenario = "consultar_orden"
        elif any(k in p_norm for k in ["reservar", "reservacion", "reserva", "apartar", "mesa para", "disponibilidad"]):
            escenario = "reservacion"
        elif any(k in p_norm for k in ["menu", "platillos", "que tienen", "carta"]) and not any(
            k in p_norm for k in ["pedir", "ordenar", "quiero", "dame", "mandame", "recoger", "domicilio"]
        ):
            escenario = "consultar_menu"
        else:
            escenario = "pedido_pickup"

    # --- ESCENARIO 00A: TIEMPO DE ESPERA DINÁMICO ---
    if escenario == "tiempo_espera":
        modal = "domicilio" if "domicilio" in p_norm or "envio" in p_norm else "recoger"
        eta = ai_get_tiempo_espera(tipo=modal, db=db)
        herramientas = ["consultar_tiempo_espera"]
        transcripcion.append(
            {
                "rol": "tool",
                "tool_name": "consultar_tiempo_espera",
                "texto": f"GET /api/ai/tiempo-espera?tipo={modal} → Carga {eta['carga_cocina']} ({eta['ordenes_en_cola']} comandas) · {eta['tiempo_estimado_hablado']}.",
                "tool_result": eta,
                "hora": hora_actual,
            }
        )
        respuesta_ia = eta["mensaje_hablado"]
        transcripcion.append({"rol": "ia", "texto": respuesta_ia, "hora": hora_actual})
        ll = RegistroLlamada(
            telefono=body.telefono,
            duracion_segundos=24,
            intencion="Tiempo de Espera KDS",
            herramientas_usadas=herramientas,
            resumen_llamada=respuesta_ia,
            sentimiento="positivo",
            transcripcion=transcripcion,
        )
        db.add(ll)
        db.commit()
        db.refresh(ll)
        ll_out = RegistroLlamadaOut.model_validate(ll)
        await ws_manager.broadcast("nueva_llamada", ll_out.model_dump(mode="json"))
        await ws_manager.broadcast("metricas_actualizadas", _compute_metrics(db).model_dump(mode="json"))
        return SimularLlamadaResponse(
            ok=True,
            intencion=ll.intencion,
            herramientas_usadas=herramientas,
            referencia_id=None,
            resumen_accion=respuesta_ia,
            llamada=ll_out,
            datos_creados=eta,
        )

    # --- ESCENARIO 00B: BÚSQUEDA INTELIGENTE EN MENÚ ---
    if escenario == "buscar_menu":
        m_max = re.search(r"menos de\s*(\d+)", p_norm)
        p_max = float(m_max.group(1)) if m_max else None
        excl = "mariscos" if "sin marisco" in p_norm or "alergia" in p_norm else None
        found = ai_buscar_en_menu(consulta=prompt, precio_maximo=p_max, categoria=None, excluir_ingrediente=excl, db=db)
        herramientas = ["buscar_en_menu"]
        transcripcion.append(
            {
                "rol": "tool",
                "tool_name": "buscar_en_menu",
                "texto": f"GET /api/ai/menu/buscar → {found['total_coincidencias']} opciones compatibles encontradas.",
                "tool_result": found,
                "hora": hora_actual,
            }
        )
        respuesta_ia = found["resumen_hablado"]
        transcripcion.append({"rol": "ia", "texto": respuesta_ia, "hora": hora_actual})
        ll = RegistroLlamada(
            telefono=body.telefono,
            duracion_segundos=32,
            intencion="Búsqueda Menú / Alergias",
            herramientas_usadas=herramientas,
            resumen_llamada=respuesta_ia,
            sentimiento="positivo",
            transcripcion=transcripcion,
        )
        db.add(ll)
        db.commit()
        db.refresh(ll)
        ll_out = RegistroLlamadaOut.model_validate(ll)
        await ws_manager.broadcast("nueva_llamada", ll_out.model_dump(mode="json"))
        await ws_manager.broadcast("metricas_actualizadas", _compute_metrics(db).model_dump(mode="json"))
        return SimularLlamadaResponse(
            ok=True,
            intencion=ll.intencion,
            herramientas_usadas=herramientas,
            referencia_id=None,
            resumen_accion=respuesta_ia,
            llamada=ll_out,
            datos_creados=found,
        )

    # --- ESCENARIO 00C: COTIZACIÓN PREVIA DE PEDIDO ---
    if escenario == "cotizar_orden":
        items_q = _extract_order_items(prompt)
        if not items_q:
            items_q = [{"nombre_producto": "Hamburguesa Brasa Clásica", "cantidad": 2}]
        tipo_q = TipoOrden.domicilio if any(k in p_norm for k in ["domicilio", "envio", "casa"]) else TipoOrden.recoger
        m_cup = re.search(r"\b(BIENVENIDO10|RESTO50|VIP15)\b", prompt.upper())
        m_bil = re.search(r"(?:billete de|pago con)\s*\$?\s*(\d{2,4})", p_norm)
        cot = ai_cotizar_orden(
            CotizarOrdenAIRequest(
                tipo=tipo_q,
                codigo_cupon=m_cup.group(1) if m_cup else None,
                pago_con_efectivo=float(m_bil.group(1)) if m_bil else None,
                items=items_q,
            ),
            db,
        )
        herramientas = ["cotizar_orden"]
        transcripcion.append(
            {
                "rol": "tool",
                "tool_name": "cotizar_orden",
                "texto": f"POST /api/ai/cotizar-orden → Total cotizado: {cot['total_hablado_mxn']}.",
                "tool_result": cot,
                "hora": hora_actual,
            }
        )
        respuesta_ia = f"{cot['resumen_hablado_mxn']} ¿Deseas que confirme tu pedido?"
        transcripcion.append({"rol": "ia", "texto": respuesta_ia, "hora": hora_actual})
        ll = RegistroLlamada(
            telefono=body.telefono,
            duracion_segundos=36,
            intencion="Cotización Previa IA",
            herramientas_usadas=herramientas,
            resumen_llamada=respuesta_ia,
            sentimiento="positivo",
            transcripcion=transcripcion,
        )
        db.add(ll)
        db.commit()
        db.refresh(ll)
        ll_out = RegistroLlamadaOut.model_validate(ll)
        await ws_manager.broadcast("nueva_llamada", ll_out.model_dump(mode="json"))
        await ws_manager.broadcast("metricas_actualizadas", _compute_metrics(db).model_dump(mode="json"))
        return SimularLlamadaResponse(
            ok=True,
            intencion=ll.intencion,
            herramientas_usadas=herramientas,
            referencia_id=None,
            resumen_accion=respuesta_ia,
            llamada=ll_out,
            datos_creados=cot,
        )

    # --- ESCENARIO 00D: CANCELAR ORDEN PENDIENTE POR LLAMADA ---
    if escenario == "cancelar_orden":
        m_folio = re.search(r"(?:ord[-\s#]*|folio\s*#?)(\d{2,5})", p_norm)
        target_folio = f"ORD-{m_folio.group(1)}" if m_folio else None
        if not target_folio:
            pend = (
                db.query(Orden)
                .filter(Orden.estado == EstadoOrden.pendiente)
                .order_by(desc(Orden.created_at))
                .first()
            )
            target_folio = pend.folio if pend else "ORD-102"
        herramientas = ["cancelar_orden"]
        try:
            canceled_ord = await ai_cancelar_orden(
                target_folio,
                CancelarOrdenAIRequest(telefono=body.telefono, motivo="Cancelada desde simulador telefónico"),
                background_tasks,
                db,
            )
            transcripcion.append(
                {
                    "rol": "tool",
                    "tool_name": "cancelar_orden",
                    "texto": f"PATCH /api/ai/ordenes/{canceled_ord.folio}/cancelar → Cancelada con stock restaurado.",
                    "tool_result": canceled_ord.model_dump(mode="json"),
                    "hora": hora_actual,
                }
            )
            respuesta_ia = f"Listo, tu {folio_to_spanish(canceled_ord.folio)} fue cancelada correctamente y te envié confirmación por mensaje."
            ok_flag = True
            datos_c = canceled_ord.model_dump(mode="json")
        except HTTPException as exc:
            transcripcion.append(
                {
                    "rol": "tool",
                    "tool_name": "cancelar_orden",
                    "texto": f"PATCH /api/ai/ordenes/{target_folio}/cancelar → {exc.detail}",
                    "hora": hora_actual,
                }
            )
            respuesta_ia = normalize_text_for_speech(str(exc.detail))
            ok_flag = False
            datos_c = None
        transcripcion.append({"rol": "ia", "texto": respuesta_ia, "hora": hora_actual})
        ll = RegistroLlamada(
            telefono=body.telefono,
            duracion_segundos=30,
            intencion="Cancelar Pedido IA",
            herramientas_usadas=herramientas,
            referencia_id=target_folio,
            resumen_llamada=respuesta_ia,
            sentimiento="neutral",
            transcripcion=transcripcion,
        )
        db.add(ll)
        db.commit()
        db.refresh(ll)
        ll_out = RegistroLlamadaOut.model_validate(ll)
        await ws_manager.broadcast("nueva_llamada", ll_out.model_dump(mode="json"))
        await ws_manager.broadcast("metricas_actualizadas", _compute_metrics(db).model_dump(mode="json"))
        return SimularLlamadaResponse(
            ok=ok_flag,
            intencion=ll.intencion,
            herramientas_usadas=herramientas,
            referencia_id=target_folio,
            resumen_accion=respuesta_ia,
            llamada=ll_out,
            datos_creados=datos_c,
        )

    # --- ESCENARIO 0A: MEMORIA DE CLIENTE RECURRENTE ---
    if escenario == "cliente_recurrente":
        hist = ai_get_cliente_historial(body.telefono, db)
        herramientas = ["consultar_historial_cliente"]
        transcripcion.append(
            {
                "rol": "tool",
                "tool_name": "consultar_historial_cliente",
                "texto": (
                    f"GET /api/ai/clientes/{body.telefono}/historial → Cliente frecuente: {hist.get('cliente_nombre')} ({hist.get('visitas')} visitas)."
                    if hist.get("es_recurrente")
                    else f"GET /api/ai/clientes/{body.telefono}/historial → Cliente nuevo."
                ),
                "tool_result": hist,
                "hora": hora_actual,
            }
        )
        if hist.get("es_recurrente"):
            respuesta_ia = hist["saludo_sugerido"]
        else:
            respuesta_ia = "Bienvenido por primera vez a nuestro restaurante. ¿Qué se te antoja ordenar hoy?"
        transcripcion.append({"rol": "ia", "texto": respuesta_ia, "hora": hora_actual})
        ll = RegistroLlamada(
            telefono=body.telefono,
            duracion_segundos=35,
            intencion="Cliente Recurrente IA",
            herramientas_usadas=herramientas,
            referencia_id=hist.get("ultimo_folio"),
            transcripcion=transcripcion,
        )
        db.add(ll)
        db.commit()
        db.refresh(ll)
        ll_out = RegistroLlamadaOut.model_validate(ll)
        await ws_manager.broadcast("nueva_llamada", ll_out.model_dump(mode="json"))
        await ws_manager.broadcast("metricas_actualizadas", _compute_metrics(db).model_dump(mode="json"))
        return SimularLlamadaResponse(
            ok=bool(hist.get("es_recurrente")),
            intencion="Cliente Recurrente IA",
            herramientas_usadas=herramientas,
            referencia_id=hist.get("ultimo_folio"),
            resumen_accion=respuesta_ia,
            llamada=ll_out,
            datos_creados=hist,
        )

    # --- ESCENARIO 0B: MODIFICAR PEDIDO ACTIVO PENDIENTE ---
    if escenario == "modificar_orden":
        m_folio = re.search(r"(?:ord[-\s]?|#)(\d{2,4})", prompt, flags=re.IGNORECASE)
        target_folio = f"ORD-{m_folio.group(1)}" if m_folio else None
        if not target_folio:
            pend = db.query(Orden).filter(Orden.estado == EstadoOrden.pendiente).order_by(desc(Orden.created_at)).first()
            target_folio = pend.folio if pend else "ORD-102"
        add_items = _extract_order_items(prompt)
        herramientas = ["modificar_orden"]
        try:
            updated_ord = await ai_modificar_orden(
                target_folio,
                OrdenModificarAIRequest(
                    agregar_items=[
                        {"nombre_producto": i["nombre_producto"], "cantidad": i["cantidad"], "notas": i.get("notas")}
                        for i in add_items
                    ],
                    actualizar_notas="Modificado por llamada IA",
                ),
                background_tasks,
                db,
            )
            transcripcion.append(
                {
                    "rol": "tool",
                    "tool_name": "modificar_orden",
                    "texto": f"PATCH /api/ai/ordenes/{target_folio}/modificar → Actualizada (${updated_ord.total:.2f} MXN).",
                    "tool_result": updated_ord.model_dump(mode="json"),
                    "hora": hora_actual,
                }
            )
            respuesta_ia = (
                f"Listo, actualicé tu orden {updated_ord.folio} mientras sigue pendiente en cocina. "
                f"El nuevo total es de ${updated_ord.total:.2f} MXN y ya actualizamos tu enlace de seguimiento."
            )
            ok_flag = True
            created_data = updated_ord.model_dump(mode="json")
        except HTTPException as exc:
            transcripcion.append(
                {
                    "rol": "tool",
                    "tool_name": "modificar_orden",
                    "texto": f"PATCH /api/ai/ordenes/{target_folio}/modificar → {exc.detail}",
                    "hora": hora_actual,
                }
            )
            respuesta_ia = exc.detail
            ok_flag = False
            created_data = None
        transcripcion.append({"rol": "ia", "texto": respuesta_ia, "hora": hora_actual})
        ll = RegistroLlamada(
            telefono=body.telefono,
            duracion_segundos=42,
            intencion="Modificar Pedido IA",
            herramientas_usadas=herramientas,
            referencia_id=target_folio,
            whatsapp_enviado=ok_flag,
            transcripcion=transcripcion,
        )
        db.add(ll)
        db.commit()
        db.refresh(ll)
        ll_out = RegistroLlamadaOut.model_validate(ll)
        await ws_manager.broadcast("nueva_llamada", ll_out.model_dump(mode="json"))
        await ws_manager.broadcast("metricas_actualizadas", _compute_metrics(db).model_dump(mode="json"))
        return SimularLlamadaResponse(
            ok=ok_flag,
            intencion="Modificar Pedido IA",
            herramientas_usadas=herramientas,
            referencia_id=target_folio,
            resumen_accion=respuesta_ia,
            llamada=ll_out,
            datos_creados=created_data,
        )

    # --- ESCENARIO 1: TRANSFERIR A HUMANO ---
    if escenario == "transferir_humano":
        transcripcion.append(
            {
                "rol": "tool",
                "tool_name": "transferir_humano",
                "texto": f"POST /api/ai/transferir-humano → Alerta urgente enviada a recepción ({cfg.telefono_recepcion}).",
                "hora": hora_actual,
            }
        )
        respuesta_ia = (
            f"Con mucho gusto, te transfiero enseguida con recepción ({cfg.telefono_recepcion}) en {cfg.nombre_restaurante}. "
            "Ya envié una alerta al panel para que tomen tu llamada."
        )
        transcripcion.append({"rol": "ia", "texto": respuesta_ia, "hora": hora_actual})

        transfer_res = await ai_transferir_humano(
            TransferirHumanoRequest(
                telefono=body.telefono,
                motivo=prompt,
                cliente_nombre=_extract_client_name(prompt, default="Cliente en línea"),
                resumen_conversacion=prompt,
                transcripcion=transcripcion,
            ),
            db,
        )
        ll = db.query(RegistroLlamada).filter(RegistroLlamada.id == transfer_res.llamada_id).first()
        assert ll is not None
        return SimularLlamadaResponse(
            ok=True,
            intencion="Transferencia a Humano",
            herramientas_usadas=["transferir_humano"],
            referencia_id=None,
            resumen_accion=respuesta_ia,
            llamada=RegistroLlamadaOut.model_validate(ll),
            datos_creados=transfer_res.model_dump(mode="json"),
        )

    # --- ESCENARIO 2: FAQ / INFORMACIÓN DEL RESTAURANTE ---
    if escenario == "faq_restaurante":
        info = ai_get_info_restaurante(db)
        servicios_activos = [k.capitalize() for k, v in info["servicios_disponibles"].items() if v]
        pagos = ", ".join(info["metodos_pago_aceptados"])
        transcripcion.append(
            {
                "rol": "tool",
                "tool_name": "consultar_info_restaurante",
                "texto": f"GET /api/ai/info-restaurante → Datos en vivo de {info['nombre_restaurante']}.",
                "tool_result": info,
                "hora": hora_actual,
            }
        )
        respuesta_ia = (
            f"Estamos en {info['direccion_completa']} ({info['referencia_ubicacion']}). "
            f"Hoy abrimos de {info['horarios_por_dia'].get('lunes', '12:30 - 22:30')} (viernes y sábado hasta 00:30). "
            f"Contamos con: {', '.join(servicios_activos)}. Aceptamos {pagos}."
        )
        transcripcion.append({"rol": "ia", "texto": respuesta_ia, "hora": hora_actual})
        ll = RegistroLlamada(
            telefono=body.telefono,
            duracion_segundos=38,
            intencion="FAQ / Info Restaurante",
            herramientas_usadas=["consultar_info_restaurante"],
            referencia_id=None,
            transcripcion=transcripcion,
        )
        db.add(ll)
        db.commit()
        db.refresh(ll)
        ll_out = RegistroLlamadaOut.model_validate(ll)
        await ws_manager.broadcast("nueva_llamada", ll_out.model_dump(mode="json"))
        await ws_manager.broadcast("metricas_actualizadas", _compute_metrics(db).model_dump(mode="json"))
        return SimularLlamadaResponse(
            ok=True,
            intencion="FAQ / Info Restaurante",
            herramientas_usadas=["consultar_info_restaurante"],
            referencia_id=None,
            resumen_accion=respuesta_ia,
            llamada=ll_out,
            datos_creados=info,
        )

    # --- ESCENARIO 3: CONSULTAR Y CANCELAR RESERVACIÓN POR VOZ ---
    if escenario == "cancelar_reservacion":
        lookup = ai_get_reservaciones_por_telefono(body.telefono, db)
        herramientas = ["consultar_reservacion"]
        transcripcion.append(
            {
                "rol": "tool",
                "tool_name": "consultar_reservacion",
                "texto": f"GET /api/ai/reservaciones/{body.telefono} → {lookup['total_activas']} reserva(s) activa(s).",
                "tool_result": lookup,
                "hora": hora_actual,
            }
        )
        if lookup["total_activas"] == 0:
            respuesta_ia = (
                f"No encontré ninguna reservación activa asociada al teléfono {body.telefono}. "
                "¿Podrías confirmarme con qué número realizaste tu reserva?"
            )
            transcripcion.append({"rol": "ia", "texto": respuesta_ia, "hora": hora_actual})
            ll = RegistroLlamada(
                telefono=body.telefono,
                duracion_segundos=32,
                intencion="Cancelación Reservación",
                herramientas_usadas=herramientas,
                referencia_id=None,
                transcripcion=transcripcion,
            )
            db.add(ll)
            db.commit()
            db.refresh(ll)
            ll_out = RegistroLlamadaOut.model_validate(ll)
            await ws_manager.broadcast("nueva_llamada", ll_out.model_dump(mode="json"))
            await ws_manager.broadcast("metricas_actualizadas", _compute_metrics(db).model_dump(mode="json"))
            return SimularLlamadaResponse(
                ok=False,
                intencion="Cancelación Reservación",
                herramientas_usadas=herramientas,
                referencia_id=None,
                resumen_accion=respuesta_ia,
                llamada=ll_out,
                datos_creados=lookup,
            )

        target_res = lookup["reservaciones"][0]
        canceled = await ai_cancelar_reservacion(target_res["id"], background_tasks, db)
        herramientas.append("cancelar_reservacion")
        ref_id = f"RES-{canceled.id}"
        transcripcion.append(
            {
                "rol": "tool",
                "tool_name": "cancelar_reservacion",
                "texto": f"PATCH /api/ai/reservaciones/{canceled.id}/cancelar → {ref_id} cancelada, Mesa {canceled.mesa_numero} liberada + WhatsApp enviado.",
                "tool_result": canceled.model_dump(mode="json"),
                "hora": hora_actual,
            }
        )
        respuesta_ia = (
            f"Listo {canceled.cliente_nombre}, cancelé tu reservación {ref_id} y liberé la Mesa {canceled.mesa_numero}. "
            "Te envié la confirmación por WhatsApp."
        )
        transcripcion.append({"rol": "ia", "texto": respuesta_ia, "hora": hora_actual})
        ll = RegistroLlamada(
            telefono=body.telefono,
            duracion_segundos=47,
            intencion="Cancelación Reservación",
            herramientas_usadas=herramientas,
            referencia_id=ref_id,
            whatsapp_enviado=True,
            transcripcion=transcripcion,
        )
        db.add(ll)
        db.commit()
        db.refresh(ll)
        ll_out = RegistroLlamadaOut.model_validate(ll)
        await ws_manager.broadcast("nueva_llamada", ll_out.model_dump(mode="json"))
        await ws_manager.broadcast("metricas_actualizadas", _compute_metrics(db).model_dump(mode="json"))
        return SimularLlamadaResponse(
            ok=True,
            intencion="Cancelación Reservación",
            herramientas_usadas=herramientas,
            referencia_id=ref_id,
            resumen_accion=respuesta_ia,
            llamada=ll_out,
            datos_creados=canceled.model_dump(mode="json"),
        )

    # --- ESCENARIO 4: CONSULTAR ESTADO DE ORDEN ---
    if escenario == "consultar_orden":
        m_folio = re.search(r"(?:ord[-\s]?|#)(\d{2,4})", prompt, flags=re.IGNORECASE)
        ref_lookup = f"ORD-{m_folio.group(1)}" if m_folio else body.telefono
        herramientas = ["consultar_estado_orden"]
        try:
            status_data = ai_get_orden_status(ref_lookup, db)
            transcripcion.append(
                {
                    "rol": "tool",
                    "tool_name": "consultar_estado_orden",
                    "texto": f"GET /api/ai/ordenes/{ref_lookup} → {status_data['folio']} ({status_data['estado']})",
                    "tool_result": status_data,
                    "hora": hora_actual,
                }
            )
            respuesta_ia = (
                f"Tu orden {status_data['folio']} a nombre de {status_data['cliente_nombre']} "
                f"está actualmente {status_data['estado_descripcion']} (lleva {status_data['minutos_transcurridos']} min) "
                f"por un total de ${status_data['total_mxn']:.2f} MXN."
            )
            transcripcion.append({"rol": "ia", "texto": respuesta_ia, "hora": hora_actual})

            ll = RegistroLlamada(
                telefono=body.telefono,
                duracion_segundos=34,
                intencion="Consulta Estado Orden",
                herramientas_usadas=herramientas,
                referencia_id=status_data["folio"],
                transcripcion=transcripcion,
            )
            db.add(ll)
            db.commit()
            db.refresh(ll)
            ll_out = RegistroLlamadaOut.model_validate(ll)
            await ws_manager.broadcast("nueva_llamada", ll_out.model_dump(mode="json"))
            await ws_manager.broadcast("metricas_actualizadas", _compute_metrics(db).model_dump(mode="json"))
            return SimularLlamadaResponse(
                ok=True,
                intencion="Consulta Estado Orden",
                herramientas_usadas=herramientas,
                referencia_id=status_data["folio"],
                resumen_accion=respuesta_ia,
                llamada=ll_out,
                datos_creados=status_data,
            )
        except HTTPException as exc:
            transcripcion.append(
                {
                    "rol": "tool",
                    "tool_name": "consultar_estado_orden",
                    "texto": f"GET /api/ai/ordenes/{ref_lookup} → 404 ({exc.detail})",
                    "hora": hora_actual,
                }
            )
            respuesta_ia = (
                f"No localicé la orden {ref_lookup} en cocina. "
                "¿Podrías confirmarme el folio correcto (por ejemplo ORD-101) o el teléfono con el que ordenaste?"
            )
            transcripcion.append({"rol": "ia", "texto": respuesta_ia, "hora": hora_actual})
            ll = RegistroLlamada(
                telefono=body.telefono,
                duracion_segundos=28,
                intencion="Consulta Estado Orden",
                herramientas_usadas=herramientas,
                referencia_id=ref_lookup,
                transcripcion=transcripcion,
            )
            db.add(ll)
            db.commit()
            db.refresh(ll)
            ll_out = RegistroLlamadaOut.model_validate(ll)
            await ws_manager.broadcast("nueva_llamada", ll_out.model_dump(mode="json"))
            await ws_manager.broadcast("metricas_actualizadas", _compute_metrics(db).model_dump(mode="json"))
            return SimularLlamadaResponse(
                ok=False,
                intencion="Consulta Estado Orden",
                herramientas_usadas=herramientas,
                referencia_id=None,
                resumen_accion=respuesta_ia,
                llamada=ll_out,
                datos_creados=None,
            )

    # --- ESCENARIO 5: CONSULTAR MENÚ ---
    if escenario == "consultar_menu":
        menu_data = ai_get_menu(db)
        herramientas = ["consultar_menu"]
        cats = ", ".join(menu_data["categorias"].keys())
        transcripcion.append(
            {
                "rol": "tool",
                "tool_name": "consultar_menu",
                "texto": f"GET /api/ai/menu → {menu_data['total_disponibles']} platillos disponibles en {len(menu_data['categorias'])} categorías.",
                "hora": hora_actual,
            }
        )
        respuesta_ia = (
            f"Hoy contamos con {menu_data['total_disponibles']} platillos y bebidas disponibles en: {cats}. "
            "Te recomiendo la Hamburguesa Brasa Clásica ($195 MXN) y los Tacos de Rib-Eye ($245 MXN)."
        )
        transcripcion.append({"rol": "ia", "texto": respuesta_ia, "hora": hora_actual})
        ll = RegistroLlamada(
            telefono=body.telefono,
            duracion_segundos=41,
            intencion="Consulta Menú",
            herramientas_usadas=herramientas,
            referencia_id=None,
            transcripcion=transcripcion,
        )
        db.add(ll)
        db.commit()
        db.refresh(ll)
        ll_out = RegistroLlamadaOut.model_validate(ll)
        await ws_manager.broadcast("nueva_llamada", ll_out.model_dump(mode="json"))
        await ws_manager.broadcast("metricas_actualizadas", _compute_metrics(db).model_dump(mode="json"))
        return SimularLlamadaResponse(
            ok=True,
            intencion="Consulta Menú",
            herramientas_usadas=herramientas,
            referencia_id=None,
            resumen_accion=respuesta_ia,
            llamada=ll_out,
            datos_creados=menu_data,
        )

    # --- ESCENARIO 6: CREAR RESERVACIÓN ---
    if escenario == "reservacion":
        m_pers = re.search(r"(\d+|un|una|dos|tres|cuatro|cinco|seis|siete|ocho)\s*(?:personas?|comensales?|lugares?)", p_norm)
        if m_pers:
            raw_p = m_pers.group(1)
            personas = int(raw_p) if raw_p.isdigit() else SPANISH_NUMBERS.get(raw_p, 4)
        else:
            personas = 4
        personas = max(1, min(personas, 12))
        fecha_hora = _extract_time_for_reservation(prompt)
        cliente = _extract_client_name(prompt, default="Laura Sánchez")
        notas = "Preferencia Terraza" if "terraza" in p_norm else ("Celebración especial" if "cumple" in p_norm or "aniversario" in p_norm else "Reservada vía RestoVoice AI")

        disp = ai_check_disponibilidad(fecha_hora.isoformat(), personas, db)
        herramientas = ["consultar_disponibilidad"]
        transcripcion.append(
            {
                "rol": "tool",
                "tool_name": "consultar_disponibilidad",
                "texto": (
                    f"GET /api/ai/disponibilidad → Mesa {disp['mesa_recomendada']['numero']} ({disp['mesa_recomendada']['zona']}) libre."
                    if disp["disponible"]
                    else "GET /api/ai/disponibilidad → Sin mesas libres para ese tamaño de grupo."
                ),
                "tool_result": disp,
                "hora": hora_actual,
            }
        )

        if not disp["disponible"]:
            respuesta_ia = (
                f"Disculpa {cliente}, en este momento no tenemos mesas libres con capacidad para {personas} personas. "
                "¿Te gustaría que te transfiera con recepción para lista de espera?"
            )
            transcripcion.append({"rol": "ia", "texto": respuesta_ia, "hora": hora_actual})
            ll = RegistroLlamada(
                telefono=body.telefono,
                duracion_segundos=44,
                intencion="Reservación",
                herramientas_usadas=herramientas,
                referencia_id=None,
                transcripcion=transcripcion,
            )
            db.add(ll)
            db.commit()
            db.refresh(ll)
            ll_out = RegistroLlamadaOut.model_validate(ll)
            await ws_manager.broadcast("nueva_llamada", ll_out.model_dump(mode="json"))
            await ws_manager.broadcast("metricas_actualizadas", _compute_metrics(db).model_dump(mode="json"))
            return SimularLlamadaResponse(
                ok=False,
                intencion="Reservación",
                herramientas_usadas=herramientas,
                referencia_id=None,
                resumen_accion=respuesta_ia,
                llamada=ll_out,
                datos_creados=disp,
            )

        res_out = await ai_create_reservacion(
            ReservacionAIRequest(
                cliente_nombre=cliente,
                telefono=body.telefono,
                fecha_hora=fecha_hora,
                personas=personas,
                notas=notas,
                registrar_llamada=False,
            ),
            background_tasks,
            db,
        )
        herramientas.append("crear_reservacion")
        ref_id = f"RES-{res_out.id}"
        transcripcion.append(
            {
                "rol": "tool",
                "tool_name": "crear_reservacion",
                "texto": f"POST /api/ai/reservaciones → {ref_id} confirmada en Mesa {res_out.mesa_numero} ({res_out.mesa_zona}) + WhatsApp enviado.",
                "tool_result": res_out.model_dump(mode="json"),
                "hora": hora_actual,
            }
        )
        hora_legible = fecha_hora.strftime("%H:%M")
        respuesta_ia = (
            f"¡Listo {cliente}! Queda confirmada tu reservación {ref_id} para {personas} personas hoy a las {hora_legible} "
            f"en la Mesa {res_out.mesa_numero} ({res_out.mesa_zona}). Te envié la confirmación por WhatsApp."
        )
        transcripcion.append({"rol": "ia", "texto": respuesta_ia, "hora": hora_actual})

        ll = RegistroLlamada(
            telefono=body.telefono,
            duracion_segundos=56,
            intencion="Reservación",
            herramientas_usadas=herramientas,
            referencia_id=ref_id,
            whatsapp_enviado=True,
            transcripcion=transcripcion,
        )
        db.add(ll)
        db.commit()
        db.refresh(ll)
        ll_out = RegistroLlamadaOut.model_validate(ll)
        await ws_manager.broadcast("nueva_llamada", ll_out.model_dump(mode="json"))
        await ws_manager.broadcast("metricas_actualizadas", _compute_metrics(db).model_dump(mode="json"))
        return SimularLlamadaResponse(
            ok=True,
            intencion="Reservación",
            herramientas_usadas=herramientas,
            referencia_id=ref_id,
            resumen_accion=respuesta_ia,
            llamada=ll_out,
            datos_creados=res_out.model_dump(mode="json"),
        )

    # --- ESCENARIO 7: PEDIDO PICKUP O DOMICILIO (con soporte de cupón y upsell IA) ---
    tipo_orden = TipoOrden.domicilio if any(k in p_norm for k in ["domicilio", "enviar", "casa", "entrega"]) else TipoOrden.recoger
    cliente = _extract_client_name(prompt, default="Carlos Vega")
    items = _extract_order_items(prompt)
    direccion = "Av. Álvaro Obregón 142, Roma Norte" if tipo_orden == TipoOrden.domicilio else None

    # Detectar cupón dictado en el prompt (ej. BIENVENIDO10, RESTO50, VIP15)
    detected_coupon: Optional[str] = None
    m_cup = re.search(r"(?:cupon|cupón|codigo|código)\s+([A-Z0-9]{4,20})", prompt, flags=re.IGNORECASE)
    if m_cup:
        detected_coupon = m_cup.group(1).upper()
    else:
        for known_c in db.query(CuponDescuento).filter(CuponDescuento.activo == True).all():  # noqa: E712
            if known_c.codigo.lower() in prompt.lower():
                detected_coupon = known_c.codigo
                break

    herramientas = ["consultar_menu"]
    transcripcion.append(
        {
            "rol": "tool",
            "tool_name": "consultar_menu",
            "texto": f"GET /api/ai/menu → Verificando stock, modificadores y upsell para {len(items)} artículo(s).",
            "hora": hora_actual,
        }
    )

    if detected_coupon:
        herramientas.append("validar_cupon")
        transcripcion.append(
            {
                "rol": "tool",
                "tool_name": "validar_cupon",
                "texto": f"POST /api/ai/validar-cupon → Validando cupón {detected_coupon}.",
                "hora": hora_actual,
            }
        )

    try:
        orden_out = await ai_create_orden(
            OrdenAIRequest(
                tipo=tipo_orden,
                cliente_nombre=cliente,
                telefono=body.telefono,
                direccion_entrega=direccion,
                metodo_pago=MetodoPago.tarjeta if "tarjeta" in p_norm else (MetodoPago.transferencia if "transfer" in p_norm else MetodoPago.efectivo),
                codigo_cupon=detected_coupon,
                items=items,
                registrar_llamada=False,
            ),
            background_tasks,
            db,
        )
    except HTTPException as exc:
        transcripcion.append(
            {
                "rol": "tool",
                "tool_name": "crear_orden",
                "texto": f"POST /api/ai/ordenes → Rechazado: {exc.detail}",
                "hora": hora_actual,
            }
        )
        if "agotado" in str(exc.detail).lower():
            respuesta_ia = (
                f"Una disculpa {cliente}: {exc.detail} "
                "¿Deseas sustituirlo por nuestra Arrachera Norteña 300g o los Tacos de Rib-Eye?"
            )
        else:
            respuesta_ia = f"Lo sentimos: {exc.detail}"
        transcripcion.append({"rol": "ia", "texto": respuesta_ia, "hora": hora_actual})
        ll = RegistroLlamada(
            telefono=body.telefono,
            duracion_segundos=49,
            intencion="Pedido Pickup" if tipo_orden == TipoOrden.recoger else "Pedido Domicilio",
            herramientas_usadas=herramientas + ["crear_orden"],
            referencia_id=None,
            transcripcion=transcripcion,
        )
        db.add(ll)
        db.commit()
        db.refresh(ll)
        ll_out = RegistroLlamadaOut.model_validate(ll)
        await ws_manager.broadcast("nueva_llamada", ll_out.model_dump(mode="json"))
        await ws_manager.broadcast("metricas_actualizadas", _compute_metrics(db).model_dump(mode="json"))
        return SimularLlamadaResponse(
            ok=False,
            intencion=ll.intencion,
            herramientas_usadas=ll.herramientas_usadas,
            referencia_id=None,
            resumen_accion=respuesta_ia,
            llamada=ll_out,
            datos_creados=None,
        )

    herramientas.append("crear_orden")
    resumen_items = ", ".join(f"{d.cantidad}x {d.producto_nombre}" for d in orden_out.detalles)
    transcripcion.append(
        {
            "rol": "tool",
            "tool_name": "crear_orden",
            "texto": f"POST /api/ai/ordenes → {orden_out.folio} enviada a cocina (${orden_out.total:.2f} MXN) + WhatsApp enviado.",
            "tool_result": orden_out.model_dump(mode="json"),
            "hora": hora_actual,
        }
    )
    modalidad_txt = "para recoger en barra" if tipo_orden == TipoOrden.recoger else "a domicilio"
    cupon_txt = f" con cupón {orden_out.codigo_cupon} (-${orden_out.descuento:.2f} MXN)" if orden_out.codigo_cupon else ""
    upsell_activo = next((u for u in (cfg.sugerencias_upsell or []) if u.get("activo", True)), None)
    upsell_hint = f" Sugerencia del día: {upsell_activo['mensaje_ia']}" if upsell_activo else ""
    respuesta_ia = (
        f"¡Perfecto {cliente}! Registré tu orden {orden_out.folio} {modalidad_txt} con {resumen_items}{cupon_txt}. "
        f"El total es de ${orden_out.total:.2f} MXN y ya te envié por SMS tu enlace de seguimiento en vivo.{upsell_hint}"
    )
    transcripcion.append({"rol": "ia", "texto": respuesta_ia, "hora": hora_actual})

    ll = RegistroLlamada(
        telefono=body.telefono,
        duracion_segundos=64,
        intencion="Pedido Pickup" if tipo_orden == TipoOrden.recoger else "Pedido Domicilio",
        herramientas_usadas=herramientas,
        referencia_id=orden_out.folio,
        whatsapp_enviado=True,
        transcripcion=transcripcion,
    )
    db.add(ll)
    db.commit()
    db.refresh(ll)
    ll_out = RegistroLlamadaOut.model_validate(ll)
    await ws_manager.broadcast("nueva_llamada", ll_out.model_dump(mode="json"))
    await ws_manager.broadcast("metricas_actualizadas", _compute_metrics(db).model_dump(mode="json"))

    return SimularLlamadaResponse(
        ok=True,
        intencion=ll.intencion,
        herramientas_usadas=herramientas,
        referencia_id=orden_out.folio,
        resumen_accion=respuesta_ia,
        llamada=ll_out,
        datos_creados=orden_out.model_dump(mode="json"),
    )


# ---------------------------------------------------------------------------
# Adaptador Webhook Unificado para Vapi.ai (Tool Calls + End-of-Call Report)
# ---------------------------------------------------------------------------
def _convert_vapi_messages(raw_messages: list[dict[str, Any]]) -> tuple[list[dict[str, Any]], list[str]]:
    """Convierte artifact.messages de Vapi al formato de transcripción chat del POS."""
    transcript: list[dict[str, Any]] = []
    tools_used: list[str] = []
    hora_default = datetime.now().strftime("%H:%M")

    for m in raw_messages or []:
        role = str(m.get("role") or "").lower()
        if role == "system":
            continue

        ts = m.get("time")
        hora = hora_default
        if isinstance(ts, (int, float)) and ts > 1_000_000_000:
            try:
                dt = datetime.fromtimestamp(ts / 1000.0 if ts > 1e11 else ts)
                hora = dt.strftime("%H:%M")
            except Exception:
                pass

        if role in ("user", "customer"):
            txt = str(m.get("message") or m.get("content") or "").strip()
            if txt:
                transcript.append({"rol": "cliente", "texto": txt, "hora": hora})
        elif role in ("bot", "assistant"):
            txt = str(m.get("message") or m.get("content") or "").strip()
            if txt:
                transcript.append({"rol": "ia", "texto": txt, "hora": hora})
        elif role in ("tool_calls", "tool-calls"):
            for tc in m.get("toolCalls") or []:
                fn_name = (tc.get("function") or {}).get("name") or tc.get("name") or "tool"
                if fn_name not in tools_used:
                    tools_used.append(fn_name)
                transcript.append(
                    {
                        "rol": "tool",
                        "tool_name": fn_name,
                        "texto": f"Herramienta ejecutada: {fn_name}",
                        "hora": hora,
                    }
                )
        elif role in ("tool_call_result", "tool"):
            fn_name = str(m.get("name") or "tool")
            if fn_name not in tools_used and fn_name != "tool":
                tools_used.append(fn_name)

    return transcript, tools_used


def _infer_vapi_intent(tools_used: list[str], fallback: str = "Llamada Telefónica IA") -> str:
    if "transferir_humano" in tools_used:
        return "Transferencia a Humano"
    if "cancelar_orden" in tools_used:
        return "Cancelar Pedido IA"
    if "modificar_orden" in tools_used:
        return "Modificar Pedido IA"
    if "crear_orden" in tools_used:
        return "Pedido Telefónico IA"
    if "cotizar_orden" in tools_used:
        return "Cotización Previa IA"
    if "reagendar_reservacion" in tools_used:
        return "Reagendar Reservación"
    if "cancelar_reservacion" in tools_used:
        return "Cancelación Reservación"
    if "crear_reservacion" in tools_used:
        return "Reservación"
    if "consultar_estado_orden" in tools_used:
        return "Consulta Estado Orden"
    if "consultar_tiempo_espera" in tools_used:
        return "Tiempo de Espera KDS"
    if "buscar_en_menu" in tools_used:
        return "Búsqueda Menú / Alergias"
    if "consultar_historial_cliente" in tools_used:
        return "Cliente Recurrente IA"
    if "consultar_info_restaurante" in tools_used:
        return "FAQ / Info Restaurante"
    if "consultar_menu" in tools_used:
        return "Consulta Menú"
    return fallback


def _build_vapi_spoken_enrichment(tool_name: str, data: Any, db: Session, cfg: ConfiguracionRestaurante) -> Any:
    """
    Blindaje de pronunciación en español de México para respuestas de herramientas Vapi.ai.
    Garantiza que precios unitarios usen 'pesos', totales finales 'pesos mexicanos' y nunca
    queden símbolos '$', 'MXN', 'ORD-', '300g' ni dígitos crudos en la guía hablada.
    """
    if not isinstance(data, dict):
        return data

    out = dict(data)
    if tool_name in ("crear_orden", "modificar_orden", "cancelar_orden"):
        folio_hab = folio_to_spanish(out.get("folio"))
        total_hab = price_to_spanish(out.get("total", 0), include_mxn=True)
        sub_hab = price_to_spanish(out.get("subtotal", 0), include_mxn=False)
        iva_hab = price_to_spanish(out.get("impuestos", 0), include_mxn=False)
        envio_val = float(out.get("costo_envio") or 0)
        desc_val = float(out.get("descuento") or 0)
        cambio_val = out.get("cambio_efectivo")
        pago_ef_val = out.get("pago_con_efectivo")

        out["folio_hablado"] = folio_hab
        out["subtotal_hablado"] = sub_hab
        out["impuestos_hablado"] = iva_hab
        out["total_hablado_mxn"] = total_hab
        if envio_val > 0:
            out["costo_envio_hablado"] = price_to_spanish(envio_val, include_mxn=False)
        if desc_val > 0:
            out["descuento_hablado"] = price_to_spanish(desc_val, include_mxn=False)
        if cambio_val is not None and pago_ef_val is not None:
            out["cambio_hablado"] = (
                f"Registrado billete de {price_to_spanish(pago_ef_val, include_mxn=False)}, "
                f"se enviará cambio de {price_to_spanish(cambio_val, include_mxn=False)}."
            )

        eta = _compute_dynamic_kitchen_eta(db, tipo=str(out.get("tipo") or "recoger"))
        out["tiempo_estimado_hablado"] = eta["tiempo_estimado_hablado"]

        if tool_name == "cancelar_orden":
            out["guia_voz_espanol"] = (
                f"Tu {folio_hab} quedó cancelada correctamente y te enviamos confirmación por mensaje."
            )
        elif tool_name == "modificar_orden":
            out["guia_voz_espanol"] = (
                f"Actualicé tu {folio_hab}. Tu nuevo total es de {total_hab} y te enviamos actualización por mensaje."
            )
        else:
            extra_cambio = f" {out['cambio_hablado']}" if out.get("cambio_hablado") else ""
            out["guia_voz_espanol"] = (
                f"Listo, registré tu {folio_hab} con un total de {total_hab}, "
                f"tiempo estimado {eta['tiempo_estimado_hablado']}. "
                f"Te llegará un mensaje con tu enlace de seguimiento en vivo.{extra_cambio}"
            )
    elif tool_name == "consultar_estado_orden":
        folio_hab = folio_to_spanish(out.get("folio"))
        total_hab = price_to_spanish(out.get("total_mxn", 0), include_mxn=True)
        mins_hab = int_to_spanish(int(out.get("minutos_transcurridos") or 1))
        out["folio_hablado"] = folio_hab
        out["total_hablado_mxn"] = total_hab
        out["guia_voz_espanol"] = (
            f"Tu {folio_hab} se encuentra {out.get('estado_descripcion', 'en proceso')}, "
            f"lleva {mins_hab} minutos en sistema y el total es de {total_hab}."
        )
    elif tool_name == "validar_cupon":
        out["mensaje_hablado"] = normalize_text_for_speech(out.get("mensaje"))
        if out.get("valido"):
            out["descuento_hablado"] = price_to_spanish(out.get("descuento", 0), include_mxn=False)
    elif tool_name in ("crear_reservacion", "reagendar_reservacion", "cancelar_reservacion"):
        mesa_num = out.get("mesa_numero")
        mesa_hab = f"mesa {int_to_spanish(int(mesa_num))}" if mesa_num else "mesa asignada"
        pers_hab = int_to_spanish(int(out.get("personas") or 2))
        hora_hab = ""
        try:
            fh = datetime.fromisoformat(str(out.get("fecha_hora") or "").replace("Z", "+00:00"))
            hora_hab = time_to_spanish(fh.hour, fh.minute)
        except Exception:
            pass
        out["mesa_hablada"] = mesa_hab
        out["personas_hablado"] = f"{pers_hab} personas"
        if hora_hab:
            out["hora_hablada"] = hora_hab
        if tool_name == "reagendar_reservacion":
            out["guia_voz_espanol"] = (
                f"Listo, reagendé tu reservación para {pers_hab} personas"
                + (f" a las {hora_hab}" if hora_hab else "")
                + f" en la {mesa_hab}. Te envié confirmación actualizada por mensaje."
            )
        elif tool_name == "cancelar_reservacion":
            out["guia_voz_espanol"] = "Tu reservación quedó cancelada y la mesa fue liberada. Te envié confirmación por mensaje."
        else:
            out["guia_voz_espanol"] = (
                f"Quedó confirmada tu reservación para {pers_hab} personas"
                + (f" a las {hora_hab}" if hora_hab else "")
                + f" en la {mesa_hab}. Recibirás confirmación por mensaje y recordatorio una hora antes."
            )
    elif tool_name == "consultar_disponibilidad":
        mr = out.get("mesa_recomendada")
        if mr:
            out["guia_voz_espanol"] = (
                f"Sí tenemos disponibilidad en la mesa {int_to_spanish(int(mr['numero']))} "
                f"en zona {mr.get('zona', 'salón')} para {int_to_spanish(int(out.get('personas') or 2))} personas."
            )
        else:
            out["guia_voz_espanol"] = "Por el momento no tenemos mesa libre para ese número de personas, pero puedo ofrecerte otro horario o comunicarte con recepción."
    elif tool_name == "transferir_humano":
        out["telefono_recepcion_hablado"] = phone_to_spanish(out.get("telefono_recepcion"))
        out["guia_voz_espanol"] = (
            f"Con mucho gusto, te comunico enseguida con recepción de {cfg.nombre_restaurante}."
        )
    elif tool_name == "consultar_historial_cliente":
        if out.get("es_recurrente") and out.get("saludo_sugerido"):
            out["saludo_sugerido"] = normalize_text_for_speech(out["saludo_sugerido"])
            out["resumen_ultimo_pedido"] = normalize_text_for_speech(out.get("resumen_ultimo_pedido"))
    return out


def _clean_vapi_phone(raw_phone: Any, fallback_phone: str) -> str:
    """Evita valores basura como 'undefined', 'null' o vacíos que a veces envía el LLM en tool-calls."""
    s = str(raw_phone or "").strip()
    if not s or s.lower() in {"undefined", "null", "none", "n/a", "unknown", "desconocido"}:
        return fallback_phone
    if len(_digits(s)) < 7:
        return fallback_phone
    return s


def _pick_best_recording_url(message: dict[str, Any], artifact: dict[str, Any]) -> Optional[str]:
    rec_obj = artifact.get("recording") or {}
    mono_obj = rec_obj.get("mono") if isinstance(rec_obj, dict) else {}
    candidates = [
        artifact.get("recordingUrl"),
        message.get("recordingUrl"),
        mono_obj.get("combinedUrl") if isinstance(mono_obj, dict) else None,
        artifact.get("stereoRecordingUrl"),
        message.get("stereoRecordingUrl"),
        rec_obj.get("stereoUrl") if isinstance(rec_obj, dict) else None,
    ]
    valid = [str(u).strip() for u in candidates if u and str(u).strip().startswith(("http://", "https://"))]
    if not valid:
        return None
    # Preferir storage.vapi.ai o URLs presignadas con firma AWS/R2 completa
    for u in valid:
        if "storage.vapi.ai" in u or "X-Amz-Signature=" in u:
            return u
    return valid[0]


@app.post("/api/ai/vapi-webhook")
async def vapi_unified_webhook(
    payload: dict[str, Any],
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
):
    """Recibe `assistant-request`, `tool-calls` (17 tools) y `end-of-call-report` enriquecido de Vapi.ai."""
    import json as _json

    message = payload.get("message", payload)
    msg_type = str(message.get("type") or "").lower()
    raw_caller = (
        message.get("call", {}).get("customer", {}).get("number")
        or payload.get("call", {}).get("customer", {}).get("number")
        or ""
    )
    caller_phone = _clean_vapi_phone(raw_caller, "+52 55 0000 0000")
    vapi_call_id = str(
        message.get("call", {}).get("id")
        or payload.get("call", {}).get("id")
        or ""
    ).strip() or None
    artifact = message.get("artifact") or {}
    live_transcript, live_tools = _convert_vapi_messages(artifact.get("messages") or [])
    cfg = _get_or_init_config(db)

    # --- 0) ASSISTANT-REQUEST (saludo dinámico inmediato POR NOMBRE y hora local al contestar la llamada) ---
    if msg_type == "assistant-request":
        st = get_local_restaurant_status(cfg.horarios_por_dia or {}, cfg.zona_horaria or "America/Hermosillo")
        hist = ai_get_cliente_historial(caller_phone, db) if len(_digits(caller_phone)) >= 7 else {"es_recurrente": False}
        raw_name = str(hist.get("cliente_nombre") or "").strip()
        is_known = bool(
            hist.get("es_recurrente")
            and raw_name
            and raw_name.lower() not in {"cliente telefónico", "cliente telefonico", "cliente", "undefined", "null"}
        )
        primer_nombre = raw_name.split()[0] if is_known else ""
        ultimo_pedido = str(hist.get("resumen_ultimo_pedido") or "").strip()
        resto_hablado = normalize_text_for_speech(cfg.nombre_restaurante).replace("RestoVoice", "Resto Voice").replace(" & ", " y ")

        abierto_o_demo = bool(st["abierto_ahora"] or cfg.aceptar_pedidos_fuera_horario)
        if not abierto_o_demo:
            prox = st["proxima_apertura_hablada"] or "en nuestro próximo horario"
            if is_known:
                first_msg = (
                    f"Hola, {st['saludo_dinamico'].lower()}, {primer_nombre}. Qué gusto escucharte en {resto_hablado}. "
                    f"Por el momento la cocina está cerrada y abrimos {prox}, pero con gusto te ayudo con información o una reservación."
                )
            else:
                first_msg = (
                    f"Hola, {st['saludo_dinamico'].lower()}, gracias por llamar a {resto_hablado}. "
                    f"Por el momento la cocina está cerrada y abrimos {prox}, pero con gusto te ayudo con información o una reservación."
                )
        else:
            if is_known and ultimo_pedido:
                first_msg = (
                    f"Hola, {st['saludo_dinamico'].lower()}, {primer_nombre}. Qué gusto escucharte de nuevo en {resto_hablado}, "
                    f"¿quieres repetir tu último pedido o qué se te antoja hoy?"
                )
            elif is_known:
                first_msg = (
                    f"Hola, {st['saludo_dinamico'].lower()}, {primer_nombre}. Qué gusto escucharte de nuevo en {resto_hablado}, "
                    f"¿en qué te puedo ayudar hoy?"
                )
            else:
                first_msg = f"Hola, {st['saludo_dinamico'].lower()}, gracias por llamar a {resto_hablado}, ¿en qué te puedo ayudar hoy?"

        assistant_id = _os.getenv("VAPI_ASSISTANT_ID", "38e07627-1577-4db2-9720-dcef51398ac2").strip() or "38e07627-1577-4db2-9720-dcef51398ac2"
        return {
            "assistantId": assistant_id,
            "assistantOverrides": {
                "firstMessage": first_msg,
                "variableValues": {
                    "nombre_restaurante": resto_hablado,
                    "cliente_nombre": raw_name if is_known else "cliente",
                    "es_recurrente": "sí" if is_known else "no",
                    "ultimo_pedido": ultimo_pedido or "ninguno",
                    "saludo_dinamico": st["saludo_dinamico"],
                    "abierto_ahora": "sí" if st["abierto_ahora"] else "no",
                    "hora_local_hablada": st["hora_local_hablada"],
                    "horario_hoy_hablado": st["horario_hoy_hablado"],
                },
            },
        }

    # --- A) REPORTE FINAL DE LLAMADA (guarda conversación, resumen, sentimiento y grabación) ---
    if msg_type == "end-of-call-report":
        dur = int(
            round(
                float(
                    message.get("durationSeconds")
                    or message.get("call", {}).get("durationSeconds")
                    or 45
                )
            )
        )
        dur = max(1, dur)

        if not live_transcript and message.get("transcript"):
            live_transcript = [
                {"rol": "ia", "texto": str(message.get("transcript")), "hora": datetime.now().strftime("%H:%M")}
            ]

        analysis = message.get("analysis") or {}
        structured = analysis.get("structuredData") or {}
        resumen_auto = str(analysis.get("summary") or message.get("summary") or "").strip() or None
        raw_sent = str(
            structured.get("sentimiento")
            or structured.get("sentiment")
            or analysis.get("successEvaluation")
            or ""
        ).strip().lower()
        sentimiento_norm: Optional[str] = None
        if any(k in raw_sent for k in ("positiv", "satisfech", "true", "exitos", "buen")):
            sentimiento_norm = "positivo"
        elif any(k in raw_sent for k in ("negativ", "molest", "frustrad", "queja", "false", "mal")):
            sentimiento_norm = "negativo"
        elif raw_sent:
            sentimiento_norm = "neutral"

        recording_url = _pick_best_recording_url(message, artifact)
        ended_reason = str(message.get("endedReason") or "").strip() or None

        # Buscar si ya se creó un RegistroLlamada en los últimos 10 min durante esta misma llamada
        cutoff = datetime.now(timezone.utc) - timedelta(minutes=10)
        recent_calls = (
            db.query(RegistroLlamada)
            .filter(RegistroLlamada.created_at >= cutoff)
            .order_by(desc(RegistroLlamada.created_at))
            .all()
        )
        caller_digits = _digits(caller_phone)
        existing_call: Optional[RegistroLlamada] = None
        for rc in recent_calls:
            if vapi_call_id and rc.vapi_call_id and rc.vapi_call_id == vapi_call_id:
                existing_call = rc
                break
            rc_digits = _digits(rc.telefono)
            if caller_digits and rc_digits and (
                rc_digits == caller_digits or rc_digits.endswith(caller_digits[-10:]) or caller_digits.endswith(rc_digits[-10:])
            ):
                existing_call = rc
                break
            # Si la orden se creó con teléfono dictado distinto al caller ID o sin transcripción aún, empatar
            rc_created = rc.created_at.replace(tzinfo=timezone.utc) if rc.created_at.tzinfo is None else rc.created_at
            if (not rc.transcripcion or not rc_digits) and rc_created >= datetime.now(timezone.utc) - timedelta(minutes=5):
                existing_call = rc
                break

        if existing_call:
            if not _digits(existing_call.telefono):
                existing_call.telefono = str(caller_phone)
            existing_call.duracion_segundos = dur
            if live_transcript:
                existing_call.transcripcion = live_transcript
            merged_tools = list(dict.fromkeys([*(existing_call.herramientas_usadas or []), *live_tools]))
            existing_call.herramientas_usadas = merged_tools
            if resumen_auto:
                existing_call.resumen_llamada = resumen_auto
            if sentimiento_norm:
                existing_call.sentimiento = sentimiento_norm
            if recording_url:
                existing_call.grabacion_url = str(recording_url)
            if vapi_call_id:
                existing_call.vapi_call_id = vapi_call_id
            if ended_reason:
                existing_call.motivo_fin = ended_reason
            db.commit()
            db.refresh(existing_call)
            ll_out = RegistroLlamadaOut.model_validate(existing_call)
        else:
            ll = RegistroLlamada(
                telefono=str(caller_phone),
                duracion_segundos=dur,
                intencion=_infer_vapi_intent(live_tools),
                herramientas_usadas=live_tools,
                referencia_id=None,
                whatsapp_enviado=False,
                escalada_humano=("transferir_humano" in live_tools),
                resumen_llamada=resumen_auto,
                sentimiento=sentimiento_norm,
                grabacion_url=str(recording_url) if recording_url else None,
                vapi_call_id=vapi_call_id,
                motivo_fin=ended_reason,
                transcripcion=live_transcript,
            )
            db.add(ll)
            db.commit()
            db.refresh(ll)
            ll_out = RegistroLlamadaOut.model_validate(ll)

        if ll_out.grabacion_url or ll_out.vapi_call_id:
            background_tasks.add_task(_download_vapi_audio_to_cache, ll_out.id, ll_out.grabacion_url, ll_out.vapi_call_id)

        await ws_manager.broadcast("nueva_llamada", ll_out.model_dump(mode="json"))
        await ws_manager.broadcast("metricas_actualizadas", _compute_metrics(db).model_dump(mode="json"))
        return {"ok": True, "llamada_id": ll_out.id}

    # --- B) TOOL CALLS EN VIVO (17 HERRAMIENTAS CON BLINDAJE DE PRONUNCIACIÓN MXN) ---
    tool_calls = (
        message.get("toolCallList")
        or message.get("toolCalls")
        or [t.get("toolCall", t) for t in message.get("toolWithToolCallList", [])]
    )
    if not tool_calls:
        return {"ok": True}

    results: list[dict[str, Any]] = []
    for tc in tool_calls:
        tc_id = tc.get("id") or "call_0"
        fn = tc.get("function", tc)
        name = fn.get("name") or tc.get("name") or ""
        raw_args = fn.get("arguments", tc.get("arguments", {}))
        if isinstance(raw_args, str):
            try:
                args = _json.loads(raw_args) if raw_args.strip() else {}
            except Exception:
                args = {}
        else:
            args = raw_args or {}

        try:
            if name == "consultar_info_restaurante":
                res_data: Any = ai_get_info_restaurante(db)
            elif name == "consultar_menu":
                res_data = ai_get_menu(db)
            elif name == "buscar_en_menu":
                res_data = ai_buscar_en_menu(
                    consulta=args.get("consulta"),
                    precio_maximo=float(args["precio_maximo"]) if args.get("precio_maximo") is not None else None,
                    categoria=args.get("categoria"),
                    excluir_ingrediente=args.get("excluir_ingrediente"),
                    db=db,
                )
            elif name == "consultar_historial_cliente":
                res_data = ai_get_cliente_historial(_clean_vapi_phone(args.get("telefono"), caller_phone), db)
            elif name == "consultar_tiempo_espera":
                res_data = ai_get_tiempo_espera(tipo=str(args.get("tipo") or "recoger"), db=db)
            elif name == "validar_cupon":
                res_data = ai_validar_cupon(
                    ValidarCuponRequest(
                        codigo=str(args.get("codigo") or ""),
                        subtotal=float(args.get("subtotal") or 0),
                    ),
                    db,
                ).model_dump(mode="json")
            elif name == "cotizar_orden":
                res_data = ai_cotizar_orden(
                    CotizarOrdenAIRequest(
                        tipo=TipoOrden(str(args.get("tipo") or "recoger")),
                        codigo_cupon=args.get("codigo_cupon"),
                        propina=float(args.get("propina") or 0),
                        pago_con_efectivo=float(args["pago_con_efectivo"]) if args.get("pago_con_efectivo") is not None else None,
                        items=args.get("items") or [],
                    ),
                    db,
                )
            elif name == "consultar_disponibilidad":
                res_data = ai_check_disponibilidad(
                    fecha_hora=str(args.get("fecha_hora") or datetime.now(timezone.utc).isoformat()),
                    personas=int(args.get("personas") or 2),
                    db=db,
                )
            elif name == "crear_reservacion":
                req = ReservacionAIRequest(
                    cliente_nombre=str(args.get("cliente_nombre") or "Cliente Telefónico"),
                    telefono=_clean_vapi_phone(args.get("telefono"), caller_phone),
                    fecha_hora=datetime.fromisoformat(
                        str(args.get("fecha_hora") or (datetime.now(timezone.utc) + timedelta(hours=2)).isoformat()).replace("Z", "+00:00")
                    ),
                    personas=int(args.get("personas") or 2),
                    notas=args.get("notas"),
                    registrar_llamada=True,
                    transcripcion=live_transcript or None,
                )
                res_data = (await ai_create_reservacion(req, background_tasks, db)).model_dump(mode="json")
            elif name == "consultar_reservacion":
                res_data = ai_get_reservaciones_por_telefono(_clean_vapi_phone(args.get("telefono"), caller_phone), db)
            elif name == "reagendar_reservacion":
                req_reag = ReagendarReservacionAIRequest(
                    fecha_hora=datetime.fromisoformat(
                        str(args.get("fecha_hora") or (datetime.now(timezone.utc) + timedelta(hours=2)).isoformat()).replace("Z", "+00:00")
                    ),
                    personas=int(args["personas"]) if args.get("personas") is not None else None,
                    notas=args.get("notas"),
                )
                res_data = (
                    await ai_reagendar_reservacion(int(args["reservacion_id"]), req_reag, background_tasks, db)
                ).model_dump(mode="json")
            elif name == "cancelar_reservacion":
                res_data = (await ai_cancelar_reservacion(int(args["reservacion_id"]), background_tasks, db)).model_dump(mode="json")
            elif name == "crear_orden":
                raw_mp = str(args.get("metodo_pago") or "pendiente").strip().lower()
                mp_enum = MetodoPago(raw_mp) if raw_mp in {"efectivo", "tarjeta", "transferencia", "pendiente"} else MetodoPago.pendiente
                req_ord = OrdenAIRequest(
                    tipo=TipoOrden(str(args.get("tipo") or "recoger")),
                    cliente_nombre=str(args.get("cliente_nombre") or "Cliente Telefónico"),
                    telefono=_clean_vapi_phone(args.get("telefono"), caller_phone),
                    direccion_entrega=args.get("direccion_entrega"),
                    metodo_pago=mp_enum,
                    codigo_cupon=args.get("codigo_cupon"),
                    propina=float(args.get("propina") or 0),
                    pago_con_efectivo=float(args["pago_con_efectivo"]) if args.get("pago_con_efectivo") is not None else None,
                    notas_generales=args.get("notas_generales"),
                    items=args.get("items") or [],
                    registrar_llamada=True,
                    transcripcion=live_transcript or None,
                )
                res_data = (await ai_create_orden(req_ord, background_tasks, db)).model_dump(mode="json")
            elif name == "modificar_orden":
                req_mod = OrdenModificarAIRequest(
                    agregar_items=args.get("agregar_items") or [],
                    quitar_productos=args.get("quitar_productos") or [],
                    actualizar_notas=args.get("actualizar_notas"),
                    codigo_cupon=args.get("codigo_cupon"),
                )
                res_data = (await ai_modificar_orden(str(args.get("folio") or ""), req_mod, background_tasks, db)).model_dump(mode="json")
            elif name == "cancelar_orden":
                req_can = CancelarOrdenAIRequest(
                    telefono=_clean_vapi_phone(args.get("telefono"), caller_phone),
                    cliente_nombre=args.get("cliente_nombre"),
                    motivo=str(args.get("motivo") or "Cancelada por el cliente vía telefónica"),
                )
                res_data = (await ai_cancelar_orden(str(args.get("folio") or ""), req_can, background_tasks, db)).model_dump(mode="json")
            elif name == "consultar_estado_orden":
                ref_q = str(args.get("folio_o_telefono") or "").strip()
                if not ref_q or ref_q.lower() in {"undefined", "null", "none"}:
                    ref_q = caller_phone
                res_data = ai_get_orden_status(ref_q, db)
            elif name == "transferir_humano":
                req_tr = TransferirHumanoRequest(
                    telefono=_clean_vapi_phone(args.get("telefono"), caller_phone),
                    motivo=str(args.get("motivo") or "Solicitud del cliente"),
                    cliente_nombre=args.get("cliente_nombre"),
                    resumen_conversacion=args.get("resumen_conversacion"),
                    transcripcion=live_transcript or None,
                )
                res_data = (await ai_transferir_humano(req_tr, db)).model_dump(mode="json")
            else:
                res_data = {"error": f"Herramienta desconocida: {name}"}

            res_data = _build_vapi_spoken_enrichment(name, res_data, db, cfg)
            results.append({"toolCallId": tc_id, "result": _json.dumps(res_data, ensure_ascii=False)})
        except HTTPException as exc:
            err_spoken = normalize_text_for_speech(str(exc.detail))
            results.append({"toolCallId": tc_id, "result": _json.dumps({"error": err_spoken}, ensure_ascii=False)})
        except Exception as exc:
            err_spoken = normalize_text_for_speech(str(exc))
            results.append({"toolCallId": tc_id, "result": _json.dumps({"error": err_spoken}, ensure_ascii=False)})

    return {"results": results}


# ---------------------------------------------------------------------------
# Servir Frontend Angular compilado en producción (1 solo servicio en la nube)
# ---------------------------------------------------------------------------
import os as _os
from pathlib import Path as _Path
from fastapi.responses import FileResponse as _FileResponse


def _find_frontend_dist() -> Optional[_Path]:
    env_dir = _os.getenv("FRONTEND_DIST_DIR", "").strip()
    candidates = []
    if env_dir:
        candidates.append(_Path(env_dir))
    base = _Path(__file__).resolve().parent
    candidates.extend([
        base / "static",
        base.parent / "frontend" / "dist" / "restovoice" / "browser",
    ])
    for path in candidates:
        if (path / "index.html").is_file():
            return path
    return None


FRONTEND_DIST = _find_frontend_dist()

if FRONTEND_DIST is not None:
    @app.get("/", include_in_schema=False)
    def serve_spa_root():
        return _FileResponse(FRONTEND_DIST / "index.html")

    @app.get("/{full_path:path}", include_in_schema=False)
    def serve_spa_assets(full_path: str):
        if full_path.startswith(("api/", "ws/", "docs", "redoc", "openapi.json")):
            raise HTTPException(status_code=404, detail="Not Found")
        candidate = (FRONTEND_DIST / full_path).resolve()
        if str(candidate).startswith(str(FRONTEND_DIST.resolve())) and candidate.is_file():
            return _FileResponse(candidate)
        return _FileResponse(FRONTEND_DIST / "index.html")


