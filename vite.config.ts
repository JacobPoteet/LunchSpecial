import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { cloudflare } from "@cloudflare/vite-plugin";
import type { BuildInfo } from "./shared/build.ts";
import { devVarNames } from "./shared/devvars";

/**
 * One git command, or "" if it can't be answered. Nothing here may throw: a
 * build with no git binary, no history, or a checkout that isn't a repository
 * at all still has to produce a bundle.
 */
function git(...args: string[]): string {
  try {
    return execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return "";
  }
}

/**
 * What this bundle knows about itself, baked in as `__BUILD__` below and put on
 * screen by src/game/BuildTag.tsx and the admin nav.
 *
 * CI's environment is read *first*, and that ordering is the load-bearing part:
 * a default actions/checkout is shallow and carries no tags, so `git describe`
 * there would either fail or name the wrong thing, while GITHUB_REF_NAME is
 * exactly the tag that triggered the deploy. A local build has no such
 * variables and falls through to git. Neither is available in some sandboxes,
 * and that's a supported state too — see shared/build.ts.
 *
 * The version is the one field that is NOT simply the ref. GITHUB_REF_NAME is
 * a tag on a tag push and a branch on a manual dispatch, and the branch is
 * what production printed for a week. So the ref is only taken as the version
 * when it looks like one, and otherwise the nearest `v*` tag behind HEAD is
 * asked for — which is why deploy.yml checks out the full history.
 *
 * Read once, when vite loads this config. Under `npm run dev` that means the
 * value is fixed at server start and a commit made mid-session won't show up
 * until the server restarts.
 */
function buildInfo(): BuildInfo {
  const ci = process.env.GITHUB_SHA ?? "";
  const ref = process.env.GITHUB_REF_NAME || git("rev-parse", "--abbrev-ref", "HEAD");
  return {
    commit: ci || git("rev-parse", "HEAD"),
    version: /^v\d/.test(ref) ? ref : git("describe", "--tags", "--abbrev=0", "--match", "v*"),
    ref,
    time: `${new Date().toISOString().slice(0, 16)}Z`,
    // A CI checkout is clean by construction, and asking git would cost a
    // subprocess to be told so. Untracked files don't count: a stray backup or
    // an unlicensed audio file in the working tree isn't a different build.
    dirty: ci ? false : git("status", "--porcelain", "--untracked-files=no") !== "",
  };
}

/**
 * The secrets `.dev.vars` sets, declared for the dev Worker. The plugin hands it
 * only declared secrets, and cloudflare.config.ts can't declare them: there, a
 * declared secret is one every deploy requires.
 */
function localSecrets(): Record<string, { type: "secret" }> {
  if (!existsSync(".dev.vars")) return {};
  return Object.fromEntries(devVarNames(readFileSync(".dev.vars", "utf8")).map((name) => [name, { type: "secret" }]));
}

export default defineConfig(({ command, isPreview }) => ({
  plugins: [
    react(),
    // Local D1 stays where `wrangler d1 --local` puts it, so `npm run db:*` and
    // `vite dev` read one database. The plugin's own default is
    // .cloudflare/state, and `wrangler d1 export` can't be pointed there.
    cloudflare({
      persistState: { path: ".wrangler/state" },
      config: (loaded) =>
        command === "serve" && !isPreview && loaded.worker
          ? { ...loaded, worker: { ...loaded.worker, env: { ...loaded.worker.env, ...localSecrets() } } }
          : loaded,
    }),
  ],
  define: {
    // Replaced textually at build time, so it must be JSON. Declared for the
    // app's typechecker in src/vite-env.d.ts; deliberately not referenced from
    // worker code, which is built by the same pipeline but has no use for it.
    __BUILD__: JSON.stringify(buildInfo()),
  },
  // Vite handles the common audio extensions already, but not .m4a/.opus, and
  // the music bed is one of those. Without this the glob in src/audio/engine.ts
  // wouldn't resolve it to a URL.
  assetsInclude: ["**/*.m4a", "**/*.opus"],
  build: {
    // Maps that no file points at. deploy.yml keeps them, so a minified stack in
    // a bug report can be read (scripts/fault.mjs).
    sourcemap: "hidden",
    // Audio must stay a file, never a base64 data URI. The default inlines any
    // asset under 4KB, which several of the short one-shots will be — and an
    // inlined sound is bytes in the JS bundle that every visitor parses whether
    // or not they ever unmute, on a page whose whole audio strategy is to cost
    // nothing until a gesture. Everything else keeps the default behaviour.
    assetsInlineLimit: (filePath: string) =>
      /\.(wav|m4a|opus|mp3|ogg|flac)$/i.test(filePath) ? false : undefined,
  },
  server: {
    // Allow the cloudflared quick-tunnel host through Vite's dev-server host
    // check so `npm run tunnel` works for Discord Activity testing (otherwise
    // Vite 403s the *.trycloudflare.com Host header). Dev-only; no prod effect.
    allowedHosts: [".trycloudflare.com"],
  },
}));
