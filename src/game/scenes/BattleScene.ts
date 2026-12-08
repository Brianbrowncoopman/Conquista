import Phaser from 'phaser';
import { generateRandomLevel } from '../config/levelGenerator';
import type { Faction } from '../../types/game.types';
import { FACTION_ACCENTS, FACTION_COLORS, Tower, isEnemyFaction } from '../entities/Tower';
import { Troop } from '../entities/Troop';

interface SupplyRoute {
  from: Tower;
  to: Tower;
  faction: Faction;
  sendCooldown: number;
}

interface MotorFactionInfo {
  count: number;
  multiplier: number;
}

const ALL_FACTIONS: Faction[] = [
  'PLAYER',
  'ENEMY',
  'ENEMY_YELLOW',
  'ENEMY_GREEN',
  'ENEMY_PURPLE',
  'ENEMY_CYAN',
  'NEUTRAL',
];

const BASE_MOTOR_MULTIPLIER = 1.5;
const EXTRA_MOTOR_BONUS = 0.2;
const MAX_MOTOR_MULTIPLIER = 2.1;

export class BattleScene extends Phaser.Scene {
  private towers: Tower[] = [];
  private troops: Troop[] = [];
  private supplyRoutes: SupplyRoute[] = [];
  private selectedTower: Tower | null = null;
  private hoveredTarget: Tower | null = null;
  private bgGraphics!: Phaser.GameObjects.Graphics;
  private dragLine!: Phaser.GameObjects.Graphics;
  private routesLine!: Phaser.GameObjects.Graphics;
  private currentLevelIndex: number = 0;
  private currentDifficulty: number = 1.0;
  private isGameOver: boolean = false;
  private enemyFreezeRemainingSec: number = 0;
  private motorCache: Map<Faction, MotorFactionInfo> = new Map();
  private lastMotorSignature: string = '';

  // Cadencia de envío continuo (en segundos por unidad)
  private readonly STREAM_INTERVAL_SEC = 0.95;
  // Margen alrededor de una torre intermedia para considerar que una línea la "atraviesa"
  private readonly TOWER_CLEARANCE_PADDING = 22;

  constructor() {
    super('BattleScene');
  }

  init(data: { levelIndex?: number }) {
    this.currentLevelIndex = data.levelIndex ?? 0;
    this.currentDifficulty = 1.0;
    this.towers = [];
    this.troops = [];
    this.supplyRoutes = [];
    this.selectedTower = null;
    this.hoveredTarget = null;
    this.isGameOver = false;
    this.enemyFreezeRemainingSec = 0;
    this.motorCache.clear();
    this.lastMotorSignature = '';
  }

