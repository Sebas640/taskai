"""Cuenta de demostración: entrar sin registrarse, con tareas de ejemplo que se reponen solas.

- POST /api/auth/demo da un token de 2 h para el usuario demo (se crea si no existe).
- Al entrar, si el último reinicio fue hace más de REINICIO_TRAS (o la cuenta quedó vacía), se
  borran sus tareas y se cargan las de ejemplo, con fechas relativas a hoy (vencida, hoy, mañana…).
- Límite de LIMITE_IA_DIARIO tareas con Gemini al día, para no gastar la cuota gratuita.
- El correo usa el dominio reservado .invalid (RFC 2606): no puede recibir correo, el registro y la
  recuperación lo rechazan (EmailStr) y los recordatorios lo excluyen. Su contraseña es aleatoria y
  nadie la conoce: solo se entra por /api/auth/demo.
"""
import secrets
from datetime import date, datetime, timedelta

from sqlalchemy.orm import Session

import auth
import database

DEMO_EMAIL = "demo@taskai.invalid"
DEMO_NOMBRE = "Visitante (demo)"
DURACION_SESION = timedelta(hours=2)
REINICIO_TRAS = timedelta(minutes=30)
LIMITE_IA_DIARIO = 15

MENSAJE_LIMITE_IA = ("La cuenta de demostración ya usó sus tareas con IA de hoy. "
                     "Crea tu cuenta gratis para seguir probando.")

_CLAVE_REINICIO = "demo_reiniciada_en"
_CLAVE_USOS_IA = "demo_usos_ia"

# (días desde hoy o None, título, categoría, prioridad, completada, consejo de la IA[, repetición])
TAREAS_EJEMPLO = [
    (-2, "Pagar la factura de internet", "Finanzas", "Alta", False,
     "Págala hoy mismo para evitar recargos y cortes del servicio."),
    (0, "Entregar el informe de ventas del trimestre", "Trabajo", "Alta", False,
     "Revisa primero las cifras clave y deja el formato para el final."),
    (1, "Cita con el dentista a las 4 de la tarde", "Salud", "Media", False,
     "Sal con 15 minutos de margen y lleva tu documento de identidad."),
    (2, "Ir al gimnasio", "Salud", "Media", False,
     "Prepara la ropa la noche anterior: quitar fricción hace que sea más fácil no saltárselo.", "semanal"),
    (4, "Estudiar para el examen de cálculo", "Estudio", "Alta", False,
     "Divide el temario en bloques de 25 minutos y empieza por los ejercicios más difíciles."),
    (9, "Preparar la presentación del proyecto final", "Trabajo", "Media", False,
     "Define primero el mensaje principal; las diapositivas vienen después."),
    (None, "Leer 20 páginas del libro del club de lectura", "Personal", "Baja", False,
     "Léelo antes de dormir: una rutina fija hace que sea más fácil mantener el hábito."),
    (-1, "Comprar los ingredientes para la cena del sábado", "Hogar", "Baja", True,
     "Hacer una lista por secciones del supermercado te ahorrará tiempo."),
]


def es_demo(user) -> bool:
    return user is not None and user.email == DEMO_EMAIL


def _leer(db: Session, clave: str):
    fila = db.get(database.AppState, clave)
    return fila.value if fila else None


def _guardar(db: Session, clave: str, valor: str) -> None:
    fila = db.get(database.AppState, clave)
    if fila:
        fila.value = valor
    else:
        db.add(database.AppState(key=clave, value=valor))


def obtener_usuario(db: Session):
    user = db.query(database.User).filter(database.User.email == DEMO_EMAIL).first()
    if not user:
        user = database.User(email=DEMO_EMAIL, full_name=DEMO_NOMBRE,
                             hashed_password=auth.hash_password(secrets.token_urlsafe(32)))
        db.add(user)
        db.commit()
        db.refresh(user)
    return user


def reiniciar_si_toca(db: Session, user, ahora: datetime, hoy: date) -> bool:
    """Repone las tareas de ejemplo si toca. ahora: UTC sin zona; hoy: fecha de Bogotá."""
    ultimo = _leer(db, _CLAVE_REINICIO)
    tiene_tareas = db.query(database.Task).filter(database.Task.owner_id == user.id).count() > 0
    if ultimo and tiene_tareas and ahora - datetime.fromisoformat(ultimo) < REINICIO_TRAS:
        return False

    db.query(database.Task).filter(database.Task.owner_id == user.id).delete(synchronize_session=False)
    # Al revés: el panel muestra primero las más recientes, así la vencida, la de hoy y la de mañana
    # quedan arriba, en el orden de la lista.
    for dias, titulo, categoria, prioridad, completada, consejo, *repeticion in reversed(TAREAS_EJEMPLO):
        db.add(database.Task(
            owner_id=user.id, title=titulo, category=categoria, priority=prioridad,
            completed=completada, ai_analysis=consejo, recurrence=(repeticion or [None])[0],
            due_date=(hoy + timedelta(days=dias)).isoformat() if dias is not None else None))
    _guardar(db, _CLAVE_REINICIO, ahora.isoformat())
    db.commit()
    return True


def token_para(user) -> str:
    # "demo": True permite al frontend mostrar el aviso de modo demostración.
    return auth.token_de_sesion(user, DURACION_SESION, demo=True)


def consumir_uso_ia(db: Session, hoy: date) -> bool:
    """Cuenta un uso de Gemini de la demo. False si ya se alcanzó el límite de hoy (fecha de Bogotá)."""
    fecha, _, usos = (_leer(db, _CLAVE_USOS_IA) or "").partition(":")
    usos = int(usos) if fecha == hoy.isoformat() and usos.isdigit() else 0
    if usos >= LIMITE_IA_DIARIO:
        return False
    _guardar(db, _CLAVE_USOS_IA, f"{hoy.isoformat()}:{usos + 1}")
    db.commit()
    return True
