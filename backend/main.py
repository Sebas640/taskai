import os
import json
import time
import traceback
from fastapi import FastAPI, Depends, HTTPException, status, Query, BackgroundTasks
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import OAuth2PasswordRequestForm
from pydantic import BaseModel, EmailStr, Field, field_validator
from typing import Optional, List
from sqlalchemy.orm import Session
from google import genai
from google.genai import errors, types
from dotenv import load_dotenv
from datetime import date, datetime

load_dotenv()

import database
import date_resolver
import demo
import estado
import recurrencia
import recuperacion
from database import get_db
import schemas
import auth

app = FastAPI(
    title="TaskAI Core - Motor Principal",
    description="Backend funcional aislado con persistencia tradicional y extracción mediante Gemini AI"
)

# Orígenes (dominios del frontend) que pueden llamar a la API. En producción se definen con la
# variable ALLOWED_ORIGINS, separados por comas; sin ella, solo el servidor de desarrollo de Angular.
# "or" (y no un valor por defecto de getenv): una variable presente pero vacía también cae al valor local.
origins = [o.strip().rstrip("/") for o in
           (os.getenv("ALLOWED_ORIGINS") or "http://localhost:4200").split(",") if o.strip()]
# La app de Android (Capacitor) sirve la web desde el propio móvil con este origen, siempre el mismo.
origins.append("https://localhost")

app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# Inicializar tablas al arrancar el servidor
@app.on_event("startup")
def startup_event():
    database.create_db()




# --- MODELOS DE CONTROL DE DATOS (PYDANTIC) ---

PRIORIDADES = ("Alta", "Media", "Baja")


# Esquema para recibir los datos de actualización manual. Solo se modifican los campos enviados;
# due_date admite null (o "") para dejar la tarea sin fecha.
class TaskUpdate(BaseModel):
    title: Optional[str] = Field(default=None, max_length=255)
    due_date: Optional[str] = None  # Formato YYYY-MM-DD
    category: Optional[str] = Field(default=None, max_length=100)
    priority: Optional[str] = None
    completed: Optional[bool] = None
    recurrence: Optional[str] = None  # 'diaria' | 'semanal' | 'mensual'; null o "" = no se repite

    @field_validator("recurrence")
    @classmethod
    def recurrencia_valida(cls, v: Optional[str]):
        if v is None or not v.strip():
            return None
        if v.strip() not in recurrencia.RECURRENCIAS:
            raise ValueError("La repetición debe ser diaria, semanal o mensual.")
        return v.strip()

    @field_validator("title", "category")
    @classmethod
    def texto_obligatorio(cls, v: Optional[str], info):
        texto = (v or "").strip()
        if not texto:
            nombre = "El título" if info.field_name == "title" else "La categoría"
            raise ValueError(f"{nombre} no puede quedar vacío.")
        return texto

    @field_validator("priority")
    @classmethod
    def prioridad_valida(cls, v: Optional[str]):
        normalizada = (v or "").strip().capitalize()
        if normalizada not in PRIORIDADES:
            raise ValueError("La prioridad debe ser Alta, Media o Baja.")
        return normalizada

    @field_validator("due_date")
    @classmethod
    def fecha_valida(cls, v: Optional[str]):
        if v is None or not v.strip():
            return None
        v = v.strip()
        try:
            # fromisoformat acepta también "20261005"; se exige el formato exacto que guarda la BD.
            if len(v) != 10:
                raise ValueError
            date.fromisoformat(v)
        except ValueError:
            raise ValueError("La fecha debe tener el formato AAAA-MM-DD.") from None
        return v


class TaskRequest(BaseModel):
    text: str = Field(description="Texto libre enviado por el usuario.")


class GeminiTaskStructure(BaseModel):
    title: str = Field(description="Un título resumido, claro y limpio de la tarea.")
    category: str = Field(description="Categoría de la tarea (Ej: Estudio, Trabajo, Descanso, Salud).")
    priority: str = Field(description="Prioridad estimada basada en la urgencia: Alta, Media o Baja.")
    detected_date: Optional[str] = Field(
        description="Fecha de la tarea en formato AAAA-MM-DD. Si las instrucciones indican una fecha ya calculada, "
                    "copia exactamente esa. Si no, búscala en el calendario de referencia sin hacer cálculos. "
                    "Si el texto no menciona ninguna fecha, null.")
    ai_analysis: str = Field(
        description="Un consejo de productividad o recordatorio de una sola frase sobre el impacto de la actividad.")


