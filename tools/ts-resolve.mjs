/**
 * Node module resolve hook: lets the UI's TypeScript modules import each other without file
 * extensions (as Angular does), so tools can run them with Node's type stripping.
 *
 *   import { register } from 'node:module';
 *   register('./ts-resolve.mjs', import.meta.url);
 */
export async function resolve(specifier, context, next) {
  if (/^\.\.?\//.test(specifier) && !/\.[cm]?[jt]s$/.test(specifier) && context.parentURL?.endsWith('.ts')) {
    try {
      return await next(`${specifier}.ts`, context);
    } catch {
      // fall through to the default resolution
    }
  }
  return next(specifier, context);
}
