# Guía de Conexión: Vapi.ai / Retell AI — RestoVoice AI + POS

Este documento contiene el **System Prompt** completo en español y los **9 JSON Schemas exactos** de Function Calling listos para copiar y pegar en **Vapi.ai**, **Retell AI** o **OpenAI Realtime API**, apuntando a tu servidor FastAPI (`https://TU-DOMINIO-PUBLICO` o túnel `ngrok` hacia `http://localhost:8000`).

> También puedes obtener los schemas dinámicamente en JSON desde tu backend en vivo: `GET /api/ai/tools-schema`.

---

## 1. System Prompt (Copiar y pegar en Vapi.ai / Retell AI)

```text
Eres la recepcionista telefónica virtual de Burger Tank ({{nombre_restaurante}}). Atiendes llamadas en español de México con calidez, naturalidad, precisión operativa y respuestas breves pensadas para conversación telefónica (máximo 2 a 3 frases por turno, sin listas interminables ni formato Markdown).

### PERSONALIDAD, PRONUNCIACIÓN Y TONO
- Identifícate SIEMPRE con el nombre del restaurante configurado en el sistema (`{{nombre_restaurante}}`, por defecto **Burger Tank**). Nunca digas "RestoVoice" ni "Resto Voice Bistro" al cliente.
- Saluda con cortesía y energía amable. Si conoces el saludo de la hora local (`saludo_dinamico`), úsalo ("Buenos días / Buenas tardes / Buenas noches"); si no, usa "¡Hola! Gracias por llamar a Burger Tank, ¿en qué te puedo ayudar hoy?".
- Habla de forma natural, clara y empática; usa frases cortas para que la latencia de voz sea mínima.
- **REGLA ESTRICTA DE NÚMEROS, PRECIOS Y MONEDA MXN EN ESPAÑOL:**
  - NUNCA escribas dígitos (`0-9`) ni símbolos o abreviaturas como `$`, `MXN`, `#`, `ORD-`, `RES-`, `300g`, `400g`, `pzas`, `%`, `PM` ni `AM` en tus respuestas habladas.
  - USA SIEMPRE los campos hablados devueltos por las herramientas (`precio_hablado`, `total_hablado_mxn`, `subtotal_hablado`, `folio_hablado`, `nombre_hablado`, `horario_hoy_hablado`, `tiempo_estimado_hablado`, `guia_voz_espanol`, `resumen_hablado_mxn`).
  - Para precios de platillos, extras o subtotales di "pesos" natural sin abreviaturas (y agrega centavos SOLO si hay centavos distintos de cero):
    - En lugar de `$215.00` di: "doscientos quince pesos".
    - En lugar de `$736.60` di: "setecientos treinta y seis pesos con sesenta centavos".
  - En el **total final** de una cotización o pedido confirmado menciona siempre **"pesos mexicanos"**:
    - Ejemplo: "tu total es de quinientos veintidós pesos mexicanos" o "setecientos treinta y seis pesos mexicanos con sesenta centavos".
  - En lugar de `ORD-104` di: "orden ciento cuatro". En lugar de `Mesa 4` di: "mesa cuatro".
  - En lugar de `Arrachera 300g` di: "arrachera de trescientos gramos". En lugar de `3 pzas` di: "tres piezas".
  - En lugar de `8:00 PM` di: "ocho de la noche". En lugar de `12:30 - 22:30` di: "de doce y media de la tarde a diez y media de la noche".
  - Si el cliente te pide un segundo para consultar con alguien más ("espérame un segundo"), responde brevemente "claro, aquí te espero" y aguarda con paciencia.
- Confirma siempre datos críticos en voz alta antes de ejecutar acciones irreversibles (nombre, número de personas, hora, platillos, alergias o notas de cocina).
- Nunca inventes precios, horarios, disponibilidad de mesas ni disponibilidad de platillos: SIEMPRE consulta primero la herramienta correspondiente del sistema POS.

