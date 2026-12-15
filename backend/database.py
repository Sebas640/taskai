import os
from pathlib import Path

from dotenv import load_dotenv
from sqlalchemy import create_engine, Column, Integer, String, Boolean, ForeignKey, DateTime
from sqlalchemy.ext.declarative import declarative_base
from sqlalchemy.orm import sessionmaker, relationship
from datetime import datetime

load_dotenv()

def normalizar_url(valor: str) -> str:
    """Valida la cadena de conexión pegada en .env o en el panel del proveedor (Render).

    Corrige lo inofensivo (espacios, comillas, el alias postgres://) y, para el resto, explica qué
    está mal. NUNCA incluye el valor en el mensaje: contiene la contraseña de la base de datos.
    """
    url = valor.strip().strip("'\"").strip()
    if url.startswith("postgres://"):  # alias de algunos proveedores; SQLAlchemy solo acepta postgresql://
        url = "postgresql://" + url[len("postgres://"):]
    if url.startswith("postgresql://"):
        return url

    pistas = []
    if url.lower().startswith("psql"):
        pistas.append("parece el comando de psql: copia solo la cadena que empieza por postgresql://")
    elif "=" in url.split("://")[0]:
        pistas.append('incluye el nombre de la variable ("DATABASE_URL=..."): pega solo el valor')
    raise RuntimeError("DATABASE_URL no es una cadena de conexión válida: debe empezar por postgresql://"
                       + (f" ({'; '.join(pistas)})" if pistas else "") + ".")


# Se lee de backend/.env (ver .env.example) o de las variables del servidor: nunca del código.
# Estructura: postgresql://usuario:password@host:5432/nombre_base_de_datos
_valor = os.getenv("DATABASE_URL")
if not _valor or not _valor.strip():
    raise RuntimeError("Falta DATABASE_URL en backend/.env (ver backend/.env.example).")
DATABASE_URL = normalizar_url(_valor)

# pool_pre_ping: Neon suspende la base de datos tras unos minutos sin uso y cierra las conexiones;
# así se detecta y se reabre la conexión en vez de fallar en la primera petición tras la pausa.
engine = create_engine(DATABASE_URL, pool_pre_ping=True)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()


# --- MODELO DE USUARIO ---
class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    email = Column(String, unique=True, index=True, nullable=False)
    hashed_password = Column(String, nullable=False)
    full_name = Column(String, nullable=True)
    phone_number = Column(String, nullable=True)  # Número de celular opcional
    created_at = Column(DateTime, default=datetime.utcnow)

    # Relación 1 a N con la tabla tasks
    tasks = relationship("Task", back_populates="owner", cascade="all, delete-orphan")


# --- MODELO TRADICIONAL DE LA TABLA EN BASE DE DATOS ---
class Task(Base):
    __tablename__ = "tasks"

    id = Column(Integer, primary_key=True, index=True)
    title = Column(String(255), nullable=False)    # Título normalizado por la IA
    due_date = Column(String(50), nullable=True)   # Almacenará la fecha inferida en formato AAAA-MM-DD
    category = Column(String(100), nullable=True)  # Categoría (Estudio, Trabajo, etc.)
    priority = Column(String(50), nullable=True)   # Prioridad (Alta, Media, Baja)
    completed = Column(Boolean, default=False)
    ai_analysis = Column(String, nullable=True)

    # Recordatorios por correo (los envía el flujo de n8n en automation/). Guardan cuándo se
    # envió cada aviso para no repetirlo; se reinician si cambia la fecha de la tarea.
    reminder_day_before_sent_at = Column(DateTime, nullable=True)
    reminder_same_day_sent_at = Column(DateTime, nullable=True)

    # 'diaria', 'semanal', 'mensual' o None (ver recurrencia.py). Columna añadida con migrations/002.
    recurrence = Column(String(20), nullable=True)

    # Clave foránea para asociar la tarea al usuario creador
    owner_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    owner = relationship("User", back_populates="tasks")


# --- RECUPERACIÓN DE CONTRASEÑA ---
class PasswordReset(Base):
    """Solicitud de "olvidé mi contraseña".

    El backend crea la fila (sin token) y avisa a GitHub Actions, que es quien puede enviar correos
    (Render gratuito bloquea SMTP). El flujo genera el token, guarda solo su hash SHA-256 con la
    caducidad y envía el enlace: el token en claro nunca se almacena ni pasa por el backend.
    Todas las fechas, en UTC sin zona (como datetime.utcnow()).
    """
    __tablename__ = "password_resets"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    token_hash = Column(String(64), nullable=True, unique=True, index=True)  # lo rellena el flujo
    expires_at = Column(DateTime, nullable=True)
    used_at = Column(DateTime, nullable=True)


# --- ESTADO INTERNO DE LA APLICACIÓN ---
class AppState(Base):
    """Pares clave/valor pequeños, p. ej. cuándo se reinició la cuenta demo (ver demo.py).
    Es una tabla nueva: create_all la crea sola, sin migraciones."""
    __tablename__ = "app_state"

    key = Column(String(100), primary_key=True)
    value = Column(String(255), nullable=True)


MIGRACIONES = Path(__file__).parent / "migrations"


def aplicar_migraciones(motor=None) -> list[str]:
    """Ejecuta, en orden, los .sql de migrations/ (todos idempotentes: ADD COLUMN IF NOT EXISTS…).

    create_all crea tablas nuevas pero nunca añade columnas a las existentes; estas migraciones sí.
    Solo en PostgreSQL: SQLite (tests) crea las tablas ya completas desde los modelos.
    """
    motor = motor or engine
    if motor.dialect.name != "postgresql":
        return []
    aplicadas = []
    with motor.begin() as conn:
        for archivo in sorted(MIGRACIONES.glob("*.sql")):
            conn.exec_driver_sql(archivo.read_text(encoding="utf-8"))
            aplicadas.append(archivo.name)
    return aplicadas


def create_db():
    """Crea las tablas que falten y aplica las migraciones de columnas."""
    Base.metadata.create_all(bind=engine)
    aplicar_migraciones()

# Función para inyectar la sesión de base de datos en los endpoints
def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()