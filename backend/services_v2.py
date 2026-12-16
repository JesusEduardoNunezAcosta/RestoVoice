"""
Servicios y lógica de negocio v2.0 para RestoVoice AI + POS:
- Permisos por rol (Admin, Cajero, Mesero, Cocina) y auditoría
- Validación y cálculo de cupones de descuento
- Descuento y restauración automática de stock por porciones
- Analítica de turno, corte de caja y exportación CSV
- Serializador público de seguimiento de pedidos en vivo
"""

from __future__ import annotations

import csv
from datetime import datetime, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP
import io
import re
from typing import Any, Optional

from fastapi import HTTPException
from sqlalchemy import desc
from sqlalchemy.orm import Session, joinedload

from models import (
    ConfiguracionRestaurante,
    CorteCaja,
    CuponDescuento,
    DetalleOrden,
    EstadoOrden,
    MetodoPago,
    Orden,
    OrigenOrden,
    Producto,
    RegistroAuditoria,
    RegistroLlamada,
    RolEmpleado,
    TipoDescuento,
)
from schemas import PermisosRol


def _q2(val: Decimal) -> Decimal:
    return val.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def get_permisos_rol(rol: RolEmpleado) -> PermisosRol:
    if rol == RolEmpleado.admin:
        return PermisosRol(
            puede_pos=True,
            puede_kds=True,
            puede_mesas=True,
            puede_llamadas=True,
            puede_analitica=True,
            puede_menu=True,
            puede_config=True,
            puede_modificar_orden=True,
            puede_iniciar_preparacion=True,
            puede_marcar_lista=True,
            puede_entregar_orden=True,
            puede_cancelar_pendiente=True,
            puede_cancelar_en_preparacion=True,
            puede_cancelar_comanda=True,
            puede_corte_caja=True,
            puede_editar_precios=True,
        )
    if rol == RolEmpleado.cajero:
        return PermisosRol(
            puede_pos=True,
            puede_kds=True,
            puede_mesas=True,
            puede_llamadas=True,
            puede_analitica=True,
            puede_menu=False,
            puede_config=False,
            puede_modificar_orden=True,
            puede_iniciar_preparacion=False,
            puede_marcar_lista=False,
            puede_entregar_orden=True,
            puede_cancelar_pendiente=True,
            puede_cancelar_en_preparacion=False,
            puede_cancelar_comanda=True,
            puede_corte_caja=True,
            puede_editar_precios=False,
        )
    if rol == RolEmpleado.mesero:
        return PermisosRol(
            puede_pos=True,
            puede_kds=True,
            puede_mesas=True,
            puede_llamadas=False,
            puede_analitica=False,
            puede_menu=False,
            puede_config=False,
            puede_modificar_orden=True,
            puede_iniciar_preparacion=False,
            puede_marcar_lista=False,
            puede_entregar_orden=True,
            puede_cancelar_pendiente=False,
            puede_cancelar_en_preparacion=False,
            puede_cancelar_comanda=False,
            puede_corte_caja=False,
            puede_editar_precios=False,
        )
    # Cocina (Chef): solo iniciar preparación y marcar lista
    return PermisosRol(
        puede_pos=False,
        puede_kds=True,
        puede_mesas=False,
        puede_llamadas=False,
        puede_analitica=False,
        puede_menu=False,
        puede_config=False,
        puede_modificar_orden=False,
        puede_iniciar_preparacion=True,
        puede_marcar_lista=True,
        puede_entregar_orden=False,
        puede_cancelar_pendiente=False,
        puede_cancelar_en_preparacion=False,
        puede_cancelar_comanda=False,
        puede_corte_caja=False,
        puede_editar_precios=False,
    )


def log_auditoria(
    db: Session,
    *,
    empleado_nombre: Optional[str],
    empleado_rol: Optional[str],
    accion: str,
    entidad: str,
    referencia_id: Optional[str] = None,
    detalle: str = "",
) -> RegistroAuditoria:
    rec = RegistroAuditoria(
        empleado_nombre=(empleado_nombre or "Sistema POS").strip(),
        empleado_rol=(empleado_rol or "sistema").strip(),
        accion=accion,
        entidad=entidad,
        referencia_id=referencia_id,
        detalle=detalle[:300],
    )
    db.add(rec)
    return rec


