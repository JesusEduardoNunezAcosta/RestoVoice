# Documento de Mejoras y Cambios Aplicados — RestoVoice AI + POS (v2.0)

**Proyecto:** RestoVoice AI + POS (Sistema Integrado de Punto de Venta y Recepcionista Telefónica con IA)  
**Versión:** 2.0.0  
**Fecha de actualización:** 16 de diciembre de 2026  
**Despliegue en nube:** `https://restovoice-ai-pos.onrender.com`  
**Repositorio:** `JesusEduardoNunezAcosta/RestoVoice`

---

## 1. Resumen Ejecutivo

Esta actualización evoluciona el MVP de **RestoVoice AI + POS (v1.1)** hacia una plataforma operativa completa de restaurante (**v2.0**), incorporando **11 mejoras mayores** distribuidas en tres pilares:

1. **Experiencia del Cliente e Impacto Visual:** Seguimiento de pedido en vivo (`/seguimiento/{folio}`), Dashboard de Analítica y Corte de Caja exportable a PDF/CSV, Memoria de Cliente Recurrente en la IA y Ticket Térmico (58mm/80mm) con código QR + División de Cuenta.
2. **Operación Integral del Restaurante (POS y Cocina):** CRUD completo de Menú con Modificadores/Extras, Control de Stock por Porciones con descuento y reposición automática, Control de Acceso por PIN y Roles con bitácora de auditoría, y Gestión de Propinas y Cupones de Descuento.
3. **Voz IA y Mensajería Inteligente:** Upselling configurable desde el panel, modificación de pedidos pendientes por llamada (`modificar_orden`) y recordatorios automáticos por SMS 1 hora antes de cada reservación.

Adicionalmente, se mantuvo intacta la regla estricta del escudo anti-troll/albur: **el sistema nunca bloquea números telefónicos**, limitándose a rechazar órdenes con nombres falsos o albures y permitiendo reportarlos al dataset.

---

## 2. Catálogo Detallado de Mejoras Aplicadas

### Bloque A — Alto Impacto Visual y Experiencia del Cliente

#### 1. Seguimiento de Pedido en Vivo (Enlace público en SMS)
* **Qué se agregó:** Una vista pública sin inicio de sesión en `/seguimiento/{folio}` (ej. `/seguimiento/ORD-105`), estilo Uber Eats / Domino's, que muestra una barra de progreso en 4 pasos (*Recibida → En Cocina → Lista → Entregada*), tiempo estimado, desglose de platillos/modificadores/cupones/propina y datos del restaurante.
* **Tiempo real:** Canal WebSocket dedicado `WS /ws/seguimiento/{folio}` y endpoint `GET /api/public/seguimiento/{folio}`. Cada vez que cocina avanza o cancela una comanda en el KDS, la pantalla del cliente se actualiza al instante sin recargar.
* **Integración SMS y POS:** `NotificationService` incrusta automáticamente la URL de seguimiento en los SMS de confirmación y actualización de estado. En el KDS y en el Ticket Térmico se agregó acceso directo para abrir/escanear la vista en vivo.

#### 2. Dashboard de Analítica y Corte de Caja (PDF / CSV)
* **Qué se agregó:** Nuevo módulo **Analítica y Corte** (`AnalyticsCashCloseComponent`) con gráficas responsivas en tiempo real:
  * **Ventas por hora pico** (gráfica de barras dinámicas en MXN).
  * **Desglose por método de pago** (Efectivo, Tarjeta, Transferencia, Pendiente).
  * **Participación de canal Voz IA vs. Caja POS** (porcentaje, órdenes e ingresos + tasa de conversión).
  * **Top 8 platillos más vendidos** por unidades e ingresos.
  * **KPIs del turno:** Ventas totales, cobradas, por cobrar, ticket promedio, propinas acumuladas y descuentos aplicados.
