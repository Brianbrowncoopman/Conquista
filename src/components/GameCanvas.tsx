import { useEffect, useRef } from 'react';
import Phaser from 'phaser';
import { BattleScene } from '../game/scenes/BattleScene';
import './GameCanvas.css';

interface GameCanvasProps {
  levelIndex: number;
  onGameOver: (victory: boolean) => void;
  onSceneReady?: (scene: BattleScene | null) => void;
  onGameReady?: (game: Phaser.Game | null) => void;
}

export const GameCanvas = ({
  levelIndex,
  onGameOver,
  onSceneReady,
  onGameReady,
}: GameCanvasProps) => {
  const gameRef = useRef<Phaser.Game | null>(null);
  const onGameOverRef = useRef(onGameOver);
  const onSceneReadyRef = useRef(onSceneReady);
  const onGameReadyRef = useRef(onGameReady);

  useEffect(() => {
    onGameOverRef.current = onGameOver;
  }, [onGameOver]);

  useEffect(() => {
    onSceneReadyRef.current = onSceneReady;
  }, [onSceneReady]);

  useEffect(() => {
    onGameReadyRef.current = onGameReady;
  }, [onGameReady]);

  useEffect(() => {
    const config: Phaser.Types.Core.GameConfig = {
      type: Phaser.AUTO,
      parent: 'phaser-container',
      width: 800,
      height: 600,
      backgroundColor: '#081426',
      scale: {
        mode: Phaser.Scale.RESIZE,
        autoCenter: Phaser.Scale.CENTER_BOTH,
      },
      callbacks: {
        preBoot: (bootingGame) => {
          bootingGame.registry.set('levelIndex', levelIndex);
        },
      },
      scene: [BattleScene],
    };

    const game = new Phaser.Game(config);
    gameRef.current = game;
    onGameReadyRef.current?.(game);

    const handleGameOverEvent = (data: { victory: boolean }) => {
      onGameOverRef.current(data.victory);
    };

    const handleSceneReadyEvent = (readyScene: BattleScene) => {
      onSceneReadyRef.current?.(readyScene ?? null);
    };

    game.events.on('GAME_OVER', handleGameOverEvent);
    game.events.on('BATTLE_SCENE_READY', handleSceneReadyEvent);

    return () => {
      game.events.off('GAME_OVER', handleGameOverEvent);
      game.events.off('BATTLE_SCENE_READY', handleSceneReadyEvent);
      onSceneReadyRef.current?.(null);
      onGameReadyRef.current?.(null);
      game.destroy(true);
      gameRef.current = null;
    };
  }, [levelIndex]);

  return (
    <div className="game-canvas-shell">
      <div id="phaser-container" className="phaser-frame" />
    </div>
  );
};