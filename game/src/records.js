// The best winning time survives between runs in the browser's localStorage. Storage is injected
// so the simulation can exercise the record with a plain in-memory map.
const KEY = 'driftstone.bestTime';

function defaultStorage() {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    // Private modes can throw on access; a run then simply has no saved best.
    return null;
  }
}

export function createRecords(storage = defaultStorage()) {
  /** The best time in seconds, or null when there is none (or storage is unavailable). */
  function best() {
    if (!storage) return null;
    try {
      const raw = storage.getItem(KEY);
      if (raw === null) return null;
      const seconds = Number(raw);
      return Number.isFinite(seconds) && seconds > 0 ? seconds : null;
    } catch {
      return null;
    }
  }

  /** Offer a finished run's time; returns the best so far and whether this run set it. */
  function submit(seconds) {
    const previous = best();
    if (previous !== null && previous <= seconds) return { best: previous, improved: false };
    try {
      storage?.setItem(KEY, String(seconds));
    } catch {
      // A full or refused store loses the record, not the run.
    }
    return { best: seconds, improved: true };
  }

  return { best, submit, key: KEY };
}
