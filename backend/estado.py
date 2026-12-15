"""Estado pequeño de la aplicación en la tabla app_state (clave → valor) y cuotas diarias.

Lo usan la cuenta demo (cuándo se reinició, cuántas veces usó la IA) y el límite diario de consejos
regenerados por usuario. Las cuotas se cuentan por día de Bogotá: el valor es "AAAA-MM-DD:usos".
"""
from datetime import date
from typing import Optional

from sqlalchemy.orm import Session

import database


def leer(db: Session, clave: str) -> Optional[str]:
    fila = db.get(database.AppState, clave)
    return fila.value if fila else None


def guardar(db: Session, clave: str, valor: str) -> None:
    """Deja el valor en la sesión; el commit lo hace quien llama."""
    fila = db.get(database.AppState, clave)
    if fila:
        fila.value = valor
    else:
        db.add(database.AppState(key=clave, value=valor))


def consumir_cuota(db: Session, clave: str, limite: int, hoy: date) -> bool:
    """Gasta un uso de la cuota diaria `clave`. False (sin gastar nada) si ya se agotó hoy."""
    fecha, _, usos = (leer(db, clave) or "").partition(":")
    usos = int(usos) if fecha == hoy.isoformat() and usos.isdigit() else 0
    if usos >= limite:
        return False
    guardar(db, clave, f"{hoy.isoformat()}:{usos + 1}")
    db.commit()
    return True
