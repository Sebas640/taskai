"""Tests de la recuperación de contraseña, con SQLite en memoria (sin Neon ni GitHub).
Ejecutar desde backend/:  python -m unittest test_password_reset -v"""
import unittest
from datetime import datetime, timedelta
from unittest.mock import patch

from fastapi import BackgroundTasks, HTTPException
from pydantic import ValidationError
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import auth
import database
import main
import recuperacion
import schemas

CORREO = "ana@example.com"


class Base(unittest.TestCase):
    def setUp(self):
        engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
        database.Base.metadata.create_all(engine)
        self.db = sessionmaker(bind=engine)()
        self.user = database.User(email=CORREO, hashed_password=auth.hash_password("vieja-clave"), full_name="Ana")
        self.db.add(self.user)
        self.db.commit()

    def tearDown(self):
        self.db.close()

    def pedir(self, correo=CORREO):
        tareas = BackgroundTasks()
        r = main.forgot_password(main.ForgotPasswordRequest(email=correo), tareas, self.db)
        return r, tareas

    def solicitudes(self):
        return self.db.query(database.PasswordReset).filter_by(user_id=self.user.id).all()

    def con_enlace(self, token="token-de-prueba", minutos=30):
        """Simula lo que hace el flujo de GitHub: guarda el hash del token y la caducidad."""
        s = database.PasswordReset(user_id=self.user.id, created_at=datetime.utcnow(),
                                   token_hash=recuperacion.hash_token(token),
                                   expires_at=datetime.utcnow() + timedelta(minutes=minutos))
        self.db.add(s)
        self.db.commit()
        return s


class SolicitarTest(Base):
    def test_correo_registrado_crea_solicitud_y_avisa_a_github_en_segundo_plano(self):
        r, tareas = self.pedir()
        self.assertEqual(r["detail"], recuperacion.MENSAJE_SOLICITUD)
        [s] = self.solicitudes()
        self.assertIsNone(s.token_hash)  # el token lo genera GitHub, no el backend
        self.assertEqual(len(tareas.tasks), 1)
        self.assertIs(tareas.tasks[0].func, recuperacion.lanzar_envio)
        self.assertEqual(tareas.tasks[0].args, (s.id,))

    def test_correo_desconocido_responde_igual_y_no_hace_nada(self):
        r, tareas = self.pedir("nadie@example.com")
        self.assertEqual(r["detail"], recuperacion.MENSAJE_SOLICITUD)
        self.assertEqual(self.db.query(database.PasswordReset).count(), 0)
        self.assertEqual(tareas.tasks, [])

    def test_limita_solicitudes_seguidas_y_por_dia(self):
        self.pedir()
        _, tareas = self.pedir()  # inmediatamente después: se ignora en silencio
        self.assertEqual(tareas.tasks, [])
        self.assertEqual(len(self.solicitudes()), 1)

        # Con 5 en el último día (aunque espaciadas), no se admiten más.
        for s in self.solicitudes():
            s.created_at = datetime.utcnow() - timedelta(hours=5)
        for h in (4, 3, 2, 1):
            self.db.add(database.PasswordReset(user_id=self.user.id,
                                               created_at=datetime.utcnow() - timedelta(hours=h)))
        self.db.commit()
        _, tareas = self.pedir()
        self.assertEqual(tareas.tasks, [])


class RestablecerTest(Base):
    def restablecer(self, token, clave="nueva-clave-123"):
        return main.reset_password(main.ResetPasswordRequest(token=token, new_password=clave), self.db)

    def test_enlace_valido_cambia_la_contrasena_y_se_gasta(self):
        self.con_enlace()
        otra = self.con_enlace("otro-token")  # un enlace anterior pendiente también se invalida
        self.restablecer("token-de-prueba")
        self.db.refresh(self.user)
        self.assertTrue(auth.verify_password("nueva-clave-123", self.user.hashed_password))
        self.assertFalse(auth.verify_password("vieja-clave", self.user.hashed_password))
        self.db.refresh(otra)
        self.assertIsNotNone(otra.used_at)

        with self.assertRaises(HTTPException) as ctx:  # segundo uso del mismo enlace
            self.restablecer("token-de-prueba", "otra-clave-456")
        self.assertEqual(ctx.exception.status_code, 400)

    def test_enlace_caducado_o_inventado_no_sirve(self):
        self.con_enlace("caducado", minutos=-1)
        for token in ("caducado", "inventado"):
            with self.assertRaises(HTTPException) as ctx:
                self.restablecer(token)
            self.assertEqual(ctx.exception.detail, recuperacion.MENSAJE_ENLACE_INVALIDO)
        self.db.refresh(self.user)
        self.assertTrue(auth.verify_password("vieja-clave", self.user.hashed_password))

    def test_solicitud_sin_enlace_todavia_no_sirve(self):
        self.pedir()  # el flujo aún no ha generado el token: token_hash es NULL
        with self.assertRaises(HTTPException):
            self.restablecer("cualquier-token")
        with self.assertRaises(ValidationError):  # y un token vacío ni siquiera llega al endpoint
            main.ResetPasswordRequest(token="", new_password="nueva-clave-123")

    def test_contrasena_demasiado_corta(self):
        with self.assertRaises(ValidationError):
            main.ResetPasswordRequest(token="x", new_password="1234567")


