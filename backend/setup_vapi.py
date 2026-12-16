r"""
Script automático para registrar las 12 Tools de RestoVoice en Vapi.ai y vincularlas al asistente.
Uso:
    $env:VAPI_API_KEY="tu_private_api_key"
    .\.venv\Scripts\python.exe setup_vapi.py
"""

from __future__ import annotations

import argparse
import os
import sys
from typing import Any

import httpx


VAPI_BASE = "https://api.vapi.ai"
DEFAULT_ASSISTANT_ID = "38e07627-1577-4db2-9720-dcef51398ac2"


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


def fetch_local_tool_definitions(local_api: str = "http://127.0.0.1:8000") -> list[dict[str, Any]]:
    r = httpx.get(f"{local_api}/api/ai/tools-schema", timeout=5.0)
    r.raise_for_status()
    raw_tools = r.json().get("tools", [])
    cleaned: list[dict[str, Any]] = []
    for item in raw_tools:
        fn = dict(item["function"])
        fn.pop("endpoint", None)
        cleaned.append(fn)
    return cleaned


def main() -> None:
    parser = argparse.ArgumentParser(description="Crea y vincula las 12 Tools de RestoVoice en Vapi.ai.")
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

    with httpx.Client(base_url=VAPI_BASE, headers=headers, timeout=20.0) as client:
        # 1. Consultar tools existentes para evitar duplicados
        existing_resp = client.get("/tool")
        existing_resp.raise_for_status()
        existing_by_name: dict[str, dict[str, Any]] = {}
        for t in existing_resp.json():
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
            if name in existing_by_name:
                tid = existing_by_name[name]["id"]
                patch_body = {
                    "function": fn,
                    "server": server_cfg,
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
                }
                cr = client.post("/tool", json=create_body)
                cr.raise_for_status()
                tid = cr.json()["id"]
                print(f"  [CREADA]      {name} -> {tid}")
                tool_ids.append(tid)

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
            model_cfg["messages"] = [{"role": "system", "content": system_prompt}]

        voice_cfg = dict(asst.get("voice") or {})
        if voice_cfg.get("provider") == "cartesia":
            voice_cfg["language"] = "es"

        patch_asst: dict[str, Any] = {
            "name": asst.get("name") if asst.get("name") and asst.get("name") != "Riley" else "RestoVoice",
            "firstMessage": "Buenas tardes, gracias por llamar a Resto Voice Bistro, ¿en qué te puedo ayudar hoy?",
            "endCallFunctionEnabled": True,
            "endCallMessage": "Muchas gracias por llamar a Resto Voice Bistro, ¡que tengas un excelente día!",
            "endCallPhrases": [
                "que tengas un excelente día",
                "que tengas excelente día",
                "que tenga un excelente día",
                "hasta pronto",
                "que disfrutes tu pedido",
            ],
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
        print(f"\n¡Listo! {len(tool_ids)} herramientas, System Prompt (cifras en español) y colgado automático (endCall) aplicados al asistente '{upd.json().get('name')}' ({args.assistant_id}).")


if __name__ == "__main__":
    main()
