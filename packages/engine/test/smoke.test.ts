import { expect, test } from 'vitest';
import { ENGINE_API_VERSION } from '../src/index.ts';

test('engine api version', () => {
  expect(ENGINE_API_VERSION).toBe('1.0.0');
});
