r"""
Script automático para registrar las 17 Tools de RestoVoice v2.1 en Vapi.ai,
aplicar blindaje de pronunciación MXN (formatPlan), mensajes de espera naturales,
control de interrupciones/silencio y análisis post-llamada al asistente.

Uso:
    $env:VAPI_API_KEY="tu_private_api_key"
    .\.venv\Scripts\python.exe setup_vapi.py --webhook-url https://restovoice-ai-pos.onrender.com/api/ai/vapi-webhook
"""

from __future__ import annotations

import argparse
import os
import sys
from typing import Any

import httpx


VAPI_BASE = "https://api.vapi.ai"
DEFAULT_ASSISTANT_ID = "38e07627-1577-4db2-9720-dcef51398ac2"

# Frases naturales de espera mientras el backend responde (evitan silencios incómodos)
TOOL_REQUEST_START_MESSAGES: dict[str, str] = {
    "consultar_info_restaurante": "Un momento, déjame confirmar esa información.",
    "consultar_menu": "Un momentito, déjame revisar nuestra carta disponible.",
    "buscar_en_menu": "Déjame filtrar las mejores opciones para ti.",
    "consultar_tiempo_espera": "Un segundo, déjame revisar cómo está la cocina ahorita.",
    "consultar_disponibilidad": "Un momentito, reviso nuestras mesas disponibles.",
    "crear_reservacion": "Perfecto, estoy registrando tu reservación.",
    "consultar_reservacion": "Déjame buscar tu reservación en el sistema.",
    "reagendar_reservacion": "Un segundo, estoy actualizando tu reservación.",
    "cancelar_reservacion": "Un momento, estoy cancelando tu reservación.",
    "validar_cupon": "Déjame validar tu cupón de descuento.",
    "cotizar_orden": "Un momentito, estoy calculando tu total exacto en pesos mexicanos.",
    "crear_orden": "Perfecto, estoy registrando tu pedido y enviándolo a cocina.",
    "modificar_orden": "Un segundo, estoy actualizando tu pedido en cocina.",
    "cancelar_orden": "Déjame verificar el estado de tu orden en cocina.",
    "consultar_estado_orden": "Un momento, reviso cómo va tu pedido.",
    "transferir_humano": "Con mucho gusto, te comunico enseguida con recepción.",
    # consultar_historial_cliente queda silencioso para no interrumpir el saludo
}


def detect_ngrok_webhook() -> str:
    try:
        r = httpx.get("http://127.0.0.1:4040/api/tunnels", timeout=3.0)
        r.raise_for_status()
        for t in r.json().get("tunnels", []):
            if t.get("proto") == "https" and t.get("public_url"):
                return f"{t['public_url'].rstrip('/')}/api/ai/vapi-webhook"
    except Exception:
        pass
    raise RuntimeError(
        "No se pudo detectar el túnel ngrok en http://127.0.0.1:4040. "
        "Pasa la URL manualmente con --webhook-url https://tu-dominio/api/ai/vapi-webhook"
    )


def fetch_restaurant_name(api_origin: str) -> str:
    for base in (api_origin, "http://127.0.0.1:8000"):
        try:
            r = httpx.get(f"{base}/api/configuracion", timeout=8.0)
            r.raise_for_status()
            name = str(r.json().get("nombre_restaurante") or "").strip()
            if name and "restovoice" not in name.lower():
                return name
        except Exception:
            pass
    return "Burger Tank"
def fetch_local_tool_definitions(local_api: str = "http://127.0.0.1:8000") -> list[dict[str, Any]]:
    r = httpx.get(f"{local_api}/api/ai/tools-schema", timeout=10.0)
    r.raise_for_status()
    raw_tools = r.json().get("tools", [])
    cleaned: list[dict[str, Any]] = []
    for item in raw_tools:
        fn = dict(item["function"])
        fn.pop("endpoint", None)
        cleaned.append(fn)
    return cleaned


