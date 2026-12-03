// @vitest-environment jsdom
import { expect, test } from 'vitest';
import { navigate, parseRoute } from '../src/router';

test('parseRoute', () => {
  expect(parseRoute('/r/abcd2345')).toEqual({ name: 'room', code: 'ABCD2345' });
  expect(parseRoute('/admin')).toEqual({ name: 'admin' });
  expect(parseRoute('/')).toEqual({ name: 'catalog' });
  expect(parseRoute('/x')).toEqual({ name: 'notFound' });
  expect(parseRoute('/r/%E0%A4%A')).toEqual({ name: 'notFound' });
});

test('navigate pousse l’historique et notifie', () => {
  let n = 0;
  window.addEventListener('wg:navigate', () => n++);
  navigate('/admin');
  expect(location.pathname).toBe('/admin');
  expect(n).toBe(1);
});
