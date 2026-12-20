/**
 * localStorage, defensively.
 *
 * Every accessor can throw — private windows, blocked site data, a quota that fills. A save
 * system that throws on read is worse than one that returns null, so none of it escapes.
 */

const KEY = 'idle-space-particle-game';

export function readSave(): unknown | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw === null ? null : JSON.parse(raw);
  } catch {
    return null;
  }
}

export function writeSave(blob: unknown): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(blob));
    return true;
  } catch {
    return false;
  }
}

export function clearSave(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* nothing useful to do */
  }
}

/**
 * Ask the browser to keep this site's storage rather than clear it under pressure.
 *
 * A career is weeks long, and some browsers clear the storage of a site that has not been
 * visited for a week. Asked only once there is a star in the sky worth keeping, because one
 * browser asks the player in turn, and a game should not open with a question. It only asks:
 * whatever the answer, nothing else changes.
 */
export function askToKeep(): void {
  try {
    const storage = navigator.storage;
    if (!storage?.persist || !storage.persisted) return;
    void storage
      .persisted()
      .then((kept) => (kept ? undefined : storage.persist()))
      .catch(() => undefined);
  } catch {
    /* nothing useful to do */
  }
}