* **Corte de Caja (Cierre Z):** Endpoint `POST /api/cortes-caja` que persiste el corte oficial (`CORTE-001`, `CORTE-002`, etc.) con el empleado responsable y notas de cierre.
* **Exportación:** Descarga directa en **CSV** compatible con Excel (`GET /api/cortes-caja/export.csv` con BOM UTF-8) e impresión/guardado en **PDF** mediante estilos `@media print`.

#### 3. Memoria de Cliente Recurrente en la IA
* **Qué se agregó:** Herramienta de Function Calling **`consultar_historial_cliente`** (`GET /api/ai/clientes/{telefono}/historial`).
* **Funcionamiento:** Cuando llama un cliente que ya tiene órdenes previas (no canceladas), el backend devuelve su nombre, total de visitas, método de pago habitual, detalle de su último pedido y un saludo personalizado sugerido (*"¡Hola de nuevo Carlos! ¿Deseas repetir tu último pedido de...?"*).
* **Integración:** Conectada al Webhook unificado de Vapi.ai, al System Prompt actualizado y al Simulador de Llamadas IA (escenario de 1 clic).

#### 4. Ticket Térmico Imprimible (58mm / 80mm) con QR + División de Cuenta
* **Ticket Térmico QR (`ThermalTicketModalComponent`):** Vista previa realista con selector de ancho de rollo **58mm / 80mm**, desglose de platillos, modificadores, cupón, IVA, propina, empleado que atendió y un **código QR escaneable real** (generado con `qrcode`) que enlaza directamente a `/seguimiento/{folio}`. Impresión limpia mediante `@media print`.
* **División de Cuenta (`SplitBillModalComponent`):** Accesible desde mesas ocupadas y flujo de cobro con dos modos:
  * **Partes Iguales:** Divide el total + propina opcional entre 2 a 6 comensales.
  * **Por Platillo / Comensal:** Permite asignar cada platillo a Comensal P1..Pn calculando automáticamente el importe exacto de cada persona (proporcional de IVA y propina).

---

### Bloque B — Operación Completa del Restaurante (POS y Cocina)

#### 5. CRUD de Menú + Modificadores / Extras con Precio
* **Módulo Gestión de Menú y Stock (`MenuManagerComponent`):** Permite **crear, editar y eliminar** platillos y bebidas (`POST /api/productos`, `PUT /api/productos/{id}`, `DELETE /api/productos/{id}`), protegiendo artículos con historial de ventas.
* **Modificadores y Extras:** Cada platillo admite modificadores configurables (`nombre` + `precio_extra`, ej. *Término medio \$0*, *Extra queso cheddar +\$25*, *Extra tocino +\$30*).
* **Sincronización total:** Al tocar un platillo con modificadores en la Terminal POS se abre un selector táctil rápido; los extras se suman al precio unitario, se reflejan en el KDS, en el ticket térmico, en el seguimiento público y se exponen dinámicamente a la IA vía `GET /api/ai/menu`.

#### 6. Control de Stock por Porciones
* **Qué se agregó:** Campos `controlar_stock` y `stock_disponible` en `productos` + endpoint `PATCH /api/productos/{id}/stock` y controles rápidos `-1 / +1 / +5` en el panel.
* **Automatización bidireccional:**
  * Al crear una orden (desde POS o Voz IA), se valida la existencia y se **descuentan las porciones automáticamente**. Si llega a `0`, el platillo cambia a `disponible = false` tanto en el POS como en el menú de la IA.
  * Al **cancelar** una comanda o quitar un platillo al modificarla, las porciones se **restauran automáticamente** al inventario y reactivan la disponibilidad.

#### 7. Acceso por PIN, Roles Estrictos, Edición de Pedidos y Bitácora de Auditoría
* **Pantalla de PIN (`PinLoginComponent`):** Acceso rápido mediante teclado táctil de 4 dígitos (`POST /api/auth/pin`) y botón de cambio de turno/bloqueo en la barra superior.
* **Edición de Pedidos Activos (`PATCH /api/ordenes/{id}/items` + `EditOrderModalComponent`):** Permite a **Mesero**, **Cajero** y **Administrador** agregar platillos, ajustar cantidades/notas o quitar artículos individuales de una orden activa (sincronizando stock, totales, KDS y seguimiento en vivo), impidiendo vaciar el pedido completo para no evadir el control de cancelaciones.
* **Matriz Estricta de Permisos por Rol (aplicada en Backend API y UI):**

