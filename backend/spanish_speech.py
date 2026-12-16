"""
Motor determinístico de pronunciación en español de México y horarios locales para RestoVoice Vapi.ai.

Convierte precios (con regla natural de pesos/centavos y "pesos mexicanos" en totales),
números, porcentajes, folios, gramajes (300g -> trescientos gramos), piezas (3 pzas -> tres piezas),
horarios (12:30 - 22:30), teléfonos y mensajes de error a texto 100% hablado en español
para blindar la síntesis TTS (Cartesia / ElevenLabs) contra lecturas en inglés o "dólares".
"""

from __future__ import annotations

from datetime import datetime, time, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP
import re
from typing import Any, Optional

try:
    from zoneinfo import ZoneInfo
except Exception:  # pragma: no cover
    ZoneInfo = None  # type: ignore[assignment]


_UNIDADES = [
    "cero",
    "uno",
    "dos",
    "tres",
    "cuatro",
    "cinco",
    "seis",
    "siete",
    "ocho",
    "nueve",
    "diez",
    "once",
    "doce",
    "trece",
    "catorce",
    "quince",
    "dieciséis",
    "diecisiete",
    "dieciocho",
    "diecinueve",
    "veinte",
    "veintiuno",
    "veintidós",
    "veintitrés",
    "veinticuatro",
    "veinticinco",
    "veintiséis",
    "veintisiete",
    "veintiocho",
    "veintinueve",
]

_DECENAS = {
    30: "treinta",
    40: "cuarenta",
    50: "cincuenta",
    60: "sesenta",
    70: "setenta",
    80: "ochenta",
    90: "noventa",
}

_CENTENAS = {
    1: "ciento",
    2: "doscientos",
    3: "trescientos",
    4: "cuatrocientos",
    5: "quinientos",
    6: "seiscientos",
    7: "setecientos",
    8: "ochocientos",
    9: "novecientos",
}

_CENTENAS_FEM = {
    1: "ciento",
    2: "doscientas",
    3: "trescientas",
    4: "cuatrocientas",
    5: "quinientas",
    6: "seiscientas",
    7: "setecientas",
    8: "ochocientas",
    9: "novecientas",
}

_DIAS_ES = [
    "lunes",
    "martes",
    "miercoles",
    "jueves",
    "viernes",
    "sabado",
    "domingo",
]

_DIAS_LABEL = {
    "lunes": "lunes",
    "martes": "martes",
    "miercoles": "miércoles",
    "jueves": "jueves",
    "viernes": "viernes",
    "sabado": "sábado",
    "domingo": "domingo",
}

# Fallback fijo de offsets estándar para México cuando tzdata no está instalado en Windows
_MX_TZ_FALLBACK_OFFSETS: dict[str, int] = {
    "America/Hermosillo": -7,
    "America/Mazatlan": -7,
    "America/Chihuahua": -6,
    "America/Mexico_City": -6,
    "America/Monterrey": -6,
    "America/Merida": -6,
    "America/Cancun": -5,
    "America/Tijuana": -8,
    "America/Ciudad_Juarez": -7,
}


def get_mexico_tz(tz_name: str = "America/Hermosillo"):
    """Resuelve ZoneInfo o fallback seguro de offset fijo para zonas horarias de México."""
    clean = (tz_name or "America/Hermosillo").strip()
    if ZoneInfo is not None:
        try:
            return ZoneInfo(clean)
        except Exception:
            pass
    offset_hours = _MX_TZ_FALLBACK_OFFSETS.get(clean, -7)
    return timezone(timedelta(hours=offset_hours))


