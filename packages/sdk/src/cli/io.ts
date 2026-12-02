import fs from 'node:fs';
import type { Writable } from 'node:stream';

/** Run `fn` with a JSONL line writer targeting a file path, a Writable, or stdout. */
export async function withOutput(
  out: string | Writable | undefined,
  fn: (line: (x: unknown) => void) => void | Promise<void>,
): Promise<void> {
  const stream = typeof out === 'string' ? fs.createWriteStream(out) : (out ?? process.stdout);
  await fn((x) => void stream.write(JSON.stringify(x) + '\n'));
  if (typeof out === 'string') {
    await new Promise<void>((resolve, reject) => stream.once('error', reject).end(resolve));
  }
}
