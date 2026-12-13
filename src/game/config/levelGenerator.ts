import type { Faction, LevelData, LevelPresetConfig, TowerData } from '../../types/game.types';

export const TOTAL_LEVELS = 100;
export const TOTAL_TOWERS_PER_LEVEL = 10;
export const LEVELS_PER_ENEMY_GROUP = 20;

/**
 * ============================================================================
 * PANEL DE CONTROL DE IA (CALIBRACIÓN DE DESARROLLADOR)
 * Modifica estos valores para ajustar qué tan rápido y agresivo actúa el enemigo.
 * ============================================================================
 */
export const AI_TUNING = {
  // 1. VELOCIDAD DE REACCIÓN (en milisegundos entre cada decisión de la IA)
  // Menor valor = el enemigo piensa y lanza rutas más rápido.
  startReactionMs: 6300,     // Tiempo de reacción en el primer nivel de cada sector (ej. nivel 1, 21, 41...)
  endReactionMs: 4800,       // Tiempo de reacción en el último nivel de cada sector (ej. nivel 20, 40, 60...)
  minReactionFloorMs: 1200,  // Límite mínimo absoluto para que nunca sea humanamente imposible
  extraEnemyReliefMs: 950,   // Milisegundos extra de pausa por cada rival adicional en pantalla

  // 2. UMBRAL DE AGRESIVIDAD (tropas mínimas para decidir atacar)
  // Menor valor = ataca apenas junta unas pocas tropas (muy impulsivo).
  // Mayor valor = espera a acumular un ejército grande antes de atacar.
  baseMinUnitsToAttack: 25,  // Se divide por la dificultad del nivel (1.0 a 1.5)
  absoluteMinUnits: 10,      // Nunca atacará con menos de esta cantidad de unidades

  // 3. FIJACIÓN CONTRA EL JUGADOR (0.0 a 1.0)
  // Probabilidad de priorizar tus torres por encima de torres neutrales u otros enemigos.
  focusPlayerBaseChance: 0.14,     // Probabilidad base (se multiplica por dificultad)
  focusPlayerFinisherChance: 0.45, // Probabilidad cuando al jugador solo le queda 1 torre

  // 4. PRESIÓN OFENSIVA (rutas simultáneas por turno de IA)
  // Cantidad de torres enemigas de una misma facción que pueden lanzar orden en un mismo tick.
  routesPerTurnEarly: 1,     // En niveles iniciales del sector
  routesPerTurnLate: 2,      // Cuando la dificultad del nivel supera 1.30 (niveles finales del sector)
} as const;

const ALL_ENEMY_FACTIONS: Faction[] = [
  'ENEMY',
  'ENEMY_YELLOW',
  'ENEMY_GREEN',
  'ENEMY_PURPLE',
  'ENEMY_CYAN',
];

export function getEnemyCountForLevel(levelNumber: number): 1 | 2 | 3 | 4 | 5 {
  const clamped = Math.max(1, Math.min(TOTAL_LEVELS, Math.floor(levelNumber)));
  const groupIndex = Math.floor((clamped - 1) / LEVELS_PER_ENEMY_GROUP);
  return (groupIndex + 1) as 1 | 2 | 3 | 4 | 5;
}

export function getDifficultyForLevel(levelNumber: number): number {
  const clamped = Math.max(1, Math.min(TOTAL_LEVELS, Math.floor(levelNumber)));
  const indexInGroup = (clamped - 1) % LEVELS_PER_ENEMY_GROUP;
  const stepProgress = indexInGroup / (LEVELS_PER_ENEMY_GROUP - 1);

  const minDiff = 1.0;
  const maxDiff = 1.5;
  const rawDifficulty = minDiff + (maxDiff - minDiff) * Math.pow(stepProgress, 0.55);

  return Number(rawDifficulty.toFixed(4));
}

export function getAiIntervalMsForLevel(levelNumber: number, enemyCount: number): number {
  const clamped = Math.max(1, Math.min(TOTAL_LEVELS, Math.floor(levelNumber)));
  const indexInGroup = (clamped - 1) % LEVELS_PER_ENEMY_GROUP;
  const groupProgress = indexInGroup / (LEVELS_PER_ENEMY_GROUP - 1);

  const { startReactionMs, endReactionMs, minReactionFloorMs, extraEnemyReliefMs } = AI_TUNING;
  const enemyRelief = (enemyCount - 1) * extraEnemyReliefMs;

  const base = startReactionMs - (startReactionMs - endReactionMs) * groupProgress;
  const adjusted = base + enemyRelief * (1 - groupProgress * 0.35);

  return Math.max(minReactionFloorMs, Math.round(adjusted));
}

export function getLevelPreset(levelIndex: number): LevelPresetConfig {
  const safeIndex = Math.max(0, Math.min(TOTAL_LEVELS - 1, levelIndex));
  const levelNumber = safeIndex + 1;
  const enemyCount = getEnemyCountForLevel(levelNumber);
  const difficulty = getDifficultyForLevel(levelNumber);

  const activeEnemies = ALL_ENEMY_FACTIONS.slice(0, enemyCount);
  const counts: Partial<Record<Faction, number>> = {
    PLAYER: 1,
  };

  for (const enemyFaction of activeEnemies) {
    counts[enemyFaction] = 1;
  }

  const activeFactionsCount = 1 + enemyCount;
  counts.NEUTRAL = Math.max(0, TOTAL_TOWERS_PER_LEVEL - activeFactionsCount);

  const aiIntervalMs = getAiIntervalMsForLevel(levelNumber, enemyCount);

  return {
    id: levelNumber,
    name: `Nivel ${levelNumber} - Sector ${enemyCount} (${enemyCount === 1 ? '1 Rival' : `${enemyCount} Rivales`})`,
    difficulty,
    aiIntervalMs,
    counts,
  };
}

