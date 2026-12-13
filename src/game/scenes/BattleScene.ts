import Phaser from 'phaser';
import type { Faction } from '../../types/game.types';
import { FACTION_ACCENTS, FACTION_COLORS, Tower, isEnemyFaction } from '../entities/Tower';
import { Troop } from '../entities/Troop';
import { AI_TUNING, generateRandomLevel } from '../config/levelGenerator';

interface SupplyRoute {
  from: Tower;
  to: Tower;
  faction: Faction;
  sendCooldown: number;
}

interface MotorFactionInfo {
  count: number;
  multiplier: number;
  motorTowers: Set<Tower>;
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

const ENEMY_FACTIONS: Faction[] = [
  'ENEMY',
  'ENEMY_YELLOW',
  'ENEMY_GREEN',
  'ENEMY_PURPLE',
  'ENEMY_CYAN',
];

const BASE_MOTOR_MULTIPLIER = 1.5;
const EXTRA_MOTOR_BONUS = 0.2;
const MAX_MOTOR_MULTIPLIER = 2.1;
const MAX_COUNTED_MOTORS = 4;

export class BattleScene extends Phaser.Scene {
  private towers: Tower[] = [];
  private troops: Troop[] = [];
  private supplyRoutes: SupplyRoute[] = [];
  private selectedTower: Tower | null = null;
  private hoveredTarget: Tower | null = null;
  private bgGraphics!: Phaser.GameObjects.Graphics;
  private freezeIglooGraphics!: Phaser.GameObjects.Graphics;
  private dragLine!: Phaser.GameObjects.Graphics;
  private routesLine!: Phaser.GameObjects.Graphics;
  private currentLevelIndex: number = 0;
  private currentDifficulty: number = 1.0;
  private arenaWidth: number = 800;
  private arenaHeight: number = 600;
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

  init(data?: { levelIndex?: number }) {
    const registryLevel = this.registry.get('levelIndex');
    this.currentLevelIndex =
      typeof data?.levelIndex === 'number'
        ? data.levelIndex
        : typeof registryLevel === 'number'
          ? registryLevel
          : 0;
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
    this.arenaWidth = this.scale.width || 800;
    this.arenaHeight = this.scale.height || 600;
    this.drawTacticalMapBackground();

    const level = generateRandomLevel(this.currentLevelIndex, this.arenaWidth, this.arenaHeight);
    this.currentDifficulty = level.difficulty;

    this.routesLine = this.add.graphics().setDepth(1);
    this.freezeIglooGraphics = this.add.graphics().setDepth(15);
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
      this.reinforceLowestPlayerTower(10);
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

    this.game.events.emit('BATTLE_SCENE_READY', this);
  }

  public isFinished(): boolean {
    return this.isGameOver;
  }

  /** Poder 1: Congela a los enemigos durante `durationSec` segundos (por defecto 7s). */
  public freezeEnemies(durationSec = 7): boolean {
    if (this.isGameOver) return false;
    this.enemyFreezeRemainingSec = Math.max(this.enemyFreezeRemainingSec, durationSec);
    this.towers.forEach((tower) => {
      if (isEnemyFaction(tower.faction)) {
        this.pulseTowerDispatch(tower, 0x38bdf8);
      }
    });
    this.renderFrozenIgloos();
    return true;
  }

  /**
   * Poder 2: Resta `amount` unidades (por defecto 10u) SOLO a la torre con más tropas
   * de cada facción enemiga presente y lanza una bomba visual sobre ella.
   */
  public damageEnemyTowers(amount = 10): boolean {
    if (this.isGameOver) return false;
    let affectedAny = false;

    for (const enemyFaction of ENEMY_FACTIONS) {
      const factionTowers = this.towers.filter((tower) => tower.faction === enemyFaction);
      if (factionTowers.length === 0) continue;

      factionTowers.sort((a, b) => b.units - a.units);
      const strongestEnemyTower = factionTowers[0];

      this.playBombStrikeOnTower(strongestEnemyTower, amount);
      affectedAny = true;
    }

    return affectedAny;
  }

  /** Poder 3: Suma `amount` unidades (por defecto 10u) a la torre del jugador con menos tropas. */
  public reinforceLowestPlayerTower(amount = 10): boolean {
    if (this.isGameOver) return false;
    const playerTowers = this.towers.filter((tower) => tower.faction === 'PLAYER');
    if (playerTowers.length === 0) return false;

    playerTowers.sort((a, b) => a.units - b.units);
    const weakestTower = playerTowers[0];
    weakestTower.units = Math.min(weakestTower.getMaxCapacity(), weakestTower.units + amount);
    weakestTower.updateUnitsDisplay();
    this.playReinforceEffectOnTower(weakestTower, amount);
    return true;
  }