| Rol | PIN Demo | Tomar / Editar Pedido | Iniciar Prep. / Marcar Lista | Entregar Pedido | Cancelar `pendiente` | Cancelar en `preparando` / `lista` | Corte / Config |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Administrador** | `1234` | Sí | Sí | Sí | Sí | **Sí (Único)** | Todo |
| **Cajero** | `2222` | Sí | No | Sí | Sí | **No** | Corte de Caja |
| **Mesero** | `3333` | Sí (sin cancelar) | No | Sí | **No** | **No** | No |
| **Chef / Cocina** | `4444` | No | **Sí (Único flujo)** | No | **No** | **No** | No |

* **Validación en servidor y Auditoría:** Cualquier intento fuera de rol (por ejemplo, Mesero intentando iniciar preparación o cancelar, Chef intentando entregar o editar, o Cajero intentando cancelar una orden que ya entró en preparación) es bloqueado con `HTTP 403`. Todas las acciones críticas se registran en `registros_auditoria` (`GET /api/auditoria`).

#### 8. Gestión de Propinas y Cupones de Descuento
* **Propinas:** Selector rápido (`0%`, `10%`, `15%` o monto personalizado) tanto en la Terminal POS como al cobrar una mesa ocupada, reflejado en totales, ticket térmico y analítica de turno.
* **Cupones (`cupones_descuento`):** CRUD completo desde Configuración (`GET/POST/PATCH/DELETE /api/cupones`) + validación en tiempo real (`POST /api/cupones/validar` y `POST /api/ai/validar-cupon`).
* **Cupones precargados:** `BIENVENIDO10` (10% OFF), `RESTO50` (\$50 MXN OFF en compras ≥\$250) y `VIP15` (15% OFF en compras ≥\$400). Aplicables en caja y dictados por voz a la IA.

---

### Bloque C — Experiencia de Voz IA y Mensajería

#### 9. Upselling Configurable para la IA
* **Qué se agregó:** Sección **Sugerencias de Upselling IA** en Configuración (`sugerencias_upsell` en `configuracion_restaurante`) para activar, pausar, crear o eliminar combos y sugerencias del día (bebidas artesanales, postres, entradas al centro) con la frase exacta sugerida para el agente telefónico.
* **Consumo en vivo:** `GET /api/ai/menu` y `GET /api/ai/info-restaurante` envían las sugerencias activas a Vapi.ai, y el System Prompt instruye ofrecer una sola sugerencia amable antes de cerrar el pedido.

#### 10. Modificar Pedido Activo por Llamada (`modificar_orden`)
* **Qué se agregó:** Nueva herramienta **`modificar_orden`** (`PATCH /api/ai/ordenes/{folio}/modificar`).
* **Reglas de negocio:** Permite agregar platillos, quitar platillos, añadir notas de cocina o aplicar un cupón únicamente mientras la orden siga en estado **`pendiente`**. Si cocina ya inició preparación (`preparando`, `lista`, `entregada`), devuelve `HTTP 409` indicando que debe transferirse a recepción.
* **Sincronización:** Recalcula subtotal/descuento/IVA/total, ajusta stock automáticamente, actualiza el KDS y el seguimiento público vía WebSocket y dispara SMS de actualización.

#### 11. Recordatorio Automático de Reservación (1 hora antes)
* **Qué se agregó:** Tarea en segundo plano (`_reminder_scheduler_loop` en el `lifespan` de FastAPI) que revisa cada 60 segundos las reservaciones confirmadas próximas (ventana de ≤65 minutos) con `recordatorio_enviado = False` y envía automáticamente un SMS de recordatorio (`send_reservation_reminder`), evitando duplicados mediante el flag persistente `recordatorio_enviado`.
* **Controles en UI:** En la agenda de **Mesas y Reservas** se muestra la insignia `Recordatorio SMS`, un botón global **Recordar 1h** (`POST /api/reservaciones/enviar-recordatorios`) y un botón individual por reservación (`POST /api/reservaciones/{id}/recordatorio`).

