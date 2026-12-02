// Preloaded with --import in the rules child process, before the runner. Afterwards nothing may be resolved
// (static import, import(), require) except the runner itself (process.argv[1]) and the rules file URL
// (process.argv[2]): no node:* builtin, no package, no other file, no data: URL.
// registerHooks (in-thread, synchronous) rather than module.register: no loader worker thread to permit.
import { registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';

const allowed = new Set([pathToFileURL(process.argv[1] ?? '').href, process.argv[2]]);

registerHooks({
  resolve(specifier, context, nextResolve) {
    // check the specifier before resolving: resolution itself may probe the file system
    if (allowed.has(specifier)) {
      const r = nextResolve(specifier, context);
      if (allowed.has(r.url)) return r;
    }
    throw new Error(`import of '${specifier}' is not allowed in game rules`);
  },
});