  /** Cae una bomba desde arriba sobre la torre enemiga objetivo y aplica la resta al impactar. */
  private playBombStrikeOnTower(tower: Tower, amount: number) {
    const startX = tower.x + Phaser.Math.Between(-26, 26);
    const startY = Math.max(16, tower.y - 120);

    const bombContainer = this.add.container(startX, startY).setDepth(26);
    const body = this.add.circle(0, 2, 9, 0x1e293b, 1).setStrokeStyle(2, 0xf97316, 1);
    const cap = this.add.rectangle(0, -7, 6, 4, 0x94a3b8, 1);
    const fuseSpark = this.add.circle(5, -11, 4, 0xfacc15, 1);
    bombContainer.add([body, cap, fuseSpark]);

    this.tweens.add({
      targets: bombContainer,
      x: tower.x,
      y: tower.y - 6,
      angle: 28,
      duration: 320,
      ease: 'Cubic.easeIn',
      onComplete: () => {
        bombContainer.destroy();

        tower.units = Math.max(0, tower.units - amount);
        tower.updateUnitsDisplay();

        const blastCore = this.add.circle(tower.x, tower.y, 12, 0xff5722, 0.9).setDepth(25);
        const blastRing = this.add.circle(tower.x, tower.y, 16, 0xfacc15, 0)
          .setStrokeStyle(4, 0xf97316, 1)
          .setDepth(25);

        this.tweens.add({
          targets: blastCore,
          scale: 2.3,
          alpha: 0,
          duration: 280,
          ease: 'Cubic.easeOut',
          onComplete: () => blastCore.destroy(),
        });

        this.tweens.add({
          targets: blastRing,
          scale: 2.9,
          alpha: 0,
          duration: 360,
          ease: 'Cubic.easeOut',
          onComplete: () => blastRing.destroy(),
        });

        const originX = (tower.getData('baseX') as number | undefined) ?? tower.x;
        tower.setData('baseX', originX);
        this.tweens.killTweensOf(tower);
        tower.setX(originX);

        this.tweens.add({
          targets: tower,
          x: originX + 6,
          yoyo: true,
          repeat: 2,
          duration: 45,
          onComplete: () => {
            tower.setX(originX);
          },
        });

        const floatingText = this.add
          .text(tower.x, tower.y - 26, `-${amount}`, {
            fontSize: '18px',
            fontStyle: 'bold',
            color: '#ffb4a2',
            stroke: '#450a0a',
            strokeThickness: 4,
          })
          .setOrigin(0.5)
          .setDepth(27);

        this.tweens.add({
          targets: floatingText,
          y: tower.y - 58,
          alpha: 0,
          duration: 750,
          ease: 'Cubic.easeOut',
          onComplete: () => floatingText.destroy(),
        });
      },
    });
  }

  /** Resalta visualmente la torre aliada que recibe las +10 unidades. */
  private playReinforceEffectOnTower(tower: Tower, amount: number) {
    this.pulseTowerDispatch(tower, 0x22c55e);

    const outerAura = this.add.circle(tower.x, tower.y, 20, 0x4ade80, 0.25).setDepth(24);
    const innerRing = this.add.circle(tower.x, tower.y, 14, 0x22c55e, 0)
      .setStrokeStyle(3.5, 0x86efac, 0.95)
      .setDepth(25);

    this.tweens.add({
      targets: outerAura,
      scale: 2.2,
      alpha: 0,
      duration: 420,
      ease: 'Cubic.easeOut',
      onComplete: () => outerAura.destroy(),
    });

    this.tweens.add({
      targets: innerRing,
      scale: 2.6,
      alpha: 0,
      duration: 480,
      ease: 'Cubic.easeOut',
      onComplete: () => innerRing.destroy(),
    });

    const floatingText = this.add
      .text(tower.x, tower.y - 26, `+${amount}`, {
        fontSize: '18px',
        fontStyle: 'bold',
        color: '#bbf7d0',
        stroke: '#052e16',
        strokeThickness: 4,
      })
      .setOrigin(0.5)
      .setDepth(27);

    this.tweens.add({
      targets: floatingText,
      y: tower.y - 58,
      alpha: 0,
      duration: 750,
      ease: 'Cubic.easeOut',
      onComplete: () => floatingText.destroy(),
    });
  }

