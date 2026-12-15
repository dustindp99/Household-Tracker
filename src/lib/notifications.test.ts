import { formatTime, fromMinutes, toMinutes } from './notifications';

jest.mock('./supabase', () => ({ supabase: {} }));

it('converts times to minutes and back, wrapping around midnight', () => {
  expect(toMinutes('08:15:00')).toBe(495);
  expect(fromMinutes(495)).toBe('08:15');
  expect(fromMinutes(-15)).toBe('23:45');
  expect(fromMinutes(1440)).toBe('00:00');
});

it('formats a time for display', () => {
  expect(formatTime('08:15')).toMatch(/^0?8:15/);
  expect(formatTime('20:00')).toMatch(/^(8:00|20:00)/);
});