class ConsejoIA(BaseModel):
    ai_analysis: str = Field(
        description="Un consejo de productividad NUEVO, de una sola frase, concreto y accionable para esta "
                    "tarea. Debe aportar una idea distinta del consejo anterior, no reformularlo.")


# Regenerar consejos: cada uno gasta cuota gratuita de Gemini, compartida por todos los usuarios.
LIMITE_CONSEJOS_DIARIO = 20


class CompleteTaskResponse(BaseModel):
    id: int
    title: str
    due_date: Optional[str]
    category: str
    priority: str
    ai_analysis: str
    completed: Optional[bool]
    recurrence: Optional[str] = None


class ToggleTaskResponse(CompleteTaskResponse):
    # Al completar una tarea recurrente: la repetición siguiente, recién creada.
    siguiente: Optional[CompleteTaskResponse] = None


def serializar(t: database.Task) -> dict:
    """La forma única en que la API devuelve una tarea (antes cada endpoint la armaba a mano)."""
    return {
        "id": t.id,
        "title": t.title,
        "due_date": t.due_date or None,
        "category": t.category or "General",
        "priority": t.priority or "Media",
        "ai_analysis": t.ai_analysis or "Sin análisis registrado.",
        "completed": bool(t.completed),
        "recurrence": t.recurrence,
    }


# Modelos en orden de preferencia. En el plan gratuito cada modelo tiene su propia cuota, así que si
# uno está saturado (503) o agotado (429) se prueba el siguiente en vez de fallar.
GEMINI_MODELS = ["gemini-3.5-flash", "gemini-2.5-flash", "gemini-flash-lite-latest"]
# Códigos que justifican pasar al siguiente modelo; cualquier otro error (p. ej. 400) se propaga.
GEMINI_FALLBACK_CODES = {429, 500, 503, 504}

# Cliente oficial de Gemini (lee GEMINI_API_KEY). Por defecto la librería reintenta 5 veces con
# esperas de hasta 60 s; con 2 intentos por modelo el salto al modelo de respaldo es rápido.
client = genai.Client(http_options=types.HttpOptions(
    retry_options=types.HttpRetryOptions(attempts=2, initial_delay=1.0, max_delay=4.0)))


def generate_with_fallback(contents: str, config: types.GenerateContentConfig):
    """Llama a Gemini probando los modelos de GEMINI_MODELS en orden hasta que uno responda."""
    last_error = None
    for model in GEMINI_MODELS:
        try:
            response = client.models.generate_content(model=model, contents=contents, config=config)
            print(f"=== Modelo usado: {model} ===")
            return response
        except errors.APIError as e:
            if e.code not in GEMINI_FALLBACK_CODES:
                raise
            print(f"=== {model} no disponible ({e.code} {e.status}) -> probando el siguiente modelo ===")
            last_error = e
    raise last_error


def error_de_gemini(e: errors.APIError) -> HTTPException:
    """Todos los modelos fallaron: mensaje comprensible para el usuario; el motivo real, al log."""
    print(f"=== [ERROR] Gemini: {e.code} {e.status} - {e.message} ===")
    if e.code == 429:
        return HTTPException(status_code=429,
                             detail="Se agotó la cuota gratuita de la IA por ahora. Inténtalo más tarde.")
    if e.code in GEMINI_FALLBACK_CODES:
        return HTTPException(status_code=503,
                             detail="La IA está saturada en este momento. Inténtalo de nuevo en unos minutos.")
    return HTTPException(status_code=502, detail="La IA no pudo procesar la tarea.")


# --- ENDPOINTS SISTEMA Y AUTENTICACIÓN ---

@app.get("/", tags=["Sistema"])
def health_check():
    # Lo usan Render (healthCheckPath) y el "despertador" del frontend: debe ser rápido y sin BD.
    return {"status": "online", "backend": "TaskAI API"}


@app.post("/api/auth/register", response_model=schemas.UserResponse, status_code=status.HTTP_201_CREATED,
          tags=["Autenticación"])
def register(user_data: schemas.UserCreate, db: Session = Depends(get_db)):
    existing_user = db.query(database.User).filter(database.User.email == user_data.email).first()
    if existing_user:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="El correo electrónico ya está registrado."
        )

    new_user = database.User(
        email=user_data.email,
        hashed_password=auth.hash_password(user_data.password),
        full_name=user_data.full_name,
        phone_number=user_data.phone_number
    )
    db.add(new_user)
    db.commit()
    db.refresh(new_user)
    return new_user


