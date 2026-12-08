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
        mode: Phaser.Scale.FIT,
        autoCenter: Phaser.Scale.CENTER_BOTH,
      },
      scene: [BattleScene],
    };

    const game = new Phaser.Game(config);
    gameRef.current = game;
    onGameReadyRef.current?.(game);

    const handleGameOverEvent = (data: { victory: boolean }) => {
      onGameOverRef.current(data.victory);
    };

    const notifySceneReady = () => {
      const activeScene = game.scene.getScene('BattleScene') as BattleScene | undefined;
      onSceneReadyRef.current?.(activeScene ?? null);
    };

    const scene = game.scene.getScene('BattleScene') as BattleScene | undefined;
    if (scene) {
      scene.events.on(Phaser.Scenes.Events.CREATE, notifySceneReady);
    }

    game.events.on('GAME_OVER', handleGameOverEvent);
    game.scene.start('BattleScene', { levelIndex });
    notifySceneReady();

    return () => {
      if (scene) {
        scene.events.off(Phaser.Scenes.Events.CREATE, notifySceneReady);
      }
      game.events.off('GAME_OVER', handleGameOverEvent);
      onSceneReadyRef.current?.(null);
      onGameReadyRef.current?.(null);
      game.destroy(true);
      gameRef.current = null;
    };
  }, [levelIndex]);

  const handleRestartLevel = () => {
    const scene = gameRef.current?.scene.getScene('BattleScene') as BattleScene | undefined;
    scene?.restartLevel();
  };

  return (
    <div className="game-canvas-shell">
      <div className="game-canvas-toolbar">
        <button
          type="button"
          onClick={handleRestartLevel}
          className="btn-restart-level"
        >
          Reiniciar nivel
        </button>
      </div>

      <div id="phaser-container" className="phaser-frame" />
    </div>
  );
};