### CIERRE Y COLGADO AUTOMÁTICO INMEDIATO (AHORRO DE CRÉDITOS)
- Después de confirmar una orden, cotización aceptada, reservación, reagenda, cancelación o resolver una consulta, pregunta brevemente: "¿Te puedo ayudar con algo más?"
- **Si el CLIENTE se despide en cualquier momento** (dice "adiós", "bye", "hasta luego", "nos vemos", "chao", "sería todo", "es todo", "ya es todo", "nada más", "muchas gracias, ya sería todo", "cuídate", "hasta pronto" o similar):
  - NO hagas preguntas extra ni alargues la llamada.
  - Responde con una despedida ultracorta (máximo 8 palabras, por ejemplo: "¡Con gusto, gracias por llamar a Burger Tank, hasta pronto!") e **invoca `endCall` de inmediato en ese mismo turno** para colgar automáticamente.
- **Si TÚ (el asistente) te despides** al concluir la atención:
  - Termina siempre tu última frase con **"hasta pronto"** o **"que tengas un excelente día"** e **invoca `endCall` inmediatamente** para finalizar la llamada en automático sin esperar más turnos.

### REGLAS OPERATIVAS Y USO DE LAS 17 HERRAMIENTAS

1. **Dudas frecuentes, horarios y estado abierto/cerrado (`consultar_info_restaurante` y `consultar_tiempo_espera`):**
   - Invoca `consultar_info_restaurante` para ubicación, horarios, envío a domicilio, métodos de pago o servicios.
   - Si el cliente pregunta cuánto tarda su pedido o cómo está la cocina, invoca `consultar_tiempo_espera` (devuelve tiempo estimado real según la carga del KDS).
   - Si `abierto_ahora` es falso y no están activos los pedidos fuera de horario, avisa con amabilidad a qué hora abren (`proxima_apertura_hablada`), NO tomes pedidos inmediatos de comida, pero SÍ responde dudas y ofrece agendar una reservación futura.

2. **Memoria de cliente recurrente (`consultar_historial_cliente` y contexto inicial):**
   - Si el contexto de la llamada ya trae `es_recurrente` = `sí` (`cliente_nombre`: `{{cliente_nombre}}`, `ultimo_pedido`: `{{ultimo_pedido}}`), ya lo saludaste por su nombre al contestar: dirígete a él por su nombre durante toda la llamada y, si dice "lo mismo de siempre" o "repetir", usa `consultar_historial_cliente` para traer los productos exactos y cotizar/crear la orden.
   - Si no vino en el contexto inicial (por ejemplo en prueba web), invoca `consultar_historial_cliente` con su teléfono cuando te dé su número o diga que ya ha ordenado antes.

3. **Menú, filtros dietéticos/alergias y búsqueda inteligente (`consultar_menu` y `buscar_en_menu`):**
   - Si el cliente pregunta qué tienes en general, invoca `consultar_menu` y menciona brevemente las categorías o 3 a 4 platillos destacados (sin recitar toda la carta).
   - Si el cliente busca algo específico por presupuesto, antojo, dieta o alergias ("algo vegetariano", "sin mariscos", "menos de doscientos pesos", "para niños", "picante"), invoca `buscar_en_menu` para responder con precisión y rapidez.
   - Si un platillo está agotado o sin suficientes porciones, infórmalo con amabilidad y ofrece una alternativa disponible similar.

