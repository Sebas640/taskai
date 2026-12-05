"""Recuperación de contraseña: reglas y aviso a GitHub Actions para que envíe el correo.

Render (plan gratuito) bloquea los puertos SMTP, así que el backend no puede enviar correos. En su
lugar registra la solicitud y lanza el flujo .github/workflows/recuperar-contrasena.yml, que genera
el enlace y lo envía con Gmail (automation/enviar_recuperacion.py).
"""
import hashlib
import json
import os
import urllib.error
import urllib.request
from datetime import datetime, timedelta

from sqlalchemy.orm import Session

import database

# Límite de solicitudes por usuario, para que nadie pueda inundar de correos a otra persona.
ESPERA_ENTRE_SOLICITUDES = timedelta(minutes=2)
MAX_SOLICITUDES_POR_DIA = 5
LONGITUD_MINIMA_CONTRASENA = 8

MENSAJE_SOLICITUD = ("Si el correo está registrado, en uno o dos minutos te llegará un enlace para "
                     "crear una contraseña nueva. Revisa también la carpeta de spam.")
MENSAJE_ENLACE_INVALIDO = "El enlace no es válido o ha caducado. Solicita uno nuevo."

WORKFLOW = "recuperar-contrasena.yml"


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def puede_solicitar(db: Session, user_id: int, ahora: datetime) -> bool:
    """False si el usuario pidió otro enlace hace muy poco o ya agotó los del día."""
    recientes = (db.query(database.PasswordReset)
                 .filter(database.PasswordReset.user_id == user_id,
                         database.PasswordReset.created_at > ahora - timedelta(days=1))
                 .all())
    if len(recientes) >= MAX_SOLICITUDES_POR_DIA:
        return False
    return all(r.created_at <= ahora - ESPERA_ENTRE_SOLICITUDES for r in recientes)


def buscar_solicitud_valida(db: Session, token: str, ahora: datetime):
    """La solicitud cuyo enlace es este token, si sigue vigente y sin usar; si no, None."""
    if not token or len(token) > 200:
        return None
    return (db.query(database.PasswordReset)
            .filter(database.PasswordReset.token_hash == hash_token(token),
                    database.PasswordReset.used_at.is_(None),
                    database.PasswordReset.expires_at > ahora)
            .first())


def lanzar_envio(solicitud_id: int) -> None:
    """Pide a GitHub Actions que envíe el correo de la solicitud. Se ejecuta en segundo plano.

    Necesita GITHUB_DISPATCH_TOKEN (token fine-grained con permiso Actions: lectura y escritura solo
    sobre el repositorio) y GITHUB_REPO ("usuario/repositorio"). Nunca lanza excepciones: un fallo
    aquí no debe notarse en la respuesta (revelaría si el correo existe); queda en el log.
    """
    token, repo = os.getenv("GITHUB_DISPATCH_TOKEN"), os.getenv("GITHUB_REPO")
    if not token or not repo:
        print(f"=== [RECUPERACIÓN] Sin GITHUB_DISPATCH_TOKEN/GITHUB_REPO: solicitud {solicitud_id} sin enviar ===", flush=True)
        return
    peticion = urllib.request.Request(
        f"https://api.github.com/repos/{repo}/actions/workflows/{WORKFLOW}/dispatches",
        data=json.dumps({"ref": "main", "inputs": {"solicitud_id": str(solicitud_id)}}).encode(),
        method="POST",
        headers={"Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json",
                 "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "TaskAI-backend"})
    try:
        with urllib.request.urlopen(peticion, timeout=15) as r:
            print(f"=== [RECUPERACIÓN] Solicitud {solicitud_id} enviada a GitHub ({r.status}) ===", flush=True)
    except urllib.error.HTTPError as e:  # 401: token inválido o caducado; 404: sin permiso o repo erróneo
        print(f"=== [RECUPERACIÓN] GitHub rechazó el aviso (solicitud {solicitud_id}): HTTP {e.code} ===", flush=True)
    except Exception as e:  # red, tiempo de espera…: nunca debe propagarse
        print(f"=== [RECUPERACIÓN] ERROR al avisar a GitHub (solicitud {solicitud_id}): {type(e).__name__} ===", flush=True)
