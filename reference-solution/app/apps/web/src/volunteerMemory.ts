export const VOLUNTEER_STORAGE_KEY = 'qiya-duty-current-volunteer';

export function validVolunteer(value: string | null | undefined): string | null {
  return typeof value === 'string' && /^V0[1-9]$/.test(value) ? value : null;
}

export function rememberVolunteer(id: string): void {
  const checked = validVolunteer(id);
  if (!checked) return;
  try { localStorage.setItem(VOLUNTEER_STORAGE_KEY, checked); } catch { /* storage can be blocked or full */ }
}

export function rememberedVolunteer(): string | null {
  try { return validVolunteer(localStorage.getItem(VOLUNTEER_STORAGE_KEY)); } catch { return null; }
}

// Explicit URL selection wins (for example a shared link). Otherwise reopen the last
// selected volunteer from this browser; first use starts at V01.
export function initialVolunteer(search: string): string {
  const fromUrl = validVolunteer(new URLSearchParams(search).get('volunteer'));
  return fromUrl ?? rememberedVolunteer() ?? 'V01';
}
