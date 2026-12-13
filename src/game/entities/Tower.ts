import Phaser from 'phaser';
import type { Faction, TowerData, TowerLevelConfig } from '../../types/game.types';

export const TOWER_LEVEL_CONFIGS: Record<1 | 2 | 3 | 4 | 5, TowerLevelConfig> = {
  1: { level: 1, maxUnits: 40, spawnRate: 0.85, evolutionThreshold: 30, radius: 24 },
  2: { level: 2, maxUnits: 70, spawnRate: 1.3, evolutionThreshold: 60, radius: 25.92 },
  3: { level: 3, maxUnits: 100, spawnRate: 1.75, evolutionThreshold: 90, radius: 27.84 },
  4: { level: 4, maxUnits: 130, spawnRate: 2.2, evolutionThreshold: 120, radius: 29.76 },
  5: { level: 5, maxUnits: 160, spawnRate: 2.65, evolutionThreshold: Infinity, radius: 31.68 },
};

export const FACTION_COLORS: Record<Faction, number> = {
  PLAYER: 0x087bce,
  ENEMY: 0xf04452,
  ENEMY_YELLOW: 0xff941f,
  ENEMY_GREEN: 0x27d17f,
  ENEMY_PURPLE: 0xa855f7,
  ENEMY_CYAN: 0x06b6d4,
  NEUTRAL: 0x64748b,
};

export const FACTION_ACCENTS: Record<Faction, number> = {
  PLAYER: 0x00d9ff,
  ENEMY: 0xff7b86,
  ENEMY_YELLOW: 0xffc266,
  ENEMY_GREEN: 0x7ef2b8,
  ENEMY_PURPLE: 0xd8b4fe,
  ENEMY_CYAN: 0x67e8f9,
  NEUTRAL: 0xa9bdd2,
};

export function isEnemyFaction(faction: Faction): boolean {
  return (
    faction === 'ENEMY' ||
    faction === 'ENEMY_YELLOW' ||
    faction === 'ENEMY_GREEN' ||
    faction === 'ENEMY_PURPLE' ||
    faction === 'ENEMY_CYAN'
  );
}

export class Tower extends Phaser.GameObjects.Container {
  public readonly id: string;
  public faction: Faction;
  public level: number;
  public units: number;
  public spawnRate: number;
  public hasMotor = false;
  public motorCount = 0;
  public reinforcementMultiplier = 1;

  private baseGraphics: Phaser.GameObjects.Graphics;
  private motorAura: Phaser.GameObjects.Graphics;
  private levelRing: Phaser.GameObjects.Graphics;
  private unitText: Phaser.GameObjects.Text;
  private levelBadgeText: Phaser.GameObjects.Text;
  private pulseTween?: Phaser.Tweens.Tween;

  constructor(scene: Phaser.Scene, data: TowerData, difficulty = 1) {
    super(scene, data.x, data.y);

    this.id = data.id;
    this.faction = data.faction;
    this.level = data.level || 1;
    this.units = data.initialUnits;
    this.spawnRate = this.computeSpawnRate(difficulty);

    this.motorAura = scene.add.graphics();
    this.levelRing = scene.add.graphics();
    this.baseGraphics = scene.add.graphics();

    this.unitText = scene.add
      .text(0, 2, `${Math.floor(this.units)}`, {
        fontFamily: 'system-ui, -apple-system, sans-serif',
        fontSize: '15px',
        fontStyle: 'bold',
        color: '#ffffff',
        stroke: '#081426',
        strokeThickness: 4,
      })
      .setOrigin(0.5);

    this.levelBadgeText = scene.add
      .text(0, -34, `NV.${this.level}`, {
        fontFamily: 'system-ui, -apple-system, sans-serif',
        fontSize: '10px',
        fontStyle: 'bold',
        color: '#a9bdd2',
        backgroundColor: '#081426',
        padding: { left: 4, right: 4, top: 1, bottom: 1 },
      })
      .setOrigin(0.5);

    this.add([this.motorAura, this.levelRing, this.baseGraphics, this.unitText, this.levelBadgeText]);
    this.setSize(68, 68);
    this.setInteractive({ useHandCursor: true });

    this.redrawVisuals();
    scene.add.existing(this);
  }

  private getLevelConfig(): TowerLevelConfig {
    const clamped = Math.max(1, Math.min(5, Math.floor(this.level))) as 1 | 2 | 3 | 4 | 5;
    return TOWER_LEVEL_CONFIGS[clamped];
  }

  private computeSpawnRate(difficulty: number): number {
    if (this.faction === 'NEUTRAL') return 0;
    const baseByLevel = this.getLevelConfig().spawnRate;
    const mult = isEnemyFaction(this.faction) ? difficulty : 1;
    return baseByLevel * mult;
  }

  public getMaxCapacity(): number {
    return this.getLevelConfig().maxUnits;
  }

  public isFull(): boolean {
    return this.units >= this.getMaxCapacity();
  }

  public getMaxRoutes(): number {
    return Math.max(1, Math.min(5, this.level + 1));
  }

  public sendHalfUnits(): number {
    if (this.units < 2) return 0;
    const toSend = Math.floor(this.units / 2);
    this.units -= toSend;
    this.updateUnitsDisplay();
    return toSend;
  }

  public sendSingleUnit(): boolean {
    if (this.units < 1) return false;
    this.units -= 1;
    this.updateUnitsDisplay();
    return true;
  }

