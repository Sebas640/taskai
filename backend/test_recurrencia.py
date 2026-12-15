"""Tests de las tareas recurrentes: reglas, endpoints (SQLite en memoria) e IA simulada.
Ejecutar desde backend/:  python -m unittest test_recurrencia -v"""
import asyncio
import json
import unittest
from datetime import date
from unittest.mock import MagicMock, patch

from fastapi import HTTPException
from pydantic import ValidationError
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import database
import main
import recurrencia as r

LUNES = date(2026, 12, 14)
MARTES = date(2026, 12, 15)


class ReglasTest(unittest.TestCase):
    def test_detecta_la_repeticion(self):
        casos = {
            "Ir al gimnasio todos los lunes": "semanal",
            "Clase de inglés cada miércoles": "semanal",
            "Todos los sábados limpiar la casa": "semanal",
            "Revisar el correo de la empresa cada semana": "semanal",
            "Tomar la pastilla todos los días": "diaria",
            "Regar las plantas a diario": "diaria",
            "Pagar el arriendo el 5 de cada mes": "mensual",
            "Revisar los gastos mensualmente": "mensual",
            "El próximo lunes tengo examen": None,
            "Mañana por la mañana llamar a mamá": None,
        }
        for texto, esperado in casos.items():
            self.assertEqual(r.detectar(texto), esperado, texto)

    def test_primera_fecha_incluye_hoy(self):
        self.assertEqual(r.primera_fecha("todos los lunes", "semanal", LUNES), LUNES)
        self.assertEqual(r.primera_fecha("todos los lunes", "semanal", MARTES), date(2026, 12, 21))
        self.assertEqual(r.primera_fecha("cada día", "diaria", MARTES), MARTES)
        self.assertIsNone(r.primera_fecha("cada semana", "semanal", MARTES))  # no concreta el día

    def test_primera_fecha_mensual(self):
        self.assertEqual(r.primera_fecha("el 20 de cada mes", "mensual", MARTES), date(2026, 12, 20))
        self.assertEqual(r.primera_fecha("el 5 de cada mes", "mensual", MARTES), date(2027, 1, 5))
        self.assertEqual(r.primera_fecha("el 31 de cada mes", "mensual", date(2027, 2, 10)), date(2027, 2, 28))

    def test_siguiente(self):
        self.assertEqual(r.siguiente(LUNES, "semanal", LUNES), date(2026, 12, 21))
        self.assertEqual(r.siguiente(MARTES, "diaria", MARTES), date(2026, 12, 16))
        self.assertEqual(r.siguiente(date(2026, 12, 5), "mensual", MARTES), date(2027, 1, 5))

    def test_siguiente_nunca_cae_en_el_pasado(self):
        # Gimnasio del lunes 30/11 completado el martes 15/12: la siguiente es el lunes 21/12.
        self.assertEqual(r.siguiente(date(2026, 11, 30), "semanal", MARTES), date(2026, 12, 21))

    def test_mensual_conserva_el_dia_original(self):
        self.assertEqual(r.siguiente(date(2027, 1, 31), "mensual", date(2027, 1, 31)), date(2027, 2, 28))
        self.assertEqual(r.siguiente(date(2027, 1, 31), "mensual", date(2027, 3, 1)), date(2027, 3, 31))


class Base(unittest.TestCase):
    def setUp(self):
        engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
        database.Base.metadata.create_all(engine)
        self.db = sessionmaker(bind=engine)()
        self.user = database.User(email="ana@example.com", hashed_password="x")
        self.db.add(self.user)
        self.db.commit()

    def tearDown(self):
        self.db.close()

    def tarea(self, **campos):
        t = database.Task(owner_id=self.user.id, title="Ir al gimnasio", category="Salud", priority="Media",
                          completed=False, ai_analysis="Prepara la ropa.", **campos)
        self.db.add(t)
        self.db.commit()
        return t

    def alternar(self, t):
        with patch("date_resolver.hoy_en_bogota", return_value=MARTES):
            return asyncio.run(main.toggle_task_status(t.id, self.db, self.user))


