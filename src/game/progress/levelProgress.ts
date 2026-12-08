import { TOTAL_LEVELS } from '../config/levelGenerator';

export const INITIAL_COINS = 200;
export const VICTORY_COINS_REWARD = 100;
export const DEFEAT_COINS_PENALTY = 50;

export interface ProgressState {
  unlockedLevel: number; // 1 a 100 (1 = solo nivel 1 disponible al inicio)
  completedLevels: number[];
  coins: number;
}

const STORAGE_KEY = 'conquista_100_progress_v2';

// Respaldo en memoria por si localStorage no está disponible
let memoryFallback: ProgressState = {
  unlockedLevel: 1,
  completedLevels: [],
  coins: INITIAL_COINS,
};

function sanitizeState(raw: Partial<ProgressState> | null | undefined): ProgressState {
  const unlocked =
    typeof raw?.unlockedLevel === 'number'
      ? Math.max(1, Math.min(TOTAL_LEVELS, Math.floor(raw.unlockedLevel)))
      : 1;

  const completed = Array.isArray(raw?.completedLevels)
    ? Array.from(
        new Set(
          raw.completedLevels
            .filter((n): n is number => typeof n === 'number' && n >= 1 && n <= TOTAL_LEVELS)
            .map((n) => Math.floor(n))
        )
      ).sort((a, b) => a - b)
    : [];

  const maxFromCompleted =
    completed.length > 0 ? Math.min(TOTAL_LEVELS, Math.max(...completed) + 1) : 1;

  const coins =
    typeof raw?.coins === 'number' && Number.isFinite(raw.coins)
      ? Math.max(0, Math.floor(raw.coins))
      : INITIAL_COINS;

  return {
    unlockedLevel: Math.max(unlocked, maxFromCompleted),
    completedLevels: completed,
    coins,
  };
}

export function loadProgress(): ProgressState {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (!saved) {
      return {
        ...memoryFallback,
        completedLevels: [...memoryFallback.completedLevels],
      };
    }
    const parsed = sanitizeState(JSON.parse(saved));
    memoryFallback = parsed;
    return { ...parsed, completedLevels: [...parsed.completedLevels] };
  } catch {
    return {
      ...memoryFallback,
      completedLevels: [...memoryFallback.completedLevels],
    };
  }
}

export function saveProgress(state: ProgressState): ProgressState {
  const clean = sanitizeState(state);
  memoryFallback = { ...clean, completedLevels: [...clean.completedLevels] };
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(clean));
  } catch {
    // Si falla localStorage, sigue funcionando en memoryFallback
  }
  return { ...clean, completedLevels: [...clean.completedLevels] };
}

export function spendCoinsProgress(amount: number): ProgressState {
  const current = loadProgress();
  const cost = Math.max(0, Math.floor(amount));
  if (current.coins < cost) {
    return current;
  }
  return saveProgress({
    ...current,
    coins: current.coins - cost,
  });
}

export function completeLevelProgress(levelNumber: number): ProgressState {
  const current = loadProgress();
  const completedSet = new Set(current.completedLevels);

  if (levelNumber >= 1 && levelNumber <= TOTAL_LEVELS) {
    completedSet.add(levelNumber);
  }

  const nextUnlocked =
    levelNumber >= current.unlockedLevel
      ? Math.min(TOTAL_LEVELS, levelNumber + 1)
      : current.unlockedLevel;

  return saveProgress({
    unlockedLevel: nextUnlocked,
    completedLevels: Array.from(completedSet),
    coins: current.coins + VICTORY_COINS_REWARD,
  });
}

export function applyDefeatCoinsPenalty(): ProgressState {
  const current = loadProgress();
  return saveProgress({
    ...current,
    coins: Math.max(0, current.coins - DEFEAT_COINS_PENALTY),
  });
}

export function resetAllProgress(): ProgressState {
  return saveProgress({
    unlockedLevel: 1,
    completedLevels: [],
    coins: INITIAL_COINS,
  });
}