  public getEnemyFreezeRemainingSec(): number {
    return this.enemyFreezeRemainingSec;
  }

  /** Dibuja un iglú de hielo sobre cada torre enemiga mientras dure el congelamiento. */
  private renderFrozenIgloos() {
    if (!this.freezeIglooGraphics) return;
    this.freezeIglooGraphics.clear();

    if (this.enemyFreezeRemainingSec <= 0) return;

    for (const tower of this.towers) {
      if (!isEnemyFaction(tower.faction)) continue;

      const radius = Math.max(26, Math.min(tower.width, tower.height) * 0.56);
      const cx = tower.x;
      const cy = tower.y + 4;
      const baseY = cy + radius * 0.36;

      this.freezeIglooGraphics.fillStyle(0xbbeeff, 0.34);
      this.freezeIglooGraphics.fillEllipse(cx, baseY, radius * 1.95, radius * 0.52);

      this.freezeIglooGraphics.fillStyle(0x7dd3fc, 0.44);
      this.freezeIglooGraphics.slice(
        cx,
        baseY,
        radius * 0.94,
        Phaser.Math.DegToRad(180),
        Phaser.Math.DegToRad(360),
        false
      );
      this.freezeIglooGraphics.fillPath();

      this.freezeIglooGraphics.lineStyle(2.5, 0xe0f2fe, 0.96);
      this.freezeIglooGraphics.slice(
        cx,
        baseY,
        radius * 0.94,
        Phaser.Math.DegToRad(180),
        Phaser.Math.DegToRad(360),
        false
      );
      this.freezeIglooGraphics.strokePath();

      this.freezeIglooGraphics.lineStyle(1.4, 0xbae6fd, 0.75);
      const topY = baseY - radius * 0.94;
      const midY = topY + radius * 0.46;
      this.freezeIglooGraphics.lineBetween(cx - radius * 0.82, midY, cx + radius * 0.82, midY);
      this.freezeIglooGraphics.lineBetween(cx, topY, cx, midY);
      this.freezeIglooGraphics.lineBetween(cx - radius * 0.42, midY, cx - radius * 0.42, baseY);
      this.freezeIglooGraphics.lineBetween(cx + radius * 0.42, midY, cx + radius * 0.42, baseY);

      const doorRadius = radius * 0.25;
      this.freezeIglooGraphics.fillStyle(0x082f49, 0.82);
      this.freezeIglooGraphics.slice(
        cx,
        baseY,
        doorRadius,
        Phaser.Math.DegToRad(180),
        Phaser.Math.DegToRad(360),
        false
      );
      this.freezeIglooGraphics.fillPath();
      this.freezeIglooGraphics.lineStyle(1.5, 0xe0f2fe, 0.85);
      this.freezeIglooGraphics.slice(
        cx,
        baseY,
        doorRadius,
        Phaser.Math.DegToRad(180),
        Phaser.Math.DegToRad(360),
        false
      );
      this.freezeIglooGraphics.strokePath();

      this.freezeIglooGraphics.fillStyle(0xffffff, 0.92);
      this.freezeIglooGraphics.fillCircle(cx - radius * 0.32, topY + radius * 0.26, 2.5);
    }
  }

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

    const newWidth = this.scale.width || 800;
    const newHeight = this.scale.height || 600;

    if (
      this.arenaWidth > 0 &&
      this.arenaHeight > 0 &&
      (newWidth !== this.arenaWidth || newHeight !== this.arenaHeight)
    ) {
      const scaleX = newWidth / this.arenaWidth;
      const scaleY = newHeight / this.arenaHeight;
      const padX = Math.min(54, Math.max(36, newWidth * 0.08));
      const padY = Math.min(54, Math.max(36, newHeight * 0.09));

      for (const tower of this.towers) {
        const nextX = Phaser.Math.Clamp(tower.x * scaleX, padX, Math.max(padX, newWidth - padX));
        const nextY = Phaser.Math.Clamp(tower.y * scaleY, padY, Math.max(padY, newHeight - padY));
        tower.setPosition(nextX, nextY);
        tower.setData('baseX', nextX);
      }

      for (const troop of this.troops) {
        troop.setPosition(troop.x * scaleX, troop.y * scaleY);
      }

      this.arenaWidth = newWidth;
      this.arenaHeight = newHeight;
    }

    this.drawTacticalMapBackground();
    this.renderFrozenIgloos();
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
    } else if (this.freezeIglooGraphics) {
      this.freezeIglooGraphics.clear();
    }