  create() {
    this.drawTacticalMapBackground();

    const level = generateRandomLevel(this.currentLevelIndex, this.scale.width, this.scale.height);
    this.currentDifficulty = level.difficulty;

    this.routesLine = this.add.graphics().setDepth(1);
    this.dragLine = this.add.graphics().setDepth(20);

    level.towers.forEach((tData) => {
      const tower = new Tower(this, tData, this.currentDifficulty);
      tower.setDepth(10);
      this.towers.push(tower);

      tower.on('pointerdown', () => {
        if (this.isGameOver) return;

        if (tower.faction === 'PLAYER') {
          this.selectedTower = tower;
        }
      });

      tower.on('pointerover', () => {
        if (this.selectedTower && this.selectedTower !== tower) {
          this.hoveredTarget = tower;
        }
      });

      tower.on('pointerout', () => {
        if (this.hoveredTarget === tower) {
          this.hoveredTarget = null;
        }
      });

      tower.on('pointerup', () => {
        if (this.selectedTower && this.selectedTower !== tower) {
          this.establishRoute(this.selectedTower, tower);
        }
        this.clearSelection();
      });
    });

    this.input.on('pointermove', (pointer: Phaser.Input.Pointer) => {
      if (!this.selectedTower || this.isGameOver) return;

      const nearTower = this.findTowerAt(pointer.x, pointer.y, this.selectedTower);
      this.hoveredTarget = nearTower;

      const endX = nearTower ? nearTower.x : pointer.x;
      const endY = nearTower ? nearTower.y : pointer.y;

      const canConquerTarget = nearTower
        ? !this.isPathBlockedByUnconqueredTower(this.selectedTower, nearTower)
        : !this.isSegmentBlockedByAnyTower(
            this.selectedTower.x,
            this.selectedTower.y,
            endX,
            endY,
            this.selectedTower.faction,
            this.selectedTower,
            null
          );

      this.drawDragPath(
        this.selectedTower.x,
        this.selectedTower.y,
        endX,
        endY,
        Boolean(nearTower) && canConquerTarget,
        !canConquerTarget
      );
    });

    this.input.on('pointerup', (pointer: Phaser.Input.Pointer) => {
      if (!this.selectedTower || this.isGameOver) return;

      const target = this.hoveredTarget ?? this.findTowerAt(pointer.x, pointer.y, this.selectedTower);
      if (target && target !== this.selectedTower) {
        this.establishRoute(this.selectedTower, target);
      }
      this.clearSelection();
    });

    this.input.on('pointercancel', () => {
      this.clearSelection();
    });

    this.time.addEvent({
      delay: level.aiIntervalMs,
      callback: this.runEnemyAI,
      callbackScope: this,
      loop: true,
    });

    const onFreezePower = () => {
      this.freezeEnemies(7);
    };
    const onDamagePower = () => {
      this.damageEnemyTowers(10);
    };
    const onReinforcePower = () => {
      this.reinforceLowestPlayerTower(15);
    };

    this.game.events.on('POWER_FREEZE', onFreezePower);
    this.game.events.on('POWER_DAMAGE_ENEMY', onDamagePower);
    this.game.events.on('POWER_REINFORCE_WEAKEST', onReinforcePower);
    this.scale.on('resize', this.handleResize, this);

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.scale.off('resize', this.handleResize, this);
      this.game.events.off('POWER_FREEZE', onFreezePower);
      this.game.events.off('POWER_DAMAGE_ENEMY', onDamagePower);
      this.game.events.off('POWER_REINFORCE_WEAKEST', onReinforcePower);
    });
  }

  /** Poder 1: Congela a los enemigos durante `durationSec` segundos (por defecto 7s). */
  public freezeEnemies(durationSec = 7): boolean {
    if (this.isGameOver) return false;
    this.enemyFreezeRemainingSec = Math.max(this.enemyFreezeRemainingSec, durationSec);
    this.towers.forEach((tower) => {
      if (isEnemyFaction(tower.faction)) {
        this.pulseTowerDispatch(tower, 0x00d9ff);
      }
    });
    return true;
  }

  /** Poder 2: Resta `amount` unidades (por defecto 10u) a las torres enemigas. */
  public damageEnemyTowers(amount = 10): boolean {
    if (this.isGameOver) return false;
    const enemyTowers = this.towers.filter((tower) => isEnemyFaction(tower.faction));
    if (enemyTowers.length === 0) return false;

    for (const tower of enemyTowers) {
      tower.units = Math.max(0, tower.units - amount);
      tower.updateUnitsDisplay();
      this.pulseTowerDispatch(tower, 0xff941f);
    }
    return true;
  }

  /** Poder 3: Suma `amount` unidades (por defecto 15u) a la torre del jugador con menos tropas. */
  public reinforceLowestPlayerTower(amount = 15): boolean {
    if (this.isGameOver) return false;
    const playerTowers = this.towers.filter((tower) => tower.faction === 'PLAYER');
    if (playerTowers.length === 0) return false;

    playerTowers.sort((a, b) => a.units - b.units);
    const weakestTower = playerTowers[0];
    weakestTower.units = Math.min(weakestTower.getMaxCapacity(), weakestTower.units + amount);
    weakestTower.updateUnitsDisplay();
    this.pulseTowerDispatch(weakestTower, 0x27d17f);
    return true;
  }

  public getEnemyFreezeRemainingSec(): number {
    return this.enemyFreezeRemainingSec;
  }

  /**
   * Regla global: no se puede atravesar una torre que no pertenezca a la facción
   * y que no sea la torre destino que se está conquistando.
   * Si la torre intermedia ya es de la misma facción, sí se puede cruzar.
   */
  public isPathBlockedByUnconqueredTower(from: Tower, to: Tower): boolean {
    return this.isSegmentBlockedByAnyTower(
      from.x,
      from.y,
      to.x,
      to.y,
      from.faction,
      from,
      to
    );
  }

  private isSegmentBlockedByAnyTower(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    originFaction: Faction,
    originTower: Tower,
    targetTower: Tower | null
  ): boolean {
    for (const tower of this.towers) {
      if (tower === originTower || tower === targetTower) continue;
      if (tower.faction === originFaction) continue;

      const distToSegment = this.pointToSegmentDistance(tower.x, tower.y, x1, y1, x2, y2);
      const towerRadius = Math.max(tower.width, tower.height) * 0.5 + this.TOWER_CLEARANCE_PADDING;

      if (distToSegment < towerRadius) {
        return true;
      }
    }
    return false;
  }

  private pointToSegmentDistance(
    px: number,
    py: number,
    x1: number,
    y1: number,
    x2: number,
    y2: number
  ): number {
    const vx = x2 - x1;
    const vy = y2 - y1;
    const wx = px - x1;
    const wy = py - y1;

    const lenSq = vx * vx + vy * vy;
    if (lenSq === 0) {
      return Math.hypot(px - x1, py - y1);
    }

    const t = Math.max(0, Math.min(1, (wx * vx + wy * vy) / lenSq));
    const projX = x1 + t * vx;
    const projY = y1 + t * vy;

    return Math.hypot(px - projX, py - projY);
  }

  private handleResize(): void {
    if (!this.scene.isActive()) return;
    this.drawTacticalMapBackground();
  }

  private drawTacticalMapBackground() {
    const width = this.scale.width || 800;
    const height = this.scale.height || 600;

    if (!this.bgGraphics) {
      this.bgGraphics = this.add.graphics().setDepth(-20);
    }
    this.bgGraphics.clear();

    this.bgGraphics.fillStyle(0x081426, 1);
    this.bgGraphics.fillRect(0, 0, width, height);

    this.bgGraphics.fillStyle(0x102b4c, 0.36);
    this.bgGraphics.fillRoundedRect(12, 12, Math.max(0, width - 24), Math.max(0, height - 24), 16);

    const gridSize = 40;
    this.bgGraphics.lineStyle(1, 0xa9bdd2, 0.06);
    for (let x = gridSize; x < width; x += gridSize) {
      this.bgGraphics.beginPath();
      this.bgGraphics.moveTo(x, 0);
      this.bgGraphics.lineTo(x, height);
      this.bgGraphics.strokePath();
    }
    for (let y = gridSize; y < height; y += gridSize) {
      this.bgGraphics.beginPath();
      this.bgGraphics.moveTo(0, y);
      this.bgGraphics.lineTo(width, y);
      this.bgGraphics.strokePath();
    }

    const minDim = Math.min(width, height);
    this.bgGraphics.lineStyle(1, 0x00d9ff, 0.11);
    this.bgGraphics.strokeCircle(width / 2, height / 2, minDim * 0.19);
    this.bgGraphics.strokeCircle(width / 2, height / 2, minDim * 0.36);

    this.bgGraphics.lineStyle(1, 0xa9bdd2, 0.07);
    this.bgGraphics.beginPath();
    this.bgGraphics.moveTo(width / 2, 12);
    this.bgGraphics.lineTo(width / 2, height - 12);
    this.bgGraphics.moveTo(12, height / 2);
    this.bgGraphics.lineTo(width - 12, height / 2);
    this.bgGraphics.strokePath();

    this.bgGraphics.lineStyle(2, 0x00d9ff, 0.28);
    this.bgGraphics.strokeRoundedRect(12, 12, Math.max(0, width - 24), Math.max(0, height - 24), 16);
  }

  public restartLevel() {
    this.scene.restart({ levelIndex: this.currentLevelIndex });
  }

  update(_time: number, delta: number) {
    if (this.isGameOver) return;
    const deltaSeconds = delta / 1000;

    if (this.enemyFreezeRemainingSec > 0) {
      this.enemyFreezeRemainingSec = Math.max(0, this.enemyFreezeRemainingSec - deltaSeconds);
    }

    const areEnemiesFrozen = this.enemyFreezeRemainingSec > 0;
    this.towers.forEach((tower) => {
      if (areEnemiesFrozen && isEnemyFaction(tower.faction)) {
        tower.updateUnitsDisplay();
        return;
      }
      tower.updateTower(deltaSeconds, this.currentDifficulty);
    });

    this.updateSupplyRoutes(deltaSeconds);
    this.refreshMotorStatesIfNeeded();

    const remainingTroops: Troop[] = [];

    for (const troop of this.troops) {
      const dx = troop.targetTower.x - troop.x;
      const dy = troop.targetTower.y - troop.y;
      const distance = Math.hypot(dx, dy);
      const step = 130 * deltaSeconds;

      if (distance <= step + 2) {
        const isReinforcement = troop.targetTower.faction === troop.faction;
        const motorInfo = this.motorCache.get(troop.faction);
        const unitValue =
          isReinforcement && motorInfo && motorInfo.count > 0 ? motorInfo.multiplier : 1;
        troop.targetTower.receiveTroop(troop.faction, 1, unitValue);
        troop.destroy();
      } else {
        troop.move(deltaSeconds);
        remainingTroops.push(troop);
      }
    }

    this.troops = remainingTroops;

    this.checkWinCondition();
  }

  private refreshMotorStatesIfNeeded() {
    const signature = [
      this.supplyRoutes.map((r) => `${r.faction}:${r.from.id}->${r.to.id}`).join('|'),
      this.towers.map((t) => `${t.id}:${t.faction}`).join(','),
    ].join('#');

    if (signature === this.lastMotorSignature) return;
    this.lastMotorSignature = signature;

    this.motorCache.clear();
    for (const f of ALL_FACTIONS) {
      this.motorCache.set(f, this.getMotorInfoForFaction(f));
    }

    this.towers.forEach((tower) => {
      const info = this.motorCache.get(tower.faction) ?? { count: 0, multiplier: 1 };
      tower.setMotorState(info.count, info.multiplier);
    });
  }

  private establishRoute(from: Tower, to: Tower) {
    if (from === to) return;

    if (this.isPathBlockedByUnconqueredTower(from, to)) {
      if (from.faction === 'PLAYER') {
        this.pulseTowerDispatch(from, 0xff941f);
      }
      return;
    }

    const exists = this.supplyRoutes.some(
      (r) => r.from === from && r.to === to && r.faction === from.faction
    );
    if (exists) return;

    this.supplyRoutes = this.supplyRoutes.filter(
      (r) => !(r.from === to && r.to === from && r.faction === from.faction)
    );

    const currentOutgoing = this.supplyRoutes.filter(
      (r) => r.from === from && r.faction === from.faction
    );
    const maxAllowed = from.getMaxRoutes();

    if (currentOutgoing.length >= maxAllowed) {
      if (from.faction === 'PLAYER') {
        this.pulseTowerDispatch(from, 0xff941f);
      }
      return;
    }

    const initialBurst = from.sendHalfUnits();
    for (let i = 0; i < initialBurst; i++) {
      this.time.delayedCall(i * 100, () => {
        if (this.isGameOver) return;
        this.spawnSingleTroop(from, to);
      });
    }

    this.supplyRoutes.push({
      from,
      to,
      faction: from.faction,
      sendCooldown: 0,
    });
  }

  /**
   * Cuenta ciclos únicos de >= 3 torres aliadas conectados por rutas activas de la facción.
   * Primer motor = 1.5, y cada motor adicional suma +0.2 hasta un máximo de 2.1.
   */
  private getMotorInfoForFaction(faction: Faction): MotorFactionInfo {
    if (faction === 'NEUTRAL') {
      return { count: 0, multiplier: 1 };
    }

    const factionTowers = this.towers.filter((t) => t.faction === faction);
    if (factionTowers.length < 3) {
      return { count: 0, multiplier: 1 };
    }

    const factionSet = new Set(factionTowers);
    const adjacency = new Map<Tower, Tower[]>();

    for (const route of this.supplyRoutes) {
      if (route.faction === faction && factionSet.has(route.from) && factionSet.has(route.to)) {
        const list = adjacency.get(route.from) ?? [];
        list.push(route.to);
        adjacency.set(route.from, list);
      }
    }

    const uniqueCycles = new Set<string>();

    const dfs = (start: Tower, current: Tower, path: Tower[], visited: Set<Tower>) => {
      const nexts = adjacency.get(current) ?? [];
      for (const next of nexts) {
        if (next === start && path.length >= 3) {
          const cycleKey = path
            .map((t) => t.id)
            .sort()
            .join('|');
          uniqueCycles.add(cycleKey);
          continue;
        }

        if (!visited.has(next) && path.length < factionTowers.length) {
          visited.add(next);
          path.push(next);
          dfs(start, next, path, visited);
          path.pop();
          visited.delete(next);
        }
      }
    };

    for (const tower of factionTowers) {
      dfs(tower, tower, [tower], new Set([tower]));
    }

    const count = uniqueCycles.size;
    if (count === 0) {
      return { count: 0, multiplier: 1 };
    }

    const multiplier = Math.min(
      MAX_MOTOR_MULTIPLIER,
      Number((BASE_MOTOR_MULTIPLIER + (count - 1) * EXTRA_MOTOR_BONUS).toFixed(2))
    );

    return { count, multiplier };
  }

  private updateSupplyRoutes(deltaSeconds: number) {
    this.routesLine.clear();

    const keptRoutes: SupplyRoute[] = [];
    const countByOrigin = new Map<Tower, number>();

    for (const route of this.supplyRoutes) {
      if (route.from.faction !== route.faction) {
        continue;
      }

      if (this.isPathBlockedByUnconqueredTower(route.from, route.to)) {
        continue;
      }

      const maxRoutes = route.from.getMaxRoutes();
      const usedRoutes = countByOrigin.get(route.from) ?? 0;

      if (usedRoutes >= maxRoutes) {
        continue;
      }

      countByOrigin.set(route.from, usedRoutes + 1);
      keptRoutes.push(route);
    }

    this.supplyRoutes = keptRoutes;

    const totalByOrigin = new Map<Tower, number>();
    for (const r of this.supplyRoutes) {
      totalByOrigin.set(r.from, (totalByOrigin.get(r.from) ?? 0) + 1);
    }

    const indexByOrigin = new Map<Tower, number>();

    this.supplyRoutes.forEach((route, globalIdx) => {
      const isPlayer = route.faction === 'PLAYER';
      const isLatest = globalIdx === this.supplyRoutes.length - 1;
      const isReinforcing = route.to.faction === route.faction;

      const originTotal = totalByOrigin.get(route.from) ?? 1;
      const originIdx = indexByOrigin.get(route.from) ?? 0;
      indexByOrigin.set(route.from, originIdx + 1);

      const spreadStep = 6;
      const centeredOffset = (originIdx - (originTotal - 1) / 2) * spreadStep;

      const dx = route.to.x - route.from.x;
      const dy = route.to.y - route.from.y;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;

      const x1 = route.from.x + nx * centeredOffset;
      const y1 = route.from.y + ny * centeredOffset;
      const x2 = route.to.x + nx * centeredOffset;
      const y2 = route.to.y + ny * centeredOffset;

      const baseColor =
        isPlayer && isLatest
          ? FACTION_ACCENTS.PLAYER
          : FACTION_COLORS[route.faction] ?? 0x00d9ff;

      const lineWidth = isLatest ? 8 : 6;
      const alpha = isLatest ? 0.92 : isReinforcing ? 0.5 : 0.78;

      this.routesLine.lineStyle(lineWidth, baseColor, alpha);
      this.routesLine.lineBetween(x1, y1, x2, y2);
      this.drawRouteArrow(x1, y1, x2, y2, baseColor);

      route.sendCooldown += deltaSeconds;
      if (route.sendCooldown >= this.STREAM_INTERVAL_SEC) {
        route.sendCooldown = 0;

        const targetFullAlly = route.to.faction === route.faction && route.to.isFull();
        if (!targetFullAlly && route.from.sendSingleUnit()) {
          this.spawnSingleTroop(route.from, route.to);
        }
      }
    });
  }

  private spawnSingleTroop(from: Tower, to: Tower) {
    if (this.isGameOver) return;

    const pulseColor =
      from.faction === 'PLAYER'
        ? FACTION_ACCENTS.PLAYER
        : FACTION_COLORS[from.faction] ?? 0xff941f;
    this.pulseTowerDispatch(from, pulseColor);

    const troop = new Troop(this, from.x, from.y, from.faction, to);
    this.troops.push(troop);
  }

  private pulseTowerDispatch(tower: Tower, color: number) {
    const ring = this.add.circle(tower.x, tower.y, 18, color, 0);
    ring.setStrokeStyle(3, color, 0.9);
    ring.setDepth(11);

    this.tweens.add({
      targets: ring,
      scale: 2.1,
      alpha: 0,
      duration: 280,
      ease: 'Cubic.easeOut',
      onComplete: () => ring.destroy(),
    });
  }

  private drawRouteArrow(x1: number, y1: number, x2: number, y2: number, color: number) {
    const midX = (x1 + x2) / 2;
    const midY = (y1 + y2) / 2;
    const angle = Math.atan2(y2 - y1, x2 - x1);
    const size = 10;

    const p1x = midX + Math.cos(angle) * size;
    const p1y = midY + Math.sin(angle) * size;
    const p2x = midX + Math.cos(angle + 2.4) * size;
    const p2y = midY + Math.sin(angle + 2.4) * size;
    const p3x = midX + Math.cos(angle - 2.4) * size;
    const p3y = midY + Math.sin(angle - 2.4) * size;

    this.routesLine.fillStyle(0xffffff, 0.9);
    this.routesLine.fillTriangle(p1x, p1y, p2x, p2y, p3x, p3y);
    this.routesLine.lineStyle(2, color, 1);
    this.routesLine.strokeTriangle(p1x, p1y, p2x, p2y, p3x, p3y);
  }

  private clearSelection() {
    this.selectedTower = null;
    this.hoveredTarget = null;
    this.dragLine.clear();
  }

  private findTowerAt(x: number, y: number, exclude: Tower): Tower | null {
    for (const tower of this.towers) {
      if (tower === exclude) continue;
      const hitRadius = Math.max(tower.width, tower.height) * 0.65 + 12;
      if (Phaser.Math.Distance.Between(x, y, tower.x, tower.y) <= hitRadius) {
        return tower;
      }
    }
    return null;
  }

  private drawDragPath(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    isLockedOnTarget: boolean,
    isBlocked: boolean
  ) {
    this.dragLine.clear();

    const color = isBlocked ? 0xff941f : isLockedOnTarget ? 0x27d17f : 0x00d9ff;
    this.dragLine.lineStyle(10, color, 0.92);
    this.dragLine.lineBetween(x1, y1, x2, y2);

    const dist = Phaser.Math.Distance.Between(x1, y1, x2, y2);
    const steps = Math.floor(dist / 26);
    this.dragLine.fillStyle(0xffffff, 0.92);
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const px = Phaser.Math.Linear(x1, x2, t);
      const py = Phaser.Math.Linear(y1, y2, t);
      this.dragLine.fillCircle(px, py, 3.5);
    }

    this.dragLine.lineStyle(3, 0xffffff, 0.95);
    this.dragLine.strokeCircle(x2, y2, isLockedOnTarget ? 34 : 10);
  }

  private runEnemyAI() {
    if (this.isGameOver || this.enemyFreezeRemainingSec > 0) return;
    const minUnits = Math.max(8, Math.round(15 / this.currentDifficulty));
    const enemyTowers = this.towers.filter((t) => isEnemyFaction(t.faction) && t.units >= minUnits);
    if (enemyTowers.length === 0) return;

    const attacker = Phaser.Utils.Array.GetRandom(enemyTowers);
    const playerTowers = this.towers.filter((t) => t.faction === 'PLAYER');
    const targets = this.towers.filter(
      (t) => t.faction !== attacker.faction && !this.isPathBlockedByUnconqueredTower(attacker, t)
    );
    if (targets.length === 0) return;

    const validPlayerTargets = playerTowers.filter(
      (t) => !this.isPathBlockedByUnconqueredTower(attacker, t)
    );

    const playerLowTowers = validPlayerTargets.length > 0 && validPlayerTargets.length <= 1;
    const focusPlayerChance = playerLowTowers
      ? Math.min(0.85, 0.45 * this.currentDifficulty)
      : Math.min(0.5, 0.2 * this.currentDifficulty);

    if (validPlayerTargets.length > 0 && Math.random() < focusPlayerChance) {
      validPlayerTargets.sort((a, b) => a.units - b.units);
      this.establishRoute(attacker, validPlayerTargets[0]);
      return;
    }

    targets.sort((a, b) => a.units - b.units);
    this.establishRoute(attacker, targets[0]);
  }

  private checkWinCondition() {
    if (this.towers.length === 0) return;

    const totalTowers = this.towers.length;
    const playerTowers = this.towers.filter((t) => t.faction === 'PLAYER').length;
    const playerTroops = this.troops.filter((t) => t.faction === 'PLAYER').length;
    const enemyTroops = this.troops.filter((t) => isEnemyFaction(t.faction)).length;

    if (playerTowers === totalTowers && enemyTroops === 0) {
      this.isGameOver = true;
      this.game.events.emit('GAME_OVER', { victory: true });
      return;
    }

    if (playerTowers === 0 && playerTroops === 0) {
      this.isGameOver = true;
      this.game.events.emit('GAME_OVER', { victory: false });
      return;
    }

    const enemyFactions: Faction[] = [
      'ENEMY',
      'ENEMY_YELLOW',
      'ENEMY_GREEN',
      'ENEMY_PURPLE',
      'ENEMY_CYAN',
    ];
    for (const enemyFaction of enemyFactions) {
      const ownedByEnemy = this.towers.filter((t) => t.faction === enemyFaction).length;
      if (ownedByEnemy === totalTowers && playerTowers === 0 && playerTroops === 0) {
        this.isGameOver = true;
        this.game.events.emit('GAME_OVER', { victory: false });
        return;
      }
    }
  }
}

  
