"""
Envía el correo de "restablecer contraseña" de una solicitud creada por el backend
(POST /api/auth/forgot-password). Lo lanza el backend a través de GitHub Actions
(.github/workflows/recuperar-contrasena.yml), porque Render gratuito bloquea el SMTP.

Genera aquí el token del enlace, guarda en la base de datos solo su hash SHA-256 con una caducidad
de 30 minutos y envía el enlace por Gmail. El token nunca se imprime: los registros de Actions son
públicos en un repositorio público.

Variables de entorno:
    DATABASE_URL, GMAIL_USER, GMAIL_APP_PASSWORD   (las mismas que los recordatorios)
    APP_BASE_URL   dirección de la web, p. ej. https://taskai-62j.pages.dev

Uso:
    python automation/enviar_recuperacion.py --solicitud 12
    python automation/enviar_recuperacion.py --solicitud 12 --dry-run   # no envía ni guarda; vista previa
"""
import argparse
import hashlib
import html
import os
import secrets
import smtplib
import sys
import tempfile
from email.message import EmailMessage
from pathlib import Path

import psycopg2

from enviar_recordatorios import enmascarar

MINUTOS_VALIDEZ = 30
# Una solicitud que GitHub tarde más de esto en atender ya no se envía: el usuario habrá pedido otra.
MINUTOS_MAX_ESPERA = 15

# Todas las fechas de password_resets están en UTC sin zona, como datetime.utcnow() del backend.
SQL_RESERVAR = f"""
SELECT r.id, u.email,
       COALESCE(NULLIF(TRIM(u.full_name), ''), split_part(u.email, '@', 1)) AS nombre
FROM password_resets r
JOIN users u ON u.id = r.user_id
WHERE r.id = %(id)s
  AND r.token_hash IS NULL
  AND r.used_at IS NULL
  AND r.created_at > (NOW() AT TIME ZONE 'UTC') - INTERVAL '{MINUTOS_MAX_ESPERA} minutes'
FOR UPDATE OF r
"""

SQL_GUARDAR = f"""
UPDATE password_resets
SET token_hash = %(hash)s,
    expires_at = (NOW() AT TIME ZONE 'UTC') + INTERVAL '{MINUTOS_VALIDEZ} minutes'
WHERE id = %(id)s
"""


def generar_token() -> tuple[str, str]:
    """(token para el enlace, hash SHA-256 que se guarda). Igual que recuperacion.hash_token del backend."""
    token = secrets.token_urlsafe(32)
    return token, hashlib.sha256(token.encode("utf-8")).hexdigest()


def enlace(base: str, token: str) -> str:
    return f"{base.rstrip('/')}/restablecer?token={token}"


def renderizar_html(nombre: str, url: str) -> str:
    e = html.escape
    return f"""\
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f5f9;padding:24px 12px;font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif;">
  <tr><td align="center">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:14px;overflow:hidden;box-shadow:0 4px 18px rgba(15,23,42,0.08);">
      <tr><td style="background:#0b0f19;padding:20px 28px;">
        <span style="font-size:20px;font-weight:800;color:#f8fafc;">🚀 <span style="color:#60a5fa;">TaskAI</span></span>
      </td></tr>
      <tr><td style="padding:28px 28px 8px;color:#0f172a;">
        <p style="margin:0 0 6px;font-size:16px;">Hola {e(nombre)},</p>
        <p style="margin:0 0 20px;font-size:16px;color:#334155;">Recibimos una solicitud para restablecer la contraseña de tu cuenta. Pulsa el botón para elegir una nueva:</p>
        <p style="margin:0 0 20px;">
          <a href="{e(url, quote=True)}" style="display:inline-block;padding:12px 22px;background:#2563eb;color:#ffffff;text-decoration:none;font-weight:700;border-radius:8px;">Crear contraseña nueva</a>
        </p>
        <p style="margin:0 0 8px;font-size:14px;color:#475569;">El enlace sirve una sola vez y caduca en {MINUTOS_VALIDEZ} minutos.</p>
      </td></tr>
      <tr><td style="padding:16px 28px 24px;font-size:12px;color:#94a3b8;border-top:1px solid #f1f5f9;">
        Si no fuiste tú, ignora este correo: tu contraseña actual sigue funcionando y nadie puede cambiarla sin este enlace.
      </td></tr>
    </table>
  </td></tr>
</table>"""


def renderizar_texto(nombre: str, url: str) -> str:
    return "\n".join([
        f"Hola {nombre},", "",
        "Recibimos una solicitud para restablecer la contraseña de tu cuenta de TaskAI.",
        "Abre este enlace para elegir una nueva:", "", url, "",
        f"El enlace sirve una sola vez y caduca en {MINUTOS_VALIDEZ} minutos.", "",
        "Si no fuiste tú, ignora este correo: tu contraseña actual sigue funcionando.",
    ])


def construir_mensaje(remitente: str, destinatario: str, nombre: str, url: str) -> EmailMessage:
    msg = EmailMessage()
    msg["From"] = f"TaskAI <{remitente}>"
    msg["To"] = destinatario
    msg["Subject"] = "🔑 Restablece tu contraseña de TaskAI"
    msg.set_content(renderizar_texto(nombre, url))
    msg.add_alternative(renderizar_html(nombre, url), subtype="html")
    return msg


def main() -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--solicitud", type=int, required=True, help="id de la fila en password_resets")
    p.add_argument("--dry-run", action="store_true", help="no envía ni guarda: escribe una vista previa")
    args = p.parse_args()

    base = os.getenv("APP_BASE_URL") or "http://localhost:4200"
    conn = psycopg2.connect(os.environ["DATABASE_URL"])
    try:
        with conn.cursor() as cur:
            # FOR UPDATE: si GitHub lanzara el flujo dos veces, la segunda espera y ya no encuentra la
            # solicitud libre (token_hash ya no es NULL): nunca se envían dos enlaces.
            cur.execute(SQL_RESERVAR, {"id": args.solicitud})
            fila = cur.fetchone()
            if not fila:
                print(f"Solicitud {args.solicitud}: no existe, ya se atendió o es demasiado antigua. Nada que enviar.")
                return 0
            _, correo, nombre = fila
            token, token_hash = generar_token()
            cur.execute(SQL_GUARDAR, {"hash": token_hash, "id": args.solicitud})

        url = enlace(base, token)
        if args.dry_run:
            conn.rollback()
            vista = Path(tempfile.mkdtemp(prefix="taskai_recuperacion_")) / "correo.html"
            vista.write_text(renderizar_html(nombre, url), encoding="utf-8")
            print(f"[SIMULACIÓN] Para {enmascarar(correo)}. Vista previa (contiene el enlace): {vista}")
            return 0

        usuario, clave = os.environ["GMAIL_USER"], os.environ["GMAIL_APP_PASSWORD"].replace(" ", "")
        try:
            with smtplib.SMTP_SSL("smtp.gmail.com", 465, timeout=30) as smtp:
                smtp.login(usuario, clave)
                smtp.send_message(construir_mensaje(usuario, correo, nombre, url))
        except (smtplib.SMTPException, OSError) as exc:
            conn.rollback()  # sin guardar el hash: el usuario puede pedir otro enlace
            print(f"ERROR enviando a {enmascarar(correo)} (solicitud {args.solicitud}): {type(exc).__name__}")
            return 1
        conn.commit()
        print(f"Enlace enviado a {enmascarar(correo)} (solicitud {args.solicitud}), válido {MINUTOS_VALIDEZ} min.")
        return 0
    finally:
        conn.close()


if __name__ == "__main__":
    sys.exit(main())