    const areEnemiesFrozen = this.enemyFreezeRemainingSec > 0;
    this.towers.forEach((tower) => {
      if (areEnemiesFrozen && isEnemyFaction(tower.faction)) {
        tower.updateUnitsDisplay();
        return;
      }
      tower.updateTower(deltaSeconds, this.currentDifficulty);
    });

    this.updateSupplyRoutes(deltaSeconds, areEnemiesFrozen);
    this.refreshMotorStatesIfNeeded();

    const remainingTroops: Troop[] = [];

    for (const troop of this.troops) {
      if (areEnemiesFrozen && isEnemyFaction(troop.faction)) {
        remainingTroops.push(troop);
        continue;
      }

      const dx = troop.targetTower.x - troop.x;
      const dy = troop.targetTower.y - troop.y;
      const distance = Math.hypot(dx, dy);
      const step = Troop.SPEED * deltaSeconds;

      if (distance <= step + 2) {
        const isReinforcement = troop.targetTower.faction === troop.faction;
        const motorInfo = this.motorCache.get(troop.faction);
        const towerInMotor = troop.hasMotorBoost || troop.targetTower.hasMotor;
        const unitValue =
          isReinforcement && towerInMotor && motorInfo && motorInfo.count > 0
            ? motorInfo.multiplier
            : 1;
        troop.targetTower.receiveTroop(troop.faction, 1, unitValue);
        troop.destroy();
      } else {
        troop.move(deltaSeconds);
        remainingTroops.push(troop);
      }
    }

    this.troops = remainingTroops;

    if (areEnemiesFrozen) {
      this.renderFrozenIgloos();
    }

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
      const info = this.motorCache.get(tower.faction);
      if (info && info.count > 0 && info.motorTowers.has(tower)) {
        tower.setMotorState(info.count, info.multiplier);
      } else {
        tower.setMotorState(0, 1);
      }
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

    const originFaction = from.faction;
    const initialBurst = from.sendHalfUnits();
    for (let i = 0; i < initialBurst; i++) {
      this.time.delayedCall(i * 100, () => {
        if (this.isGameOver) return;
        if (from.faction !== originFaction) return;
        if (isEnemyFaction(originFaction) && this.enemyFreezeRemainingSec > 0) return;
        this.spawnSingleTroop(from, to);
      });
    }

