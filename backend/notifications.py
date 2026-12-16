"""
Servicio modular de notificaciones WhatsApp / SMS (Twilio Ready) para RestoVoice AI + POS.
- Si TWILIO_ACCOUNT_SID y TWILIO_AUTH_TOKEN están configurados, envía mensajes reales vía Twilio.
- Si no hay credenciales, opera automáticamente en modo simulación: imprime el detalle en consola
  y guarda el registro en `notificaciones_enviadas` actualizando el flag `whatsapp_enviado=True`.
- Incluye enlaces públicos de seguimiento en vivo (`/seguimiento/ORD-XXX`) y recordatorios 1h antes de reservaciones.
"""

from __future__ import annotations

import logging
import os
import re
from typing import Optional

from dotenv import load_dotenv

from database import SessionLocal
from models import NotificacionEnviada, Orden, RegistroLlamada, Reservacion

load_dotenv()

logger = logging.getLogger("restovoice.notifications")


def _normalize_e164(phone: str, for_whatsapp: bool = False) -> str:
    cleaned = re.sub(r"[^\d+]", "", (phone or "").strip())
    if not cleaned:
        return "+525500000000"
    digits = cleaned.lstrip("+")
    if len(digits) == 10:
        return f"+52{digits}"
    if digits.startswith("521") and len(digits) == 13:
        return f"+52{digits[3:]}"
    return f"+{digits}"


