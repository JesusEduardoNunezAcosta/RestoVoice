"""
Script de inicialización y carga de datos realistas en español para RestoVoice AI + POS v2.0.
Incluye:
- 1 Configuración completa de Restaurante (FAQ + Sugerencias Upsell IA + URL pública tracking)
- 4 Empleados con PIN y Roles (Admin 1234, Cajero 2222, Mesero 3333, Cocina 4444)
- 3 Cupones de descuento activos (BIENVENIDO10, RESTO50, VIP15)
- 12 Mesas (Salón y Terraza)
- 18 Platillos/Bebidas con precios en MXN, modificadores/extras y control de stock en cortes clave
- 4 Reservaciones de hoy (una próxima en ~50 min lista para demostrar recordatorio SMS)
- 3 Órdenes activas + 2 órdenes cerradas del turno (incluye cliente recurrente con teléfono)
- 3 Registros de llamadas IA con transcripciones + notificaciones SMS/WhatsApp simuladas
"""

import argparse
from datetime import datetime, timedelta, timezone
from decimal import Decimal

from sqlalchemy.orm import Session

from database import SessionLocal, init_db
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
    Reservacion,
    RolEmpleado,
    TipoDescuento,
    TipoOrden,
)


def _iva(subtotal: Decimal) -> tuple[Decimal, Decimal]:
    imp = (subtotal * Decimal("0.16")).quantize(Decimal("0.01"))
    return imp, (subtotal + imp).quantize(Decimal("0.01"))


DEFAULT_UPSELLS = [
    {
        "id": "upsell-horchata",
        "titulo": "Combo Bebida Artesanal",
        "descripcion": "Ofrecer Agua de Horchata Artesanal o Limonada Mineral con cualquier plato fuerte o hamburguesa.",
        "producto_id": None,
        "precio_sugerido": 60.0,
        "mensaje_ia": "¿Te gustaría acompañar tu pedido con un agua de horchata artesanal de sesenta pesos o una limonada mineral con hierbabuena?",
        "activo": True,
    },
    {
        "id": "upsell-postre",
        "titulo": "Postre de la Casa para Cerrar",
        "descripcion": "Sugerir Churros con Cajeta de Celaya o Pastel de Chocolate Volcán antes de confirmar la orden.",
        "producto_id": None,
        "precio_sugerido": 110.0,
        "mensaje_ia": "Para cerrar con broche de oro, hoy tenemos churros calientitos con cajeta de Celaya en ciento diez pesos, ¿te agrego una orden?",
        "activo": True,
    },
    {
        "id": "upsell-entrada",
        "titulo": "Entrada al Centro",
        "descripcion": "Recomendar Papas Gajo Trufadas o Guacamole Tradicional para pedidos de 2 o más platos.",
        "producto_id": None,
        "precio_sugerido": 115.0,
        "mensaje_ia": "¿Deseas agregar unas papas gajo trufadas de ciento quince pesos para compartir?",
        "activo": True,
    },
]


def seed_default_config(db: Session) -> ConfiguracionRestaurante:
    existing = db.query(ConfiguracionRestaurante).first()
    if existing:
        if not existing.sugerencias_upsell:
            existing.sugerencias_upsell = DEFAULT_UPSELLS
        if not existing.public_base_url:
            existing.public_base_url = "https://restovoice-ai-pos.onrender.com"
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
        sugerencias_upsell=DEFAULT_UPSELLS,
        public_base_url="https://restovoice-ai-pos.onrender.com",
        zona_horaria="America/Hermosillo",
        aceptar_pedidos_fuera_horario=False,
        costo_envio_domicilio=Decimal("0.00"),
        envio_gratis_desde=None,
    )
    db.add(cfg)
    db.flush()
    return cfg


