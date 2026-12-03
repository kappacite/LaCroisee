// @vitest-environment jsdom
import { beforeEach, expect, test } from 'vitest';
import { clearSession, loadSession, normalizeCode, saveSession } from '../src/session';

beforeEach(() => localStorage.clear());

test('normalizeCode', () => expect(normalizeCode(' abcd-2345 ')).toBe('ABCD2345'));

test('aller-retour, effacement, JSON corrompu', () => {
  saveSession('ABCD2345', { token: 't', seat: 's1' });
  expect(loadSession('ABCD2345')).toEqual({ token: 't', seat: 's1' });
  clearSession('ABCD2345');
  expect(loadSession('ABCD2345')).toBeNull();
  localStorage.setItem('wg:session:X', '{oops');
  expect(loadSession('X')).toBeNull();
});