  public receiveTroop(incomingFaction: Faction, count = 1, unitValue = 1) {
    const delta = count * unitValue;

    if (incomingFaction === this.faction) {
      this.units = Math.min(this.getMaxCapacity(), this.units + delta);
      this.updateUnitsDisplay();
      return;
    }

    this.units -= delta;
    if (this.units < 0) {
      this.faction = incomingFaction;
      this.units = Math.max(1, Math.abs(this.units));
      this.redrawVisuals();
    } else {
      this.updateUnitsDisplay();
    }
  }

  public updateTower(deltaSeconds: number, difficulty = 1) {
    this.spawnRate = this.computeSpawnRate(difficulty);

    if (this.faction !== 'NEUTRAL' && !this.isFull()) {
      this.units = Math.min(this.getMaxCapacity(), this.units + this.spawnRate * deltaSeconds);
    }

    const upgradeThreshold = this.getLevelConfig().evolutionThreshold;
    if (this.faction !== 'NEUTRAL' && this.level < 5 && this.units >= upgradeThreshold) {
      this.level += 1;
      this.units = Math.max(10, Math.floor(this.units * 0.65));
      this.spawnRate = this.computeSpawnRate(difficulty);
      this.redrawVisuals();
      return;
    }

    this.updateUnitsDisplay();
  }

  public setMotorState(motorCount: number, reinforcementMultiplier: number) {
    const active = motorCount > 0;
    if (
      this.hasMotor === active &&
      this.motorCount === motorCount &&
      this.reinforcementMultiplier === reinforcementMultiplier
    ) {
      return;
    }

    this.hasMotor = active;
    this.motorCount = motorCount;
    this.reinforcementMultiplier = reinforcementMultiplier;
    this.redrawVisuals();
  }

  public setMotorActive(active: boolean) {
    this.setMotorState(active ? 1 : 0, active ? 1.5 : 1);
  }

  public updateUnitsDisplay() {
    this.unitText.setText(`${Math.max(0, Math.floor(this.units))}`);
    this.levelBadgeText.setText(`NV.${this.level}`);
  }

  public redrawVisuals() {
    const mainColor = FACTION_COLORS[this.faction];
    const accentColor = FACTION_ACCENTS[this.faction];
    const metalColor = 0xa9bdd2;
    const darkPanel = 0x102b4c;
    const radiusScale = 1 + (this.level - 1) * 0.08;

    this.motorAura.clear();
    if (this.hasMotor && this.faction !== 'NEUTRAL') {
      const extraRadius = Math.min(8, Math.max(0, (this.motorCount - 1) * 2.5));
      const auraRadius = 34 * radiusScale + extraRadius;

      this.motorAura.lineStyle(3, accentColor, 0.85);
      this.motorAura.strokeCircle(0, 0, auraRadius);
      this.motorAura.fillStyle(accentColor, 0.12);
      this.motorAura.fillCircle(0, 0, auraRadius);

      if (this.motorCount >= 2) {
        this.motorAura.lineStyle(1.8, 0xffffff, 0.75);
        this.motorAura.strokeCircle(0, 0, auraRadius + 4);
      }

      if (!this.pulseTween) {
        this.pulseTween = this.scene.tweens.add({
          targets: this.motorAura,
          alpha: { from: 0.55, to: 1 },
          scale: { from: 0.96, to: 1.06 },
          duration: 750,
          yoyo: true,
          repeat: -1,
          ease: 'Sine.easeInOut',
        });
      }
    } else if (this.pulseTween) {
      this.pulseTween.stop();
      this.pulseTween = undefined;
      this.motorAura.setAlpha(1).setScale(1);
    }

    this.levelRing.clear();
    if (this.level > 1) {
      this.levelRing.lineStyle(2, accentColor, 0.75);
      for (let i = 0; i < Math.min(4, this.level - 1); i++) {
        const startAngle = Phaser.Math.DegToRad(i * 90 - 30);
        const endAngle = Phaser.Math.DegToRad(i * 90 + 30);
        this.levelRing.beginPath();
        this.levelRing.arc(0, 0, 29 * radiusScale, startAngle, endAngle);
        this.levelRing.strokePath();
      }
    }

    this.baseGraphics.clear();

    this.baseGraphics.fillStyle(0x000000, 0.42);
    this.baseGraphics.fillCircle(0, 4, 25 * radiusScale);

    this.baseGraphics.fillStyle(darkPanel, 1);
    this.baseGraphics.lineStyle(2.5, metalColor, 0.9);
    this.baseGraphics.fillCircle(0, 0, 24 * radiusScale);
    this.baseGraphics.strokeCircle(0, 0, 24 * radiusScale);

    this.baseGraphics.fillStyle(mainColor, 0.95);
    this.baseGraphics.lineStyle(2, accentColor, 0.95);
    this.baseGraphics.fillCircle(0, 0, 17 * radiusScale);
    this.baseGraphics.strokeCircle(0, 0, 17 * radiusScale);

    if (this.level >= 2) {
      this.baseGraphics.fillStyle(metalColor, 1);
      this.baseGraphics.fillRect(-23 * radiusScale, -5, 6, 10);
      this.baseGraphics.fillRect(17 * radiusScale, -5, 6, 10);
    }
    if (this.level >= 3) {
      this.baseGraphics.lineStyle(2.5, accentColor, 1);
      this.baseGraphics.beginPath();
      this.baseGraphics.moveTo(0, -17 * radiusScale);
      this.baseGraphics.lineTo(0, -27 * radiusScale);
      this.baseGraphics.strokePath();
    }

    this.updateUnitsDisplay();
  }
}