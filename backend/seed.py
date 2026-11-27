"""
Script de inicialización y carga de datos realistas en español para RestoVoice AI + POS.
Incluye:
- 1 Configuración completa de Restaurante (FAQ / Base de Conocimiento)
- 12 Mesas (Salón y Terraza)
- 18 Platillos/Bebidas con precios en MXN (5 categorías)
- 4 Reservaciones de hoy (Voz IA y Manual)
- 3 Órdenes activas + 2 órdenes cerradas del turno
- 3 Registros de llamadas IA con transcripciones + notificaciones WhatsApp simuladas
"""

import argparse
from datetime import datetime, timedelta, timezone
from decimal import Decimal

from sqlalchemy.orm import Session

from database import SessionLocal, init_db
from models import (
    ConfiguracionRestaurante,
    DetalleOrden,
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
    RegistroLlamada,
    Reservacion,
    TipoOrden,
)


def _iva(subtotal: Decimal) -> tuple[Decimal, Decimal]:
    imp = (subtotal * Decimal("0.16")).quantize(Decimal("0.01"))
    return imp, (subtotal + imp).quantize(Decimal("0.01"))


def seed_default_config(db: Session) -> ConfiguracionRestaurante:
    existing = db.query(ConfiguracionRestaurante).first()
    if existing:
        return existing

    cfg = ConfiguracionRestaurante(
        nombre_restaurante="RestoVoice Bistro & Grill",
        direccion_completa="Av. Álvaro Obregón 185, Col. Roma Norte, Cuauhtémoc, 06700 Ciudad de México, CDMX",
        referencia_ubicacion="Frente a Plaza Río de Janeiro, a 2 cuadras de la estación de Metrobús Álvaro Obregón.",
        horarios_por_dia={
            "lunes": "12:30 - 22:30",
            "martes": "12:30 - 22:30",
            "miercoles": "12:30 - 23:00",
            "jueves": "12:30 - 23:30",
            "viernes": "12:30 - 00:30",
            "sabado": "12:00 - 00:30",
            "domingo": "12:00 - 21:30",
        },
        telefono_recepcion="+52 55 5208 9900",
        metodos_pago_aceptados=[
            "Efectivo (MXN)",
            "Tarjeta de Crédito y Débito (Visa, Mastercard, Amex)",
            "Transferencia SPEI",
            "Vales de restaurante electrónicos",
        ],
        servicios_disponibles={
            "terraza": True,
            "estacionamiento": True,
            "wifi": True,
            "domicilio": True,
        },
    )
    db.add(cfg)
    db.flush()
    return cfg


