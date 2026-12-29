# 🚀 TaskAI — Gestor de tareas con IA

[![Tests](https://github.com/Sebas640/taskai/actions/workflows/ci.yml/badge.svg)](https://github.com/Sebas640/taskai/actions/workflows/ci.yml)
[![Recordatorios por correo](https://github.com/Sebas640/taskai/actions/workflows/recordatorios.yml/badge.svg)](https://github.com/Sebas640/taskai/actions/workflows/recordatorios.yml)
![Angular](https://img.shields.io/badge/Angular-21-DD0031?logo=angular&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-0.139-009688?logo=fastapi&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-18%20(Neon)-4169E1?logo=postgresql&logoColor=white)
![Gemini](https://img.shields.io/badge/Google-Gemini-8E75B2?logo=googlegemini&logoColor=white)

Escribe tus pendientes **como hablas** —*"El próximo lunes en 15 días tengo examen de cálculo"*— y
TaskAI los convierte en tareas organizadas: título limpio, categoría, prioridad, **fecha exacta** y un
consejo de productividad generado por IA. Antes de cada fecha límite te llega un **recordatorio por
correo**, aunque tu ordenador esté apagado.

### 👉 [Pruébalo aquí: taskai-app.pages.dev](https://taskai-app.pages.dev)

**Sin registrarte:** pulsa **"👀 Probar sin registrarse"** y entrarás a una cuenta de demostración con
tareas de ejemplo (los cambios se reinician solos). O crea tu cuenta en segundos. El backend está en el plan gratuito de Render:
de 7:00 a 23:00 (hora de Colombia) responde al instante; fuera de ese horario, la primera petición
puede tardar alrededor de un minuto mientras el servidor despierta (la web te avisa).

**📲 Instálala como app:** en **Android**, pulsa **"Descargar app"** en la portada
([APK directo](https://github.com/Sebas640/taskai/releases/latest/download/TaskAI.apk)) y permite la
instalación cuando el móvil lo pida. En Chrome/Edge de escritorio, pulsa **"Instalar app"**. En iPhone, abre la web en Safari y elige **Compartir → "Añadir a pantalla de inicio"**.

![Página de inicio de TaskAI](docs/capturas/landing.jpg)

## ✨ Qué hace

- **Lenguaje natural → tarea estructurada.** Gemini extrae título, categoría y prioridad del texto libre.
- **Fechas en español, bien calculadas.** "mañana", "el próximo viernes", "en dos semanas",
  "el primer lunes de octubre", "5 de noviembre"… resueltas con reglas exactas (ver
  [decisiones técnicas](#-decisiones-técnicas-destacadas)). En el panel se muestran igual de
  legibles ("Hoy", "Mañana", "Sábado 5 de diciembre") y las vencidas se resaltan en rojo.
- **Consejo de la IA** personalizado para cada tarea; si no te convence, **"🔄 Otro consejo"** pide uno con un enfoque distinto.
- **Tareas recurrentes**: "ir al gimnasio todos los lunes", "pagar el arriendo el 5 de cada mes"…
  Al completar una, se crea sola la siguiente (nunca en una fecha ya pasada).
- **Búsqueda y filtros**: por texto (sin importar tildes), estado, categoría y prioridad, y orden por
  fecha límite o prioridad.
- **Edición manual** de título, categoría, prioridad y fecha desde la propia tarjeta; si cambia la
  fecha, los recordatorios se reprograman solos.
- **Recordatorios por correo** el día anterior y el mismo día de cada tarea, una sola vez cada uno.
- **Cuentas de usuario** con registro, inicio de sesión (JWT) y tareas privadas por usuario; si la
  sesión caduca, la web avisa y lleva de vuelta al inicio de sesión.
- **Recuperación de contraseña** por correo, con un enlace de un solo uso que caduca en 30 minutos; al cambiarla se cierran las sesiones abiertas en todos los dispositivos.
- **Interfaz oscura y responsive**, desde móviles de 320 px hasta escritorio, e **instalable como app**: PWA en escritorio e iPhone, con icono propio, pantalla completa y arranque sin conexión.
- **App de Android** (Capacitor) con **notificaciones de recordatorio** a las 8:00 del día anterior y del mismo día de cada tarea, aunque la app esté cerrada o sin conexión.

## 📸 Capturas

**Panel de tareas** (cuenta de demostración) — búsqueda y filtros, fechas legibles con las vencidas en
rojo, prioridades por color, una tarea recurrente ("Cada jueves") y el consejo de la IA en cada
tarjeta con su botón **"🔄 Otro consejo"**:

![Panel de tareas](docs/capturas/panel.png)

| Versión móvil | Recordatorio por correo |
|:---:|:---:|
| <img src="docs/capturas/panel-movil.png" alt="Panel en móvil" width="300"> | <img src="docs/capturas/correo.png" alt="Correo de recordatorio" width="420"> |

**Landing** — tarjetas que giran en 3D al pasar el ratón (con sonido de página opcional):

![Tarjetas de características](docs/capturas/landing-tarjetas.png)

## 🏗️ Arquitectura

```mermaid
flowchart LR
    U["👤 Usuario"] -->|escribe una tarea| FE["Frontend<br/>Angular 21<br/>Cloudflare Pages"]
    FE -->|HTTP + JWT| BE["Backend<br/>FastAPI<br/>Render"]
    BE -->|1. calcula la fecha| DR["date_resolver<br/>(reglas en Python)"]
    BE -->|2. estructura el texto| GEM["Google Gemini<br/>con modelos de respaldo"]
    BE -->|3. guarda| DB[("PostgreSQL<br/>Neon")]

    CRON["⏰ cron-job.org<br/>cada hora"] -->|lanza| GHA["GitHub Actions<br/>enviar_recordatorios.py"]
    GHA -->|tareas que vencen hoy o mañana| DB
    GHA -->|envía| SMTP["Gmail SMTP"]
    SMTP -->|📧 recordatorio| U
```

La aplicación y los recordatorios están desacoplados: los recordatorios leen directamente la base de
datos en la nube y se ejecutan en los servidores de GitHub, así que **funcionan con el PC apagado**.

Todo corre en planes gratuitos: el frontend es un sitio estático en **Cloudflare Pages**, el backend
un servicio web en **Render** (definido en [`render.yaml`](render.yaml)) en la misma región de AWS que
la base de datos, y ambos se redespliegan solos con cada `git push` a `main`.

## 🧠 Decisiones técnicas destacadas

**Las fechas no las calcula la IA.** Los modelos de lenguaje fallan en aritmética de calendario: Gemini
convertía *"el próximo lunes"* en el lunes ya pasado de la semana en curso. Ahora
[`date_resolver.py`](backend/date_resolver.py) resuelve en Python las expresiones habituales con
reglas deterministas (cubiertas por tests) **antes** de llamar a Gemini, y le pasa la fecha ya
calculada para que el consejo sea coherente. Solo los casos que no cubren las reglas los decide la IA,
y aun así con un calendario de consulta en lugar de hacer cuentas. Criterio: *una regla equivocada es
peor que ninguna regla*, así que las expresiones ambiguas se dejan a la IA a propósito.

**Resiliencia frente a la API de Gemini.** El plan gratuito devuelve con frecuencia *503 (saturado)*
y *429 (cuota agotada)*. El backend prueba en orden varios modelos —cada uno tiene su propia cuota—,
limita los reintentos para que el cambio de modelo sea rápido y, si todo falla, devuelve un mensaje
comprensible en lugar de un error genérico.

**Recordatorios sin servidor propio.** Un flujo de GitHub Actions consulta Neon y envía los correos
desde Gmail. El programador de GitHub resultó poco fiable (llegó a ejecutar solo el **23 %** de las
veces), así que lo dispara **cron-job.org** mediante la API de GitHub: **100 % de ejecuciones y 0 min
de retraso** medidos ([`medir_puntualidad.py`](automation/medir_puntualidad.py)). Cada aviso se marca
al enviarse, por lo que nunca se duplica aunque coincidan dos disparadores.

**Correos sin SMTP en el servidor.** El plan gratuito de Render bloquea el envío por SMTP, así que la
recuperación de contraseña reutiliza la misma vía: el backend registra la solicitud y lanza un flujo
de GitHub Actions, que genera el enlace y lo envía por Gmail. La base de datos guarda solo el hash del
enlace, y la API responde igual exista o no la cuenta, para no revelar qué correos están registrados.

**Detalles que importan:** la consulta fija la zona horaria de Bogotá (Neon trabaja en UTC y, sin
ello, desde las 19:00 "hoy" ya sería "mañana"); el texto del usuario y de la IA se escapa antes de
insertarlo en el HTML del correo; los correos se enmascaran en los registros públicos de Actions; y la
configuración sensible vive solo en variables de entorno, nunca en el código.

**Un servidor gratuito que se duerme.** Render apaga el backend tras 15 minutos sin uso y tarda cerca
de un minuto en despertarlo. Para suavizarlo: la web lanza una petición de "despertar" en cuanto se
abre, muestra un aviso si una respuesta tarda más de 5 s, y cron-job.org lo mantiene despierto durante
el día (de noche descansa, dentro de las horas gratuitas del mes). Además, el servidor trabaja en UTC,
así que "hoy" se calcula siempre con la hora de Bogotá.

## 🛠️ Tecnologías

| Capa | Tecnologías |
|---|---|
| Frontend | Angular 21 (standalone, *zoneless*, signals), SCSS con tokens de diseño, Web Audio API |
| App de Android | Capacitor 9, notificaciones locales; APK compilado y probado en un emulador con GitHub Actions |
| Backend | Python, FastAPI, SQLAlchemy 2, Pydantic, JWT (python-jose), bcrypt |
| IA | Google Gemini (`google-genai`) con salida JSON estructurada por esquema |
| Datos | PostgreSQL 18 en [Neon](https://neon.com) |
| Automatización | GitHub Actions, cron-job.org, Gmail SMTP |
| Despliegue | Cloudflare Pages (frontend), Render (backend) |

## ▶️ Ejecutarlo en local

**Requisitos:** Python 3.12+, Node.js 20.19+ (o 22.12+), una base de datos PostgreSQL (local o
[Neon](https://neon.com), gratis) y una [API key de Gemini](https://aistudio.google.com/apikey) (gratis).

```bash
# 1. Backend
python -m venv .venv
.venv/Scripts/pip install -r backend/requirements.txt     # en Linux/macOS: .venv/bin/pip
cp backend/.env.example backend/.env                      # y rellena las tres variables
cd backend && ../.venv/Scripts/python -m uvicorn main:app --reload
```

```bash
# 2. Frontend (en otra terminal)
cd frontend
npm install
npm start          # http://localhost:4200
```

Las tablas se crean solas al arrancar el backend. La documentación interactiva de la API queda en
<http://localhost:8000/docs>. Para activar los recordatorios en tu propia copia, sigue
[`automation/LEEME.md`](automation/LEEME.md).

## 🧪 Tests

```bash
cd backend && ../.venv/Scripts/python -m unittest test_date_resolver test_gemini_fallback test_database_url test_task_update test_password_reset test_demo test_recurrencia test_consejo -v   # 87 tests
.venv/Scripts/python -m unittest discover -s automation -v                                     # 12 tests
cd frontend && npx ng test --watch=false                                                       # 68 tests (Vitest)
```

Ningún test usa red ni datos reales: las respuestas de Gemini y la base de datos se simulan, así que
no consumen cuota. Los del backend solo necesitan que existan las variables de `backend/.env` (en CI
se usan valores ficticios). En cada `git push`, el flujo [`ci.yml`](.github/workflows/ci.yml) ejecuta
los 167 tests y la compilación de producción, y **Render solo despliega el backend si todo pasa**.

## 📁 Estructura

```
├── backend/                 API FastAPI
│   ├── main.py              Endpoints, llamada a Gemini con modelos de respaldo
│   ├── date_resolver.py     Fechas relativas en español → fecha exacta
│   ├── auth.py · database.py · schemas.py
│   └── migrations/          SQL manual para bases ya existentes
├── frontend/                Aplicación Angular 21
│   ├── src/app/             Componentes, servicios (auth, tareas, notificaciones, sonido)
│   └── android/             App de Android (Capacitor)
├── automation/              Recordatorios por correo (script, consulta SQL, plantilla, tests)
├── .github/workflows/       Tests, recordatorios, recuperación de contraseña y APK de Android
└── docs/capturas/           Imágenes de este README
```

## 🗺️ Estado y próximos pasos

Proyecto personal de portafolio, en desarrollo activo.

- [x] Creación de tareas con IA y fechas en lenguaje natural
- [x] Recordatorios por correo automatizados en la nube
- [x] Interfaz responsive con tema oscuro
- [x] Aplicación publicada (Cloudflare Pages + Render)
- [x] Editar tareas desde la interfaz
- [x] Gestión de sesión caducada en el frontend
- [x] Integración continua: los 167 tests en cada push, y el backend solo se despliega si pasan
- [x] App de Android con notificaciones de recordatorio

## 🙏 Créditos

- Fotografías de las tarjetas: [Unsplash](https://unsplash.com) (los ID de cada foto están en
  [`landing.html`](frontend/src/app/components/landing/landing.html)).
- Sonido de página: *"Turn a Page"* de **CreatorsHome** en [Pixabay](https://pixabay.com/sound-effects/film-special-effects-turn-a-page-336933/) (Pixabay Content License).

---

Desarrollado por **Sebastian Zapata** · [@Sebas640](https://github.com/Sebas640)
