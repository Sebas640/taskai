"""Tests de la edición manual de tareas (PUT /api/tasks/{id}), sin base de datos real.
Ejecutar desde backend/:  python -m unittest test_task_update -v"""
import asyncio
import unittest
from datetime import datetime
from types import SimpleNamespace

from fastapi import HTTPException
from pydantic import ValidationError

import main
from main import TaskUpdate


class ValidacionTest(unittest.TestCase):
    def test_limpia_espacios_y_normaliza_la_prioridad(self):
        p = TaskUpdate(title="  Entregar informe ", category=" Trabajo", priority="alta")
        self.assertEqual((p.title, p.category, p.priority), ("Entregar informe", "Trabajo", "Alta"))

    def test_rechaza_titulo_o_categoria_vacios(self):
        for campos in ({"title": "   "}, {"title": None}, {"category": ""}):
            with self.assertRaises(ValidationError, msg=campos):
                TaskUpdate(**campos)

    def test_rechaza_prioridad_desconocida(self):
        with self.assertRaises(ValidationError):
            TaskUpdate(priority="Urgente")

    def test_fecha_exige_formato_aaaa_mm_dd(self):
        self.assertEqual(TaskUpdate(due_date="2026-12-05").due_date, "2026-12-05")
        for mala in ("05/12/2026", "20261205", "2026-02-30", "mañana"):
            with self.assertRaises(ValidationError, msg=mala):
                TaskUpdate(due_date=mala)

    def test_fecha_vacia_o_nula_quita_la_fecha(self):
        for vacia in (None, "", "  "):
            p = TaskUpdate(due_date=vacia)
            self.assertIsNone(p.due_date)
            self.assertIn("due_date", p.model_fields_set)  # se envió: debe borrarse, no ignorarse

    def test_campos_no_enviados_no_se_tocan(self):
        self.assertEqual(TaskUpdate(title="Nuevo").model_dump(exclude_unset=True), {"title": "Nuevo"})


# --- Endpoint con una base de datos simulada ---

ENVIADO = datetime(2026, 11, 27, 18, 0)


def tarea(**cambios):
    base = dict(id=7, title="Revisar informe", due_date="2026-12-01", category="Trabajo", priority="Media",
                completed=False, ai_analysis="Empieza hoy.", owner_id=1, recurrence=None,
                reminder_day_before_sent_at=ENVIADO, reminder_same_day_sent_at=ENVIADO)
    return SimpleNamespace(**{**base, **cambios})


class FakeQuery:
    def __init__(self, resultado):
        self.resultado = resultado

    def filter(self, *condiciones):
        return self

    def first(self):
        return self.resultado


class FakeDB:
    def __init__(self, resultado):
        self.resultado, self.commits = resultado, 0

    def query(self, modelo):
        return FakeQuery(self.resultado)

    def commit(self):
        self.commits += 1

    def refresh(self, obj): pass
    def rollback(self): pass


def editar(t, **campos):
    db = FakeDB(t)
    r = asyncio.run(main.update_task_manual(t.id if t else 99, TaskUpdate(**campos), db,
                                            SimpleNamespace(id=1)))
    return r, db


class EndpointTest(unittest.TestCase):
    def test_actualiza_solo_los_campos_enviados(self):
        t = tarea()
        r, db = editar(t, title="Revisar informe final", priority="Alta")
        self.assertEqual((r["title"], r["priority"], r["category"]), ("Revisar informe final", "Alta", "Trabajo"))
        self.assertEqual(r["ai_analysis"], "Empieza hoy.")  # el consejo de la IA se conserva
        self.assertEqual(db.commits, 1)

    def test_cambiar_la_fecha_reactiva_los_recordatorios(self):
        t = tarea()
        editar(t, due_date="2026-12-10")
        self.assertEqual(t.due_date, "2026-12-10")
        self.assertIsNone(t.reminder_day_before_sent_at)
        self.assertIsNone(t.reminder_same_day_sent_at)

    def test_misma_fecha_no_repite_recordatorios(self):
        t = tarea()
        editar(t, due_date="2026-12-01", title="Otro título")
        self.assertEqual(t.reminder_day_before_sent_at, ENVIADO)
        self.assertEqual(t.reminder_same_day_sent_at, ENVIADO)

    def test_quitar_la_fecha(self):
        t = tarea()
        r, _ = editar(t, due_date=None)
        self.assertIsNone(r["due_date"])
        self.assertIsNone(t.reminder_same_day_sent_at)

    def test_tarea_inexistente_o_ajena_da_404(self):
        with self.assertRaises(HTTPException) as ctx:
            editar(None, title="x")
        self.assertEqual(ctx.exception.status_code, 404)


if __name__ == "__main__":
    unittest.main()
