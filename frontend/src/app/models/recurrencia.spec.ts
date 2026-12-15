import { describirRecurrencia } from './recurrencia';

describe('describirRecurrencia', () => {
  it('describe cada tipo usando la fecha de la tarea', () => {
    expect(describirRecurrencia(null, '2026-12-14')).toBeNull();
    expect(describirRecurrencia('diaria', '2026-12-14')).toBe('Cada día');
    expect(describirRecurrencia('semanal', '2026-12-14')).toBe('Cada lunes');  // 14/12/2026 es lunes
    expect(describirRecurrencia('mensual', '2026-12-05')).toBe('Cada mes, el día 5');
  });

  it('sin fecha, una descripción genérica', () => {
    expect(describirRecurrencia('semanal', null)).toBe('Cada semana');
    expect(describirRecurrencia('mensual', null)).toBe('Cada mes');
  });
});
