import Phaser from 'phaser';
import type { Faction } from '../../types/game.types';
import { FACTION_ACCENTS, FACTION_COLORS, type Tower } from './Tower';

export class Troop extends Phaser.GameObjects.Container {
  public static readonly SPEED = 130;

  public readonly faction: Faction;
  public readonly targetTower: Tower;
  public readonly targetTowerId: string;
  public readonly hasMotorBoost: boolean;

  private bodyGraphics: Phaser.GameObjects.Graphics;

  constructor(
    scene: Phaser.Scene,
    x: number,
    y: number,
    faction: Faction,
    targetTower: Tower,
    hasMotorBoost = false
  ) {
    super(scene, x, y);

    this.faction = faction;
    this.targetTower = targetTower;
    this.targetTowerId = targetTower.id;
    this.hasMotorBoost = hasMotorBoost;

    this.bodyGraphics = scene.add.graphics();
    this.add(this.bodyGraphics);

    this.drawSoldier(hasMotorBoost);
    this.setDepth(8);
    scene.add.existing(this);
  }

  private drawSoldier(hasMotorBoost: boolean) {
    const armorColor = FACTION_COLORS[this.faction];
    const visorColor = FACTION_ACCENTS[this.faction];
    const metalColor = 0xa9bdd2;

    this.bodyGraphics.clear();

    if (hasMotorBoost) {
      this.bodyGraphics.fillStyle(visorColor, 0.25);
      this.bodyGraphics.fillCircle(0, 0, 11);
    }

    this.bodyGraphics.fillStyle(0x000000, 0.35);
    this.bodyGraphics.fillEllipse(0, 5, 13, 6);

    this.bodyGraphics.fillStyle(metalColor, 0.95);
    this.bodyGraphics.fillRoundedRect(-7, -3, 14, 6, 2);

    this.bodyGraphics.fillStyle(armorColor, 1);
    this.bodyGraphics.lineStyle(1.5, 0x081426, 0.9);
    this.bodyGraphics.fillRoundedRect(-5, -5, 10, 10, 3);
    this.bodyGraphics.strokeRoundedRect(-5, -5, 10, 10, 3);

    this.bodyGraphics.fillStyle(armorColor, 1);
    this.bodyGraphics.fillCircle(1, -1, 4.5);
    this.bodyGraphics.fillStyle(visorColor, 1);
    this.bodyGraphics.fillRect(2, -2.5, 4, 2.5);
  }

  public move(deltaSeconds: number) {
    const dx = this.targetTower.x - this.x;
    const dy = this.targetTower.y - this.y;
    const dist = Math.hypot(dx, dy);

    if (dist <= 0.001) return;

    this.setRotation(Math.atan2(dy, dx));
    const step = Troop.SPEED * deltaSeconds;
    if (step >= dist) {
      this.setPosition(this.targetTower.x, this.targetTower.y);
      return;
    }

    this.x += (dx / dist) * step;
    this.y += (dy / dist) * step;
  }
}