class NotificationService:
    def __init__(self) -> None:
        self.account_sid = os.getenv("TWILIO_ACCOUNT_SID", "").strip()
        self.auth_token = os.getenv("TWILIO_AUTH_TOKEN", "").strip()
        self.whatsapp_from = os.getenv("TWILIO_WHATSAPP_FROM", "whatsapp:+14155238886").strip()
        self.sms_from = os.getenv("TWILIO_SMS_FROM", "").strip()
        self.twilio_test_recipient = os.getenv("TWILIO_TEST_RECIPIENT", "").strip()
        self.twilio_trial_sms_template = os.getenv("TWILIO_TRIAL_SMS_TEMPLATE", "").strip()
        self.meta_token = os.getenv("META_WHATSAPP_TOKEN", "").strip()
        self.meta_phone_id = os.getenv("META_PHONE_NUMBER_ID", "").strip()
        self.meta_test_recipient = os.getenv("META_TEST_RECIPIENT", "").strip()
        self.callmebot_phone = os.getenv("CALLMEBOT_PHONE", "").strip()
        self.callmebot_apikey = os.getenv("CALLMEBOT_APIKEY", "").strip()
        self.public_base_url = os.getenv("PUBLIC_BASE_URL", "https://restovoice-ai-pos.onrender.com").strip().rstrip("/")

    @property
    def is_meta_enabled(self) -> bool:
        return bool(self.meta_token and self.meta_phone_id)

    @property
    def is_callmebot_enabled(self) -> bool:
        return bool(self.callmebot_phone and self.callmebot_apikey)

    @property
    def is_live_enabled(self) -> bool:
        return bool(self.is_meta_enabled or self.is_callmebot_enabled or (self.account_sid and self.auth_token))

    def build_tracking_url(self, folio: str, base_url: Optional[str] = None) -> str:
        origin = (base_url or self.public_base_url or "https://restovoice-ai-pos.onrender.com").strip().rstrip("/")
        return f"{origin}/seguimiento/{folio}"

    def _send_via_meta_cloud(self, to_e164: str, body: str) -> tuple[str, str, Optional[str], str]:
        import httpx

        target_raw = self.meta_test_recipient or to_e164
        digits = re.sub(r"\D", "", target_raw)
        if len(digits) == 10:
            digits = f"52{digits}"
        elif digits.startswith("521") and len(digits) == 13:
            digits = f"52{digits[3:]}"

        url = f"https://graph.facebook.com/v22.0/{self.meta_phone_id}/messages"
        headers = {
            "Authorization": f"Bearer {self.meta_token}",
            "Content-Type": "application/json",
        }
        payload = {
            "messaging_product": "whatsapp",
            "to": digits,
            "type": "text",
            "text": {"preview_url": False, "body": body},
        }
        r = httpx.post(url, headers=headers, json=payload, timeout=15.0)
        if r.status_code >= 400:
            raise RuntimeError(f"Meta Graph API {r.status_code}: {r.text[:300]}")
        data = r.json()
        msg_id = (data.get("messages") or [{}])[0].get("id")
        return "whatsapp", "enviado", msg_id, "meta_whatsapp_live"

    def _send_via_callmebot(self, body: str) -> tuple[str, str, Optional[str], str]:
        import httpx

        phone_digits = re.sub(r"\D", "", self.callmebot_phone)
        r = httpx.get(
            "https://api.callmebot.com/whatsapp.php",
            params={"phone": phone_digits, "text": body, "apikey": self.callmebot_apikey},
            timeout=15.0,
        )
        r.raise_for_status()
        if "message queued" in r.text.lower() or r.status_code == 200:
            return "whatsapp", "enviado", f"CMB-{os.urandom(4).hex().upper()}", "callmebot_live"
        raise RuntimeError(f"CallMeBot error: {r.text[:200]}")

    def _send_via_twilio(self, to_e164: str, body: str, prefer_whatsapp: bool = True) -> tuple[str, str, Optional[str], str]:
        if self.is_meta_enabled and prefer_whatsapp:
            try:
                return self._send_via_meta_cloud(to_e164, body)
            except Exception as exc:
                logger.exception("Error enviando WhatsApp vía Meta Cloud API: %s", exc)
                print(f"[RestoVoice Meta WhatsApp FALLBACK] Error ({exc}).")

        if self.is_callmebot_enabled and prefer_whatsapp:
            try:
                return self._send_via_callmebot(body)
            except Exception as exc:
                logger.exception("Error enviando WhatsApp vía CallMeBot: %s", exc)
                print(f"[RestoVoice CallMeBot FALLBACK] Error ({exc}).")

        if not (self.account_sid and self.auth_token):
            canal = "sms" if not prefer_whatsapp else "whatsapp"
            print(
                f"\n[RestoVoice WhatsApp/SMS SIMULACIÓN] -> {canal.upper()} a {to_e164}\n"
                f"  Mensaje: {body}\n"
            )
            return canal, "simulado", f"SIM-{os.urandom(4).hex().upper()}", "simulacion"

        try:
            from twilio.rest import Client

            client = Client(self.account_sid, self.auth_token)
            target_sms_to = _normalize_e164(self.twilio_test_recipient or to_e164, for_whatsapp=False)

            if self.sms_from:
                sms_body = self.twilio_trial_sms_template or body
                try:
                    msg = client.messages.create(from_=self.sms_from, to=target_sms_to, body=sms_body)
                    return "sms", "enviado", msg.sid, "twilio_live"
                except Exception as sms_exc:
                    if "predefined SMS templates" in str(sms_exc):
                        msg = client.messages.create(
                            from_=self.sms_from,
                            to=target_sms_to,
                            body="sms_appointment_reminders",
                        )
                        return "sms", "enviado", msg.sid, "twilio_live"
                    raise

            if prefer_whatsapp and self.whatsapp_from:
                wa_from = self.whatsapp_from if self.whatsapp_from.startswith("whatsapp:") else f"whatsapp:{self.whatsapp_from}"
                msg = client.messages.create(from_=wa_from, to=f"whatsapp:{target_sms_to}", body=body)
                return "whatsapp", "enviado", msg.sid, "twilio_live"

            logger.warning("Twilio configurado pero sin número remitente; usando simulación.")
            return "whatsapp", "simulado", f"SIM-{os.urandom(4).hex().upper()}", "simulacion"
        except Exception as exc:
            logger.exception("Error enviando notificación vía Twilio: %s", exc)
            print(f"[RestoVoice Twilio FALLBACK] Error ({exc}). Registrado en modo simulación para {to_e164}.")
            return "whatsapp", "simulado", f"SIM-ERR-{os.urandom(3).hex().upper()}", "simulacion"

    def dispatch_and_record(
        self,
        *,
        telefono: str,
        evento: str,
        referencia_id: Optional[str],
        mensaje: str,
        prefer_whatsapp: bool = True,
    ) -> dict:
        to_e164 = _normalize_e164(telefono, for_whatsapp=prefer_whatsapp)
        canal, estado, sid, modo = self._send_via_twilio(to_e164, mensaje, prefer_whatsapp=prefer_whatsapp)

        with SessionLocal() as db:
            notif = NotificacionEnviada(
                telefono_destino=telefono,
                canal=canal,
                evento=evento,
                referencia_id=referencia_id,
                mensaje=mensaje,
                modo=modo,
                estado=estado,
                provider_sid=sid,
            )
            db.add(notif)

            if referencia_id:
                if referencia_id.startswith("RES-"):
                    try:
                        res_id = int(referencia_id.replace("RES-", ""))
                        res = db.query(Reservacion).filter(Reservacion.id == res_id).first()
                        if res:
                            res.whatsapp_enviado = True
                    except ValueError:
                        pass
                elif referencia_id.startswith("ORD-"):
                    ord_obj = db.query(Orden).filter(Orden.folio == referencia_id).first()
                    if ord_obj:
                        ord_obj.whatsapp_enviado = True

                calls = db.query(RegistroLlamada).filter(RegistroLlamada.referencia_id == referencia_id).all()
                for c in calls:
                    c.whatsapp_enviado = True

            db.commit()
            db.refresh(notif)
            return {
                "id": notif.id,
                "telefono_destino": notif.telefono_destino,
                "canal": notif.canal,
                "evento": notif.evento,
                "referencia_id": notif.referencia_id,
                "mensaje": notif.mensaje,
                "modo": notif.modo,
                "estado": notif.estado,
                "provider_sid": notif.provider_sid,
                "created_at": notif.created_at.isoformat(),
            }

    def send_reservation_confirmation(
        self,
        *,
        referencia_id: str,
        cliente_nombre: str,
        telefono: str,
        fecha_hora_legible: str,
        personas: int,
        mesa_numero: Optional[int],
        restaurante: str = "RestoVoice Bistro",
    ) -> dict:
        mesa_txt = f"Mesa {mesa_numero}" if mesa_numero else "asignación preferente"
        mensaje = (
            f"Hola {cliente_nombre}, tu reservación {referencia_id} en {restaurante} está CONFIRMADA. "
            f"Fecha/hora: {fecha_hora_legible} · {personas} personas · {mesa_txt}. ¡Te esperamos!"
        )
        return self.dispatch_and_record(
            telefono=telefono,
            evento="reservacion_confirmada",
            referencia_id=referencia_id,
            mensaje=mensaje,
        )

    def send_reservation_reminder(
        self,
        *,
        referencia_id: str,
        cliente_nombre: str,
        telefono: str,
        fecha_hora_legible: str,
        personas: int,
        mesa_numero: Optional[int],
        restaurante: str = "RestoVoice Bistro",
    ) -> dict:
        mesa_txt = f"Mesa {mesa_numero}" if mesa_numero else "tu mesa reservada"
        mensaje = (
            f"Recordatorio {restaurante}: Hola {cliente_nombre}, te esperamos en ~1 hora ({fecha_hora_legible}) "
            f"para tu reservación {referencia_id} de {personas} personas en {mesa_txt}. "
            "Si necesitas cambiar o cancelar, llámanos en cualquier momento."
        )
        return self.dispatch_and_record(
            telefono=telefono,
            evento="reservacion_recordatorio",
            referencia_id=referencia_id,
            mensaje=mensaje,
            prefer_whatsapp=False,
        )

    def send_reservation_cancellation(
        self,
        *,
        referencia_id: str,
        cliente_nombre: str,
        telefono: str,
        restaurante: str = "RestoVoice Bistro",
    ) -> dict:
        mensaje = (
            f"Hola {cliente_nombre}, confirmamos la CANCELACIÓN de tu reservación {referencia_id} en {restaurante}. "
            "Cuando gustes reagendar, llámanos y con gusto te atendemos."
        )
        return self.dispatch_and_record(
            telefono=telefono,
            evento="reservacion_cancelada",
            referencia_id=referencia_id,
            mensaje=mensaje,
        )

    def send_order_confirmation(
        self,
        *,
        folio: str,
        cliente_nombre: str,
        telefono: str,
        tipo: str,
        resumen_items: str,
        total: float,
        restaurante: str = "RestoVoice Bistro",
        tracking_url: Optional[str] = None,
    ) -> dict:
        modalidad = "para recoger en barra" if tipo == "recoger" else ("a domicilio" if tipo == "domicilio" else "en mesa")
        link = tracking_url or self.build_tracking_url(folio)
        mensaje = (
            f"¡Gracias {cliente_nombre}! Tu pedido {folio} ({modalidad}) en {restaurante} ya está en cocina: "
            f"{resumen_items}. Total: ${total:.2f} MXN. Sigue tu pedido en vivo: {link}"
        )
        return self.dispatch_and_record(
            telefono=telefono,
            evento="orden_creada",
            referencia_id=folio,
            mensaje=mensaje,
        )

    def send_order_status_update(
        self,
        *,
        folio: str,
        cliente_nombre: str,
        telefono: str,
        estado: str,
        tipo: str,
        restaurante: str = "RestoVoice Bistro",
        motivo: Optional[str] = None,
        tracking_url: Optional[str] = None,
    ) -> dict:
        entrega_txt = "recoger en barra" if tipo == "recoger" else ("entrega a domicilio" if tipo == "domicilio" else "servir en tu mesa")
        link = tracking_url or self.build_tracking_url(folio)
        if estado == "preparando":
            mensaje = (
                f"Hola {cliente_nombre}, tu pedido {folio} en {restaurante} ya está EN PREPARACIÓN en cocina. "
                f"Seguimiento en vivo: {link}"
            )
            evento = "orden_preparando"
        elif estado == "lista":
            mensaje = (
                f"¡Buenas noticias {cliente_nombre}! Tu pedido {folio} en {restaurante} ya está LISTO para {entrega_txt}. "
                f"Detalle: {link}"
            )
            evento = "orden_lista"
        elif estado == "entregada":
            mensaje = (
                f"¡Gracias por tu compra {cliente_nombre}! Tu pedido {folio} en {restaurante} fue ENTREGADO. ¡Buen provecho!"
            )
            evento = "orden_entregada"
        elif estado == "cancelada":
            motivo_txt = f" ({motivo})" if motivo else ""
            mensaje = (
                f"Hola {cliente_nombre}, tu pedido {folio} en {restaurante} ha sido CANCELADO{motivo_txt}. "
                "Si necesitas ayuda, contáctanos."
            )
            evento = "orden_cancelada"
        elif estado == "modificada":
            mensaje = (
                f"Hola {cliente_nombre}, actualizamos tu pedido {folio} en {restaurante}. "
                f"Revisa el nuevo detalle y total en vivo: {link}"
            )
            evento = "orden_modificada"
        else:
            mensaje = f"Actualización de tu pedido {folio} en {restaurante}: estado {estado}. {link}"
            evento = f"orden_{estado}"

        return self.dispatch_and_record(
            telefono=telefono,
            evento=evento,
            referencia_id=folio,
            mensaje=mensaje,
        )


notification_service = NotificationService()
