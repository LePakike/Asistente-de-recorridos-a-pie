import type { SavedTourBlueprint } from '../types/tour';

const STORAGE_KEY = 'paseo_saved_tours_v1';

export function loadSavedTours(): SavedTourBlueprint[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(0, 20);
  } catch {
    return [];
  }
}

export function saveTourBlueprint(blueprint: SavedTourBlueprint): SavedTourBlueprint[] {
  const current = loadSavedTours().filter((t) => t.id !== blueprint.id);
  const next = [blueprint, ...current].slice(0, 20);
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors silently
  }
  return next;
}

export function deleteSavedTour(id: string): SavedTourBlueprint[] {
  const next = loadSavedTours().filter((t) => t.id !== id);
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors silently
  }
  return next;
}
