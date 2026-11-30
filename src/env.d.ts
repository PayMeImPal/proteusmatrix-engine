/// <reference types="astro/client" />

declare const __MATRIX_BUILD_ID__: string | undefined;

interface Env {
  ALLOW_DEV_EVAL_KEY?: string;
  SITE_ORIGIN?: string;
}

type Runtime = import('@astrojs/cloudflare').Runtime<Env>;

declare namespace App {
  interface Locals extends Runtime {}
}