@app.post("/api/auth/login", response_model=schemas.Token, tags=["Autenticación"])
def login(form_data: OAuth2PasswordRequestForm = Depends(), db: Session = Depends(get_db)):
    user = db.query(database.User).filter(database.User.email == form_data.username).first()
    if not user or not auth.verify_password(form_data.password, user.hashed_password):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Correo o contraseña incorrectos.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    return {"access_token": auth.token_de_sesion(user), "token_type": "bearer"}


@app.post("/api/auth/demo", response_model=schemas.Token, tags=["Autenticación"])
def login_demo(db: Session = Depends(get_db)):
    """Entra a la cuenta de demostración sin registrarse (ver demo.py)."""
    user = demo.obtener_usuario(db)
    demo.reiniciar_si_toca(db, user, datetime.utcnow(), date_resolver.hoy_en_bogota())
    return {"access_token": demo.token_para(user), "token_type": "bearer"}


# --- RECUPERACIÓN DE CONTRASEÑA (ver recuperacion.py) ---

class ForgotPasswordRequest(BaseModel):
    email: EmailStr


class ResetPasswordRequest(BaseModel):
    token: str = Field(min_length=1, max_length=200)
    new_password: schemas.Contrasena


@app.post("/api/auth/forgot-password", status_code=status.HTTP_202_ACCEPTED, tags=["Autenticación"])
def forgot_password(payload: ForgotPasswordRequest, background: BackgroundTasks, db: Session = Depends(get_db)):
    """Pide un enlace para restablecer la contraseña.

    Responde SIEMPRE lo mismo y sin esperar a GitHub (tarea en segundo plano): así nadie puede saber,
    ni por el mensaje ni por el tiempo de respuesta, si un correo tiene cuenta.
    """
    user = db.query(database.User).filter(database.User.email == payload.email).first()
    ahora = datetime.utcnow()
    if user and not demo.es_demo(user) and recuperacion.puede_solicitar(db, user.id, ahora):
        solicitud = database.PasswordReset(user_id=user.id, created_at=ahora)
        db.add(solicitud)
        db.commit()
        db.refresh(solicitud)
        background.add_task(recuperacion.lanzar_envio, solicitud.id)
    return {"detail": recuperacion.MENSAJE_SOLICITUD}


@app.post("/api/auth/reset-password", tags=["Autenticación"])
def reset_password(payload: ResetPasswordRequest, db: Session = Depends(get_db)):
    """Cambia la contraseña con el enlace recibido por correo (un solo uso, 30 minutos)."""
    ahora = datetime.utcnow()
    solicitud = recuperacion.buscar_solicitud_valida(db, payload.token, ahora)
    if not solicitud:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=recuperacion.MENSAJE_ENLACE_INVALIDO)

    user = db.query(database.User).filter(database.User.id == solicitud.user_id).first()
    if not user:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=recuperacion.MENSAJE_ENLACE_INVALIDO)

    user.hashed_password = auth.hash_password(payload.new_password)
    # Este enlace y cualquier otro pendiente del usuario dejan de servir.
    (db.query(database.PasswordReset)
     .filter(database.PasswordReset.user_id == user.id, database.PasswordReset.used_at.is_(None))
     .update({database.PasswordReset.used_at: ahora}, synchronize_session=False))
    db.commit()
    return {"detail": "Contraseña actualizada. Ya puedes iniciar sesión."}


# --- ENDPOINTS CORE ---

# ENDPOINT PARA LISTAR TODAS LAS TAREAS
@app.get("/api/tasks", response_model=List[CompleteTaskResponse], tags=["Tareas"])
def list_tasks(
        db: Session = Depends(get_db),
        current_user: database.User = Depends(auth.get_current_user)
):
    """Consulta la base de datos y retorna el historial con su análisis guardado."""
    tasks = db.query(database.Task).filter(
        database.Task.owner_id == current_user.id
    ).order_by(database.Task.id.desc()).all()

    return [serializar(t) for t in tasks]


