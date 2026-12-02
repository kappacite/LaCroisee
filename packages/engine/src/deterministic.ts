let depth = 0;
let restore: (() => void) | undefined;

const forbid = (api: string) => (): never => {
  throw new Error(`non-deterministic API ${api} is forbidden in game rules; use ctx.random`);
};

function install(): () => void {
  const g = globalThis as unknown as { Math: Math; Date: DateConstructor };
  const origRandom = g.Math.random;
  const OrigDate = g.Date;
  // Subclass keeps instanceof and statics (UTC, parse); only no-arg construction and now() are blocked.
  class GuardedDate extends OrigDate {
    constructor(...args: unknown[]) {
      if (args.length === 0) forbid('new Date()')();
      super(...(args as [number]));
    }
    static override now = forbid('Date.now') as () => number;
  }
  g.Math.random = forbid('Math.random');
  g.Date = GuardedDate as unknown as DateConstructor;
  return () => {
    g.Math.random = origRandom;
    g.Date = OrigDate;
  };
}

export function deterministic<T>(fn: () => T): T {
  if (depth++ === 0) restore = install();
  try {
    return fn();
  } finally {
    if (--depth === 0) restore?.();
  }
}
