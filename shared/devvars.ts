/**
 * The names a `.dev.vars` file sets. vite.config.ts declares them to the dev
 * Worker, because the Cloudflare plugin hands over only declared secrets.
 */
export function devVarNames(text: string): string[] {
  return [...text.matchAll(/^[ \t]*(?:export[ \t]+)?([A-Za-z_]\w*)[ \t]*=/gm)].map((m) => m[1]);
}
