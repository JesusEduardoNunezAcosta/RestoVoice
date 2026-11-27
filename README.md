# RestoVoice AI + POS

Sistema integral de **Punto de Venta (POS)** de alta velocidad para restaurantes con **Asistente Telefónico de Inteligencia Artificial** integrado mediante Function Calling (compatible con OpenAI, Vapi.ai y Retell AI) y sincronización en tiempo real por WebSockets.

---

## Arquitectura

- **Backend (`backend/`)**: Python 3.11+ · FastAPI · SQLAlchemy 2.0 · Pydantic v2 · WebSockets (`/ws/pos`) · PostgreSQL (con fallback automático a SQLite `sqlite:///./restovoice.db` mediante `DATABASE_URL`).
- **Frontend (`frontend/`)**: Angular 19 (Standalone Components + Signals) · Tailwind CSS · Lucide Icons (`lucide-angular`).
- **Datos iniciales (`backend/seed.py`)**: 12 mesas (Salón y Terraza), 18 platillos y bebidas con precios en MXN (incluyendo 1 producto agotado para validar el bloqueo en UI y API), 4 reservaciones de hoy, 3 órdenes activas en cocina y 3 transcripciones de llamadas IA.

---

## Instalación y Ejecución en 2 Pasos

### Paso 1: Backend (FastAPI + Base de Datos)

```powershell
cd backend
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
python seed.py
uvicorn main:app --reload --port 8000
```

> **Producción con PostgreSQL:** define la variable de entorno antes de ejecutar `seed.py` y `uvicorn`:
> ```powershell
> $env:DATABASE_URL="postgresql://postgres:postgres@localhost:5432/restovoice"
> ```
> También se incluye `backend/init_postgres.sql` como referencia de creación de base de datos.

### Paso 2: Frontend (Angular 19 + Tailwind CSS)

En una segunda terminal:

```powershell
cd frontend
npm install
npm start
```

Abre en tu navegador: **`http://localhost:4200`** (el archivo `proxy.conf.json` enruta automáticamente `/api` y `/ws` hacia `http://localhost:8000`).

---

## Endpoints de Voz IA / Function Calling (9 Tools)

Documentación interactiva Swagger en `http://localhost:8000/docs` y guía lista para copiar en **Vapi.ai / Retell AI** en [`docs/vapi_retell_setup.md`](docs/vapi_retell_setup.md).

| Método | Ruta | Función para Agente de Voz |
| :--- | :--- | :--- |
| `GET` | `/api/ai/tools-schema` | JSON Schema oficial con las 9 Tools listo para OpenAI / Vapi.ai / Retell AI |
| `GET` | `/api/ai/info-restaurante` | Base de conocimiento FAQ (dirección, horarios por día, pagos, terraza, Wi-Fi, estacionamiento) |
| `GET` | `/api/ai/menu` | Retorna únicamente platillos con `disponible=True` agrupados por categoría |
| `GET` | `/api/ai/disponibilidad?fecha_hora=...&personas=...` | Valida aforo y recomienda la mesa óptima libre |
| `POST` | `/api/ai/reservaciones` | Crea reservación, asigna mesa óptima, marca mesa como `reservada`, dispara WhatsApp/SMS y emite WS |
| `GET` | `/api/ai/reservaciones/{telefono}` | Consulta reservaciones activas de un cliente por número telefónico |
| `PATCH` | `/api/ai/reservaciones/{reservacion_id}/cancelar` | Cancela reservación, libera mesa a `libre`, emite WS y envía confirmación por WhatsApp/SMS |
| `POST` | `/api/ai/ordenes` | Resuelve platillos por ID o búsqueda difusa, valida stock, calcula IVA, dispara WhatsApp/SMS y emite WS |
| `GET` | `/api/ai/ordenes/{folio_o_telefono}` | Consulta estatus en tiempo real en cocina por folio (`ORD-101`) o teléfono |
| `POST` | `/api/ai/transferir-humano` | Registra escalamiento, dispara alerta urgente en POS vía WS y retorna el número de recepción |
| `POST` | `/api/ai/simular-llamada` | Motor del **Simulador de Llamada IA** integrado en el drawer del POS |
| `WS` | `/ws/pos` | Canal en tiempo real para órdenes, mesas, reservaciones, notificaciones WhatsApp y alertas de transferencia |

> **Notificaciones Twilio WhatsApp / SMS:** Copia `backend/.env.example` a `backend/.env` y configura `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_WHATSAPP_FROM` / `TWILIO_SMS_FROM`. Si quedan vacías, `backend/notifications.py` opera en **modo simulación**, registrando los mensajes en consola y DB para mostrar la insignia `"WhatsApp Enviado"` en el panel.

---

## Módulos del POS

1. **Terminal Punto de Venta (65% / 35%)**: Buscador instantáneo, filtros por categoría, control de disponibilidad en un clic, ticket activo (`En Mesa`, `Para Recoger`, `A Domicilio`), notas de cocina por ítem, toggle de IVA (desglosado o incluido), calculadora de cambio en efectivo y envío inmediato a cocina.
2. **Monitor de Cocina (KDS)**: Comandas ordenadas por tiempo de espera con cronómetro tabular en vivo (borde ámbar a los 10 min, rojo a los 15 min), badge animado **`Llamada IA`** vs `Caja POS` y avance en un toque (`Iniciar Preparación` → `Marcar Lista` → `Entregada`).
3. **Mapa de Mesas y Agenda de Reservaciones (70% / 30%)**: Plano visual de 12 mesas por zona (`Salón` / `Terraza`) con cobro y liberación de mesa, más agenda diaria con botón **"Sentar Cliente (Abrir Mesa)"** directo al POS.
4. **Registro de Llamadas IA y Transcripciones**: Historial con duración, intención detectada, herramientas invocadas, transcripción tipo chat y enlace directo a la orden o reservación generada.
5. **Simulador de Llamada IA**: Drawer interactivo accesible desde la barra superior para probar pedidos telefónicos, reservaciones, consultas de estado y bloqueo de platillos agotados viendo el POS actualizarse en vivo.
