// This file can be replaced during build by using the `fileReplacements` array.
// `ng build` replaces `environment.ts` with `environment.prod.ts`.
// The list of file replacements can be found in `angular.json`.

// src/environments/environment.ts (desarrollo)
export const environment = {
  /** Verificación anti-robots (Cloudflare Turnstile) del registro de clientes; vacío = apagada */
  turnstileSiteKey: '',
  production: false,
  supabaseUrl: 'https://mswqdzpsynvdanxdfidf.supabase.co',
  supabaseKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im1zd3FkenBzeW52ZGFueGRmaWRmIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODk2ODcyNTQsImV4cCI6MjEwNTI2MzI1NH0.HsrN07w2w74s2iol3csU__6Tzrbi6Z1IXYDU-fcQevI',
  // Pedidos de Jasta en Mis entregas: función que valida la sesión de Kaesuri
  jastaPuenteUrl: 'https://ktksdoedeazkvohewqzx.supabase.co/functions/v1/kaesuri-puente',
  // IA con Gemini (corre en Jasta con la llave de Jasta)
  jastaIaUrl: 'https://ktksdoedeazkvohewqzx.supabase.co/functions/v1/ia-kaesuri',
  // Avisos en vivo de Jasta (llave pública de ese proyecto)
  jastaUrl: 'https://ktksdoedeazkvohewqzx.supabase.co',
  jastaKey: 'sb_publishable_oejAL5ZoXxdyFCRLCLyj8A_tNlI49IX',
};

/*
 * For easier debugging in development mode, you can import the following file
 * to ignore zone related error stack frames such as `zone.run`, `zoneDelegate.invokeTask`.
 *
 * This import should be commented out in production mode because it will have a negative impact
 * on performance if an error is thrown.
 */
// import 'zone.js/plugins/zone-error';  // Included with Angular CLI.
