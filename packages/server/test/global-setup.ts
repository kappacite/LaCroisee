import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import type { TestProject } from 'vitest/node';

declare module 'vitest' {
  export interface ProvidedContext {
    runnerPath: string;
  }
}

export default function setup(project: TestProject): void {
  const script = fileURLToPath(new URL('../scripts/build-runner.mjs', import.meta.url));
  const runnerPath = fileURLToPath(new URL('../.cache/sandbox-runner.mjs', import.meta.url));
  execFileSync(process.execPath, [script, runnerPath], { stdio: 'inherit' });
  project.provide('runnerPath', runnerPath);
}
