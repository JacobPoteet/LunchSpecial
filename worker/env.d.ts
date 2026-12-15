// The Worker's secrets. `cf workers types` knows the bindings cloudflare.config.ts
// declares, and secrets are left out of it there, so their types are spelled
// here. A new one goes in this file and in .dev.vars.example;
// shared/conventions.test.ts holds the two together.
declare namespace Cloudflare {
  interface Env {
    ADMIN_PASSWORD: string;
    SESSION_SECRET: string;
    DISCORD_CLIENT_ID: string;
    DISCORD_CLIENT_SECRET: string;
    DISCORD_PUBLIC_KEY: string;
    PLAYER_ID_SECRET: string;
    GITHUB_TOKEN: string;
  }
}
