"""Tests de la validación de DATABASE_URL. Desde backend/:  python -m unittest test_database_url -v"""
import unittest

from database import normalizar_url

SECRETO = "S3cr3t0"
BUENA = f"postgresql://usuario:{SECRETO}@ep-ejemplo.us-east-1.aws.neon.tech/neondb?sslmode=require"


class NormalizarUrlTest(unittest.TestCase):
    def test_acepta_la_cadena_correcta(self):
        self.assertEqual(normalizar_url(BUENA), BUENA)

    def test_corrige_espacios_comillas_y_saltos_de_linea(self):
        self.assertEqual(normalizar_url(f"  '{BUENA}'\n"), BUENA)
        self.assertEqual(normalizar_url(f'"{BUENA}"'), BUENA)

    def test_convierte_el_alias_postgres(self):
        self.assertEqual(normalizar_url(BUENA.replace("postgresql://", "postgres://")), BUENA)

    def test_explica_si_se_pego_la_linea_entera_del_env(self):
        with self.assertRaises(RuntimeError) as ctx:
            normalizar_url(f"DATABASE_URL={BUENA}")
        self.assertIn("pega solo el valor", str(ctx.exception))

    def test_explica_si_se_pego_el_comando_psql(self):
        with self.assertRaises(RuntimeError) as ctx:
            normalizar_url(f"psql '{BUENA}'")
        self.assertIn("comando de psql", str(ctx.exception))

    def test_el_error_nunca_revela_la_contrasena(self):
        for mala in (f"DATABASE_URL={BUENA}", f"psql '{BUENA}'", f"mysql://u:{SECRETO}@h/db"):
            with self.assertRaises(RuntimeError) as ctx:
                normalizar_url(mala)
            self.assertNotIn(SECRETO, str(ctx.exception))


if __name__ == "__main__":
    unittest.main()