def seed_default_staff_and_coupons(db: Session) -> None:
    if db.query(Empleado).count() == 0:
        empleados = [
            Empleado(nombre="Sofía Mendoza (Admin)", rol=RolEmpleado.admin, pin="1234", activo=True),
            Empleado(nombre="Luis Herrera (Caja)", rol=RolEmpleado.cajero, pin="2222", activo=True),
            Empleado(nombre="Ana Morales (Mesera)", rol=RolEmpleado.mesero, pin="3333", activo=True),
            Empleado(nombre="Chef Marco (Cocina)", rol=RolEmpleado.cocina, pin="4444", activo=True),
        ]
        for e in empleados:
            db.add(e)

    if db.query(CuponDescuento).count() == 0:
        cupones = [
            CuponDescuento(
                codigo="BIENVENIDO10",
                descripcion="10% de descuento de bienvenida en cualquier pedido",
                tipo=TipoDescuento.porcentaje,
                valor=Decimal("10.00"),
                monto_minimo=Decimal("0.00"),
                activo=True,
                usos_actuales=2,
                usos_maximos=200,
            ),
            CuponDescuento(
                codigo="RESTO50",
                descripcion="$50 MXN de descuento en pedidos mayores a $250 MXN",
                tipo=TipoDescuento.monto_fijo,
                valor=Decimal("50.00"),
                monto_minimo=Decimal("250.00"),
                activo=True,
                usos_actuales=1,
                usos_maximos=100,
            ),
            CuponDescuento(
                codigo="VIP15",
                descripcion="15% de descuento cliente frecuente (mínimo $400 MXN)",
                tipo=TipoDescuento.porcentaje,
                valor=Decimal("15.00"),
                monto_minimo=Decimal("400.00"),
                activo=True,
                usos_actuales=0,
                usos_maximos=50,
            ),
        ]
        for c in cupones:
            db.add(c)
    db.flush()


