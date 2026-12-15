"""Tests de la cuenta de demostración, con SQLite en memoria.
Ejecutar desde backend/:  python -m unittest test_demo -v"""
import unittest
from datetime import date, datetime, timedelta

from fastapi import BackgroundTasks, HTTPException
from jose import jwt
from pydantic import ValidationError
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import auth
import database
import demo
import main
import schemas

HOY = date(2026, 12, 15)
AHORA = datetime(2026, 12, 15, 14, 0)  # UTC


class DemoTest(unittest.TestCase):
    def setUp(self):
        engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
        database.Base.metadata.create_all(engine)
        self.db = sessionmaker(bind=engine)()

    def tearDown(self):
        self.db.close()

    def tareas(self, user):
        return self.db.query(database.Task).filter_by(owner_id=user.id).all()

    def test_entrar_crea_la_cuenta_con_tareas_de_ejemplo_y_token_de_demo(self):
        r = main.login_demo(self.db)
        datos = jwt.decode(r["access_token"], auth.SECRET_KEY, algorithms=[auth.ALGORITHM])
        self.assertEqual(datos["sub"], demo.DEMO_EMAIL)
        self.assertIs(datos["demo"], True)
        user = demo.obtener_usuario(self.db)
        self.assertEqual(len(self.tareas(user)), len(demo.TAREAS_EJEMPLO))

    def test_fechas_de_ejemplo_relativas_a_hoy(self):
        user = demo.obtener_usuario(self.db)
        demo.reiniciar_si_toca(self.db, user, AHORA, HOY)
        fechas = {t.title: t.due_date for t in self.tareas(user)}
        self.assertEqual(fechas["Entregar el informe de ventas del trimestre"], "2026-12-15")  # hoy
        self.assertEqual(fechas["Pagar la factura de internet"], "2026-12-13")  # vencida
        self.assertIsNone(fechas["Leer 20 páginas del libro del club de lectura"])

    def test_en_el_panel_se_ven_en_el_orden_de_la_lista(self):
        user = demo.obtener_usuario(self.db)
        demo.reiniciar_si_toca(self.db, user, AHORA, HOY)
        # El panel ordena por id descendente ("más recientes").
        panel = [t.title for t in sorted(self.tareas(user), key=lambda t: -t.id)]
        self.assertEqual(panel, [t[1] for t in demo.TAREAS_EJEMPLO])

    def test_se_reinicia_pasados_30_minutos_o_si_quedo_vacia(self):
        user = demo.obtener_usuario(self.db)
        demo.reiniciar_si_toca(self.db, user, AHORA, HOY)
        self.db.add(database.Task(owner_id=user.id, title="Algo que escribió un visitante"))
        self.db.commit()

        # A los 10 minutos se conserva lo que hizo el visitante.
        self.assertFalse(demo.reiniciar_si_toca(self.db, user, AHORA + timedelta(minutes=10), HOY))
        self.assertEqual(len(self.tareas(user)), len(demo.TAREAS_EJEMPLO) + 1)

        # A los 31, vuelve a las tareas de ejemplo.
        self.assertTrue(demo.reiniciar_si_toca(self.db, user, AHORA + timedelta(minutes=31), HOY))
        self.assertEqual(len(self.tareas(user)), len(demo.TAREAS_EJEMPLO))

        # Si alguien la vació, se repone aunque no hayan pasado 30 minutos.
        self.db.query(database.Task).filter_by(owner_id=user.id).delete()
        self.db.commit()
        self.assertTrue(demo.reiniciar_si_toca(self.db, user, AHORA + timedelta(minutes=32), HOY))

    def test_el_reinicio_no_toca_las_tareas_de_otros_usuarios(self):
        otro = database.User(email="ana@example.com", hashed_password="x")
        self.db.add(otro)
        self.db.commit()
        self.db.add(database.Task(owner_id=otro.id, title="Tarea de Ana"))
        self.db.commit()
        demo.reiniciar_si_toca(self.db, demo.obtener_usuario(self.db), AHORA, HOY)
        self.assertEqual([t.title for t in self.tareas(otro)], ["Tarea de Ana"])

    def test_limite_diario_de_ia(self):
        for _ in range(demo.LIMITE_IA_DIARIO):
            self.assertTrue(demo.consumir_uso_ia(self.db, HOY))
        self.assertFalse(demo.consumir_uso_ia(self.db, HOY))
        self.assertTrue(demo.consumir_uso_ia(self.db, HOY + timedelta(days=1)))  # al día siguiente

    def test_process_task_responde_429_al_agotar_el_limite(self):
        user = demo.obtener_usuario(self.db)
        for _ in range(demo.LIMITE_IA_DIARIO):
            demo.consumir_uso_ia(self.db, main.date_resolver.hoy_en_bogota())
        import asyncio
        with self.assertRaises(HTTPException) as ctx:
            asyncio.run(main.process_and_save(main.TaskRequest(text="Mañana gimnasio"), self.db, user))
        self.assertEqual(ctx.exception.status_code, 429)
        self.assertEqual(ctx.exception.detail, demo.MENSAJE_LIMITE_IA)

    def test_nadie_puede_registrarse_ni_recuperar_con_el_correo_demo(self):
        with self.assertRaises(ValidationError):
            schemas.UserCreate(email=demo.DEMO_EMAIL, password="clave-segura-1")
        with self.assertRaises(ValidationError):
            main.ForgotPasswordRequest(email=demo.DEMO_EMAIL)

        # Aunque el correo llegara al endpoint (saltando la validación), la demo no recibe enlaces.
        demo.obtener_usuario(self.db)
        tareas = BackgroundTasks()
        main.forgot_password(main.ForgotPasswordRequest.model_construct(email=demo.DEMO_EMAIL), tareas, self.db)
        self.assertEqual(tareas.tasks, [])
        self.assertEqual(self.db.query(database.PasswordReset).count(), 0)

    def test_no_se_puede_entrar_con_contrasena(self):
        user = demo.obtener_usuario(self.db)
        for intento in ("", "demo", "password", "12345678"):
            self.assertFalse(auth.verify_password(intento, user.hashed_password))


if __name__ == "__main__":
    unittest.main()
