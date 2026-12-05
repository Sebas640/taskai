"""Tests del correo de recuperación (sin red ni base de datos).
Ejecutar desde la raíz:  python -m unittest discover -s automation -v"""
import hashlib
import unittest

import enviar_recuperacion as er


class RecuperacionTest(unittest.TestCase):
    def test_token_aleatorio_y_su_hash(self):
        t1, h1 = er.generar_token()
        t2, _ = er.generar_token()
        self.assertNotEqual(t1, t2)
        self.assertGreaterEqual(len(t1), 40)
        self.assertEqual(h1, hashlib.sha256(t1.encode()).hexdigest())  # igual que el backend

    def test_enlace(self):
        self.assertEqual(er.enlace("https://web.dev/", "abc"), "https://web.dev/restablecer?token=abc")

    def test_escapa_el_nombre_en_el_html(self):
        html = er.renderizar_html("<script>x</script>", "https://web.dev/restablecer?token=a&b")
        self.assertNotIn("<script>", html)
        self.assertIn("&lt;script&gt;", html)
        self.assertIn('href="https://web.dev/restablecer?token=a&amp;b"', html)

    def test_mensaje_con_texto_y_html(self):
        msg = er.construir_mensaje("taskai@gmail.com", "ana@example.com", "Ana", "https://web.dev/x")
        self.assertEqual(msg["To"], "ana@example.com")
        self.assertIn("contraseña", msg["Subject"])
        tipos = [p.get_content_type() for p in msg.iter_parts()]
        self.assertEqual(tipos, ["text/plain", "text/html"])
        self.assertIn("https://web.dev/x", msg.get_body(("plain",)).get_content())


if __name__ == "__main__":
    unittest.main()