def seed_database(db: Session, force: bool = False) -> bool:
    if not force and db.query(Mesa).count() > 0:
        seed_default_config(db)
        db.commit()
        return False

    if force:
        db.query(NotificacionEnviada).delete()
        db.query(DetalleOrden).delete()
        db.query(Orden).delete()
        db.query(Reservacion).delete()
        db.query(RegistroLlamada).delete()
        db.query(Producto).delete()
        db.query(Mesa).delete()
        db.query(ConfiguracionRestaurante).delete()
        db.commit()

    # 0. Configuración del Restaurante (FAQ / Base de Conocimiento)
    seed_default_config(db)

    # 1. 12 Mesas (8 Salón, 4 Terraza)
    mesas_data = [
        (1, 2, "Salón", EstadoMesa.libre),
        (2, 2, "Salón", EstadoMesa.libre),
        (3, 4, "Salón", EstadoMesa.ocupada),
        (4, 4, "Salón", EstadoMesa.reservada),
        (5, 4, "Salón", EstadoMesa.libre),
        (6, 6, "Salón", EstadoMesa.reservada),
        (7, 6, "Salón", EstadoMesa.ocupada),
        (8, 8, "Salón", EstadoMesa.reservada),
        (9, 2, "Terraza", EstadoMesa.libre),
        (10, 4, "Terraza", EstadoMesa.reservada),
        (11, 4, "Terraza", EstadoMesa.libre),
        (12, 6, "Terraza", EstadoMesa.libre),
    ]
    mesas_map: dict[int, Mesa] = {}
    for num, cap, zona, estado in mesas_data:
        m = Mesa(numero=num, capacidad=cap, zona=zona, estado=estado)
        db.add(m)
        mesas_map[num] = m
    db.flush()

    # 2. 18 Platillos y Bebidas (MXN)
    productos_data = [
        ("Guacamole Tradicional", "Aguacate Hass machacado al momento con pico de gallo y totopos de maíz azul.", "Entradas", Decimal("135.00"), True),
        ("Queso Fundido con Chorizo", "Queso Oaxaca gratinado al horno de piedra con chorizo artesanal y tortillas de harina.", "Entradas", Decimal("155.00"), True),
        ("Papas Gajo Trufadas", "Papas rústicas doradas con aceite de trufa blanca, parmesano reggiano y alioli de ajo.", "Entradas", Decimal("115.00"), True),
        ("Arrachera Norteña 300g", "Corte marinado a las brasas servido con cebollitas cambray, guacamole y frijoles charros.", "Platos Fuertes", Decimal("345.00"), True),
        ("Salmón al Grill con Espárragos", "Filete de salmón sellado en mantequilla de limón eureka con puré de papa rústico.", "Platos Fuertes", Decimal("325.00"), True),
        ("Enchiladas Suizas de Pollo", "Tortillas rellenas de pechuga deshebrada bañadas en salsa cremosa de tomatillo y manchego.", "Platos Fuertes", Decimal("210.00"), True),
        ("Rib-Eye a la Parrilla 400g", "Corte Prime término a elección con mantequilla compuesta de romero y elote asado.", "Platos Fuertes", Decimal("485.00"), False),
        ("Hamburguesa Brasa Clásica", "Carne Black Angus 200g, queso cheddar maduro, tocino ahumado, pan brioche y papas.", "Hamburguesas y Tacos", Decimal("195.00"), True),
        ("Hamburguesa Doble Smash Trufa", "Doble carne smash crujiente, queso gruyère, cebolla caramelizada y mayonesa de trufa.", "Hamburguesas y Tacos", Decimal("235.00"), True),
        ("Tacos de Rib-Eye (3 pzas)", "Tacos en tortilla recién hecha con láminas de rib-eye, costra de queso y salsa macha.", "Hamburguesas y Tacos", Decimal("245.00"), True),
        ("Tacos Gobernador de Camarón (3 pzas)", "Camarón salteado con chile poblano, queso chihuahua fundido y aderezo chipotle.", "Hamburguesas y Tacos", Decimal("220.00"), True),
        ("Limonada Mineral con Hierbabuena", "Limón recién exprimido, agua mineral helada y hojas frescas de hierbabuena.", "Bebidas", Decimal("65.00"), True),
        ("Agua de Horchata Artesanal", "Receta tradicional de arroz tostado, canela de Ceilán y toque de vainilla natural.", "Bebidas", Decimal("60.00"), True),
        ("Cerveza Artesanal Pale Ale", "Pinta de cerveza mexicana lupulada con notas cítricas, 5.4% Alc. Vol.", "Bebidas", Decimal("98.00"), True),
        ("Margarita de Mezcal Maracuyá", "Mezcal espadín artesanal, pulpa natural de maracuyá y escarchado de sal de gusano.", "Bebidas", Decimal("165.00"), True),
        ("Pastel de Chocolate Volcán", "Bizcocho tibio de cacao 70% con centro líquido acompañado de helado de vainilla.", "Postres", Decimal("145.00"), True),
        ("Cheesecake de Guayaba Rosa", "Base crujiente de galleta de mantequilla con coulis casero de guayaba caramelizada.", "Postres", Decimal("135.00"), True),
        ("Churros con Cajeta de Celaya", "Orden de 4 churros crujientes espolvoreados con azúcar canela y dip de cajeta tibia.", "Postres", Decimal("110.00"), True),
    ]

    prod_map: dict[str, Producto] = {}
    for nombre, desc, cat, precio, disp in productos_data:
        p = Producto(
            nombre=nombre,
            descripcion=desc,
            categoria=cat,
            precio=precio,
            disponible=disp,
        )
        db.add(p)
        prod_map[nombre] = p
    db.flush()

    now = datetime.now(timezone.utc)
    today_base = now.replace(minute=0, second=0, microsecond=0)

    # 3. 4 Reservaciones de hoy
    reservaciones_data = [
        ("Valeria Mendoza", "+52 55 3910 2284", today_base + timedelta(hours=1), 4, mesas_map[4].id, OrigenReservacion.voz_ia, EstadoReservacion.confirmada, "Solicitó mesa cerca de la ventana por aniversario.", True),
        ("Alejandro Domínguez", "+52 55 8144 6720", today_base + timedelta(hours=2), 6, mesas_map[6].id, OrigenReservacion.voz_ia, EstadoReservacion.confirmada, "Silla alta para bebé.", True),
        ("Sofía Castellanos", "+52 33 2491 5510", today_base + timedelta(hours=2, minutes=30), 8, mesas_map[8].id, OrigenReservacion.manual, EstadoReservacion.confirmada, "Cena de equipo corporativo.", False),
        ("Ricardo Villalobos", "+52 81 1903 4478", today_base + timedelta(hours=3), 4, mesas_map[10].id, OrigenReservacion.manual, EstadoReservacion.confirmada, "Prefiere terraza.", False),
    ]
    res_objs: list[Reservacion] = []
    for nombre, tel, fh, pers, mid, orig, est, notas, wa in reservaciones_data:
        r = Reservacion(
            cliente_nombre=nombre,
            telefono=tel,
            fecha_hora=fh,
            personas=pers,
            mesa_id=mid,
            origen=orig,
            estado=est,
            notas=notas,
            whatsapp_enviado=wa,
            created_at=now - timedelta(hours=2),
        )
        db.add(r)
        res_objs.append(r)
    db.flush()

    def _crear_orden(
        folio: str,
        tipo: TipoOrden,
        mesa_id: int | None,
        cliente: str,
        telefono: str | None,
        direccion: str | None,
        metodo: MetodoPago,
        estado: EstadoOrden,
        pagada: bool,
        origen: OrigenOrden,
        minutos_atras: int,
        items: list[tuple[str, int, str | None]],
        wa_enviado: bool = False,
    ) -> Orden:
        sub = Decimal("0.00")
        detalles: list[DetalleOrden] = []
        for pname, qty, nota in items:
            prod = prod_map[pname]
            line_sub = (prod.precio * qty).quantize(Decimal("0.01"))
            sub += line_sub
            detalles.append(
                DetalleOrden(
                    producto_id=prod.id,
                    cantidad=qty,
                    precio_unitario=prod.precio,
                    notas=nota,
                    subtotal=line_sub,
                )
            )
        imp, tot = _iva(sub)
        o = Orden(
            folio=folio,
            tipo=tipo,
            mesa_id=mesa_id,
            cliente_nombre=cliente,
            telefono=telefono,
            direccion_entrega=direccion,
            metodo_pago=metodo,
            subtotal=sub,
            impuestos=imp,
            total=tot,
            iva_incluido=False,
            estado=estado,
            pagada=pagada,
            origen=origen,
            whatsapp_enviado=wa_enviado,
            created_at=now - timedelta(minutes=minutos_atras),
            detalles=detalles,
        )
        db.add(o)
        return o

    _crear_orden(
        "ORD-099", TipoOrden.mesa, None, "Fernando Ríos", "+52 55 2190 4411", None,
        MetodoPago.tarjeta, EstadoOrden.entregada, True, OrigenOrden.pos_manual, 95,
        [("Arrachera Norteña 300g", 2, "Término tres cuartos"), ("Margarita de Mezcal Maracuyá", 2, None), ("Guacamole Tradicional", 1, None)],
    )
    _crear_orden(
        "ORD-100", TipoOrden.recoger, None, "Mariana Paredes", "+52 55 7712 8301", None,
        MetodoPago.transferencia, EstadoOrden.entregada, True, OrigenOrden.voz_ia, 62,
        [("Tacos Gobernador de Camarón (3 pzas)", 2, "Salsa aparte"), ("Agua de Horchata Artesanal", 2, "Poco hielo")],
        wa_enviado=True,
    )

    _crear_orden(
        "ORD-101", TipoOrden.recoger, None, "Carlos Morales", "+52 55 4412 8890", None,
        MetodoPago.pendiente, EstadoOrden.preparando, False, OrigenOrden.voz_ia, 11,
        [
            ("Hamburguesa Brasa Clásica", 2, "Término medio, sin cebolla en una"),
            ("Papas Gajo Trufadas", 1, "Extra alioli aparte"),
            ("Limonada Mineral con Hierbabuena", 2, None),
        ],
        wa_enviado=True,
    )
    _crear_orden(
        "ORD-102", TipoOrden.mesa, mesas_map[3].id, "Andrea Lozano", None, None,
        MetodoPago.pendiente, EstadoOrden.pendiente, False, OrigenOrden.pos_manual, 4,
        [
            ("Queso Fundido con Chorizo", 1, "Tortillas de maíz extra"),
            ("Tacos de Rib-Eye (3 pzas)", 2, "Bien dorada la costra"),
            ("Cerveza Artesanal Pale Ale", 2, "Vaso frío"),
        ],
    )
    _crear_orden(
        "ORD-103", TipoOrden.mesa, mesas_map[7].id, "Jorge Ramírez", "+52 55 6099 1122", None,
        MetodoPago.pendiente, EstadoOrden.lista, False, OrigenOrden.pos_manual, 16,
        [
            ("Salmón al Grill con Espárragos", 1, "Sin mantequilla extra"),
            ("Enchiladas Suizas de Pollo", 2, "Salsa bien caliente"),
            ("Pastel de Chocolate Volcán", 1, "Servir al final"),
        ],
    )

    llamadas_data = [
        RegistroLlamada(
            telefono="+52 55 4412 8890",
            duracion_segundos=74,
            intencion="Pedido Pickup",
            herramientas_usadas=["consultar_menu", "crear_orden"],
            referencia_id="ORD-101",
            whatsapp_enviado=True,
            escalada_humano=False,
            created_at=now - timedelta(minutes=12),
            transcripcion=[
                {"rol": "ia", "texto": "Buenas tardes, bienvenido a RestoVoice Bistro & Grill. Soy tu asistente telefónico, ¿en qué te puedo ayudar hoy?", "hora": "19:42"},
                {"rol": "cliente", "texto": "Hola, quisiera hacer un pedido para pasar a recoger: dos hamburguesas clásicas, unas papas trufadas y dos limonadas.", "hora": "19:42"},
                {"rol": "tool", "texto": "Validó disponibilidad en menú activo (3 productos disponibles).", "tool_name": "consultar_menu", "hora": "19:43"},
                {"rol": "ia", "texto": "Perfecto. ¿Alguna preferencia de término para tus hamburguesas y a qué nombre registro el pedido?", "hora": "19:43"},
                {"rol": "cliente", "texto": "Término medio y una sin cebolla por favor. A nombre de Carlos Morales.", "hora": "19:43"},
                {"rol": "tool", "texto": "Orden ORD-101 creada por $736.60 MXN (IVA incluido). Confirmación enviada por WhatsApp.", "tool_name": "crear_orden", "hora": "19:43"},
                {"rol": "ia", "texto": "Listo Carlos, tu orden ORD-101 ya está en cocina y te envié la confirmación por WhatsApp.", "hora": "19:43"},
            ],
        ),
        RegistroLlamada(
            telefono="+52 55 3910 2284",
            duracion_segundos=58,
            intencion="Reservación",
            herramientas_usadas=["consultar_disponibilidad", "crear_reservacion"],
            referencia_id=f"RES-{res_objs[0].id}",
            whatsapp_enviado=True,
            escalada_humano=False,
            created_at=now - timedelta(hours=1, minutes=45),
            transcripcion=[
                {"rol": "ia", "texto": "Gracias por llamar a RestoVoice Bistro & Grill. ¿Deseas reservar una mesa o realizar un pedido?", "hora": "18:10"},
                {"rol": "cliente", "texto": "Hola, quiero reservar una mesa para 4 personas hoy más tarde, celebramos nuestro aniversario.", "hora": "18:10"},
                {"rol": "tool", "texto": "Mesa 4 (Salón, 4 personas) disponible para el horario solicitado.", "tool_name": "consultar_disponibilidad", "hora": "18:10"},
                {"rol": "ia", "texto": "Tenemos disponible la Mesa 4 en nuestro Salón principal. ¿A qué nombre confirmo la reserva?", "hora": "18:11"},
                {"rol": "cliente", "texto": "Valeria Mendoza, si se puede cerca de la ventana por favor.", "hora": "18:11"},
                {"rol": "tool", "texto": f"Reservación RES-{res_objs[0].id} confirmada, Mesa 4 bloqueada y confirmación enviada por WhatsApp.", "tool_name": "crear_reservacion", "hora": "18:11"},
                {"rol": "ia", "texto": "¡Felicidades por su aniversario, Valeria! Queda confirmada su Mesa 4 y te envié el resumen por WhatsApp.", "hora": "18:11"},
            ],
        ),
        RegistroLlamada(
            telefono="+52 55 8144 6720",
            duracion_segundos=63,
            intencion="Reservación",
            herramientas_usadas=["consultar_disponibilidad", "crear_reservacion"],
            referencia_id=f"RES-{res_objs[1].id}",
            whatsapp_enviado=True,
            escalada_humano=False,
            created_at=now - timedelta(hours=2, minutes=10),
            transcripcion=[
                {"rol": "ia", "texto": "Hola, gracias por comunicarte a RestoVoice Bistro & Grill. ¿Cómo te puedo ayudar?", "hora": "17:45"},
                {"rol": "cliente", "texto": "¿Tienen espacio hoy para 6 personas? Vamos con un bebé y necesitamos periquera.", "hora": "17:45"},
                {"rol": "tool", "texto": "Mesa 6 (Salón, 6 personas) disponible.", "tool_name": "consultar_disponibilidad", "hora": "17:45"},
                {"rol": "ia", "texto": "Sí contamos con la Mesa 6 en Salón y con gusto preparamos silla alta para bebé. ¿Cuál es tu nombre?", "hora": "17:46"},
                {"rol": "cliente", "texto": "Alejandro Domínguez.", "hora": "17:46"},
                {"rol": "tool", "texto": f"Reservación RES-{res_objs[1].id} creada para 6 personas en Mesa 6 + WhatsApp enviado.", "tool_name": "crear_reservacion", "hora": "17:46"},
                {"rol": "ia", "texto": "Excelente Alejandro, te esperamos hoy en Mesa 6 con todo listo.", "hora": "17:46"},
            ],
        ),
    ]
    for ll in llamadas_data:
        db.add(ll)

    # Notificaciones WhatsApp iniciales (modo simulación)
    notifs = [
        NotificacionEnviada(
            telefono_destino="+52 55 4412 8890",
            canal="whatsapp",
            evento="orden_creada",
            referencia_id="ORD-101",
            mensaje="¡Gracias Carlos Morales! Tu pedido ORD-101 (para recoger en barra) en RestoVoice Bistro & Grill ya está en cocina. Total: $736.60 MXN.",
            modo="simulacion",
            estado="simulado",
            provider_sid="SIM-ORD101A",
            created_at=now - timedelta(minutes=11),
        ),
        NotificacionEnviada(
            telefono_destino="+52 55 3910 2284",
            canal="whatsapp",
            evento="reservacion_confirmada",
            referencia_id=f"RES-{res_objs[0].id}",
            mensaje=f"Hola Valeria Mendoza, tu reservación RES-{res_objs[0].id} en RestoVoice Bistro & Grill está CONFIRMADA para 4 personas en Mesa 4.",
            modo="simulacion",
            estado="simulado",
            provider_sid="SIM-RES001A",
            created_at=now - timedelta(hours=1, minutes=44),
        ),
        NotificacionEnviada(
            telefono_destino="+52 55 8144 6720",
            canal="whatsapp",
            evento="reservacion_confirmada",
            referencia_id=f"RES-{res_objs[1].id}",
            mensaje=f"Hola Alejandro Domínguez, tu reservación RES-{res_objs[1].id} en RestoVoice Bistro & Grill está CONFIRMADA para 6 personas en Mesa 6.",
            modo="simulacion",
            estado="simulado",
            provider_sid="SIM-RES002A",
            created_at=now - timedelta(hours=2, minutes=9),
        ),
    ]
    for n in notifs:
        db.add(n)

    db.commit()
    return True


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Inicializa y siembra la base de datos de RestoVoice.")
    parser.add_argument("--reset", action="store_true", help="Elimina los datos existentes y vuelve a sembrar.")
    args = parser.parse_args()

    init_db()
    with SessionLocal() as session:
        seeded = seed_database(session, force=args.reset)
        if seeded:
            print("Base de datos RestoVoice sembrada exitosamente (configuración FAQ, 12 mesas, 18 productos, 4 reservaciones, 3 órdenes activas).")
        else:
            print("La base de datos ya contiene datos. Usa --reset para reinicializarla.")
