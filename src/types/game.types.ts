export type Faction = 'PLAYER' | 'ENEMY' | 'ENEMY_YELLOW' | 'ENEMY_GREEN' | 'NEUTRAL' | 'ENEMY_PURPLE' | 'ENEMY_CYAN';

export interface TowerLevelConfig {
  level: 1 | 2 | 3 | 4 | 5;
  maxUnits : number;   //unidades maximas
  spawnRate: number;   //unidades generadas por tiempo
  evolutionThreshold: number;  //valor de unidades para upgrade
  radius: number;   //tamaño visual( temporal hasta el sprite)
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