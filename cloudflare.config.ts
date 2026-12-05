import { bindings, defineConfig, defineWorker } from "cf/config";
import { createWorkersCacheConfig } from "@vinext/cloudflare/cache/config";

const cache = await createWorkersCacheConfig();

export default defineConfig({
  worker: defineWorker({
    ...cache,
    name: "level-h-gaming-lounge",
    entrypoint: "vinext/server/fetch-handler",
    compatibilityDate: "2026-12-05",
    assets: {
      htmlHandling: "none",
      notFoundHandling: "none",
      runWorkerFirst: ["/*", "!/_next/static/*", "!/*/_next/static/*"],
    },
    env: {
  ...cache.env,
  ASSETS: bindings.assets(),

  NEXT_PUBLIC_SUPABASE_URL: bindings.text(
    "https://vvghweukbbgjposmiomz.supabase.co"
  ),

  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: bindings.text(
    "sb_publishable_375epL2hYPMeSHveP3UAMA_vY1uYqQV"
  ),

  LEVELH_VAPID_PUBLIC_KEY: bindings.text(
    "BFPzFwybFG_CvyMpkYxRy-Yj6FZL69tPWq65qnGZNkJBc03b6Y1OkAfMTapJaZuIIQzMOh0idUbeGmv1grLqvjo"
  ),

  LEVELH_PUSH_DISPATCH_SECRET: bindings.secret(),
  LEVELH_VAPID_PRIVATE_KEY: bindings.secret(),
  RATE_LIMIT_SECRET: bindings.secret(),
  SUPABASE_SERVICE_ROLE_KEY: bindings.secret(),
},
  }),
});
