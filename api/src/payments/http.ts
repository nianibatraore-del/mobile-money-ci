import { ProviderError } from './payment-provider';

export interface HttpOptions {
  method?: 'GET' | 'POST';
  headers?: Record<string, string>;
  json?: unknown;
  form?: Record<string, string>;
  timeoutMs?: number;
}

/**
 * Appel HTTP vers un agrégateur, avec classement des erreurs :
 * - pas de connexion, ou réponse 4xx : rien n'a été exécuté (`executed: false`) ;
 * - délai dépassé, réponse 5xx ou illisible : issue inconnue (`executed: 'unknown'`).
 */
export async function callProvider<T = any>(url: string, opts: HttpOptions = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json', ...opts.headers };
  let body: string | undefined;
  if (opts.json !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opts.json);
  } else if (opts.form) {
    headers['Content-Type'] = 'application/x-www-form-urlencoded';
    body = new URLSearchParams(opts.form).toString();
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 20_000);
  let res: Response;
  try {
    res = await fetch(url, { method: opts.method ?? (body ? 'POST' : 'GET'), headers, body, signal: ctrl.signal });
  } catch (e) {
    const err = e as Error & { cause?: { code?: string } };
    if (err.name === 'AbortError') throw new ProviderError(`délai dépassé (${url})`, 'unknown');
    // Erreurs survenues avant tout envoi : DNS, connexion refusée.
    const before = ['ENOTFOUND', 'ECONNREFUSED', 'EAI_AGAIN'].includes(err.cause?.code ?? '');
    throw new ProviderError(`réseau : ${err.cause?.code ?? err.message}`, before ? false : 'unknown');
  } finally {
    clearTimeout(timer);
  }
  const text = await res.text();
  let data: any;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    throw new ProviderError(`réponse illisible (HTTP ${res.status})`, res.status < 500 ? false : 'unknown');
  }
  if (res.status >= 500) throw new ProviderError(`HTTP ${res.status}`, 'unknown');
  if (res.status >= 400) throw new ProviderError(`HTTP ${res.status} : ${data?.message ?? text.slice(0, 200)}`, false);
  return data as T;
}
