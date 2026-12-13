import { TOTAL_LEVELS } from '../config/levelGenerator';

export const INITIAL_COINS = 200;
export const VICTORY_COINS_REWARD = 100;
export const DEFEAT_COINS_PENALTY = 50;

export interface ProgressState {
  unlockedLevel: number; // 1 a 100 (1 = solo nivel 1 disponible al inicio)
  completedLevels: number[];
  coins: number;
}

const LEGACY_STORAGE_KEY = 'conquista_100_progress_v2';
const GUEST_STORAGE_KEY = 'conquista_100_guest_progress_v2';
const USER_STORAGE_PREFIX = 'conquista_100_user_progress_v2_';

function resolveStorageKey(scope = 'guest'): string {
  if (scope.startsWith('user:')) {
    const uid = scope.slice(5).trim();
    if (uid) return `${USER_STORAGE_PREFIX}${uid}`;
  }
  return GUEST_STORAGE_KEY;
}

// Respaldo en memoria por ámbito por si localStorage no está disponible
const memoryFallbackByScope = new Map<string, ProgressState>();

function getDefaultState(): ProgressState {
  return {
    unlockedLevel: 1,
    completedLevels: [],
    coins: INITIAL_COINS,
  };
}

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

export function loadProgress(scope = 'guest'): ProgressState {
  const key = resolveStorageKey(scope);
  const fallback = memoryFallbackByScope.get(key) ?? getDefaultState();

  try {
    let saved = window.localStorage.getItem(key);
    // Migrar clave heredada solo una vez para el modo invitado
    if (!saved && key === GUEST_STORAGE_KEY) {
      const legacy = window.localStorage.getItem(LEGACY_STORAGE_KEY);
      if (legacy) {
        saved = legacy;
        window.localStorage.setItem(GUEST_STORAGE_KEY, legacy);
      }
    }

    if (!saved) {
      return {
        ...fallback,
        completedLevels: [...fallback.completedLevels],
      };
    }
    const parsed = sanitizeState(JSON.parse(saved));
    memoryFallbackByScope.set(key, parsed);
    return { ...parsed, completedLevels: [...parsed.completedLevels] };
  } catch {
    return {
      ...fallback,
      completedLevels: [...fallback.completedLevels],
    };
  }
}

export function saveProgress(state: ProgressState, scope = 'guest'): ProgressState {
  const key = resolveStorageKey(scope);
  const clean = sanitizeState(state);
  memoryFallbackByScope.set(key, { ...clean, completedLevels: [...clean.completedLevels] });
  try {
    window.localStorage.setItem(key, JSON.stringify(clean));
  } catch {
    // Si falla localStorage, sigue funcionando en memoryFallbackByScope
  }
  return { ...clean, completedLevels: [...clean.completedLevels] };
}

export function spendCoinsProgress(amount: number, scope = 'guest'): ProgressState {
  const current = loadProgress(scope);
  const cost = Math.max(0, Math.floor(amount));
  if (current.coins < cost) {
    return current;
  }
  return saveProgress(
    {
      ...current,
      coins: current.coins - cost,
    },
    scope
  );
}

export function completeLevelProgress(levelNumber: number, scope = 'guest'): ProgressState {
  const current = loadProgress(scope);
  const completedSet = new Set(current.completedLevels);

  if (levelNumber >= 1 && levelNumber <= TOTAL_LEVELS) {
    completedSet.add(levelNumber);
  }

  const nextUnlocked =
    levelNumber >= current.unlockedLevel
      ? Math.min(TOTAL_LEVELS, levelNumber + 1)
      : current.unlockedLevel;

  return saveProgress(
    {
      unlockedLevel: nextUnlocked,
      completedLevels: Array.from(completedSet),
      coins: current.coins + VICTORY_COINS_REWARD,
    },
    scope
  );
}

export function applyDefeatCoinsPenalty(scope = 'guest'): ProgressState {
  const current = loadProgress(scope);
  return saveProgress(
    {
      ...current,
      coins: Math.max(0, current.coins - DEFEAT_COINS_PENALTY),
    },
    scope
  );
}

export function resetAllProgress(scope = 'guest'): ProgressState {
  return saveProgress(getDefaultState(), scope);
}