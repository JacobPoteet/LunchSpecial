import { bindings, defineConfig } from "cf/config";

// The Worker, for `vite dev`, `vite build` and `cf deploy`. The D1 tooling
// (`wrangler d1 …`) can't read this file, so wrangler.jsonc repeats the
// database for it; worker/config.test.ts keeps the two the same.
//
// Secrets are set with `wrangler secret put` and persist across deploys. They
// are not declared here, because a declared secret is a required one and most
// of these are optional. Their types live in worker/env.d.ts.
export default defineConfig({
  worker: {
    name: "lunch-special",
    entrypoint: "worker/index.ts",
    compatibilityDate: "2026-07-01",
    compatibilityFlags: ["nodejs_compat"],
    assets: {
      notFoundHandling: "single-page-application",
      runWorkerFirst: ["/api/*"],
    },
    observability: {
      enabled: true,
    },
    env: {
      DB: bindings.d1({
        name: "lunch-special-db",
        id: "f331205d-c816-48c9-b099-0fb15b7605ba",
      }),
      // Where the back office's "File an issue" button posts. Not a secret: the
      // repo is public and the name is worth being greppable. The token that
      // goes with it is one.
      GITHUB_REPO: bindings.text("JacobPoteet/LunchSpecial"),
      // Which build an error came from (worker/faults.ts): the commit names its
      // source maps, and the deploy time tells a regression from an old build.
      // Empty outside CI.
      BUILD_COMMIT: bindings.text((process.env.GITHUB_SHA ?? "").slice(0, 7)),
      BUILD_VERSION: bindings.text(/^v\d/.test(process.env.GITHUB_REF_NAME ?? "") ? process.env.GITHUB_REF_NAME! : ""),
      CF_VERSION_METADATA: bindings.versionMetadata(),
    },
  },
});
