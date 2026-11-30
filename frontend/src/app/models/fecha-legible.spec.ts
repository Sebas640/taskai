import { describirFecha } from './fecha-legible';

// "Hoy" fijo para que los tests no dependan del día en que se ejecutan: lunes 30/11/2026, por la noche
// (a las 21:00 en Colombia ya es 1 de diciembre en UTC: no debe afectar).
const HOY = new Date(2026, 10, 30, 21, 0);
const ver = (iso: string | null, completada = false) => describirFecha(iso, completada, HOY);

describe('describirFecha', () => {
  it('hoy, mañana y ayer', () => {
    expect(ver('2026-11-30')).toEqual({ texto: 'Hoy', estado: 'hoy' });
    expect(ver('2026-12-01')).toEqual({ texto: 'Mañana', estado: 'manana' });
    expect(ver('2026-11-29')).toEqual({ texto: 'Ayer (vencida)', estado: 'vencida' });
  });

  it('fechas futuras con el día de la semana correcto', () => {
    expect(ver('2026-12-02').texto).toBe('Miércoles 2 de diciembre');
    expect(ver('2026-12-05').texto).toBe('Sábado 5 de diciembre');
  });

  it('añade el año solo si no es el actual', () => {
    expect(ver('2027-01-04')).toEqual({ texto: 'Lunes 4 de enero de 2027', estado: 'normal' });
  });

  it('una fecha pasada solo se marca como vencida si la tarea sigue pendiente', () => {
    expect(ver('2026-11-28')).toEqual({ texto: 'Sábado 28 de noviembre (vencida)', estado: 'vencida' });
    expect(ver('2026-11-28', true)).toEqual({ texto: 'Sábado 28 de noviembre', estado: 'normal' });
  });

  it('sin fecha o con un formato inesperado', () => {
    expect(ver(null)).toEqual({ texto: 'Sin fecha fijada', estado: 'sin-fecha' });
    expect(ver('5 de mayo')).toEqual({ texto: '5 de mayo', estado: 'normal' });
  });
});
