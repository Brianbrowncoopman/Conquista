import type { Faction, LevelData, LevelPresetConfig, TowerData } from '../../types/game.types';

export const TOTAL_LEVELS = 100;
export const TOTAL_TOWERS_PER_LEVEL = 20;
export const LEVELS_PER_ENEMY_GROUP = 20;

const ALL_ENEMY_FACTIONS: Faction[] = [
  'ENEMY',
  'ENEMY_YELLOW',
  'ENEMY_GREEN',
  'ENEMY_PURPLE',
  'ENEMY_CYAN' as Faction,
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
  const rawDifficulty = minDiff + (maxDiff - minDiff) * Math.pow(stepProgress, 0.95);

  return Number(rawDifficulty.toFixed(4));
}

export function getAiIntervalMsForLevel(levelNumber: number, enemyCount: number): number {
  const clamped = Math.max(1, Math.min(TOTAL_LEVELS, Math.floor(levelNumber)));
  const indexInGroup = (clamped - 1) % LEVELS_PER_ENEMY_GROUP;
  const groupProgress = indexInGroup / (LEVELS_PER_ENEMY_GROUP - 1);

  const startMs = 4500;
  const endMs = 2100;
  const enemyReliefMs = (enemyCount - 1) * 240;

  const base = startMs - (startMs - endMs) * groupProgress;
  const adjusted = base + enemyReliefMs * (1 - groupProgress * 0.4);

  return Math.max(1900, Math.round(adjusted));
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

/**
 * Busca una posición dentro del área jugable maximizando la separación
 * respecto a los puntos ya colocados (ideal para contendores iniciales).
 */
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
    // Colocar el primer contendor en una zona perimetral con ligera variación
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

  // 1. Primero ubicar todos los contendores lo más separados posible entre sí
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
      initialUnits: Math.floor(12 + Math.random() * 6), // 12 a 17
    });
  });

  // 2. Luego ubicar las torres neutrales respetando distancia mínima con las ya colocadas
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
      initialUnits: Math.floor(4 + Math.random() * 5), // 4 a 8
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
