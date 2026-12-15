"""Tareas recurrentes: detección en el texto, primera fecha y siguiente repetición.

Como las fechas (date_resolver.py), la repetición se decide con reglas en Python, no con la IA.
Al completar una tarea recurrente se crea la siguiente (main.toggle_task_status) y la completada deja
de ser recurrente: la serie continúa en la tarea nueva, así desmarcar y volver a marcar no duplica.
"""
import re
from datetime import date, timedelta
from typing import Optional

from date_resolver import WEEKDAYS, _add_months, _next_weekday, normalize

RECURRENCIAS = ("diaria", "semanal", "mensual")

_DIAS = "|".join(WEEKDAYS)  # lunes … domingo, sin tildes (normalize)
_SEMANAL_DIA = re.compile(rf"\b(?:todos los|todas las|cada)\s+({_DIAS})s?\b")
_SEMANAL = re.compile(r"\b(?:cada semana|todas las semanas|semanalmente)\b")
_DIARIA = re.compile(r"\b(?:todos los dias|cada dia|diariamente|a diario)\b")
_MENSUAL_DIA = re.compile(r"\b(?:el\s+)?(\d{1,2})\s+de\s+cada\s+mes\b")
_MENSUAL = re.compile(r"\b(?:cada mes|todos los meses|mensualmente)\b")


def detectar(texto: str) -> Optional[str]:
    """'diaria', 'semanal' o 'mensual' si el texto describe una repetición; si no, None."""
    t = normalize(texto)
    if _DIARIA.search(t):
        return "diaria"
    if _SEMANAL_DIA.search(t) or _SEMANAL.search(t):
        return "semanal"
    if _MENSUAL_DIA.search(t) or _MENSUAL.search(t):
        return "mensual"
    return None


def primera_fecha(texto: str, recurrencia: str, hoy: date) -> Optional[date]:
    """Primera repetición cuando el texto la concreta ("todos los lunes", "el 5 de cada mes").

    Incluye hoy: "todos los lunes", dicho un lunes, empieza hoy. None si el texto no concreta el día
    (entonces vale la fecha que resuelva date_resolver o, en su defecto, hoy).
    """
    t = normalize(texto)
    if recurrencia == "diaria":
        return hoy
    if recurrencia == "semanal":
        dia = _SEMANAL_DIA.search(t)
        return _next_weekday(hoy, WEEKDAYS.index(dia.group(1)), include_start=True) if dia else None
    if recurrencia == "mensual":
        m = _MENSUAL_DIA.search(t)
        if m and 1 <= int(m.group(1)) <= 31:
            return _dia_del_mes(int(m.group(1)), desde=hoy)
    return None


def _dia_del_mes(dia: int, desde: date) -> date:
    """Primer día `dia` de mes (o el último del mes, si es más corto) a partir de `desde` incluido."""
    mes = desde.replace(day=1)
    while True:
        candidato = mes.replace(day=min(dia, _ultimo_dia(mes)))
        if candidato >= desde:
            return candidato
        mes = _add_months(mes, 1)


def _ultimo_dia(d: date) -> int:
    return ((d.replace(day=28) + timedelta(days=4)).replace(day=1) - timedelta(days=1)).day


def siguiente(fecha: date, recurrencia: str, hoy: date) -> date:
    """La repetición siguiente a `fecha`, nunca en el pasado (si la tarea iba atrasada, se salta
    las repeticiones ya pasadas). La mensual conserva el día original: 31 ene → 28 feb → 31 mar."""
    k = 1
    while True:
        if recurrencia == "diaria":
            candidata = fecha + timedelta(days=k)
        elif recurrencia == "semanal":
            candidata = fecha + timedelta(weeks=k)
        else:
            candidata = _add_months(fecha, k)
        if candidata > hoy:
            return candidata
        k += 1


def describir(recurrencia: Optional[str]) -> str:
    """Texto para el prompt de Gemini."""
    return {"diaria": "cada día", "semanal": "cada semana", "mensual": "cada mes"}.get(recurrencia or "", "")