class CompletarTest(Base):
    def test_completar_crea_la_siguiente_y_la_serie_continua_en_ella(self):
        t = self.tarea(due_date="2026-12-14", recurrence="semanal")
        resp = self.alternar(t)
        self.assertTrue(resp["completed"])
        self.assertIsNone(resp["recurrence"])
        sig = resp["siguiente"]
        self.assertEqual((sig["due_date"], sig["recurrence"], sig["title"], sig["completed"]),
                         ("2026-12-21", "semanal", "Ir al gimnasio", False))
        self.assertEqual(self.db.query(database.Task).count(), 2)

    def test_desmarcar_y_volver_a_marcar_no_duplica(self):
        t = self.tarea(due_date="2026-12-14", recurrence="semanal")
        self.alternar(t)
        self.assertIsNone(self.alternar(t)["siguiente"])  # desmarcar
        self.assertIsNone(self.alternar(t)["siguiente"])  # marcar otra vez: ya no es recurrente
        self.assertEqual(self.db.query(database.Task).count(), 2)

    def test_tarea_normal_no_crea_nada(self):
        resp = self.alternar(self.tarea(due_date="2026-12-14"))
        self.assertIsNone(resp["siguiente"])
        self.assertEqual(self.db.query(database.Task).count(), 1)


class EditarTest(Base):
    def editar(self, t, **campos):
        return asyncio.run(main.update_task_manual(t.id, main.TaskUpdate(**campos), self.db, self.user))

    def test_activar_y_quitar_la_repeticion(self):
        t = self.tarea(due_date="2026-12-20")
        self.assertEqual(self.editar(t, recurrence="mensual")["recurrence"], "mensual")
        self.assertIsNone(self.editar(t, recurrence="")["recurrence"])

    def test_repetir_sin_fecha_no_se_permite(self):
        t = self.tarea()
        with self.assertRaises(HTTPException) as ctx:
            self.editar(t, recurrence="semanal")
        self.assertEqual(ctx.exception.status_code, 422)
        t2 = self.tarea(due_date="2026-12-20", recurrence="semanal")
        with self.assertRaises(HTTPException):
            self.editar(t2, due_date=None)  # quitar la fecha de una que se repite

    def test_valor_desconocido(self):
        with self.assertRaises(ValidationError):
            main.TaskUpdate(recurrence="cada rato")


class CrearConIATest(Base):
    def crear(self, texto, hoy):
        respuesta = MagicMock()
        respuesta.text = json.dumps({"title": "Ir al gimnasio", "category": "Salud", "priority": "Media",
                                     "detected_date": None, "ai_analysis": "Prepara la ropa."})
        with patch.object(main.client.models, "generate_content", return_value=respuesta) as gen, \
                patch("date_resolver.hoy_en_bogota", return_value=hoy):
            resp = asyncio.run(main.process_and_save(main.TaskRequest(text=texto), self.db, self.user))
        return resp, gen.call_args.kwargs["config"].system_instruction

    def test_todos_los_lunes_dicho_un_lunes_empieza_hoy(self):
        resp, prompt = self.crear("Ir al gimnasio todos los lunes", LUNES)
        self.assertEqual((resp["recurrence"], resp["due_date"]), ("semanal", "2026-12-14"))
        self.assertIn("NO la incluyas en el título", prompt)

    def test_cada_dia_sin_fecha_empieza_hoy(self):
        resp, _ = self.crear("Tomar la pastilla cada día", MARTES)
        self.assertEqual((resp["recurrence"], resp["due_date"]), ("diaria", "2026-12-15"))

    def test_sin_repeticion_todo_igual(self):
        resp, prompt = self.crear("El próximo lunes tengo examen", MARTES)
        self.assertIsNone(resp["recurrence"])
        self.assertEqual(resp["due_date"], "2026-12-21")
        self.assertNotIn("se repite", prompt)


if __name__ == "__main__":
    unittest.main()