# 2. ENDPOINT PARA MARCAR COMO COMPLETADA (TOGGLE)
@app.patch("/api/tasks/{task_id}/toggle", response_model=ToggleTaskResponse, tags=["Tareas"])
async def toggle_task_status(
        task_id: int,
        db: Session = Depends(get_db),
        current_user: database.User = Depends(auth.get_current_user)
):
    task = db.query(database.Task).filter(
        database.Task.id == task_id,
        database.Task.owner_id == current_user.id
    ).first()

    if not task:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"La tarea con ID {task_id} no existe."
        )

    try:
        task.completed = not bool(task.completed)

        # Completar una tarea recurrente crea la repetición siguiente; la serie continúa en ella y la
        # completada deja de repetirse (así desmarcarla y volver a marcarla no crea duplicados).
        siguiente = None
        if task.completed and task.recurrence:
            hoy = date_resolver.hoy_en_bogota()
            base = date.fromisoformat(task.due_date) if task.due_date else hoy
            siguiente = database.Task(
                owner_id=task.owner_id, title=task.title, category=task.category, priority=task.priority,
                ai_analysis=task.ai_analysis, completed=False, recurrence=task.recurrence,
                due_date=recurrencia.siguiente(base, task.recurrence, hoy).isoformat())
            task.recurrence = None
            db.add(siguiente)

        db.commit()
        db.refresh(task)
        if siguiente:
            db.refresh(siguiente)
        return {**serializar(task), "siguiente": serializar(siguiente) if siguiente else None}
    except Exception:
        db.rollback()
        traceback.print_exc()
        raise HTTPException(status_code=500, detail="No se pudo cambiar el estado de la tarea.")


# 3. ENDPOINT PARA ACTUALIZACIÓN MANUAL COMPLETA (PUT)
@app.put("/api/tasks/{task_id}", response_model=CompleteTaskResponse, tags=["Tareas"])
async def update_task_manual(
        task_id: int,
        payload: TaskUpdate,
        db: Session = Depends(get_db),
        current_user: database.User = Depends(auth.get_current_user)
):
    task = db.query(database.Task).filter(
        database.Task.id == task_id,
        database.Task.owner_id == current_user.id
    ).first()

    if not task:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"La tarea con ID {task_id} no existe."
        )

    # Extraemos los datos enviados en el JSON omitiendo los que no se enviaron
    update_data = payload.model_dump(exclude_unset=True)

    # Una tarea que se repite necesita una fecha desde la que repetirse.
    fecha_final = update_data["due_date"] if "due_date" in update_data else task.due_date
    recurrencia_final = update_data["recurrence"] if "recurrence" in update_data else task.recurrence
    if recurrencia_final and not fecha_final:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                            detail=[{"msg": "Una tarea que se repite necesita una fecha."}])

    try:
        # Actualizamos campo por campo de forma segura
        if "recurrence" in update_data:
            task.recurrence = update_data["recurrence"]
        if "title" in update_data:
            task.title = update_data["title"]
        if "due_date" in update_data:
            if update_data["due_date"] != task.due_date:
                # Nueva fecha: los recordatorios ya enviados eran para la anterior.
                task.reminder_day_before_sent_at = None
                task.reminder_same_day_sent_at = None
            task.due_date = update_data["due_date"]
        if "category" in update_data:
            task.category = update_data["category"]
        if "priority" in update_data:
            task.priority = update_data["priority"]
        if "completed" in update_data:
            task.completed = bool(update_data["completed"]) if update_data["completed"] is not None else False

        db.commit()
        db.refresh(task)
        return serializar(task)
    except Exception:
        db.rollback()
        traceback.print_exc()  # el detalle va al log del servidor, no al cliente
        raise HTTPException(
            status_code=500,
            detail="No se pudo guardar la tarea. Inténtalo de nuevo."
        )