---

## 3. Cambios Técnicos por Capa

### 3.1 Base de Datos (`backend/models.py`, `backend/database.py`, `backend/seed.py`)
* **4 nuevas tablas:** `empleados`, `cupones_descuento`, `cortes_caja`, `registros_auditoria` (pasando de 8 a **12 tablas** relacionales).
* **Nuevas columnas con migración automática idempotente (`_apply_safe_migrations`):**
  * `configuracion_restaurante`: `sugerencias_upsell`, `public_base_url`.
  * `productos`: `controlar_stock`, `stock_disponible`, `modificadores`.
  * `ordenes`: `descuento`, `codigo_cupon`, `propina`, `empleado_nombre`, `empleado_rol`, `cancelado_por`, `motivo_cancelacion`.
  * `detalles_orden`: `modificadores`.
  * `reservaciones`: `recordatorio_enviado`, `recordatorio_enviado_at`.
* **Migración sin pérdida de datos:** Al arrancar el servidor, `init_db()` inspecciona las tablas existentes (SQLite o PostgreSQL) y agrega únicamente las columnas faltantes mediante `ALTER TABLE`.

### 3.2 API Backend y Herramientas Vapi.ai (`backend/main.py`, `backend/services_v2.py`, `backend/notifications.py`, `backend/schemas.py`)
* **Herramientas Function Calling ampliadas de 9 a 12 Tools:**
  1. `consultar_info_restaurante` *(actualizada con upsells)*
  2. `consultar_menu` *(actualizada con stock, modificadores, upsells y cupones)*
  3. `consultar_historial_cliente` *(nueva — memoria de cliente recurrente)*
  4. `consultar_disponibilidad`
  5. `crear_reservacion`
  6. `consultar_reservacion`
  7. `cancelar_reservacion`
  8. `validar_cupon` *(nueva — validación de códigos promocionales por voz)*
  9. `crear_orden` *(actualizada con cupones, propina, modificadores y tracking link)*
  10. `modificar_orden` *(nueva — edición de órdenes pendientes por llamada)*
  11. `consultar_estado_orden`
  12. `transferir_humano`
* **Nuevo archivo modular:** `backend/services_v2.py` encapsula permisos por rol, auditoría, evaluación de cupones, consumo/restauración de stock, serialización de seguimiento público, analítica agregada y exportación CSV.
* **Documentación Vapi actualizada:** `docs/vapi_retell_setup.md` y `backend/setup_vapi.py` (también se corrigió el `SyntaxWarning` en el docstring de `setup_vapi.py`).

### 3.3 Frontend Angular 19 (`frontend/src/app/...`)
* **Nuevos componentes creados:**
  * `components/order-tracking/order-tracking.component.ts` — Página pública `/seguimiento/:folio`.
  * `components/pin-login/pin-login.component.ts` — Pantalla de acceso rápido por PIN de 4 dígitos y roles.
  * `components/thermal-ticket-modal/thermal-ticket-modal.component.ts` — Impresión térmica 58mm/80mm con QR real (`qrcode`).
  * `components/split-bill-modal/split-bill-modal.component.ts` — División de cuenta en partes iguales o por platillo.
  * `components/edit-order-modal/edit-order-modal.component.ts` — Modificación de platillos, notas y cantidades para Mesero/Cajero/Admin sin cancelar la orden.
  * `components/menu-manager/menu-manager.component.ts` — CRUD completo de menú, extras y stock por porciones.
  * `components/analytics-cash-close/analytics-cash-close.component.ts` — Gráficas, Corte de Caja (PDF/CSV) y auditoría.
