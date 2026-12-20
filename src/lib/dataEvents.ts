// A tiny "something in the closet changed" signal. Saves and deletes in db.ts fire it,
// so backup reminders and cloud sync can react without every screen telling them.

type Listener = () => void;

const listeners = new Set<Listener>();
let muted = 0;

export function emitDataChange(): void {
  if (muted > 0) return;
  for (const fn of listeners) fn();
}

export function onDataChange(fn: Listener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** Runs `fn` without firing change events, e.g. while sync writes what it pulled down. */
export async function withDataChangesMuted<T>(fn: () => Promise<T>): Promise<T> {
  muted += 1;
  try {
    return await fn();
  } finally {
    muted -= 1;
  }
}