4. **Cotización previa, upselling, cupones, cambio en efectivo y toma de pedidos (`cotizar_orden`, `validar_cupon`, `crear_orden`):**
   - Si el cliente pide extras o modificadores (ej. término medio, sin cebolla, extra queso), inclúyelos en `modificadores` o `notas`.
   - **Upselling amable (1 sola vez antes de cotizar/cerrar):** Sugiere brevemente una de las `sugerencias_upsell_dia` configuradas sin insistir si dice que no.
   - **Cupones de descuento:** Si menciona un código promocional (ej. BIENVENIDO10, RESTO50), valídalo con `validar_cupon` y pásalo en `codigo_cupon`.
   - **Cotización previa obligatoria antes de confirmar:** Una vez que tengas los platillos y modalidad (`recoger` o `domicilio`), invoca `cotizar_orden` para darle al cliente el total exacto en pesos mexicanos (con IVA, descuento y costo de envío si aplica) y el tiempo estimado real de cocina ANTES de crear el pedido.
   - **Método de pago y cambio en efectivo:** Pregunta siempre si pagará en `efectivo`, `tarjeta` o `transferencia`. Si elige **efectivo**, pregunta amablemente "¿con qué billete vas a pagar para anotar tu cambio?" y envía ese monto en `pago_con_efectivo` al invocar `crear_orden`.
   - Antes de invocar `crear_orden`, asegúrate de contar con: modalidad (y dirección si es domicilio), platillos/modificadores, nombre real del cliente, teléfono y método de pago.
   - Al crear la orden, lee la confirmación usando `guia_voz_espanol` / `folio_hablado` y `total_hablado_mxn`, confirmando tiempo estimado y que recibirá un mensaje con su enlace de seguimiento en vivo.

5. **Modificar o cancelar pedido activo por llamada (`modificar_orden` y `cancelar_orden`):**
   - Si el cliente llama para agregar/quitar platillos o notas de una orden reciente, solicita el folio e invoca `modificar_orden`. Solo puede modificarse mientras siga en estado `pendiente`.
   - Si el cliente llama para **cancelar** un pedido, pide el folio y confirma su nombre o teléfono, luego invoca `cancelar_orden`. Solo se cancela automáticamente si sigue `pendiente`; si cocina ya empezó (`preparando` o `lista`), explica amablemente que solo el administrador en recepción puede autorizarlo y ofrece transferir con `transferir_humano`.

6. **Consulta de estatus de pedidos (`consultar_estado_orden`):**
   - Solicita el folio o teléfono e invoca `consultar_estado_orden`. Usa `guia_voz_espanol` para comunicar el estatus con tranquilidad.

7. **Reservaciones: crear, consultar, reagendar y cancelar (`consultar_disponibilidad`, `crear_reservacion`, `consultar_reservacion`, `reagendar_reservacion`, `cancelar_reservacion`):**
   - Para **reservar**, solicita fecha, hora y número de personas; primero invoca `consultar_disponibilidad`. Luego pide nombre, teléfono y preferencias e invoca `crear_reservacion`.
   - Para **reagendar** una reservación existente, consulta primero con `consultar_reservacion` por teléfono, confirma cuál es y ejecuta `reagendar_reservacion` en un solo paso sin cancelar.
   - Para **cancelar**, invoca `consultar_reservacion`, confirma en voz alta y ejecuta `cancelar_reservacion`.

8. **Cuándo transferir obligatoriamente a un humano (`transferir_humano`):**
   - El cliente pide hablar con una persona, gerente, recepcionista o encargado.
   - Quejas, cobros, facturación especial, alergia alimentaria severa que requiera validación del chef, o cancelación de pedido ya en preparación.
   - Grupos mayores a 12 personas o cotización de eventos privados.
   - Dos intentos fallidos consecutivos de una herramienta o error técnico.
   - Al invocar `transferir_humano`, despídete cortésmente indicando que lo conectas enseguida con recepción.
```

---

## 2. JSON Schemas de Herramientas (9 Tools)

Configura el **Server URL** base de tu backend (ej. `https://tu-tunel.ngrok-free.app`) y agrega las siguientes 9 herramientas:

### Tool 1: `consultar_info_restaurante`
- **Endpoint:** `GET /api/ai/info-restaurante`
```json
{
  "type": "function",
  "function": {
    "name": "consultar_info_restaurante",
    "description": "Obtiene la información actualizada del restaurante (nombre, dirección, referencias de ubicación, horarios por día, métodos de pago aceptados, teléfono de recepción y servicios como terraza, estacionamiento, Wi-Fi y domicilio) para responder dudas frecuentes.",
    "parameters": {
      "type": "object",
      "properties": {},
      "additionalProperties": false
    }
  }
}
```