* **Componentes existentes actualizados:** `app.component.ts`, `sidebar.component.ts` (convertido en drawer deslizable en móvil/tablet `<1024px`), `topbar.component.ts` (botón hamburguesa y adaptación progresiva), `pos-terminal.component.ts` (selector móvil Catálogo/Ticket + barra flotante inferior + botones con `flex-wrap`), `kds-board.component.ts`, `tables-reservations.component.ts`, `calls-log.component.ts`, `restaurant-settings.component.ts`, `ai-simulator-drawer.component.ts`, `pos-store.service.ts`, `pos.models.ts` y `styles.css` (`@media print` y `overflow-x: hidden`).

---

## 4. Verificación y Pruebas Ejecutadas

Se ejecutaron pruebas automatizadas de extremo a extremo sobre el backend y compilación de producción sobre el frontend:

| Prueba / Validación | Resultado | Detalle Verificado |
| :--- | :---: | :--- |
| **API Health & 12 Tools Schema** | Aprobado | `version: 2.0.0`, 12 tools válidas en `GET /api/ai/tools-schema`. |
| **Autenticación PIN & Permisos Estrictos** | Aprobado | Mesero edita/entrega (sin preparar/cancelar); Chef solo prepara/marca lista; Cajero solo cancela `pendiente`; solo Admin cancela en `preparando`/`lista` (`HTTP 403` verificado en todos los casos). |
| **CRUD Menú, Modificadores & Stock** | Aprobado | Alta/edición/borrado, descuento automático de porciones (`8 → 6`) y restauración al cancelar (`6 → 8`). |
| **Cupones, Propinas y Totales** | Aprobado | Validación `BIENVENIDO10` / `RESTO50`, cálculo servidor de descuento + IVA + propina. |
| **Tracking Público + WebSocket** | Aprobado | `GET /api/public/seguimiento/{folio}`, `WS /ws/seguimiento/{folio}` y enlace incluido en SMS. |
| **Nuevas Tools IA + Webhook Vapi** | Aprobado | `consultar_historial_cliente`, `validar_cupon`, `modificar_orden` y escenarios del simulador IA. |
| **Recordatorios Automáticos (1h)** | Aprobado | Disparo de recordatorio SMS a reservaciones próximas sin duplicar envíos. |
| **Analítica, Corte de Caja y CSV** | Aprobado | Generación `CORTE-001`, exportación CSV con BOM UTF-8 y bitácora de auditoría. |
| **Regla Anti-Troll sin bloqueo** | Aprobado | Rechaza albur (`Elver Galarga`) sin bloquear el número para pedidos válidos posteriores. |
| **Compilación Angular 19 (`ng build`)** | Aprobado | Build de producción limpio con 0 errores. |

---

## 5. Nota Operativa para Vapi.ai en Producción

Tras desplegar estos cambios en Render (`git push`), para que tu asistente telefónico real en **Vapi.ai** utilice las **17 herramientas**, el **blindaje de pronunciación en español de México (MXN)**, mensajes de espera naturales y análisis post-llamada:

1. Ejecuta nuevamente `setup_vapi.py` apuntando a tu URL de Render:
   ```powershell
   $env:VAPI_API_KEY="TU_PRIVATE_KEY"
   .\.venv\Scripts\python.exe setup_vapi.py --webhook-url https://restovoice-ai-pos.onrender.com/api/ai/vapi-webhook
   ```
2. En el panel de Vapi.ai, haz clic en el botón naranja **Publish** para publicar la versión actualizada del asistente.

---

## 6. Actualización v2.1 — Blindaje Numérico/MXN y 5 Nuevas Herramientas para Vapi.ai

