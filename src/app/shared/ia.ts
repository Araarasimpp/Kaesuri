import { SupabaseClient } from '@supabase/supabase-js';
import { environment } from '../../environments/environment';

/**
 * Llama a la IA (Gemini), como en Jasta. Corre en la función ia-kaesuri del proyecto de Jasta,
 * con la misma llave de Gemini de Jasta; allá se valida la sesión y el rol de quien llama.
 * Si tarda más de lo esperado, se rinde.
 */
export async function pedirIa<T>(sb: SupabaseClient, cuerpo: Record<string, unknown>, ms = 30000): Promise<T> {
  const { data } = await sb.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Tu sesión se cerró, vuelve a entrar');
  const control = new AbortController();
  const reloj = setTimeout(() => control.abort(), ms);
  try {
    const r = await fetch(environment.jastaIaUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(cuerpo),
      signal: control.signal,
    });
    const json = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error((json as { error?: string })?.error || 'La IA no respondió. Intenta otra vez.');
    return json as T;
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') throw new Error('La IA se demoró mucho. Intenta otra vez.');
    throw e;
  } finally {
    clearTimeout(reloj);
  }
}

/** Archivo o foto a base64 (sin el encabezado "data:…") */
export function aBase64(b: Blob): Promise<string> {
  return new Promise((ok, mal) => {
    const lector = new FileReader();
    lector.onload = () => ok(String(lector.result).split(',')[1] ?? '');
    lector.onerror = () => mal(lector.error);
    lector.readAsDataURL(b);
  });
}