def _build_tool_messages(name: str) -> list[dict[str, Any]]:
    filler = TOOL_REQUEST_START_MESSAGES.get(name)
    if not filler:
        return [{"type": "request-start", "content": ""}]
    return [
        {"type": "request-start", "content": filler},
        {
            "type": "request-failed",
            "content": "Tuve un pequeño retraso con el sistema, déjame intentarlo de nuevo o comunicarte con recepción.",
        },
    ]


def main() -> None:
    parser = argparse.ArgumentParser(description="Crea y vincula las 17 Tools de RestoVoice v2.1 en Vapi.ai.")
    parser.add_argument("--api-key", default=os.getenv("VAPI_API_KEY", "").strip(), help="Vapi Private API Key")
    parser.add_argument("--assistant-id", default=os.getenv("VAPI_ASSISTANT_ID", DEFAULT_ASSISTANT_ID).strip())
    parser.add_argument("--webhook-url", default=os.getenv("VAPI_WEBHOOK_URL", "").strip())
    args = parser.parse_args()

    if not args.api_key:
        print("ERROR: Falta VAPI_API_KEY. Pásala con --api-key o variable de entorno VAPI_API_KEY.", file=sys.stderr)
        sys.exit(1)

    webhook_url = args.webhook_url or detect_ngrok_webhook()
    print(f"Webhook objetivo: {webhook_url}")

    headers = {
        "Authorization": f"Bearer {args.api_key}",
        "Content-Type": "application/json",
    }

    api_origin = webhook_url.split("/api/ai/")[0] if "/api/ai/" in webhook_url else "http://127.0.0.1:8000"
    try:
        tool_defs = fetch_local_tool_definitions(api_origin)
    except Exception:
        tool_defs = fetch_local_tool_definitions("http://127.0.0.1:8000")
    print(f"Herramientas cargadas desde FastAPI ({api_origin}): {len(tool_defs)}")
    resto_name = fetch_restaurant_name(api_origin)
    print(f"Nombre del restaurante activo: {resto_name}")

    with httpx.Client(base_url=VAPI_BASE, headers=headers, timeout=25.0) as client:
        # 1. Consultar tools existentes para evitar duplicados
        existing_resp = client.get("/tool")
        existing_resp.raise_for_status()
        existing_tools = existing_resp.json()
        existing_by_name: dict[str, dict[str, Any]] = {}
        existing_end_call: dict[str, Any] | None = None
        for t in existing_tools:
            if t.get("type") == "endCall":
                existing_end_call = t
                continue
            fn_name = (t.get("function") or {}).get("name")
            if fn_name:
                existing_by_name[fn_name] = t

        tool_ids: list[str] = []
        for fn in tool_defs:
            name = fn["name"]
            server_cfg = {
                "url": webhook_url,
                "headers": {"ngrok-skip-browser-warning": "true"},
            }
            tool_messages = _build_tool_messages(name)
            if name in existing_by_name:
                tid = existing_by_name[name]["id"]
                patch_body = {
                    "function": fn,
                    "server": server_cfg,
                    "messages": tool_messages,
                }
                pr = client.patch(f"/tool/{tid}", json=patch_body)
                pr.raise_for_status()
                print(f"  [ACTUALIZADA] {name} -> {tid}")
                tool_ids.append(tid)
            else:
                create_body = {
                    "type": "function",
                    "async": False,
                    "function": fn,
                    "server": server_cfg,
                    "messages": tool_messages,
                }
                cr = client.post("/tool", json=create_body)
                cr.raise_for_status()
                tid = cr.json()["id"]
                print(f"  [CREADA]      {name} -> {tid}")
                tool_ids.append(tid)

        # 1B. Registrar / actualizar tool nativa `endCall` para colgado inmediato al despedirse
        end_call_desc = (
            "Cuelga la llamada automáticamente de inmediato en cuanto el cliente o el asistente se despidan "
            "(adiós, bye, hasta luego, hasta pronto, sería todo, nada más, nos vemos, gracias)."
        )
        end_call_msgs = [
            {
                "type": "request-start",
                "content": f"¡Muchas gracias por llamar a {resto_name}, hasta pronto!",
            }
        ]
        try:
            if existing_end_call:
                ec_id = existing_end_call["id"]
                ec_r = client.patch(
                    f"/tool/{ec_id}",
                    json={
                        "function": {"name": "endCall", "description": end_call_desc},
                        "messages": end_call_msgs,
                    },
                )
                ec_r.raise_for_status()
                print(f"  [ACTUALIZADA] endCall (colgado automático) -> {ec_id}")
                tool_ids.append(ec_id)
            else:
                ec_r = client.post(
                    "/tool",
                    json={
                        "type": "endCall",
                        "function": {"name": "endCall", "description": end_call_desc},
                        "messages": end_call_msgs,
                    },
                )
                ec_r.raise_for_status()
                ec_id = ec_r.json()["id"]
                print(f"  [CREADA]      endCall (colgado automático) -> {ec_id}")
                tool_ids.append(ec_id)
        except Exception as ec_err:
            print(f"  [AVISO]       Se usará endCallFunctionEnabled + endCallPhrases ({ec_err})")

        # 2. Leer asistente actual para conservar modelo, voz y transcriber
        asst_resp = client.get(f"/assistant/{args.assistant_id}")
        asst_resp.raise_for_status()
        asst = asst_resp.json()

        # Cargar System Prompt actualizado desde docs/vapi_retell_setup.md
        prompt_path = os.path.join(os.path.dirname(__file__), "..", "docs", "vapi_retell_setup.md")
        system_prompt = None
        if os.path.exists(prompt_path):
            with open(prompt_path, "r", encoding="utf-8") as f:
                md = f.read()
            start = md.find("```text\n")
            end = md.find("\n```", start + 8) if start >= 0 else -1
            if start >= 0 and end > start:
                system_prompt = md[start + 8 : end].strip()

        model_cfg = dict(asst.get("model") or {})
        prev_ids = list(model_cfg.get("toolIds") or [])
        merged_ids = list(dict.fromkeys([*prev_ids, *tool_ids]))
        model_cfg["toolIds"] = merged_ids
        model_cfg.pop("tools", None)
        if system_prompt:
            system_prompt = system_prompt.replace("Burger Tank ({{nombre_restaurante}})", resto_name).replace("Burger Tank", resto_name)
            model_cfg["messages"] = [{"role": "system", "content": system_prompt}]

        # 3. Blindaje de voz TTS en español de México:
        #    Desactiva el formateador inglés de dólares ('dollarAmount'/'number') de Vapi
        #    y agrega reemplazos seguros de seguridad para MXN/ORD-/pzas.
        voice_cfg = dict(asst.get("voice") or {})
        if voice_cfg.get("provider") == "cartesia":
            voice_cfg["language"] = "es"
        chunk_plan = dict(voice_cfg.get("chunkPlan") or {})
        chunk_plan["enabled"] = True
        chunk_plan["minCharacters"] = 55
        chunk_plan["punctuationBoundaries"] = [".", "!", "?", ";"]
        chunk_plan["formatPlan"] = {
            "enabled": True,
            "formattersEnabled": ["markdown", "stripAsterisk"],
            "replacements": [
                {"type": "exact", "key": "MXN", "value": "pesos mexicanos"},
                {"type": "exact", "key": "mxn", "value": "pesos mexicanos"},
                {"type": "exact", "key": "ORD-", "value": "orden "},
                {"type": "exact", "key": "RES-", "value": "reservación "},
                {"type": "exact", "key": "pzas", "value": "piezas"},
                {"type": "exact", "key": "pza", "value": "pieza"},
                {"type": "exact", "key": "RestoVoice", "value": "Resto Voice"},
            ],
        }
        voice_cfg["chunkPlan"] = chunk_plan

        patch_asst: dict[str, Any] = {
            "name": asst.get("name") if asst.get("name") and asst.get("name") != "Riley" else "RestoVoice",
            "firstMessage": f"Hola, gracias por llamar a {resto_name}, ¿en qué te puedo ayudar hoy?",
            "endCallFunctionEnabled": True,
            "endCallMessage": f"Muchas gracias por llamar a {resto_name}, ¡hasta pronto!",
            "endCallPhrases": [
                "que tengas un excelente día",
                "que tengas excelente día",
                "que tenga un excelente día",
                "que tengas una excelente tarde",
                "que tengas excelente tarde",
                "que tengas una excelente noche",
                "que tengas excelente noche",
                "que tengas buen día",
                "que tengas buena tarde",
                "que tengas buena noche",
                "que disfrutes tu pedido",
                "que disfrutes tus alimentos",
                "nos vemos pronto",
                "hasta pronto",
                "hasta luego",
                "adiós",
                "adios",
                "bye",
                "cuídate mucho",
                "excelente noche",
                "excelente tarde",
                "lindo día",
            ],
            "silenceTimeoutSeconds": 12,
            "maxDurationSeconds": 240,
            "startSpeakingPlan": {
                "waitSeconds": 0.9,
                "transcriptionEndpointingPlan": {
                    "onPunctuationSeconds": 0.5,
                    "onNoPunctuationSeconds": 1.8,
                    "onNumberSeconds": 1.0,
                },
            },
            "stopSpeakingPlan": {
                "numWords": 3,
                "voiceSeconds": 0.35,
                "backoffSeconds": 1.2,
            },
            "analysisPlan": {
                "summaryPrompt": (
                    "Resume en español de México en máximo 2 frases breves el motivo de la llamada, "
                    "la acción realizada (pedido, cotización, reservación, reagenda, cancelación o transferencia) "
                    "y el resultado final."
                ),
                "structuredDataPrompt": (
                    "Clasifica el sentimiento general del cliente al terminar la llamada "
                    "('positivo', 'neutral' o 'negativo') e indica si se resolvió su solicitud."
                ),
                "structuredDataSchema": {
                    "type": "object",
                    "properties": {
                        "sentimiento": {
                            "type": "string",
                            "enum": ["positivo", "neutral", "negativo"],
                        },
                        "objetivo_cumplido": {"type": "boolean"},
                    },
                    "required": ["sentimiento", "objetivo_cumplido"],
                },
            },
            "server": {
                "url": webhook_url,
                "headers": {"ngrok-skip-browser-warning": "true"},
            },
            "serverMessages": ["end-of-call-report", "tool-calls"],
            "model": model_cfg,
        }
        if voice_cfg:
            patch_asst["voice"] = voice_cfg

        upd = client.patch(f"/assistant/{args.assistant_id}", json=patch_asst)
        upd.raise_for_status()
        print(
            f"\n¡Listo! {len(tool_ids)} herramientas con mensajes de espera, blindaje MXN (formatPlan), "
            f"control de interrupciones y análisis post-llamada aplicados al asistente "
            f"'{upd.json().get('name')}' ({args.assistant_id})."
        )

        # 4. Configurar el/los números telefónicos en modo `assistant-request` para saludo inmediato POR NOMBRE
        try:
            pn_resp = client.get("/phone-number")
            pn_resp.raise_for_status()
            for pn in pn_resp.json():
                pn_id = pn.get("id")
                pn_num = pn.get("number") or pn_id
                pn_asst = pn.get("assistantId")
                pn_srv = (pn.get("server") or {}).get("url") or pn.get("serverUrl") or ""
                if pn_id and (pn_asst == args.assistant_id or pn_srv == webhook_url or pn_asst is None):
                    p_upd = client.patch(
                        f"/phone-number/{pn_id}",
                        json={
                            "assistantId": None,
                            "server": {
                                "url": webhook_url,
                                "timeoutSeconds": 20,
                            },
                        },
                    )
                    p_upd.raise_for_status()
                    print(f"  [TELÉFONO]    {pn_num} -> saludo dinámico inmediato por nombre (assistant-request) activado.")
        except Exception as pn_err:
            print(f"  [AVISO]       No se pudo actualizar automáticamente el número telefónico ({pn_err}).")


if __name__ == "__main__":
    main()