class SesionesTest(Base):
    """Cambiar la contraseña cierra las sesiones abiertas en todos los dispositivos."""

    def usuario_de(self, token):
        return auth.get_current_user(token, self.db)

    def no_vale(self, token):
        with self.assertRaises(HTTPException) as ctx:
            self.usuario_de(token)
        self.assertEqual(ctx.exception.status_code, 401)

    def login(self, clave):
        from fastapi.security import OAuth2PasswordRequestForm
        form = OAuth2PasswordRequestForm(username=CORREO, password=clave)
        return main.login(form, self.db)["access_token"]

    def test_la_sesion_abierta_deja_de_valer_al_restablecer_la_contrasena(self):
        movil = self.login("vieja-clave")  # sesión abierta en otro dispositivo
        self.assertEqual(self.usuario_de(movil).email, CORREO)

        self.con_enlace()
        main.reset_password(main.ResetPasswordRequest(token="token-de-prueba", new_password="nueva-clave-123"), self.db)

        self.no_vale(movil)
        self.assertEqual(self.usuario_de(self.login("nueva-clave-123")).email, CORREO)

    def test_otras_sesiones_del_mismo_usuario_siguen_validas_si_no_cambia(self):
        a, b = self.login("vieja-clave"), self.login("vieja-clave")
        self.assertEqual(self.usuario_de(a).id, self.usuario_de(b).id)

    def test_token_sin_huella_o_con_huella_falsa_no_vale(self):
        self.no_vale(auth.create_access_token({"sub": CORREO}))  # tokens de antes de esta regla
        self.no_vale(auth.create_access_token({"sub": CORREO, "pwd": "0" * 16}))

    def test_la_huella_no_revela_el_hash(self):
        huella = auth.huella_contrasena(self.user.hashed_password)
        self.assertEqual(len(huella), 16)
        self.assertNotIn(huella, self.user.hashed_password)


class ReglasContrasenaTest(Base):
    """Las mismas reglas en el registro y al restablecer: de 8 caracteres a 72 bytes (límite de bcrypt)."""

    def test_registro_exige_minimo_8_caracteres(self):
        with self.assertRaises(ValidationError) as ctx:
            schemas.UserCreate(email="b@example.com", password="1234567")
        self.assertIn("al menos 8", str(ctx.exception))
        self.assertEqual(schemas.UserCreate(email="b@example.com", password="12345678").password, "12345678")

    def test_maximo_72_bytes_cuenta_bytes_no_letras(self):
        schemas.UserCreate(email="b@example.com", password="a" * 72)
        for larga in ("a" * 73, "ñ" * 37):  # 37 eñes = 74 bytes en UTF-8
            with self.assertRaises(ValidationError, msg=larga):
                schemas.UserCreate(email="b@example.com", password=larga)
            with self.assertRaises(ValidationError, msg=larga):
                main.ResetPasswordRequest(token="x", new_password=larga)

    def test_registro_valido_guarda_la_cuenta(self):
        nuevo = main.register(schemas.UserCreate(email="b@example.com", password="clave-segura-1"), self.db)
        self.assertTrue(auth.verify_password("clave-segura-1", nuevo.hashed_password))


class LanzarEnvioTest(unittest.TestCase):
    def test_sin_configuracion_no_falla(self):
        with patch.dict("os.environ", {"GITHUB_DISPATCH_TOKEN": "", "GITHUB_REPO": ""}):
            recuperacion.lanzar_envio(1)  # solo deja constancia en el log

    def test_llama_a_la_api_de_github_con_el_id(self):
        with patch.dict("os.environ", {"GITHUB_DISPATCH_TOKEN": "tok", "GITHUB_REPO": "yo/repo"}), \
                patch("urllib.request.urlopen") as urlopen:
            urlopen.return_value.__enter__.return_value.status = 204
            recuperacion.lanzar_envio(42)
        peticion = urlopen.call_args.args[0]
        self.assertEqual(peticion.full_url,
                         "https://api.github.com/repos/yo/repo/actions/workflows/recuperar-contrasena.yml/dispatches")
        self.assertIn(b'"solicitud_id": "42"', peticion.data)
        self.assertEqual(peticion.get_header("Authorization"), "Bearer tok")

    def test_error_de_red_no_se_propaga(self):
        with patch.dict("os.environ", {"GITHUB_DISPATCH_TOKEN": "tok", "GITHUB_REPO": "yo/repo"}), \
                patch("urllib.request.urlopen", side_effect=OSError("sin red")):
            recuperacion.lanzar_envio(1)


if __name__ == "__main__":
    unittest.main()