def evaluate_coupon(
    db: Session,
    codigo: Optional[str],
    subtotal: Decimal,
) -> tuple[bool, Decimal, str, Optional[CuponDescuento]]:
    if not codigo or not codigo.strip():
        return False, Decimal("0.00"), "Sin código de cupón.", None

    code_upper = codigo.strip().upper().replace(" ", "")
    cupon = db.query(CuponDescuento).filter(CuponDescuento.codigo == code_upper).first()
    if not cupon:
        return False, Decimal("0.00"), f"El cupón '{code_upper}' no existe.", None
    if not cupon.activo:
        return False, Decimal("0.00"), f"El cupón '{code_upper}' está desactivado.", cupon
    if cupon.usos_maximos is not None and cupon.usos_actuales >= cupon.usos_maximos:
        return False, Decimal("0.00"), f"El cupón '{code_upper}' agotó su límite de usos.", cupon
    if subtotal < Decimal(cupon.monto_minimo):
        return (
            False,
            Decimal("0.00"),
            f"El cupón '{code_upper}' requiere un consumo mínimo de ${float(cupon.monto_minimo):.2f} MXN.",
            cupon,
        )

    if cupon.tipo == TipoDescuento.porcentaje:
        desc_amt = _q2(subtotal * (Decimal(cupon.valor) / Decimal("100")))
        msg = f"Cupón {code_upper} aplicado ({float(cupon.valor):.0f}% de descuento: -${float(desc_amt):.2f} MXN)."
    else:
        desc_amt = _q2(min(subtotal, Decimal(cupon.valor)))
        msg = f"Cupón {code_upper} aplicado (-${float(desc_amt):.2f} MXN)."

    return True, desc_amt, msg, cupon


def consume_stock_for_item(prod: Producto, qty: int) -> bool:
    """Valida y descuenta stock si el producto tiene control de porciones. Retorna True si cambió el producto."""
    if not prod.controlar_stock:
        return False
    current = int(prod.stock_disponible or 0)
    if current < qty:
        raise HTTPException(
            status_code=400,
            detail=f"Stock insuficiente para '{prod.nombre}': quedan {current} porciones disponibles.",
        )
    prod.stock_disponible = current - qty
    if prod.stock_disponible <= 0:
        prod.stock_disponible = 0
        prod.disponible = False
    return True


def restore_stock_for_order(orden: Orden) -> list[Producto]:
    """Devuelve las porciones al inventario cuando una orden se cancela."""
    touched: list[Producto] = []
    for det in orden.detalles:
        prod = det.producto
        if prod and prod.controlar_stock:
            prod.stock_disponible = int(prod.stock_disponible or 0) + int(det.cantidad)
            if prod.stock_disponible > 0:
                prod.disponible = True
            touched.append(prod)
    return touched


