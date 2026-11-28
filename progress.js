// progress.js (Sid)
// Remembers which missions you've finished and the fewest hints you needed for each.
//
// Only finished missions are saved. The board itself never is, so starting or
// restarting a mission always gives you its original fault.
//
// Every function takes an optional `storage` so the tests can hand in a fake one
// (or one that throws, like a browser with storage blocked).

export const PROGRESS_VERSION = 1;
export const STORAGE_KEY = "circuitcoach.progress";

export const NOTICES = Object.freeze({
  blocked: "This browser isn't letting CircuitCoach save anything, so your progress will be gone when you close the page. Everything else works.",
  reset: "Your saved progress couldn't be read, so it was cleared."
});

// What a first-time visitor starts with.
export function emptyProgress() {
  return { version: PROGRESS_VERSION, completedMissionIds: [], bestHintsByMission: {} };
}

// The fake storage from a test, or the browser's real localStorage. Just reading
// window.localStorage can throw when storage is blocked, so callers wrap this in try/catch.
function pickStorage(storage) {
  return storage ?? globalThis.localStorage;
}

const isHintCount = (n) => Number.isInteger(n) && n >= 0;

// Keeps only what we understand. Returns null if the object isn't usable at all.
export function normalizeProgress(raw, validIds) {
  if (!raw || typeof raw !== "object" || raw.version !== PROGRESS_VERSION) return null;
  if (!Array.isArray(raw.completedMissionIds)) return null;

  const allowed = (id) => Number.isInteger(id) && (!validIds || validIds.includes(id));
  const completedMissionIds = [...new Set(raw.completedMissionIds.filter(allowed))].sort((a, b) => a - b);

  const bestHintsByMission = {};
  const best = raw.bestHintsByMission && typeof raw.bestHintsByMission === "object" ? raw.bestHintsByMission : {};
  for (const id of completedMissionIds) {
    if (isHintCount(best[id])) bestHintsByMission[id] = best[id];
  }

  return { version: PROGRESS_VERSION, completedMissionIds, bestHintsByMission };
}

// Returns { progress, canSave, notice }. notice is null when everything is fine.
export function loadProgress({ storage, validIds } = {}) {
  let store;
  let text;
  try {
    store = pickStorage(storage);
    if (!store) throw new Error("no storage");
    text = store.getItem(STORAGE_KEY);
  } catch {
    return { progress: emptyProgress(), canSave: false, notice: NOTICES.blocked };
  }

  if (text === null) return { progress: emptyProgress(), canSave: true, notice: null }; // first visit

  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = null;
  }
  const progress = normalizeProgress(parsed, validIds);
  if (!progress) return { progress: emptyProgress(), canSave: true, notice: NOTICES.reset };
  return { progress, canSave: true, notice: null };
}

// Returns { ok } and, if saving failed, a notice to show. Never throws.
export function saveProgress(progress, { storage } = {}) {
  try {
    pickStorage(storage).setItem(STORAGE_KEY, JSON.stringify(progress));
    return { ok: true, notice: null };
  } catch {
    return { ok: false, notice: NOTICES.blocked };
  }
}

// Pure. Marks a mission finished and keeps the best hint count, which only ever goes down.
export function recordCompletion(progress, missionId, hintsUsed) {
  if (!isHintCount(hintsUsed)) throw new Error(`hintsUsed has to be a whole number 0 or more, got ${hintsUsed}`);
  const completedMissionIds = progress.completedMissionIds.includes(missionId)
    ? [...progress.completedMissionIds]
    : [...progress.completedMissionIds, missionId].sort((a, b) => a - b);
  const previous = progress.bestHintsByMission[missionId];
  const best = previous === undefined || hintsUsed < previous ? hintsUsed : previous;
  return {
    ...progress,
    completedMissionIds,
    bestHintsByMission: { ...progress.bestHintsByMission, [missionId]: best }
  };
}

// Deletes the saved record (the footer's "Clear saved progress"). Never throws.
export function clearProgress({ storage } = {}) {
  try {
    pickStorage(storage).removeItem(STORAGE_KEY);
    return { ok: true, progress: emptyProgress(), notice: null };
  } catch {
    return { ok: false, progress: emptyProgress(), notice: NOTICES.blocked };
  }
}

// "2 of 3 missions completed."
export function progressSummary(progress, total) {
  return `${progress.completedMissionIds.length} of ${total} missions completed.`;
}