    this.supplyRoutes.push({
      from,
      to,
      faction: originFaction,
      sendCooldown: 0,
    });
  }

  private getMotorInfoForFaction(faction: Faction): MotorFactionInfo {
    const emptyInfo: MotorFactionInfo = {
      count: 0,
      multiplier: 1,
      motorTowers: new Set<Tower>(),
    };

    if (faction === 'NEUTRAL') {
      return emptyInfo;
    }

    const factionTowers = this.towers.filter((t) => t.faction === faction);
    if (factionTowers.length < 3) {
      return emptyInfo;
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

    // Tarjan SCC en O(V + E): toda torre en una componente fuertemente conexa de tamaño >= 3
    // pertenece a al menos un ciclo dirigido de >= 3 nodos (los ciclos de 2 nodos se eliminan en establishRoute).
    let indexCounter = 0;
    const indices = new Map<Tower, number>();
    const lowlink = new Map<Tower, number>();
    const onStack = new Set<Tower>();
    const stack: Tower[] = [];
    const sccs: Tower[][] = [];

    const strongConnect = (v: Tower) => {
      indices.set(v, indexCounter);
      lowlink.set(v, indexCounter);
      indexCounter += 1;
      stack.push(v);
      onStack.add(v);

      for (const w of adjacency.get(v) ?? []) {
        if (!indices.has(w)) {
          strongConnect(w);
          lowlink.set(v, Math.min(lowlink.get(v)!, lowlink.get(w)!));
        } else if (onStack.has(w)) {
          lowlink.set(v, Math.min(lowlink.get(v)!, indices.get(w)!));
        }
      }

      if (lowlink.get(v) === indices.get(v)) {
        const component: Tower[] = [];
        while (stack.length > 0) {
          const w = stack.pop()!;
          onStack.delete(w);
          component.push(w);
          if (w === v) break;
        }
        if (component.length >= 3) {
          sccs.push(component);
        }
      }
    };

    for (const tower of factionTowers) {
      if (!indices.has(tower)) {
        strongConnect(tower);
      }
    }

    if (sccs.length === 0) {
      return emptyInfo;
    }

    const motorTowers = new Set<Tower>();
    const uniqueCycles = new Set<string>();

    const canonicalizeDirectedCycle = (path: Tower[]): string => {
      let minIdx = 0;
      for (let i = 1; i < path.length; i++) {
        if (path[i].id < path[minIdx].id) {
          minIdx = i;
        }
      }
      const rotated: string[] = [];
      for (let i = 0; i < path.length; i++) {
        rotated.push(path[(minIdx + i) % path.length].id);
      }
      return rotated.join('->');
    };

    let dfsSteps = 0;
    const maxDfsSteps = 450;

    for (const component of sccs) {
      const compSet = new Set(component);
      for (const t of component) {
        motorTowers.add(t);
      }

      if (uniqueCycles.size >= MAX_COUNTED_MOTORS) continue;

      const sortedComp = [...component].sort((a, b) => a.id.localeCompare(b.id));
      for (let startIdx = 0; startIdx < sortedComp.length; startIdx++) {
        if (uniqueCycles.size >= MAX_COUNTED_MOTORS || dfsSteps >= maxDfsSteps) break;
        const start = sortedComp[startIdx];
        const allowed = new Set(sortedComp.slice(startIdx));

        const dfs = (current: Tower, path: Tower[], visited: Set<Tower>) => {
          if (uniqueCycles.size >= MAX_COUNTED_MOTORS || dfsSteps >= maxDfsSteps) return;
          dfsSteps += 1;

          for (const next of adjacency.get(current) ?? []) {
            if (!compSet.has(next)) continue;
            if (next === start && path.length >= 3) {
              uniqueCycles.add(canonicalizeDirectedCycle(path));
              continue;
            }
            if (!allowed.has(next) || visited.has(next)) continue;
            visited.add(next);
            path.push(next);
            dfs(next, path, visited);
            path.pop();
            visited.delete(next);
          }
        };

        dfs(start, [start], new Set([start]));
      }
    }

    const count = Math.max(sccs.length, uniqueCycles.size);
    const multiplier = Math.min(
      MAX_MOTOR_MULTIPLIER,
      Number((BASE_MOTOR_MULTIPLIER + (count - 1) * EXTRA_MOTOR_BONUS).toFixed(2))
    );

    return { count, multiplier, motorTowers };
  }

  private updateSupplyRoutes(deltaSeconds: number, areEnemiesFrozen: boolean) {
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

      if (areEnemiesFrozen && isEnemyFaction(route.faction)) {
        return;
      }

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

    const hasMotorBoost = from.hasMotor && to.faction === from.faction;
    const troop = new Troop(this, from.x, from.y, from.faction, to, hasMotorBoost);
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

    const minUnits = Math.max(
      AI_TUNING.absoluteMinUnits,
      Math.round(AI_TUNING.baseMinUnitsToAttack / this.currentDifficulty)
    );
    const routesPerTurn =
      this.currentDifficulty >= 1.3
        ? AI_TUNING.routesPerTurnLate
        : AI_TUNING.routesPerTurnEarly;

    const playerTowers = this.towers.filter((t) => t.faction === 'PLAYER');

    for (const enemyFaction of ENEMY_FACTIONS) {
      const factionTowers = this.towers.filter(
        (t) => t.faction === enemyFaction && t.units >= minUnits
      );
      if (factionTowers.length === 0) continue;

      const shuffledAttackers = Phaser.Utils.Array.Shuffle([...factionTowers]);
      const attackers = shuffledAttackers.slice(0, routesPerTurn);

      for (const attacker of attackers) {
        const targets = this.towers.filter(
          (t) => t.faction !== attacker.faction && !this.isPathBlockedByUnconqueredTower(attacker, t)
        );
        if (targets.length === 0) continue;

        const validPlayerTargets = playerTowers.filter(
          (t) => !this.isPathBlockedByUnconqueredTower(attacker, t)
        );

        const playerLowTowers = validPlayerTargets.length > 0 && validPlayerTargets.length <= 1;
        const focusPlayerChance = playerLowTowers
          ? Math.min(0.9, AI_TUNING.focusPlayerFinisherChance * this.currentDifficulty)
          : Math.min(0.75, AI_TUNING.focusPlayerBaseChance * this.currentDifficulty);

        if (validPlayerTargets.length > 0 && Math.random() < focusPlayerChance) {
          validPlayerTargets.sort((a, b) => a.units - b.units);
          this.establishRoute(attacker, validPlayerTargets[0]);
          continue;
        }

        targets.sort((a, b) => a.units - b.units);
        this.establishRoute(attacker, targets[0]);
      }
    }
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
    }
  }
}