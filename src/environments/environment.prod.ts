// src/environments/environment.prod.ts (producción)
export const environment = {
  /** Verificación anti-robots (Cloudflare Turnstile) del registro de clientes; vacío = apagada */
  turnstileSiteKey: '',
  production: true,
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