def seed_database(db: Session, force: bool = False) -> bool:
    if not force and db.query(Mesa).count() > 0:
        seed_default_config(db)
        seed_default_staff_and_coupons(db)
        # Asegurar modificadores y stock de demo en instalaciones ya existentes
        for p in db.query(Producto).all():
            if not p.modificadores:
                if "Hamburguesa" in p.nombre:
                    p.modificadores = [
                        {"nombre": "Término medio", "precio_extra": 0},
                        {"nombre": "Término tres cuartos", "precio_extra": 0},
                        {"nombre": "Sin cebolla", "precio_extra": 0},
                        {"nombre": "Extra queso cheddar", "precio_extra": 25},
                        {"nombre": "Extra tocino ahumado", "precio_extra": 30},
                    ]
                elif "Arrachera" in p.nombre or "Rib-Eye" in p.nombre:
                    p.modificadores = [
                        {"nombre": "Término medio", "precio_extra": 0},
                        {"nombre": "Término tres cuartos", "precio_extra": 0},
                        {"nombre": "Bien cocido", "precio_extra": 0},
                        {"nombre": "Guacamole extra", "precio_extra": 35},
                    ]
                elif "Tacos" in p.nombre:
                    p.modificadores = [
                        {"nombre": "Salsa aparte", "precio_extra": 0},
                        {"nombre": "Tortilla de harina", "precio_extra": 0},
                        {"nombre": "Extra costra de queso", "precio_extra": 25},
                    ]
                elif "Limonada" in p.nombre or "Horchata" in p.nombre:
                    p.modificadores = [
                        {"nombre": "Poco hielo", "precio_extra": 0},
                        {"nombre": "Sin azúcar", "precio_extra": 0},
                        {"nombre": "Vaso grande 700ml", "precio_extra": 20},
                    ]
            if "Arrachera" in p.nombre and not p.controlar_stock:
                p.controlar_stock = True
                p.stock_disponible = 8
            elif "Salmón" in p.nombre and not p.controlar_stock:
                p.controlar_stock = True
                p.stock_disponible = 5
            elif "Rib-Eye a la Parrilla" in p.nombre and not p.controlar_stock:
                p.controlar_stock = True
                p.stock_disponible = 0
        db.commit()
        return False

    if force:
        db.query(RegistroAuditoria).delete()
        db.query(CorteCaja).delete()
        db.query(NotificacionEnviada).delete()
        db.query(DetalleOrden).delete()
        db.query(Orden).delete()
        db.query(Reservacion).delete()
        db.query(RegistroLlamada).delete()
        db.query(Producto).delete()
        db.query(Mesa).delete()
        db.query(CuponDescuento).delete()
        db.query(Empleado).delete()
        db.query(ConfiguracionRestaurante).delete()
        db.commit()

    # 0. Configuración del Restaurante + Personal + Cupones
    seed_default_config(db)
    seed_default_staff_and_coupons(db)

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

    # 2. 18 Platillos y Bebidas (MXN) con modificadores y control de stock en platillos estrella
    mods_burger = [
        {"nombre": "Término medio", "precio_extra": 0},
        {"nombre": "Término tres cuartos", "precio_extra": 0},
        {"nombre": "Sin cebolla", "precio_extra": 0},
        {"nombre": "Extra queso cheddar", "precio_extra": 25},
        {"nombre": "Extra tocino ahumado", "precio_extra": 30},
    ]
    mods_corte = [
        {"nombre": "Término medio", "precio_extra": 0},
        {"nombre": "Término tres cuartos", "precio_extra": 0},
        {"nombre": "Bien cocido", "precio_extra": 0},
        {"nombre": "Guacamole extra", "precio_extra": 35},
    ]
    mods_tacos = [
        {"nombre": "Salsa aparte", "precio_extra": 0},
        {"nombre": "Tortilla de harina", "precio_extra": 0},
        {"nombre": "Extra costra de queso", "precio_extra": 25},
    ]
    mods_bebida = [
        {"nombre": "Poco hielo", "precio_extra": 0},
        {"nombre": "Sin azúcar", "precio_extra": 0},
        {"nombre": "Vaso grande 700ml", "precio_extra": 20},
    ]
    mods_postre = [
        {"nombre": "Bola de helado extra", "precio_extra": 30},
        {"nombre": "Salsa de cajeta aparte", "precio_extra": 0},
    ]

    productos_data = [
        ("Guacamole Tradicional", "Aguacate Hass machacado al momento con pico de gallo y totopos de maíz azul.", "Entradas", Decimal("135.00"), True, False, None, [{"nombre": "Sin cilantro", "precio_extra": 0}, {"nombre": "Extra totopos", "precio_extra": 20}]),
        ("Queso Fundido con Chorizo", "Queso Oaxaca gratinado al horno de piedra con chorizo artesanal y tortillas de harina.", "Entradas", Decimal("155.00"), True, False, None, [{"nombre": "Tortillas de maíz", "precio_extra": 0}, {"nombre": "Extra chorizo", "precio_extra": 30}]),
        ("Papas Gajo Trufadas", "Papas rústicas doradas con aceite de trufa blanca, parmesano reggiano y alioli de ajo.", "Entradas", Decimal("115.00"), True, False, None, [{"nombre": "Extra alioli", "precio_extra": 15}, {"nombre": "Extra parmesano", "precio_extra": 20}]),
        ("Arrachera Norteña 300g", "Corte marinado a las brasas servido con cebollitas cambray, guacamole y frijoles charros.", "Platos Fuertes", Decimal("345.00"), True, True, 8, mods_corte),
        ("Salmón al Grill con Espárragos", "Filete de salmón sellado en mantequilla de limón eureka con puré de papa rústico.", "Platos Fuertes", Decimal("325.00"), True, True, 5, [{"nombre": "Sin mantequilla", "precio_extra": 0}, {"nombre": "Extra espárragos", "precio_extra": 35}]),
        ("Enchiladas Suizas de Pollo", "Tortillas rellenas de pechuga deshebrada bañadas en salsa cremosa de tomatillo y manchego.", "Platos Fuertes", Decimal("210.00"), True, False, None, [{"nombre": "Sin cebolla", "precio_extra": 0}, {"nombre": "Extra queso gratinado", "precio_extra": 25}]),
        ("Rib-Eye a la Parrilla 400g", "Corte Prime término a elección con mantequilla compuesta de romero y elote asado.", "Platos Fuertes", Decimal("485.00"), False, True, 0, mods_corte),
        ("Hamburguesa Brasa Clásica", "Carne Black Angus 200g, queso cheddar maduro, tocino ahumado, pan brioche y papas.", "Hamburguesas y Tacos", Decimal("195.00"), True, True, 14, mods_burger),
        ("Hamburguesa Doble Smash Trufa", "Doble carne smash crujiente, queso gruyère, cebolla caramelizada y mayonesa de trufa.", "Hamburguesas y Tacos", Decimal("235.00"), True, True, 10, mods_burger),
        ("Tacos de Rib-Eye (3 pzas)", "Tacos en tortilla recién hecha con láminas de rib-eye, costra de queso y salsa macha.", "Hamburguesas y Tacos", Decimal("245.00"), True, False, None, mods_tacos),
        ("Tacos Gobernador de Camarón (3 pzas)", "Camarón salteado con chile poblano, queso chihuahua fundido y aderezo chipotle.", "Hamburguesas y Tacos", Decimal("220.00"), True, False, None, mods_tacos),
        ("Limonada Mineral con Hierbabuena", "Limón recién exprimido, agua mineral helada y hojas frescas de hierbabuena.", "Bebidas", Decimal("65.00"), True, False, None, mods_bebida),
        ("Agua de Horchata Artesanal", "Receta tradicional de arroz tostado, canela de Ceilán y toque de vainilla natural.", "Bebidas", Decimal("60.00"), True, False, None, mods_bebida),
        ("Cerveza Artesanal Pale Ale", "Pinta de cerveza mexicana lupulada con notas cítricas, 5.4% Alc. Vol.", "Bebidas", Decimal("98.00"), True, True, 18, [{"nombre": "Vaso escarchado", "precio_extra": 0}, {"nombre": "Chelada con limón y sal", "precio_extra": 15}]),
        ("Margarita de Mezcal Maracuyá", "Mezcal espadín artesanal, pulpa natural de maracuyá y escarchado de sal de gusano.", "Bebidas", Decimal("165.00"), True, False, None, [{"nombre": "En las rocas", "precio_extra": 0}, {"nombre": "Sin sal de gusano", "precio_extra": 0}]),
        ("Pastel de Chocolate Volcán", "Bizcocho tibio de cacao 70% con centro líquido acompañado de helado de vainilla.", "Postres", Decimal("145.00"), True, True, 6, mods_postre),
        ("Cheesecake de Guayaba Rosa", "Base crujiente de galleta de mantequilla con coulis casero de guayaba caramelizada.", "Postres", Decimal("135.00"), True, False, None, mods_postre),
        ("Churros con Cajeta de Celaya", "Orden de 4 churros crujientes espolvoreados con azúcar canela y dip de cajeta tibia.", "Postres", Decimal("110.00"), True, False, None, mods_postre),
    ]

    prod_map: dict[str, Producto] = {}
    for nombre, desc, cat, precio, disp, ctrl_stock, stock, mods in productos_data:
        p = Producto(
            nombre=nombre,
            descripcion=desc,
            categoria=cat,
            precio=precio,
            disponible=disp,
            controlar_stock=ctrl_stock,
            stock_disponible=stock,
            modificadores=mods,
        )
        db.add(p)
        prod_map[nombre] = p
    db.flush()

    now = datetime.now(timezone.utc)
    today_base = now.replace(minute=0, second=0, microsecond=0)

    # 3. 4 Reservaciones de hoy (la primera en ~50 min para probar recordatorio automático de 1h)
    reservaciones_data = [
        ("Valeria Mendoza", "+52 55 3910 2284", now + timedelta(minutes=50), 4, mesas_map[4].id, OrigenReservacion.voz_ia, EstadoReservacion.confirmada, "Solicitó mesa cerca de la ventana por aniversario.", True, False),
        ("Alejandro Domínguez", "+52 55 8144 6720", today_base + timedelta(hours=2), 6, mesas_map[6].id, OrigenReservacion.voz_ia, EstadoReservacion.confirmada, "Silla alta para bebé.", True, False),
        ("Sofía Castellanos", "+52 33 2491 5510", today_base + timedelta(hours=2, minutes=30), 8, mesas_map[8].id, OrigenReservacion.manual, EstadoReservacion.confirmada, "Cena de equipo corporativo.", False, False),
        ("Ricardo Villalobos", "+52 81 1903 4478", today_base + timedelta(hours=3), 4, mesas_map[10].id, OrigenReservacion.manual, EstadoReservacion.confirmada, "Prefiere terraza.", False, False),
    ]
    res_objs: list[Reservacion] = []
    for nombre, tel, fh, pers, mid, orig, est, notas, wa, rec in reservaciones_data:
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
            recordatorio_enviado=rec,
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
        propina: Decimal = Decimal("0.00"),
        descuento: Decimal = Decimal("0.00"),
        codigo_cupon: str | None = None,
        empleado_nombre: str | None = "Luis Herrera (Caja)",
        empleado_rol: str | None = "cajero",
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
                    modificadores=[],
                    subtotal=line_sub,
                )
            )
        base_gravable = max(Decimal("0.00"), sub - descuento)
        imp, tot_sin_propina = _iva(base_gravable)
        tot = (tot_sin_propina + propina).quantize(Decimal("0.01"))
        o = Orden(
            folio=folio,
            tipo=tipo,
            mesa_id=mesa_id,
            cliente_nombre=cliente,
            telefono=telefono,
            direccion_entrega=direccion,
            metodo_pago=metodo,
            subtotal=sub,
            descuento=descuento,
            codigo_cupon=codigo_cupon,
            impuestos=imp,
            propina=propina,
            total=tot,
            iva_incluido=False,
            estado=estado,
            pagada=pagada,
            origen=origen,
            whatsapp_enviado=wa_enviado,
            empleado_nombre=empleado_nombre if origen == OrigenOrden.pos_manual else "RestoVoice AI",
            empleado_rol=empleado_rol if origen == OrigenOrden.pos_manual else "ia",
            created_at=now - timedelta(minutes=minutos_atras),
            detalles=detalles,
        )
        db.add(o)
        return o

    _crear_orden(
        "ORD-099", TipoOrden.mesa, None, "Fernando Ríos", "+52 55 2190 4411", None,
        MetodoPago.tarjeta, EstadoOrden.entregada, True, OrigenOrden.pos_manual, 145,
        [("Arrachera Norteña 300g", 2, "Término tres cuartos"), ("Margarita de Mezcal Maracuyá", 2, None), ("Guacamole Tradicional", 1, None)],
        propina=Decimal("150.00"),
        empleado_nombre="Ana Morales (Mesera)",
        empleado_rol="mesero",
    )
    _crear_orden(
        "ORD-100", TipoOrden.recoger, None, "Mariana Paredes", "+52 55 7712 8301", None,
        MetodoPago.transferencia, EstadoOrden.entregada, True, OrigenOrden.voz_ia, 85,
        [("Tacos Gobernador de Camarón (3 pzas)", 2, "Salsa aparte"), ("Agua de Horchata Artesanal", 2, "Poco hielo")],
        wa_enviado=True,
        descuento=Decimal("56.00"),
        codigo_cupon="BIENVENIDO10",
    )
    _crear_orden(
        "ORD-101", TipoOrden.recoger, None, "Carlos Morales", "+52 55 4412 8890", None,
        MetodoPago.efectivo, EstadoOrden.preparando, False, OrigenOrden.voz_ia, 11,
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
        empleado_nombre="Ana Morales (Mesera)",
        empleado_rol="mesero",
    )
    _crear_orden(
        "ORD-103", TipoOrden.mesa, mesas_map[7].id, "Jorge Ramírez", "+52 55 6099 1122", None,
        MetodoPago.pendiente, EstadoOrden.lista, False, OrigenOrden.pos_manual, 16,
        [
            ("Salmón al Grill con Espárragos", 1, "Sin mantequilla extra"),
            ("Enchiladas Suizas de Pollo", 2, "Salsa bien caliente"),
            ("Pastel de Chocolate Volcán", 1, "Servir al final"),
        ],
        empleado_nombre="Luis Herrera (Caja)",
        empleado_rol="cajero",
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
                {"rol": "tool", "texto": "Orden ORD-101 creada por $736.60 MXN (IVA incluido). Confirmación con link de seguimiento enviada.", "tool_name": "crear_orden", "hora": "19:43"},
                {"rol": "ia", "texto": "Listo Carlos, tu orden ORD-101 ya está en cocina y te envié la confirmación con tu enlace de seguimiento en vivo.", "hora": "19:43"},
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
                {"rol": "tool", "texto": f"Reservación RES-{res_objs[0].id} confirmada, Mesa 4 bloqueada y confirmación enviada por SMS.", "tool_name": "crear_reservacion", "hora": "18:11"},
                {"rol": "ia", "texto": "¡Felicidades por su aniversario, Valeria! Queda confirmada su Mesa 4 y te envié el resumen por mensaje.", "hora": "18:11"},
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
                {"rol": "tool", "texto": f"Reservación RES-{res_objs[1].id} creada para 6 personas en Mesa 6 + SMS enviado.", "tool_name": "crear_reservacion", "hora": "17:46"},
                {"rol": "ia", "texto": "Excelente Alejandro, te esperamos hoy en Mesa 6 con todo listo.", "hora": "17:46"},
            ],
        ),
    ]
    for ll in llamadas_data:
        db.add(ll)

    notifs = [
        NotificacionEnviada(
            telefono_destino="+52 55 4412 8890",
            canal="sms",
            evento="orden_creada",
            referencia_id="ORD-101",
            mensaje="¡Gracias Carlos Morales! Tu pedido ORD-101 (para recoger en barra) en RestoVoice Bistro & Grill ya está en cocina. Total: $736.60 MXN. Sigue tu pedido en vivo: https://restovoice-ai-pos.onrender.com/seguimiento/ORD-101",
            modo="simulacion",
            estado="simulado",
            provider_sid="SIM-ORD101A",
            created_at=now - timedelta(minutes=11),
        ),
        NotificacionEnviada(
            telefono_destino="+52 55 3910 2284",
            canal="sms",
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
            canal="sms",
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

    db.add(
        RegistroAuditoria(
            empleado_nombre="Sofía Mendoza (Admin)",
            empleado_rol="admin",
            accion="inicio_turno",
            entidad="sistema",
            referencia_id="TURNO-HOY",
            detalle="Apertura de turno con 12 mesas, 18 platillos y 3 cupones activos.",
            created_at=now - timedelta(hours=3),
        )
    )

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
            print("Base de datos RestoVoice v2.0 sembrada exitosamente.")
        else:
            print("La base de datos ya contiene datos (actualizados con defaults v2.0). Usa --reset para reinicializarla.")