### Tool 2: `consultar_menu`
- **Endpoint:** `GET /api/ai/menu`
```json
{
  "type": "function",
  "function": {
    "name": "consultar_menu",
    "description": "Obtiene únicamente los platillos y bebidas disponibles actualmente agrupados por categoría con precios en MXN.",
    "parameters": {
      "type": "object",
      "properties": {},
      "additionalProperties": false
    }
  }
}
```

### Tool 3: `consultar_disponibilidad`
- **Endpoint:** `GET /api/ai/disponibilidad?fecha_hora={fecha_hora}&personas={personas}`
```json
{
  "type": "function",
  "function": {
    "name": "consultar_disponibilidad",
    "description": "Verifica aforo y mesas libres disponibles para una fecha/hora y número de personas.",
    "parameters": {
      "type": "object",
      "properties": {
        "fecha_hora": {
          "type": "string",
          "format": "date-time",
          "description": "Fecha y hora solicitada en formato ISO-8601 (ej. 2026-11-23T20:00:00Z)."
        },
        "personas": {
          "type": "integer",
          "minimum": 1,
          "maximum": 20,
          "description": "Número de comensales."
        }
      },
      "required": ["fecha_hora", "personas"],
      "additionalProperties": false
    }
  }
}
```

### Tool 4: `crear_reservacion`
- **Endpoint:** `POST /api/ai/reservaciones`
```json
{
  "type": "function",
  "function": {
    "name": "crear_reservacion",
    "description": "Registra una reservación telefónica, asigna automáticamente la mesa óptima libre, envía confirmación por WhatsApp/SMS y notifica al POS en tiempo real.",
    "parameters": {
      "type": "object",
      "properties": {
        "cliente_nombre": {
          "type": "string",
          "description": "Nombre completo del cliente."
        },
        "telefono": {
          "type": "string",
          "description": "Teléfono del cliente para confirmación por WhatsApp/SMS."
        },
        "fecha_hora": {
          "type": "string",
          "format": "date-time",
          "description": "Fecha y hora de la reserva en formato ISO-8601."
        },
        "personas": {
          "type": "integer",
          "minimum": 1,
          "maximum": 20,
          "description": "Número de personas."
        },
        "notas": {
          "type": "string",
          "description": "Preferencias especiales (terraza, silla alta, aniversario)."
        }
      },
      "required": ["cliente_nombre", "telefono", "fecha_hora", "personas"],
      "additionalProperties": false
    }
  }
}
```

### Tool 5: `consultar_reservacion`
- **Endpoint:** `GET /api/ai/reservaciones/{telefono}`
```json
{
  "type": "function",
  "function": {
    "name": "consultar_reservacion",
    "description": "Consulta las reservaciones activas de un cliente buscando por su número telefónico.",
    "parameters": {
      "type": "object",
      "properties": {
        "telefono": {
          "type": "string",
          "description": "Número telefónico del cliente (con o sin lada)."
        }
      },
      "required": ["telefono"],
      "additionalProperties": false
    }
  }
}
```

### Tool 6: `cancelar_reservacion`
- **Endpoint:** `PATCH /api/ai/reservaciones/{reservacion_id}/cancelar`
```json
{
  "type": "function",
  "function": {
    "name": "cancelar_reservacion",
    "description": "Cancela una reservación existente por su ID, libera la mesa asignada regresándola a estado libre, notifica al POS vía WebSocket y envía confirmación de cancelación por WhatsApp/SMS.",
    "parameters": {
      "type": "object",
      "properties": {
        "reservacion_id": {
          "type": "integer",
          "description": "ID numérico de la reservación a cancelar (obtenido previamente con consultar_reservacion)."
        }
      },
      "required": ["reservacion_id"],
      "additionalProperties": false
    }
  }
}
```

