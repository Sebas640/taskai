/** Mismas reglas que el backend (schemas.validar_contrasena). */
export const LONGITUD_MINIMA_CONTRASENA = 8;
export const MAX_BYTES_CONTRASENA = 72;  // límite de bcrypt; se cuentan bytes UTF-8 ("ñ" ocupa 2)

/** Mensaje de error si la contraseña no cumple las reglas; null si es válida. */
export function validarContrasena(password: string): string | null {
  if (password.length < LONGITUD_MINIMA_CONTRASENA) {
    return `La contraseña debe tener al menos ${LONGITUD_MINIMA_CONTRASENA} caracteres.`;
  }
  if (new TextEncoder().encode(password).length > MAX_BYTES_CONTRASENA) {
    return `La contraseña es demasiado larga (máximo ${MAX_BYTES_CONTRASENA} caracteres).`;
  }
  return null;
}

export interface UserRegister {
  full_name: string;
  email: string;
  password: string;
}

export interface AuthResponse {
  access_token: string;
  token_type: string;
}