def serialize_public_tracking(orden: Orden, cfg: ConfiguracionRestaurante) -> dict[str, Any]:
    step_map = {
        EstadoOrden.pendiente: 1,
        EstadoOrden.preparando: 2,
        EstadoOrden.lista: 3,
        EstadoOrden.entregada: 4,
        EstadoOrden.cancelada: 0,
    }
    label_map = {
        EstadoOrden.pendiente: "Orden recibida en cocina",
        EstadoOrden.preparando: "Preparando tus platillos",
        EstadoOrden.lista: "¡Tu pedido está listo!",
        EstadoOrden.entregada: "Pedido entregado · ¡Buen provecho!",
        EstadoOrden.cancelada: "Pedido cancelado",
    }
    eta_map = {
        EstadoOrden.pendiente: "15 - 20 min aprox.",
        EstadoOrden.preparando: "8 - 12 min aprox.",
        EstadoOrden.lista: "Listo ahora mismo",
        EstadoOrden.entregada: "Completado",
        EstadoOrden.cancelada: "Cancelado",
    }
    created_utc = orden.created_at.replace(tzinfo=timezone.utc) if orden.created_at.tzinfo is None else orden.created_at
    mins = max(1, int((datetime.now(timezone.utc) - created_utc).total_seconds() // 60))

    return {
        "folio": orden.folio,
        "restaurante": cfg.nombre_restaurante,
        "direccion_restaurante": cfg.direccion_completa,
        "telefono_restaurante": cfg.telefono_recepcion,
        "cliente_nombre": orden.cliente_nombre,
        "tipo": orden.tipo.value,
        "mesa_numero": orden.mesa.numero if orden.mesa else None,
        "estado": orden.estado.value,
        "paso_actual": step_map[orden.estado],
        "estado_titulo": label_map[orden.estado],
        "tiempo_estimado": eta_map[orden.estado],
        "minutos_transcurridos": mins,
        "metodo_pago": orden.metodo_pago.value,
        "pagada": orden.pagada,
        "subtotal": float(orden.subtotal),
        "descuento": float(orden.descuento or 0),
        "codigo_cupon": orden.codigo_cupon,
        "impuestos": float(orden.impuestos),
        "costo_envio": float(orden.costo_envio or 0),
        "propina": float(orden.propina or 0),
        "total": float(orden.total),
        "pago_con_efectivo": float(orden.pago_con_efectivo) if orden.pago_con_efectivo is not None else None,
        "cambio_efectivo": float(orden.cambio_efectivo) if orden.cambio_efectivo is not None else None,
        "notas_generales": orden.notas_generales,
        "motivo_cancelacion": orden.motivo_cancelacion,
        "created_at": orden.created_at.isoformat(),
        "items": [
            {
                "cantidad": d.cantidad,
                "nombre": d.producto.nombre if d.producto else f"Platillo #{d.producto_id}",
                "precio_unitario": float(d.precio_unitario),
                "subtotal": float(d.subtotal),
                "notas": d.notas,
                "modificadores": d.modificadores or [],
            }
            for d in orden.detalles
        ],
    }


def compute_analytics_summary(db: Session) -> dict[str, Any]:
    all_orders = (
        db.query(Orden)
        .options(joinedload(Orden.detalles).joinedload(DetalleOrden.producto))
        .order_by(Orden.created_at.asc())
        .all()
    )
    valid_orders = [o for o in all_orders if o.estado != EstadoOrden.cancelada]
    canceled_orders = [o for o in all_orders if o.estado == EstadoOrden.cancelada]
    paid_orders = [o for o in valid_orders if o.pagada]

    ventas_totales = sum((float(o.total) for o in valid_orders), 0.0)
    ventas_pagadas = sum((float(o.total) for o in paid_orders), 0.0)
    por_cobrar = max(0.0, ventas_totales - ventas_pagadas)
    propinas_total = sum((float(o.propina or 0) for o in valid_orders), 0.0)
    descuentos_total = sum((float(o.descuento or 0) for o in valid_orders), 0.0)
    ticket_promedio = round(ventas_totales / len(valid_orders), 2) if valid_orders else 0.0

    # Desglose por método de pago
    mp_buckets: dict[str, dict[str, Any]] = {
        "efectivo": {"metodo": "efectivo", "label": "Efectivo", "total": 0.0, "ordenes": 0},
        "tarjeta": {"metodo": "tarjeta", "label": "Tarjeta", "total": 0.0, "ordenes": 0},
        "transferencia": {"metodo": "transferencia", "label": "Transferencia", "total": 0.0, "ordenes": 0},
        "pendiente": {"metodo": "pendiente", "label": "Pendiente", "total": 0.0, "ordenes": 0},
    }
    for o in valid_orders:
        k = o.metodo_pago.value if o.metodo_pago else "pendiente"
        if k not in mp_buckets:
            k = "pendiente"
        mp_buckets[k]["total"] = round(mp_buckets[k]["total"] + float(o.total), 2)
        mp_buckets[k]["ordenes"] += 1

    # Origen: Voz IA vs Caja POS
    ia_orders = [o for o in valid_orders if o.origen == OrigenOrden.voz_ia]
    pos_orders = [o for o in valid_orders if o.origen == OrigenOrden.pos_manual]
    total_valid_cnt = len(valid_orders) or 1
    llamadas_total = db.query(RegistroLlamada).count()
    tasa_conv = round((len(ia_orders) / llamadas_total) * 100, 1) if llamadas_total else 0.0

    # Ventas por hora
    hour_buckets: dict[int, dict[str, Any]] = {}
    for o in valid_orders:
        dt = o.created_at
        h = dt.hour
        if h not in hour_buckets:
            hour_buckets[h] = {"hora": f"{h:02d}:00", "hora_num": h, "ventas": 0.0, "ordenes": 0}
        hour_buckets[h]["ventas"] = round(hour_buckets[h]["ventas"] + float(o.total), 2)
        hour_buckets[h]["ordenes"] += 1
    ventas_por_hora = sorted(hour_buckets.values(), key=lambda x: x["hora_num"])

    # Top platillos vendidos
    dish_map: dict[int, dict[str, Any]] = {}
    for o in valid_orders:
        for d in o.detalles:
            pid = d.producto_id
            pname = d.producto.nombre if d.producto else f"Producto #{pid}"
            cat = d.producto.categoria if d.producto else "General"
            if pid not in dish_map:
                dish_map[pid] = {"producto_id": pid, "nombre": pname, "categoria": cat, "unidades": 0, "ingresos": 0.0}
            dish_map[pid]["unidades"] += int(d.cantidad)
            dish_map[pid]["ingresos"] = round(dish_map[pid]["ingresos"] + float(d.subtotal), 2)
    top_platillos = sorted(dish_map.values(), key=lambda x: (-x["unidades"], -x["ingresos"]))[:8]

    return {
        "totales_turno": {
            "ventas_totales": round(ventas_totales, 2),
            "ventas_pagadas": round(ventas_pagadas, 2),
            "por_cobrar": round(por_cobrar, 2),
            "propinas": round(propinas_total, 2),
            "descuentos": round(descuentos_total, 2),
            "total_ordenes": len(valid_orders),
            "ordenes_pagadas": len(paid_orders),
            "ordenes_canceladas": len(canceled_orders),
            "ticket_promedio": ticket_promedio,
            "llamadas_ia": llamadas_total,
            "tasa_conversion_ia": tasa_conv,
        },
        "por_metodo_pago": list(mp_buckets.values()),
        "origen_ordenes": {
            "voz_ia": {
                "ordenes": len(ia_orders),
                "ingresos": round(sum((float(o.total) for o in ia_orders), 0.0), 2),
                "porcentaje": round((len(ia_orders) / total_valid_cnt) * 100, 1) if valid_orders else 0.0,
            },
            "pos_manual": {
                "ordenes": len(pos_orders),
                "ingresos": round(sum((float(o.total) for o in pos_orders), 0.0), 2),
                "porcentaje": round((len(pos_orders) / total_valid_cnt) * 100, 1) if valid_orders else 0.0,
            },
        },
        "ventas_por_hora": ventas_por_hora,
        "top_platillos": top_platillos,
    }


def next_corte_folio(db: Session) -> str:
    folios = [r[0] for r in db.query(CorteCaja.folio_corte).all()]
    max_n = 0
    for f in folios:
        m = re.search(r"(\d+)$", f or "")
        if m:
            max_n = max(max_n, int(m.group(1)))
    return f"CORTE-{max_n + 1:03d}"


def build_corte_csv(db: Session) -> str:
    summary = compute_analytics_summary(db)
    orders = (
        db.query(Orden)
        .options(joinedload(Orden.detalles).joinedload(DetalleOrden.producto))
        .order_by(desc(Orden.created_at))
        .all()
    )
    buf = io.StringIO()
    # BOM para compatibilidad directa con Excel en español
    buf.write("\ufeff")
    writer = csv.writer(buf)
    t = summary["totales_turno"]
    writer.writerow(["RESTOVOICE AI + POS — REPORTE DE CORTE DE CAJA"])
    writer.writerow(["Generado", datetime.now().strftime("%Y-%m-%d %H:%M:%S")])
    writer.writerow([])
    writer.writerow(["Métrica", "Valor"])
    writer.writerow(["Ventas Totales (MXN)", f"{t['ventas_totales']:.2f}"])
    writer.writerow(["Ventas Cobradas (MXN)", f"{t['ventas_pagadas']:.2f}"])
    writer.writerow(["Por Cobrar (MXN)", f"{t['por_cobrar']:.2f}"])
    writer.writerow(["Propinas (MXN)", f"{t['propinas']:.2f}"])
    writer.writerow(["Descuentos / Cupones (MXN)", f"{t['descuentos']:.2f}"])
    writer.writerow(["Órdenes Válidas", t["total_ordenes"]])
    writer.writerow(["Órdenes Canceladas", t["ordenes_canceladas"]])
    writer.writerow(["Ticket Promedio (MXN)", f"{t['ticket_promedio']:.2f}"])
    writer.writerow([])
    writer.writerow(["Folio", "Fecha", "Cliente", "Origen", "Tipo", "Estado", "Pagada", "Método Pago", "Cupón", "Subtotal", "Descuento", "IVA", "Propina", "Total", "Atendió"])
    for o in orders:
        writer.writerow([
            o.folio,
            o.created_at.strftime("%Y-%m-%d %H:%M"),
            o.cliente_nombre,
            o.origen.value,
            o.tipo.value,
            o.estado.value,
            "Sí" if o.pagada else "No",
            o.metodo_pago.value,
            o.codigo_cupon or "",
            f"{float(o.subtotal):.2f}",
            f"{float(o.descuento or 0):.2f}",
            f"{float(o.impuestos):.2f}",
            f"{float(o.propina or 0):.2f}",
            f"{float(o.total):.2f}",
            o.empleado_nombre or ("RestoVoice AI" if o.origen == OrigenOrden.voz_ia else "POS"),
        ])
    return buf.getvalue()