# PEDIR OTRO CONSEJO A LA IA
@app.post("/api/tasks/{task_id}/consejo", response_model=CompleteTaskResponse, tags=["Tareas"])
def regenerar_consejo(
        task_id: int,
        db: Session = Depends(get_db),
        current_user: database.User = Depends(auth.get_current_user)
):
    """Sustituye el consejo de la IA por uno nuevo, distinto del anterior. Si la IA falla, se
    conserva el que había. Límite diario por usuario (en la demo, su cupo común de IA)."""
    task = db.query(database.Task).filter(
        database.Task.id == task_id,
        database.Task.owner_id == current_user.id
    ).first()
    if not task:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"La tarea con ID {task_id} no existe.")

    hoy = date_resolver.hoy_en_bogota()
    if demo.es_demo(current_user):
        if not demo.consumir_uso_ia(db, hoy):
            raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail=demo.MENSAJE_LIMITE_IA)
    elif not estado.consumir_cuota(db, f"consejos:{current_user.id}", LIMITE_CONSEJOS_DIARIO, hoy):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Ya pediste {LIMITE_CONSEJOS_DIARIO} consejos nuevos hoy. Mañana podrás pedir más.")

    try:
        fecha = date_resolver.describe(date.fromisoformat(task.due_date)) if task.due_date else "sin fecha"
    except ValueError:
        fecha = task.due_date  # dato antiguo con otro formato: se pasa tal cual
    tarea = (f"Tarea: {task.title}\nCategoría: {task.category or 'General'}\n"
             f"Prioridad: {task.priority or 'Media'}\nFecha: {fecha}"
             + (f"\nSe repite: {recurrencia.describir(task.recurrence)}" if task.recurrence else ""))
    try:
        response = generate_with_fallback(
            contents=tarea,
            config=types.GenerateContentConfig(
                response_mime_type="application/json",
                response_schema=ConsejoIA,
                system_instruction=(
                    "Eres un coach de productividad. Da un consejo práctico de una sola frase para la tarea, "
                    "sin saludos. El usuario pidió otro porque el anterior no le sirvió: propón un enfoque "
                    "DIFERENTE, no lo reformules.\n"
                    f"HOY ES: {date_resolver.describe(hoy)}.\n"
                    f"CONSEJO ANTERIOR (no lo repitas): {task.ai_analysis or 'ninguno'}"
                ),
            ),
        )
        consejo = json.loads(response.text)["ai_analysis"].strip()
    except errors.APIError as e:
        raise error_de_gemini(e)
    except (ValueError, KeyError, AttributeError):
        traceback.print_exc()
        raise HTTPException(status_code=502, detail="La IA no devolvió un consejo válido. Inténtalo de nuevo.")
    if not consejo:
        raise HTTPException(status_code=502, detail="La IA no devolvió un consejo válido. Inténtalo de nuevo.")

    task.ai_analysis = consejo
    db.commit()
    db.refresh(task)
    return serializar(task)


# 4. ENDPOINT PARA ELIMINAR TAREAS (DELETE)
@app.delete("/api/tasks/{task_id}", status_code=status.HTTP_204_NO_CONTENT, tags=["Tareas"])
async def delete_task(
        task_id: int,
        db: Session = Depends(get_db),
        current_user: database.User = Depends(auth.get_current_user)
):
    task = db.query(database.Task).filter(
        database.Task.id == task_id,
        database.Task.owner_id == current_user.id
    ).first()

    if not task:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"La tarea con ID {task_id} no existe."
        )

    db.delete(task)
    db.commit()
    return None  # El estatus 204 exige no retornar contenido


