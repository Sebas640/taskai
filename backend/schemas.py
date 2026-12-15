from pydantic import AfterValidator, BaseModel, EmailStr
from typing import Annotated, Optional
from datetime import datetime

# --- REGLAS DE CONTRASEÑA (registro y recuperación) ---
LONGITUD_MINIMA_CONTRASENA = 8
MAX_BYTES_CONTRASENA = 72  # bcrypt 5 rechaza contraseñas más largas (antes daba un error 500)


def validar_contrasena(v: str) -> str:
    if len(v) < LONGITUD_MINIMA_CONTRASENA:
        raise ValueError(f"La contraseña debe tener al menos {LONGITUD_MINIMA_CONTRASENA} caracteres.")
    if len(v.encode("utf-8")) > MAX_BYTES_CONTRASENA:
        raise ValueError(f"La contraseña es demasiado larga (máximo {MAX_BYTES_CONTRASENA} caracteres).")
    return v


# Tipo reutilizable: cualquier campo "Contrasena" aplica las reglas de arriba.
Contrasena = Annotated[str, AfterValidator(validar_contrasena)]


# --- ESQUEMAS DE AUTENTICACIÓN ---
class UserCreate(BaseModel):
    email: EmailStr
    password: Contrasena
    full_name: Optional[str] = None
    phone_number: Optional[str] = None  # Celular para el registro

class UserResponse(BaseModel):
    id: int
    email: EmailStr
    full_name: Optional[str] = None
    phone_number: Optional[str] = None
    created_at: datetime

    class Config:
        from_attributes = True

class Token(BaseModel):
    access_token: str
    token_type: str

class TokenData(BaseModel):
    email: Optional[str] = None