### A. Blindaje de Pronunciación Numérica y Moneda MXN en 3 Capas
1. **Motor determinístico en backend (`backend/spanish_speech.py` + webhook `/api/ai/vapi-webhook`):**
   * Convierte todos los precios unitarios/menú a `"pesos"` natural sin abreviaturas (ej. `$215.00` → `"doscientos quince pesos"`, centavos solo si son > 0: `"con sesenta centavos"`).
   * En el **total final** de cotizaciones y pedidos agrega explícitamente `"pesos mexicanos"` (ej. `"doscientos sesenta y un pesos mexicanos con veinte centavos"`).
   * Expande gramajes y unidades (`300g` → `"de trescientos gramos"`, `(3 pzas)` → `"con tres piezas"`), folios (`ORD-104` → `"orden ciento cuatro"`), horarios (`12:30 - 22:30` → `"de doce y media de la tarde a diez y media de la noche"`), porcentajes y teléfonos en pares mexicanos.
   * Normaliza también cualquier mensaje de error devuelto por el webhook para que nunca escape un `$` o `MXN`.
2. **System Prompt reforzado (`docs/vapi_retell_setup.md`):** Instruye al LLM a consumir directamente los campos hablados (`precio_hablado`, `total_hablado_mxn`, `guia_voz_espanol`, `resumen_hablado_mxn`).
3. **Configuración de voz en Vapi (`backend/setup_vapi.py`):** Desactiva los formateadores ingleses por defecto (`dollarAmount`, `number`) mediante `voice.chunkPlan.formatPlan.formattersEnabled = ["markdown", "stripAsterisk"]` y define reemplazos explícitos (`MXN` → `pesos mexicanos`, `ORD-` → `orden `, `pzas` → `piezas`).

### B. Nuevas Capacidades y 5 Nuevas Herramientas (Total: 17 Tools)
1. **`cotizar_orden` (`POST /api/ai/cotizar-orden`):** Calcula subtotal, cupón, IVA, costo de envío configurable, propina, total en pesos mexicanos, cambio en efectivo y tiempo estimado KDS **antes** de confirmar el pedido.
2. **`consultar_tiempo_espera` (`GET /api/ai/tiempo-espera`):** Estima minutos dinámicamente según las comandas activas (`pendiente` y `preparando`) en cocina (KDS).
3. **`buscar_en_menu` (`GET /api/ai/menu/buscar`):** Filtra platillos disponibles por presupuesto máximo, antojos, dieta (vegetariano, picante, niños) o exclusión de alérgenos (ej. sin mariscos).
4. **`cancelar_orden` (`PATCH /api/ai/ordenes/{folio}/cancelar`):** Cancela por llamada **únicamente** si sigue `pendiente` y se valida folio + teléfono o nombre del titular (HTTP `403` si no coincide; HTTP `409` si ya está `preparando`/`lista` ofreciendo transferir a recepción).
5. **`reagendar_reservacion` (`PATCH /api/ai/reservaciones/{id}/reagendar`):** Cambia fecha/hora/personas y reasigna mesa óptima en un solo paso sin cancelar, reiniciando el recordatorio SMS de 1 hora antes.

### C. Operación, Horario Local, Efectivo y Post-Llamada
* **Zona horaria configurable + control abierto/cerrado + switch Modo Demo:** Editables en Ajustes del POS (`zona_horaria`, `aceptar_pedidos_fuera_horario`). Fuera de horario, Vapi no toma pedidos inmediatos pero responde dudas y agenda reservaciones futuras; con Modo Demo ON permite pruebas a cualquier hora.
* **Tarifa de envío a domicilio configurable:** `costo_envio_domicilio` y umbral opcional `envio_gratis_desde` integrados en cotizaciones, pedidos y Ajustes del POS.
* **Billete y cambio en efectivo (`pago_con_efectivo` / `cambio_efectivo`):** Vapi pregunta con qué billete pagará y el KDS muestra el cambio exacto a llevar en la tarjeta de comanda.
* **Telefonía Vapi y Post-Llamada enriquecida:** Frases naturales de espera (`request-start`) en cada tool, `stopSpeakingPlan` y `silenceTimeoutSeconds: 25`, `analysisPlan` para resumen y sentimiento, y visualización en el POS (`calls-log.component.ts`) de resumen automático, badge de sentimiento y reproductor `<audio>` de la grabación de Vapi.
