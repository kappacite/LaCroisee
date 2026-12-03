export interface Session { token: string; seat: string }
const key = (code: string) => `wg:session:${code}`;

export function normalizeCode(input: string): string {
  return input.trim().replace(/[\s-]+/g, '').toUpperCase();
}
export function saveSession(code: string, s: Session): void {
  localStorage.setItem(key(code), JSON.stringify(s));
}
export function loadSession(code: string): Session | null {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(key(code)) ?? 'null');
    if (v && typeof v === 'object' && 'token' in v && 'seat' in v && typeof v.token === 'string' && typeof v.seat === 'string') {
      return { token: v.token, seat: v.seat };
    }
  } catch {
    // JSON invalide
  }
  return null;
}
export function clearSession(code: string): void {
  localStorage.removeItem(key(code));
}
