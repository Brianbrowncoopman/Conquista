export type Faction = 'PLAYER' | 'ENEMY' | 'ENEMY_YELLOW' | 'ENEMY_GREEN' | 'NEUTRAL' | 'ENEMY_PURPLE' | 'ENEMY_CYAN';

export interface TowerLevelConfig {
  level: 1 | 2 | 3 | 4 | 5;
  maxUnits: number; // unidades máximas
  spawnRate: number; // unidades generadas por segundo
  evolutionThreshold: number; // unidades para subir de nivel
  radius: number; // radio base visual
}

export interface TowerData {
  id: string;
  x: number;
  y: number;
  faction: Faction;
  level: 1 | 2 | 3 | 4 | 5;
  initialUnits: number;
}

export interface LevelPresetConfig {
  id: number;
  name: string;
  difficulty: number;
  aiIntervalMs: number;
  counts: Partial<Record<Faction, number>>;
}

export interface LevelData {
    id: number;
    name: string;
    difficulty: number;
    aiIntervalMs: number; //que tan rapido actua el enemigo
    towers: TowerData[];

}