@app.post("/api/process-task", response_model=CompleteTaskResponse, tags=["Tareas"])
async def process_and_save(
        payload: TaskRequest,
        db: Session = Depends(get_db),
        current_user: database.User = Depends(auth.get_current_user)
):
    """Procesa el texto con IA, lo estructura y lo guarda de forma real en PostgreSQL."""
    if not payload.text.strip():
        raise HTTPException(status_code=400, detail="El texto está vacío.")
    # La demo es pública: se limita su uso diario de Gemini para no agotar la cuota gratuita.
    if demo.es_demo(current_user) and not demo.consumir_uso_ia(db, date_resolver.hoy_en_bogota()):
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail=demo.MENSAJE_LIMITE_IA)

    try:
        # --- MEDICIÓN DE TIEMPO ---
        inicio_ia = time.time()
        print("\n=== [1] Enviando petición a Gemini AI... ===")

        # La fecha se calcula en Python ANTES de llamar a Gemini: la IA no es fiable con la
        # aritmética de calendario (convertía "el próximo lunes" en el lunes ya pasado).
        today = date_resolver.hoy_en_bogota()  # no datetime.now(): en la nube el servidor está en UTC
        resolved = date_resolver.resolve_date(payload.text, today)

        # Repetición ("todos los lunes", "el 5 de cada mes"), también por reglas. Su primera fecha
        # manda sobre la general ("todos los lunes" dicho un lunes empieza hoy, no dentro de 7 días);
        # si el texto no concreta el día, vale la fecha resuelta o, en su defecto, hoy.
        repeticion = recurrencia.detectar(payload.text)
        if repeticion:
            primera = recurrencia.primera_fecha(payload.text, repeticion, today)
            if primera or not resolved:
                resolved = date_resolver.ResolvedDate(primera or today, f"primera repetición ({repeticion})")

        if resolved:
            iso = resolved.value.isoformat()
            date_instruction = (
                f"FECHA DE LA TAREA, YA CALCULADA (no la recalcules): {date_resolver.describe(resolved.value)} = {iso}.\n"
                f"Pon exactamente '{iso}' en 'detected_date'. Si mencionas la fecha en el consejo, "
                f"escríbela en lenguaje natural ('{date_resolver.describe(resolved.value)}'), nunca como AAAA-MM-DD."
            )
        else:
            # Expresiones que las reglas no cubren: la IA busca en un calendario en vez de calcular.
            date_instruction = (
                "Si el texto menciona una fecha, NO hagas cálculos: búscala en este calendario de referencia "
                "y copia su valor AAAA-MM-DD en 'detected_date'. 'El próximo <día>' es la primera vez que ese "
                "día aparece DESPUÉS de hoy; nunca uses una fecha anterior a hoy.\n"
                f"{date_resolver.calendar_for_prompt(today)}"
            )

        # A. Envío estructurado a Gemini AI
        response = generate_with_fallback(
            contents=f"Extrae y organiza la siguiente tarea: {payload.text}",
            config=types.GenerateContentConfig(
                response_mime_type="application/json",
                response_schema=GeminiTaskStructure,
                system_instruction=(
                    "Eres un asistente de alta productividad encargado de parsear texto desorganizado "
                    "y normalizarlo al esquema JSON solicitado sin añadir saludos ni texto conversacional.\n\n"
                    f"HOY ES: {date_resolver.describe(today)} ({today.isoformat()}).\n"
                    f"{date_instruction}\n"
                    "Si el texto no incluye ninguna referencia de tiempo, deja 'detected_date' como null."
                    + (f"\nLa tarea se repite {recurrencia.describir(repeticion)}: la aplicación muestra la "
                       "repetición aparte, así que NO la incluyas en el título (p. ej. 'Ir al gimnasio', no "
                       "'Ir al gimnasio todos los lunes')." if repeticion else "")
                )
            ),
        )

        fin_ia = time.time()
        print(f"=== [2] Gemini respondió en: {fin_ia - inicio_ia:.2f} segundos ===")

        # --- MEDICIÓN DE BASE DE DATOS ---
        inicio_db = time.time()

        # B. Convertimos el string devuelto por la IA en un diccionario de Python
        ai_data = json.loads(response.text)

        # La fecha calculada por reglas manda; la de la IA solo se usa si no la hubo, y validada.
        if resolved:
            due_date = resolved.value.isoformat()
            print(f"=== Fecha por reglas ({resolved.rule}): {due_date} ===")
        else:
            due_date = ai_data.get("detected_date")
            try:
                due_date = date.fromisoformat(due_date).isoformat() if due_date else None
            except ValueError:
                due_date = None  # La IA devolvió algo que no es una fecha AAAA-MM-DD
            print(f"=== Fecha por IA: {due_date} ===")

        # C. Creación del registro e inserción en PostgreSQL usando el ORM
        new_task = database.Task(
            title=ai_data["title"],
            due_date=due_date,
            category=ai_data["category"],
            priority=ai_data["priority"],
            completed=False,  # <-- Nace en falso
            ai_analysis=ai_data["ai_analysis"],
            recurrence=repeticion,
            owner_id=current_user.id  # Vinculación con el usuario logueado
        )
        db.add(new_task)
        db.commit()
        db.refresh(new_task)

        fin_db = time.time()
        print(f"=== [3] Guardado en PostgreSQL en: {fin_db - inicio_db:.4f} segundos ===")
        print(f"=== [4] TIEMPO TOTAL: {fin_db - inicio_ia:.2f} segundos ===\n")

        return serializar(new_task)

    except errors.APIError as e:
        db.rollback()
        raise error_de_gemini(e)
    except Exception as e:
        db.rollback()
        traceback.print_exc()  # Sin esto el motivo del 500 solo viajaba en la respuesta, no en la terminal
        raise HTTPException(status_code=500, detail=f"Error en procesamiento del motor: {str(e)}")