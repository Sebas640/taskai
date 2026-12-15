"""Tests de "pedir otro consejo a la IA", con SQLite en memoria y Gemini simulado.
Ejecutar desde backend/:  python -m unittest test_consejo -v"""
import json
import unittest
from datetime import date
from unittest.mock import MagicMock, patch

from fastapi import HTTPException
from google.genai import errors
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import database
import demo
import main

HOY = date(2026, 12, 15)


def respuesta(consejo):
    r = MagicMock()
    r.text = json.dumps({"ai_analysis": consejo})
    return r


class ConsejoTest(unittest.TestCase):
    def setUp(self):
        engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
        database.Base.metadata.create_all(engine)
        self.db = sessionmaker(bind=engine)()
        self.ana = self.usuario("ana@example.com")
        self.tarea = self.nueva_tarea(self.ana)

    def tearDown(self):
        self.db.close()

    def usuario(self, email):
        u = database.User(email=email, hashed_password="x")
        self.db.add(u)
        self.db.commit()
        return u

    def nueva_tarea(self, user, **campos):
        t = database.Task(owner_id=user.id, title="Estudiar cálculo", category="Estudio", priority="Alta",
                          due_date="2026-12-19", ai_analysis="Haz ejercicios en bloques de 25 minutos.", **campos)
        self.db.add(t)
        self.db.commit()
        return t

    def pedir(self, tarea=None, user=None, efecto=None):
        """Pide otro consejo con Gemini simulado; devuelve (respuesta, mock de Gemini)."""
        with patch.object(main.client.models, "generate_content",
                          side_effect=efecto or [respuesta("Explica cada tema en voz alta, como si dieras la clase.")]) as gen, \
                patch("date_resolver.hoy_en_bogota", return_value=HOY):
            r = main.regenerar_consejo((tarea or self.tarea).id, self.db, user or self.ana)
        return r, gen

    def test_sustituye_el_consejo_y_lo_devuelve(self):
        r, _ = self.pedir()
        self.assertEqual(r["ai_analysis"], "Explica cada tema en voz alta, como si dieras la clase.")
        self.db.refresh(self.tarea)
        self.assertEqual(self.tarea.ai_analysis, r["ai_analysis"])

    def test_el_prompt_lleva_la_tarea_y_pide_algo_distinto_del_anterior(self):
        _, gen = self.pedir()
        llamada = gen.call_args.kwargs
        self.assertIn("Estudiar cálculo", llamada["contents"])
        self.assertIn("sábado, 19 de diciembre de 2026", llamada["contents"])
        prompt = llamada["config"].system_instruction
        self.assertIn("Haz ejercicios en bloques de 25 minutos.", prompt)
        self.assertIn("DIFERENTE", prompt)

    def test_si_la_ia_falla_se_conserva_el_consejo_anterior(self):
        saturada = errors.ServerError(503, {"error": {"code": 503, "message": "x", "status": "UNAVAILABLE"}})
        with self.assertRaises(HTTPException) as ctx:
            self.pedir(efecto=[saturada] * len(main.GEMINI_MODELS))
        self.assertEqual(ctx.exception.status_code, 503)
        self.db.refresh(self.tarea)
        self.assertEqual(self.tarea.ai_analysis, "Haz ejercicios en bloques de 25 minutos.")

    def test_respuesta_vacia_o_rota_no_borra_el_consejo(self):
        for mala in (respuesta("   "), MagicMock(text="esto no es json")):
            with self.assertRaises(HTTPException) as ctx:
                self.pedir(efecto=[mala])
            self.assertEqual(ctx.exception.status_code, 502)
        self.db.refresh(self.tarea)
        self.assertEqual(self.tarea.ai_analysis, "Haz ejercicios en bloques de 25 minutos.")

    def test_no_se_puede_con_tareas_de_otro_usuario(self):
        intruso = self.usuario("intruso@example.com")
        with self.assertRaises(HTTPException) as ctx:
            self.pedir(user=intruso)
        self.assertEqual(ctx.exception.status_code, 404)

    def test_limite_diario_por_usuario(self):
        for _ in range(main.LIMITE_CONSEJOS_DIARIO):
            self.pedir()
        with self.assertRaises(HTTPException) as ctx:
            self.pedir()
        self.assertEqual(ctx.exception.status_code, 429)
        # Otro usuario tiene su propio cupo.
        luis = self.usuario("luis@example.com")
        r, _ = self.pedir(tarea=self.nueva_tarea(luis), user=luis)
        self.assertTrue(r["ai_analysis"])

    def test_en_la_demo_cuenta_en_su_cupo_comun_de_ia(self):
        cuenta_demo = demo.obtener_usuario(self.db)
        tarea_demo = self.nueva_tarea(cuenta_demo)
        for _ in range(demo.LIMITE_IA_DIARIO):
            demo.consumir_uso_ia(self.db, HOY)
        with self.assertRaises(HTTPException) as ctx:
            self.pedir(tarea=tarea_demo, user=cuenta_demo)
        self.assertEqual(ctx.exception.detail, demo.MENSAJE_LIMITE_IA)


if __name__ == "__main__":
    unittest.main()
