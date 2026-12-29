// Resolves the platform-only `sdk` module to an in-memory stub so tgcloud/ modules can run under Node.
import { register } from 'node:module';

register('./sdk-loader.mjs', import.meta.url);