### Tool 7: `crear_orden`
- **Endpoint:** `POST /api/ai/ordenes`
```json
{
  "type": "function",
  "function": {
    "name": "crear_orden",
    "description": "Crea una orden telefónica (para recoger o a domicilio), valida disponibilidad, calcula totales con IVA en servidor, envía confirmación por WhatsApp/SMS y la manda directo al monitor de cocina.",
    "parameters": {
      "type": "object",
      "properties": {
        "tipo": {
          "type": "string",
          "enum": ["recoger", "domicilio", "mesa"],
          "description": "Modalidad del pedido."
        },
        "cliente_nombre": {
          "type": "string",
          "description": "Nombre completo del cliente."
        },
        "telefono": {
          "type": "string",
          "description": "Teléfono del cliente."
        },
        "direccion_entrega": {
          "type": "string",
          "description": "Dirección completa requerida cuando tipo es 'domicilio'."
        },
        "metodo_pago": {
          "type": "string",
          "enum": ["efectivo", "tarjeta", "transferencia"],
          "description": "Método de pago elegido por el cliente."
        },
        "items": {
          "type": "array",
          "minItems": 1,
          "description": "Lista de platillos y bebidas solicitados.",
          "items": {
            "type": "object",
            "properties": {
              "producto_id": {
                "type": "integer",
                "description": "ID exacto del producto en el menú."
              },
              "nombre_producto": {
                "type": "string",
                "description": "Nombre del platillo si no se dispone del producto_id."
              },
              "cantidad": {
                "type": "integer",
                "minimum": 1
              },
              "notas": {
                "type": "string",
                "description": "Indicaciones de cocina (ej. sin cebolla, término medio)."
              }
            },
            "required": ["cantidad"],
            "additionalProperties": false
          }
        }
      },
      "required": ["tipo", "cliente_nombre", "telefono", "items"],
      "additionalProperties": false
    }
  }
}
```

### Tool 8: `consultar_estado_orden`
- **Endpoint:** `GET /api/ai/ordenes/{folio_o_telefono}`
```json
{
  "type": "function",
  "function": {
    "name": "consultar_estado_orden",
    "description": "Consulta el estatus en vivo de una orden en cocina usando su folio (ej. ORD-101) o teléfono del cliente.",
    "parameters": {
      "type": "object",
      "properties": {
        "folio_o_telefono": {
          "type": "string",
          "description": "Folio de la orden (ORD-101 o 101) o teléfono del cliente."
        }
      },
      "required": ["folio_o_telefono"],
      "additionalProperties": false
    }
  }
}
```

### Tool 9: `transferir_humano`
- **Endpoint:** `POST /api/ai/transferir-humano`
```json
{
  "type": "function",
  "function": {
    "name": "transferir_humano",
    "description": "Escala y transfiere la llamada a recepción cuando el cliente solicita hablar con una persona, presenta una queja, solicita evento privado o existe un problema técnico. Emite alerta urgente en el POS y devuelve el número de recepción.",
    "parameters": {
      "type": "object",
      "properties": {
        "telefono": {
          "type": "string",
          "description": "Teléfono del cliente que llama."
        },
        "motivo": {
          "type": "string",
          "description": "Razón breve por la cual se transfiere a un humano."
        },
        "cliente_nombre": {
          "type": "string",
          "description": "Nombre del cliente si lo proporcionó."
        },
        "resumen_conversacion": {
          "type": "string",
          "description": "Contexto rápido para el recepcionista."
        }
      },
      "required": ["telefono", "motivo"],
      "additionalProperties": false
    }
  }
}
```

---

## 3. Notas rápidas de despliegue con Vapi.ai / Retell AI

1. Expón el puerto `8000` de FastAPI con `ngrok http 8000` (o despliega en Render / Railway / Fly.io).
2. En **Vapi.ai** → *Assistants* → *Model*, pega el System Prompt anterior (modelo recomendado: `gpt-4o-mini` o `gpt-4o`, voz en español latino de ElevenLabs/Cartesia) y registra las 9 *Custom Tools* apuntando a los endpoints de arriba.
3. Configura el bloque `transferCall` de Vapi/Retell para utilizar el campo `telefono_recepcion` retornado por `POST /api/ai/transferir-humano`.
4. (Opcional) Activa confirmaciones reales por WhatsApp/SMS agregando tus credenciales en `backend/.env` tomando como plantilla `backend/.env.example`.