export const LEVEL_PRESETS: LevelPresetConfig[] = Array.from(
  { length: TOTAL_LEVELS },
  (_, idx) => getLevelPreset(idx)
);

function minDistanceToPoints(x: number, y: number, points: { x: number; y: number }[]): number {
  if (points.length === 0) return Infinity;
  let best = Infinity;
  for (const p of points) {
    const d = Math.hypot(p.x - x, p.y - y);
    if (d < best) best = d;
  }
  return best;
}

function pickMaximallySeparatedSpot(
  existingPoints: { x: number; y: number }[],
  paddingX: number,
  paddingY: number,
  width: number,
  height: number,
  fallbackIdx: number
): { x: number; y: number } {
  const usableW = Math.max(120, width - paddingX * 2);
  const usableH = Math.max(120, height - paddingY * 2);

  if (existingPoints.length === 0) {
    const angle = (fallbackIdx * 1.7 + Math.random() * 0.8) % (Math.PI * 2);
    const rx = usableW * 0.36;
    const ry = usableH * 0.36;
    const cx = width / 2 + Math.cos(angle) * rx;
    const cy = height / 2 + Math.sin(angle) * ry;
    return {
      x: Math.round(Math.max(paddingX, Math.min(width - paddingX, cx))),
      y: Math.round(Math.max(paddingY, Math.min(height - paddingY, cy))),
    };
  }

  let bestPoint = {
    x: Math.round(paddingX + usableW * 0.5),
    y: Math.round(paddingY + usableH * 0.5),
  };
  let bestMinDist = -1;

  for (let attempt = 0; attempt < 260; attempt++) {
    const cx = paddingX + Math.random() * usableW;
    const cy = paddingY + Math.random() * usableH;
    const d = minDistanceToPoints(cx, cy, existingPoints);

    if (d > bestMinDist) {
      bestMinDist = d;
      bestPoint = { x: Math.round(cx), y: Math.round(cy) };
    }
  }

  return bestPoint;
}

export function generateRandomLevel(
  levelIndex: number,
  width: number,
  height: number
): LevelData {
  const preset = getLevelPreset(levelIndex);

  const contenderFactions: Faction[] = [];
  const neutralQueue: Faction[] = [];

  (Object.keys(preset.counts) as Faction[]).forEach((faction) => {
    const qty = preset.counts[faction] ?? 0;
    for (let i = 0; i < qty; i++) {
      if (faction === 'NEUTRAL') {
        neutralQueue.push(faction);
      } else {
        contenderFactions.push(faction);
      }
    }
  });

  const paddingX = Math.max(70, width * 0.09);
  const paddingY = Math.max(70, height * 0.11);

  const placed: { x: number; y: number }[] = [];
  const towers: TowerData[] = [];
  let towerCounter = 0;

  contenderFactions.forEach((faction, idx) => {
    const spot = pickMaximallySeparatedSpot(placed, paddingX, paddingY, width, height, idx);
    placed.push(spot);
    towerCounter += 1;

    towers.push({
      id: `t-${preset.id}-${towerCounter}`,
      x: spot.x,
      y: spot.y,
      faction,
      level: 1,
      initialUnits: Math.floor(12 + Math.random() * 6),
    });
  });

  const totalTowers = contenderFactions.length + neutralQueue.length;
  const area = Math.max(120000, (width - paddingX * 2) * (height - paddingY * 2));
  const idealSpacing = Math.sqrt(area / Math.max(1, totalTowers)) * 0.72;
  const minNeutralDistance = Math.max(58, Math.min(92, idealSpacing));

  neutralQueue.forEach((faction, idx) => {
    let x = width / 2;
    let y = height / 2;
    let foundSpot = false;

    for (let attempt = 0; attempt < 300; attempt++) {
      const candidateX = paddingX + Math.random() * Math.max(100, width - paddingX * 2);
      const candidateY = paddingY + Math.random() * Math.max(100, height - paddingY * 2);

      const tooClose = placed.some(
        (p) => Math.hypot(p.x - candidateX, p.y - candidateY) < minNeutralDistance
      );

      if (!tooClose) {
        x = Math.round(candidateX);
        y = Math.round(candidateY);
        foundSpot = true;
        break;
      }
    }

    if (!foundSpot) {
      x = Math.round(paddingX + ((idx * 113) % Math.max(120, width - paddingX * 2)));
      y = Math.round(paddingY + ((idx * 89) % Math.max(120, height - paddingY * 2)));
    }

    placed.push({ x, y });
    towerCounter += 1;

    towers.push({
      id: `t-${preset.id}-${towerCounter}`,
      x,
      y,
      faction,
      level: 1,
      initialUnits: Math.floor(4 + Math.random() * 5),
    });
  });

  return {
    id: preset.id,
    name: preset.name,
    difficulty: preset.difficulty,
    aiIntervalMs: preset.aiIntervalMs,
    towers,
  };
}