def int_to_spanish(n: int, *, apocope: bool = False, feminine: bool = False) -> str:
    """Convierte un entero en español natural (0 hasta millones)."""
    if n < 0:
        return f"menos {int_to_spanish(abs(n), apocope=apocope, feminine=feminine)}"
    if n == 0:
        return "cero"
    if n < 30:
        if n == 1:
            if feminine:
                return "una"
            return "un" if apocope else "uno"
        if n == 21:
            if feminine:
                return "veintiuna"
            return "veintiún" if apocope else "veintiuno"
        return _UNIDADES[n]
    if n < 100:
        dec = (n // 10) * 10
        uni = n % 10
        if uni == 0:
            return _DECENAS[dec]
        if uni == 1:
            u_str = "una" if feminine else ("un" if apocope else "uno")
        else:
            u_str = _UNIDADES[uni]
        return f"{_DECENAS[dec]} y {u_str}"
    if n == 100:
        return "cien"
    if n < 1000:
        cen = n // 100
        rem = n % 100
        cen_str = (_CENTENAS_FEM if feminine else _CENTENAS)[cen]
        if rem == 0:
            return cen_str
        return f"{cen_str} {int_to_spanish(rem, apocope=apocope, feminine=feminine)}"
    if n < 1_000_000:
        miles = n // 1000
        rem = n % 1000
        if miles == 1:
            m_str = "mil"
        else:
            m_str = f"{int_to_spanish(miles, apocope=True, feminine=feminine)} mil"
        if rem == 0:
            return m_str
        return f"{m_str} {int_to_spanish(rem, apocope=apocope, feminine=feminine)}"
    millones = n // 1_000_000
    rem = n % 1_000_000
    if millones == 1:
        mm_str = "un millón"
    else:
        mm_str = f"{int_to_spanish(millones, apocope=True)} millones"
    if rem == 0:
        return mm_str
    return f"{mm_str} {int_to_spanish(rem, apocope=apocope, feminine=feminine)}"


def price_to_spanish(amount: float | Decimal | int, *, include_mxn: bool = False) -> str:
    """
    Convierte un monto numérico a español de México:
    - include_mxn=False (precios unitarios/menú): "doscientos quince pesos"
    - include_mxn=True  (total final):            "doscientos quince pesos mexicanos"
    - con centavos > 0:                           "setecientos treinta y seis pesos mexicanos con sesenta centavos"
    """
    val = Decimal(str(amount or 0)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    neg = val < 0
    val = abs(val)
    pesos = int(val)
    centavos = int((val - Decimal(pesos)) * 100)

    if pesos == 1:
        peso_word = "peso mexicano" if include_mxn else "peso"
        pesos_str = f"un {peso_word}"
    else:
        peso_word = "pesos mexicanos" if include_mxn else "pesos"
        pesos_str = f"{int_to_spanish(pesos, apocope=True)} {peso_word}"

    if centavos > 0:
        cent_word = "centavo" if centavos == 1 else "centavos"
        cent_str = f"{int_to_spanish(centavos, apocope=True)} {cent_word}"
        result = f"{pesos_str} con {cent_str}"
    else:
        result = pesos_str

    return f"menos {result}" if neg else result


def percent_to_spanish(value: float | Decimal | int) -> str:
    val = Decimal(str(value or 0)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    entero = int(val)
    dec = int((val - Decimal(entero)) * 100)
    if dec == 0:
        return f"{int_to_spanish(entero)} por ciento"
    return f"{int_to_spanish(entero)} punto {int_to_spanish(dec)} por ciento"


def folio_to_spanish(folio: Optional[str]) -> str:
    if not folio:
        return ""
    raw = folio.strip().upper()
    m = re.match(r"^(ORD|RES|CORTE)[-\s#]*(\d+)$", raw)
    if m:
        prefix, num_s = m.group(1), m.group(2)
        num_words = int_to_spanish(int(num_s))
        if prefix == "ORD":
            return f"orden {num_words}"
        if prefix == "RES":
            return f"reservación {num_words}"
        return f"corte {num_words}"
    m2 = re.search(r"(\d+)", raw)
    if m2:
        return f"orden {int_to_spanish(int(m2.group(1)))}"
    return raw.lower()


def time_to_spanish(hour: int, minute: int = 0) -> str:
    """Convierte hora 24h a español hablado natural de México (ej. 20:00 -> ocho de la noche)."""
    h = hour % 24
    if h == 0:
        h12 = 12
        periodo = "de la madrugada"
    elif 1 <= h < 6:
        h12 = h
        periodo = "de la madrugada"
    elif 6 <= h < 12:
        h12 = h
        periodo = "de la mañana"
    elif h == 12:
        h12 = 12
        periodo = "del mediodía" if minute == 0 else "de la tarde"
    elif 13 <= h < 19:
        h12 = h - 12
        periodo = "de la tarde"
    else:
        h12 = h - 12
        periodo = "de la noche"

    h_word = "una" if h12 == 1 else int_to_spanish(h12, feminine=True)
    if minute == 0:
        return f"{h_word} {periodo}"
    if minute == 15:
        return f"{h_word} y cuarto {periodo}"
    if minute == 30:
        return f"{h_word} y media {periodo}"
    if minute == 45:
        return f"{h_word} cuarenta y cinco {periodo}"
    if minute < 10:
        return f"{h_word} con {int_to_spanish(minute)} minutos {periodo}"
    return f"{h_word} {int_to_spanish(minute)} {periodo}"


def schedule_range_to_spanish(range_str: str) -> str:
    """Convierte '12:30 - 22:30' a 'de doce y media de la tarde a diez y media de la noche'."""
    if not range_str:
        return "cerrado"
    clean = range_str.strip()
    if "cerrado" in clean.lower():
        return "cerrado"
    m = re.match(r"^(\d{1,2}):(\d{2})\s*[-a–]\s*(\d{1,2}):(\d{2})$", clean)
    if not m:
        return normalize_text_for_speech(clean)
    h1, m1, h2, m2 = int(m.group(1)), int(m.group(2)), int(m.group(3)), int(m.group(4))
    return f"de {time_to_spanish(h1, m1)} a {time_to_spanish(h2, m2)}"


def phone_to_spanish(phone: Optional[str]) -> str:
    """Convierte un número telefónico a grupos hablados en español (estilo México en pares)."""
    digits = re.sub(r"\D", "", phone or "")
    if not digits:
        return ""
    # Tomar últimos 10 dígitos locales de México si viene con lada +52
    local = digits[-10:] if len(digits) >= 10 else digits
    chunks: list[str] = []
    i = 0
    while i < len(local):
        pair = local[i : i + 2]
        if len(pair) == 2:
            if pair == "00":
                chunks.append("cero cero")
            elif pair[0] == "0":
                chunks.append(f"cero {int_to_spanish(int(pair[1]))}")
            else:
                chunks.append(int_to_spanish(int(pair)))
        else:
            chunks.append(int_to_spanish(int(pair)))
        i += 2
    return ", ".join(chunks)


def minutes_range_to_spanish(min_lo: int, min_hi: int) -> str:
    if min_lo == min_hi:
        return f"alrededor de {int_to_spanish(min_lo)} minutos"
    return f"entre {int_to_spanish(min_lo)} y {int_to_spanish(min_hi)} minutos"


def normalize_text_for_speech(text: Optional[str], *, include_mxn_for_prices: bool = False) -> str:
    """
    Reemplaza patrones numéricos, moneda ($/MXN), gramajes (300g), piezas (3 pzas),
    folios (ORD-104), porcentajes (10%) y horas (20:00) dentro de una cadena libre.
    """
    if not text:
        return ""
    s = str(text)

    # 1. Precios explícitos: "$215.00 MXN", "$215", "$1,250.50 MXN"
    def _repl_price(m: re.Match[str]) -> str:
        num_clean = m.group(1).replace(",", "")
        has_mxn = bool(m.group(2))
        try:
            return price_to_spanish(Decimal(num_clean), include_mxn=has_mxn or include_mxn_for_prices)
        except Exception:
            return m.group(0)

    s = re.sub(r"\$\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)\s*(MXN|mxn)?", _repl_price, s)

    # 2. Folios: ORD-104, RES-12
    s = re.sub(
        r"\b(ORD|RES|CORTE)[-\s#]*(\d+)\b",
        lambda m: folio_to_spanish(f"{m.group(1)}-{m.group(2)}"),
        s,
        flags=re.IGNORECASE,
    )

    # 3. Rangos horarios: 12:30 - 22:30
    s = re.sub(
        r"\b(\d{1,2}:\d{2})\s*[-–]\s*(\d{1,2}:\d{2})\b",
        lambda m: schedule_range_to_spanish(f"{m.group(1)} - {m.group(2)}"),
        s,
    )

    # 4. Horas sueltas: 20:30
    s = re.sub(
        r"\b([01]?\d|2[0-3]):([0-5]\d)\b",
        lambda m: time_to_spanish(int(m.group(1)), int(m.group(2))),
        s,
    )

    # 5. Porcentajes: 16%, 10%
    s = re.sub(
        r"\b(\d+(?:\.\d+)?)\s*%",
        lambda m: percent_to_spanish(m.group(1)),
        s,
    )

    # 6. Gramajes / mililitros / litros / kilos: 300g, 400 g, 355ml, 1kg
    def _repl_unit(m: re.Match[str]) -> str:
        qty = int(m.group(1))
        unit = m.group(2).lower()
        if unit in ("g", "gr", "grs"):
            u_word = "gramo" if qty == 1 else "gramos"
            return f"de {int_to_spanish(qty, apocope=True)} {u_word}"
        if unit in ("kg", "kilo", "kilos"):
            u_word = "kilo" if qty == 1 else "kilos"
            return f"de {int_to_spanish(qty, apocope=True)} {u_word}"
        if unit in ("ml",):
            u_word = "mililitro" if qty == 1 else "mililitros"
            return f"de {int_to_spanish(qty, apocope=True)} {u_word}"
        if unit in ("l", "lt", "lts"):
            u_word = "litro" if qty == 1 else "litros"
            return f"de {int_to_spanish(qty, apocope=True)} {u_word}"
        if unit in ("pza", "pzas", "pz", "pzs"):
            u_word = "pieza" if qty == 1 else "piezas"
            return f"{int_to_spanish(qty, feminine=True)} {u_word}"
        return m.group(0)

    # Quitar paréntesis alrededor de "(3 pzas)" -> "con tres piezas"
    s = re.sub(
        r"\(\s*(\d+)\s*(pzas?|pzs?)\s*\)",
        lambda m: f"con {int_to_spanish(int(m.group(1)), feminine=True)} {'pieza' if int(m.group(1)) == 1 else 'piezas'}",
        s,
        flags=re.IGNORECASE,
    )
    s = re.sub(
        r"\b(\d+)\s*(grs?|g|kg|ml|lts?|pzas?|pzs?)\b",
        _repl_unit,
        s,
        flags=re.IGNORECASE,
    )

    # 7. Abreviaturas de moneda o términos sueltos
    s = re.sub(r"\(\s*MXN\s*\)", "en pesos mexicanos", s, flags=re.IGNORECASE)
    s = re.sub(r"\bMXN\b", "pesos mexicanos", s, flags=re.IGNORECASE)

    # Limpiar espacios dobles
    s = re.sub(r"\s{2,}", " ", s).strip()
    return s


def _parse_hhmm(hhmm: str) -> Optional[time]:
    m = re.match(r"^(\d{1,2}):(\d{2})$", hhmm.strip())
    if not m:
        return None
    h, mn = int(m.group(1)), int(m.group(2))
    if not (0 <= h <= 23 and 0 <= mn <= 59):
        return None
    return time(hour=h, minute=mn)


def _is_within_schedule_range(now_t: time, range_str: str) -> tuple[bool, Optional[time], Optional[time]]:
    """Evalúa si now_t está dentro de 'HH:MM - HH:MM', soportando cierre después de medianoche."""
    if not range_str or "cerrado" in range_str.lower():
        return False, None, None
    m = re.match(r"^(\d{1,2}:\d{2})\s*[-–]\s*(\d{1,2}:\d{2})$", range_str.strip())
    if not m:
        return True, None, None
    t_open = _parse_hhmm(m.group(1))
    t_close = _parse_hhmm(m.group(2))
    if not t_open or not t_close:
        return True, None, None
    if t_open <= t_close:
        return (t_open <= now_t <= t_close), t_open, t_close
    # Cruza medianoche (ej. 12:30 - 00:30)
    return (now_t >= t_open or now_t <= t_close), t_open, t_close


def get_local_restaurant_status(
    horarios_por_dia: dict[str, str],
    zona_horaria: str = "America/Hermosillo",
    now_utc: Optional[datetime] = None,
) -> dict[str, Any]:
    """Calcula saludo dinámico, hora local hablada y si el restaurante está abierto ahora."""
    tz = get_mexico_tz(zona_horaria)
    utc_dt = now_utc or datetime.now(timezone.utc)
    if utc_dt.tzinfo is None:
        utc_dt = utc_dt.replace(tzinfo=timezone.utc)
    local_dt = utc_dt.astimezone(tz)
    h = local_dt.hour

    if 5 <= h < 12:
        saludo = "Buenos días"
    elif 12 <= h < 19:
        saludo = "Buenas tardes"
    else:
        saludo = "Buenas noches"

    day_idx = local_dt.weekday()
    day_key = _DIAS_ES[day_idx]
    prev_day_key = _DIAS_ES[(day_idx - 1) % 7]

    today_range = horarios_por_dia.get(day_key, "")
    prev_range = horarios_por_dia.get(prev_day_key, "")

    abierto_hoy, t_open, _ = _is_within_schedule_range(local_dt.time(), today_range)

    # Revisar si todavía estamos en el horario post-medianoche del día anterior (ej. sábado 00:15 por viernes 12:30 - 00:30)
    abierto_madrugada_ayer = False
    if not abierto_hoy and prev_range:
        m_prev = re.match(r"^(\d{1,2}:\d{2})\s*[-–]\s*(\d{1,2}:\d{2})$", prev_range.strip())
        if m_prev:
            po = _parse_hhmm(m_prev.group(1))
            pc = _parse_hhmm(m_prev.group(2))
            if po and pc and pc < po and local_dt.time() <= pc:
                abierto_madrugada_ayer = True

    abierto = abierto_hoy or abierto_madrugada_ayer

    proxima_apertura = None
    if not abierto:
        if t_open and local_dt.time() < t_open:
            proxima_apertura = f"hoy {_DIAS_LABEL[day_key]} a las {time_to_spanish(t_open.hour, t_open.minute)}"
        else:
            for offset in range(1, 8):
                next_key = _DIAS_ES[(day_idx + offset) % 7]
                nr = horarios_por_dia.get(next_key, "")
                m_nr = re.match(r"^(\d{1,2}:\d{2})\s*[-–]\s*(\d{1,2}:\d{2})$", nr.strip())
                if m_nr:
                    no = _parse_hhmm(m_nr.group(1))
                    if no:
                        dia_txt = "mañana" if offset == 1 else f"el {_DIAS_LABEL[next_key]}"
                        proxima_apertura = f"{dia_txt} a las {time_to_spanish(no.hour, no.minute)}"
                        break

    horarios_hablados = {
        _DIAS_LABEL.get(k, k): schedule_range_to_spanish(v)
        for k, v in (horarios_por_dia or {}).items()
    }

    return {
        "zona_horaria": zona_horaria,
        "dia_semana": _DIAS_LABEL[day_key],
        "hora_local": local_dt.strftime("%H:%M"),
        "hora_local_hablada": time_to_spanish(local_dt.hour, local_dt.minute),
        "saludo_dinamico": saludo,
        "abierto_ahora": abierto,
        "horario_hoy": today_range or "Cerrado",
        "horario_hoy_hablado": schedule_range_to_spanish(today_range),
        "proxima_apertura_hablada": proxima_apertura,
        "horarios_hablados": horarios_hablados,
    }
