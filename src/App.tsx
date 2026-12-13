import { useState, useCallback, useEffect } from 'react';
import Phaser from 'phaser';
import { GameCanvas } from './components/GameCanvas';
import { LevelSelectScreen } from './components/LevelSelectScreen';
import { WelcomeScreen } from './components/WelcomeScreen';
import { SplashScreen } from './components/SplashScreen';
import { AdVideoModal } from './components/AdVideoModal';
import { PremiumModal } from './components/PremiumModal';
import { LevelOneTutorialModal } from './components/LevelOneTutorialModal';
import { getEnemyCountForLevel, LEVEL_PRESETS } from './game/config/levelGenerator';
import {
  applyDefeatCoinsPenalty,
  completeLevelProgress,
  loadProgress,
  resetAllProgress,
  saveProgress,
  spendCoinsProgress,
  type ProgressState,
} from './game/progress/levelProgress';
import {
  loadOrCreatePlayerProfile,
  loginWithEmail,
  logoutFromFirebase,
  registerWithEmail,
  resetPlayerPassword,
  resolveAccountTier,
  savePlayerProgressToCloud,
  subscribeToAuthState,
  type AccountTier,
} from './services/firebasePlayerService';
import {
  buildAdRequestConfig,
  getAdDurationForOutcome,
  shouldShowAdsForSession,
  tryShowNativeAndroidAd,
} from './services/adMobService';
import {
  purchaseConquistaPremium,
  restoreConquistaPurchases,
} from './services/billingService';
import type { BattleScene } from './game/scenes/BattleScene';
import './App.css';

const POWER_COSTS = {
  FREEZE: 50,
  DAMAGE_ENEMY: 60,
  REINFORCE_WEAKEST: 70,
} as const;

const GUEST_NAME_STORAGE_KEY = 'conquista_guest_name_v1';
const TUTORIAL_SEEN_STORAGE_KEY = 'conquista_level1_tutorial_seen_v1';

type PendingEndgameAction = 'NEXT_LEVEL' | 'RESTART' | 'MENU';

function loadSavedGuestName(): string {
  try {
    const raw = window.localStorage.getItem(GUEST_NAME_STORAGE_KEY);
    return raw && raw.trim() ? raw.trim() : 'Invitado';
  } catch {
    return 'Invitado';
  }
}

function hasSeenLevelOneTutorial(): boolean {
  try {
    return window.localStorage.getItem(TUTORIAL_SEEN_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

function markLevelOneTutorialSeen(): void {
  try {
    window.localStorage.setItem(TUTORIAL_SEEN_STORAGE_KEY, 'true');
  } catch {
    // Ignorar si localStorage no está disponible
  }
}

export function App() {
  const [showSplash, setShowSplash] = useState<boolean>(true);
  const [userId, setUserId] = useState<string | null>(null);
  const storageScope = userId ? `user:${userId}` : 'guest';
  const [progress, setProgress] = useState<ProgressState>(() => loadProgress('guest'));
  const [screen, setScreen] = useState<'WELCOME' | 'MENU' | 'BATTLE'>('WELCOME');
  const [levelIndex, setLevelIndex] = useState(0);
  const [status, setStatus] = useState<'PLAYING' | 'VICTORY' | 'DEFEAT'>('PLAYING');
  const [gameKey, setGameKey] = useState(0);
  const [battleScene, setBattleScene] = useState<BattleScene | null>(null);
  const [phaserGame, setPhaserGame] = useState<Phaser.Game | null>(null);
  const [freezeLeft, setFreezeLeft] = useState(0);
  const [isTutorialOpen, setIsTutorialOpen] = useState<boolean>(false);

  const [username, setUsername] = useState<string>(() => loadSavedGuestName());
  const [isAdFree, setIsAdFree] = useState<boolean>(false);
  const [isPremiumModalOpen, setIsPremiumModalOpen] = useState<boolean>(false);

  const [adModalState, setAdModalState] = useState<{
    isOpen: boolean;
    outcome: 'VICTORY' | 'DEFEAT';
    durationSeconds: number;
    pendingAction: PendingEndgameAction | null;
  }>({
    isOpen: false,
    outcome: 'VICTORY',
    durationSeconds: 0,
    pendingAction: null,
  });

  const accountTier: AccountTier = resolveAccountTier(Boolean(userId), isAdFree);
  const tierLabel =
    accountTier === 'PREMIUM'
      ? 'Premium'
      : accountTier === 'REGISTERED'
        ? 'Registrado'
        : 'Invitado';

  const showTierSeparately =
    tierLabel.toLowerCase() !== username.trim().toLowerCase();

  const currentPreset = LEVEL_PRESETS[levelIndex] || LEVEL_PRESETS[0];
  const enemyCount = getEnemyCountForLevel(currentPreset.id);

  const handleFinishSplash = useCallback(() => {
    setShowSplash(false);
  }, []);

  useEffect(() => {
    const unsubscribe = subscribeToAuthState(async (firebaseUser) => {
      if (!firebaseUser) {
        setUserId(null);
        setIsAdFree(false);
        setUsername(loadSavedGuestName());
        setProgress(loadProgress('guest'));
        return;
      }

      const userScope = `user:${firebaseUser.uid}`;
      setUserId(firebaseUser.uid);
      try {
        const profile = await loadOrCreatePlayerProfile(firebaseUser);
        setUsername(profile.username);
        setIsAdFree(profile.isAdFree);
        const synced = saveProgress(
          {
            unlockedLevel: profile.unlockedLevel,
            completedLevels: profile.completedLevels,
            coins: profile.coins,
          },
          userScope
        );
        setProgress(synced);
      } catch {
        const displayFallback =
          firebaseUser.displayName?.trim() ||
          firebaseUser.email?.split('@')[0] ||
          'Jugador';
        setUsername(displayFallback);
        setProgress(loadProgress(userScope));
      }
    });

    return () => unsubscribe();
  }, []);

  const persistProgressForCurrentPlayer = useCallback(
    async (
      nextProgress: ProgressState,
      nextUsername = username,
      targetScope = storageScope,
      targetUid = userId
    ) => {
      const saved = saveProgress(nextProgress, targetScope);
      setProgress(saved);

      if (targetUid) {
        try {
          await savePlayerProgressToCloud(targetUid, nextUsername, saved);
        } catch (err) {
          console.warn('No se pudo sincronizar el progreso en la nube:', err);
        }
      }
    },
    [userId, username, storageScope]
  );

  const resolveActiveBattleScene = useCallback((): BattleScene | null => {
    const fromGame = phaserGame?.scene.getScene('BattleScene') as BattleScene | undefined;
    if (fromGame && fromGame.scene?.isActive()) {
      return fromGame;
    }
    if (battleScene && battleScene.scene?.isActive()) {
      return battleScene;
    }
    return fromGame ?? battleScene ?? null;
  }, [phaserGame, battleScene]);

  // Pausa/reanuda la escena de Phaser mientras el modal del tutorial esté abierto
  useEffect(() => {
    if (screen !== 'BATTLE') return;

    const sceneInstance =
      (phaserGame?.scene.getScene('BattleScene') as BattleScene | undefined) ??
      battleScene;

    if (!sceneInstance || !sceneInstance.scene) return;

    if (isTutorialOpen) {
      if (sceneInstance.scene.isActive()) {
        sceneInstance.scene.pause();
      }
    } else if (sceneInstance.scene.isPaused()) {
      sceneInstance.scene.resume();
    }
  }, [screen, isTutorialOpen, phaserGame, battleScene]);

  // Actualiza el contador visual de congelamiento solo mientras se está en batalla
  useEffect(() => {
    if (screen !== 'BATTLE') {
      return;
    }

    const interval = window.setInterval(() => {
      const activeScene = resolveActiveBattleScene();
      if (activeScene && typeof activeScene.getEnemyFreezeRemainingSec === 'function') {
        const rem = activeScene.getEnemyFreezeRemainingSec();
        setFreezeLeft(Number(rem.toFixed(1)));
      }
    }, 150);

    return () => window.clearInterval(interval);
  }, [screen, resolveActiveBattleScene]);

  const handlePlayAsGuest = (guestName?: string) => {
    const cleanName = guestName?.trim() || 'Invitado';
    setUserId(null);
    setIsAdFree(false);
    setUsername(cleanName);
    try {
      window.localStorage.setItem(GUEST_NAME_STORAGE_KEY, cleanName);
    } catch {
      // Ignorar si localStorage no está disponible
    }
    const localState = loadProgress('guest');
    setProgress(localState);
    setScreen('MENU');
  };

  const handleLoginUser = async (email: string, password: string) => {
    const { user, profile } = await loginWithEmail(email, password);
    const userScope = `user:${user.uid}`;
    const syncedProgress = saveProgress(
      {
        unlockedLevel: profile.unlockedLevel,
        completedLevels: profile.completedLevels,
        coins: profile.coins,
      },
      userScope
    );
    setUserId(user.uid);
    setUsername(profile.username);
    setIsAdFree(profile.isAdFree);
    setProgress(syncedProgress);
    setScreen('MENU');
  };

  const handleRegisterUser = async (
    email: string,
    password: string,
    desiredUsername: string
  ) => {
    const { user, profile } = await registerWithEmail(email, password, desiredUsername);
    const userScope = `user:${user.uid}`;
    const syncedProgress = saveProgress(
      {
        unlockedLevel: profile.unlockedLevel,
        completedLevels: profile.completedLevels,
        coins: profile.coins,
      },
      userScope
    );
    setUserId(user.uid);
    setUsername(profile.username);
    setIsAdFree(profile.isAdFree);
    setProgress(syncedProgress);
    setScreen('MENU');
  };

  const handleResetPassword = async (email: string) => {
    await resetPlayerPassword(email);
  };

  const handleLogoutOrSwitchAccount = async () => {
    if (userId) {
      await logoutFromFirebase();
    }
    setUserId(null);
    setIsAdFree(false);
    setUsername(loadSavedGuestName());
    setProgress(loadProgress('guest'));
    setStatus('PLAYING');
    setFreezeLeft(0);
    setBattleScene(null);
    setPhaserGame(null);
    setIsPremiumModalOpen(false);
    setIsTutorialOpen(false);
    setAdModalState((prev) => ({ ...prev, isOpen: false, pendingAction: null }));
    setScreen('WELCOME');
  };

  const handleSelectLevel = (selectedIndex: number) => {
    const targetLevelNumber = selectedIndex + 1;
    if (targetLevelNumber > progress.unlockedLevel) return;

    setLevelIndex(selectedIndex);
    setStatus('PLAYING');
    setFreezeLeft(0);
    setBattleScene(null);
    setPhaserGame(null);
    setGameKey((prev) => prev + 1);
    setScreen('BATTLE');

    if (selectedIndex === 0 && !hasSeenLevelOneTutorial()) {
      setIsTutorialOpen(true);
    } else {
      setIsTutorialOpen(false);
    }
  };

  const handleCloseTutorial = () => {
    markLevelOneTutorialSeen();
    setIsTutorialOpen(false);
  };

  const handleGameOver = useCallback(
    async (victory: boolean) => {
      if (victory) {
        const completedLevelNumber = levelIndex + 1;
        const updated = completeLevelProgress(completedLevelNumber, storageScope);
        setStatus('VICTORY');
        await persistProgressForCurrentPlayer(updated);
      } else {
        const updated = applyDefeatCoinsPenalty(storageScope);
        setStatus('DEFEAT');
        await persistProgressForCurrentPlayer(updated);
      }
    },
    [levelIndex, storageScope, persistProgressForCurrentPlayer]
  );

  const handleSpendCoins = async (cost: number) => {
    const updated = spendCoinsProgress(cost, storageScope);
    await persistProgressForCurrentPlayer(updated);
  };

  const handleFreezeEnemy = () => {
    if (status !== 'PLAYING' || progress.coins < POWER_COSTS.FREEZE) return;
    const activeScene = resolveActiveBattleScene();
    if (!activeScene || activeScene.isFinished()) return;

    if (activeScene.freezeEnemies(7)) {
      setFreezeLeft(7);
      void handleSpendCoins(POWER_COSTS.FREEZE);
    }
  };

  const handleDamageEnemy = () => {
    if (status !== 'PLAYING' || progress.coins < POWER_COSTS.DAMAGE_ENEMY) return;
    const activeScene = resolveActiveBattleScene();
    if (!activeScene || activeScene.isFinished()) return;

    if (activeScene.damageEnemyTowers(10)) {
      void handleSpendCoins(POWER_COSTS.DAMAGE_ENEMY);
    }
  };

  const handleReinforceWeakest = () => {
    if (status !== 'PLAYING' || progress.coins < POWER_COSTS.REINFORCE_WEAKEST) return;
    const activeScene = resolveActiveBattleScene();
    if (!activeScene || activeScene.isFinished()) return;

    if (activeScene.reinforceLowestPlayerTower(10)) {
      void handleSpendCoins(POWER_COSTS.REINFORCE_WEAKEST);
    }
  };

  const restartLevel = () => {
    setStatus('PLAYING');
    setFreezeLeft(0);
    const activeScene = resolveActiveBattleScene();
    if (activeScene && typeof activeScene.restartLevel === 'function') {
      activeScene.restartLevel();
      return;
    }
    setBattleScene(null);
    setPhaserGame(null);
    setGameKey((prev) => prev + 1);
  };

  const nextLevel = () => {
    const nextIdx = Math.min(LEVEL_PRESETS.length - 1, levelIndex + 1);
    setLevelIndex(nextIdx);
    setStatus('PLAYING');
    setFreezeLeft(0);
    setBattleScene(null);
    setPhaserGame(null);
    setGameKey((prev) => prev + 1);
  };

  const handleBackToMenu = () => {
    setStatus('PLAYING');
    setFreezeLeft(0);
    setBattleScene(null);
    setPhaserGame(null);
    setIsTutorialOpen(false);
    setScreen('MENU');
  };

  const executeEndgameAction = (action: PendingEndgameAction) => {
    if (action === 'NEXT_LEVEL') {
      nextLevel();
    } else if (action === 'RESTART') {
      restartLevel();
    } else {
      handleBackToMenu();
    }
  };

  const handleEndgameTransition = async (action: PendingEndgameAction) => {
    const outcome: 'VICTORY' | 'DEFEAT' = status === 'DEFEAT' ? 'DEFEAT' : 'VICTORY';

    if (!shouldShowAdsForSession(accountTier, isAdFree)) {
      executeEndgameAction(action);
      return;
    }

    const config = buildAdRequestConfig(outcome);
    const handledNatively = await tryShowNativeAndroidAd(config);
    if (handledNatively) {
      executeEndgameAction(action);
      return;
    }

    setAdModalState({
      isOpen: true,
      outcome,
      durationSeconds: config.durationSeconds || getAdDurationForOutcome(outcome),
      pendingAction: action,
    });
  };

  const handleCompleteAd = () => {
    const action = adModalState.pendingAction;
    setAdModalState((prev) => ({ ...prev, isOpen: false, pendingAction: null }));
    if (action) {
      executeEndgameAction(action);
    }
  };

  const handleGoPremiumFromAd = () => {
    setAdModalState((prev) => ({ ...prev, isOpen: false, pendingAction: null }));
    setIsPremiumModalOpen(true);
  };

  const handlePurchasePremium = async () => {
    const result = await purchaseConquistaPremium(userId);
    if (result.isAdFree) {
      setIsAdFree(true);
    }
    return { success: result.success, message: result.message };
  };

  const handleRestorePurchase = async () => {
    const result = await restoreConquistaPurchases(userId, isAdFree);
    if (result.isAdFree) {
      setIsAdFree(true);
    }
    return { success: result.success, message: result.message };
  };

  const handleResetProgress = async () => {
    const fresh = resetAllProgress(storageScope);
    await persistProgressForCurrentPlayer(fresh);
    setLevelIndex(0);
  };

  return (
    <div className="app-shell">
      {showSplash && (
        <SplashScreen
          authorName="Brian Brown Coopman"
          durationMs={1800}
          onFinish={handleFinishSplash}
        />
      )}

      <header className="app-header">
        <div className="app-header__info">
          <h1 className="app-header__title">
            {screen === 'WELCOME'
              ? 'Conquista'
              : screen === 'MENU'
                ? 'Conquista'
                : `Nivel ${currentPreset.id}`}
          </h1>
          <p className="app-header__meta">
            <span className="app-header__badge">{username}</span>
            {showTierSeparately && (
              <>
                {' '}• <span className="app-header__badge">{tierLabel}</span>
              </>
            )}
            {screen === 'BATTLE' && (
              <>
                {' '}•{' '}
                <span className="app-header__badge">
                  {enemyCount === 1 ? '1 rival' : `${enemyCount} rivales`}
                </span>
              </>
            )}
          </p>
        </div>

        <div className="app-header__actions">
          {screen === 'BATTLE' && levelIndex === 0 && (
            <button
              type="button"
              onClick={() => setIsTutorialOpen(true)}
              title="Ver tutorial del juego"
              aria-label="Ver tutorial del juego"
              className="btn-back-levels btn-tutorial-help"
            >
              ?
            </button>
          )}

          {screen === 'BATTLE' && (
            <button
              type="button"
              onClick={handleBackToMenu}
              className="btn-back-levels"
            >
              Niveles
            </button>
          )}

          {screen !== 'WELCOME' && !isAdFree && (
            <button
              type="button"
              onClick={() => setIsPremiumModalOpen(true)}
              className="btn-back-levels"
            >
              ★ Premium
            </button>
          )}

          {screen !== 'WELCOME' && (
            <button
              type="button"
              onClick={handleLogoutOrSwitchAccount}
              className="btn-back-levels"
            >
              {userId ? 'Salir' : 'Modo'}
            </button>
          )}
        </div>
      </header>

      {screen === 'WELCOME' ? (
        <WelcomeScreen
          activePlayerLabel={`${username} (${tierLabel})`}
          initialGuestName={loadSavedGuestName()}
          onPlayAsGuest={handlePlayAsGuest}
          onLoginUser={handleLoginUser}
          onRegisterUser={handleRegisterUser}
          onResetPassword={handleResetPassword}
        />
      ) : screen === 'MENU' ? (
        <LevelSelectScreen
          unlockedLevel={progress.unlockedLevel}
          completedLevels={progress.completedLevels}
          onSelectLevel={handleSelectLevel}
          onResetProgress={handleResetProgress}
        />
      ) : (
        <div className="battle-stage-wrapper">
          <div className="battle-compact-toolbar">
            <div className="tactical-powers-bar">
              <div className="tactical-coins-pill" aria-live="polite">
                <span className="tactical-coins-pill__dot" />
                <span>{progress.coins}m</span>
              </div>

              <div className="tactical-powers-actions">
                <button
                  type="button"
                  onClick={handleFreezeEnemy}
                  disabled={status !== 'PLAYING' || progress.coins < POWER_COSTS.FREEZE}
                  title="Congelar enemigos 7s (50 monedas)"
                  aria-label={`Congelar enemigos 7 segundos, costo ${POWER_COSTS.FREEZE} monedas`}
                  className="tactical-power-btn tactical-power-btn--freeze"
                >
                  <span className="tactical-power-btn__icon-wrap tactical-power-btn__icon-wrap--ice">
                    <svg
                      viewBox="0 0 24 24"
                      className="tactical-power-btn__ice-svg"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <line x1="12" y1="2" x2="12" y2="22" />
                      <line x1="2" y1="12" x2="22" y2="12" />
                      <line x1="4.93" y1="4.93" x2="19.07" y2="19.07" />
                      <line x1="19.07" y1="4.93" x2="4.93" y2="19.07" />
                      <polyline points="9 5 12 2 15 5" />
                      <polyline points="9 19 12 22 15 19" />
                      <polyline points="5 9 2 12 5 15" />
                      <polyline points="19 9 22 12 19 15" />
                    </svg>
                  </span>
                  <span className="tactical-power-btn__cost">
                    {freezeLeft > 0 ? `${freezeLeft}s` : `${POWER_COSTS.FREEZE}m`}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={handleDamageEnemy}
                  disabled={status !== 'PLAYING' || progress.coins < POWER_COSTS.DAMAGE_ENEMY}
                  title="Restar 10 unidades a la torre más fuerte de cada facción enemiga (60 monedas)"
                  aria-label={`Restar 10 unidades a torre enemiga más fuerte, costo ${POWER_COSTS.DAMAGE_ENEMY} monedas`}
                  className="tactical-power-btn tactical-power-btn--damage"
                >
                  <span className="tactical-power-btn__icon-wrap tactical-power-btn__icon-wrap--troop">
                    <svg
                      viewBox="0 0 24 24"
                      className="tactical-power-btn__svg"
                      fill="currentColor"
                    >
                      <circle cx="12" cy="6.5" r="3.2" />
                      <path d="M5.5 19.5c0-3.2 2.9-5.5 6.5-5.5s6.5 2.3 6.5 5.5v1h-13v-1z" />
                    </svg>
                  </span>
                  <span className="tactical-power-btn__info">
                    <span className="tactical-power-btn__label">-10</span>
                    <span className="tactical-power-btn__cost">{POWER_COSTS.DAMAGE_ENEMY}m</span>
                  </span>
                </button>

                <button
                  type="button"
                  onClick={handleReinforceWeakest}
                  disabled={status !== 'PLAYING' || progress.coins < POWER_COSTS.REINFORCE_WEAKEST}
                  title="Sumar 10 unidades a tu torre con menor tropa (70 monedas)"
                  aria-label={`Sumar 10 unidades a tu torre más débil, costo ${POWER_COSTS.REINFORCE_WEAKEST} monedas`}
                  className="tactical-power-btn tactical-power-btn--reinforce"
                >
                  <span className="tactical-power-btn__icon-wrap tactical-power-btn__icon-wrap--troop">
                    <svg
                      viewBox="0 0 24 24"
                      className="tactical-power-btn__svg"
                      fill="currentColor"
                    >
                      <circle cx="12" cy="6.5" r="3.2" />
                      <path d="M5.5 19.5c0-3.2 2.9-5.5 6.5-5.5s6.5 2.3 6.5 5.5v1h-13v-1z" />
                    </svg>
                  </span>
                  <span className="tactical-power-btn__info">
                    <span className="tactical-power-btn__label">+10</span>
                    <span className="tactical-power-btn__cost">{POWER_COSTS.REINFORCE_WEAKEST}m</span>
                  </span>
                </button>
              </div>
            </div>

            <div className="battle-compact-actions">
              <button
                type="button"
                onClick={restartLevel}
                className="btn-reset-compact"
              >
                Reiniciar
              </button>
            </div>
          </div>

          <GameCanvas
            key={gameKey}
            levelIndex={levelIndex}
            onGameOver={handleGameOver}
            onSceneReady={setBattleScene}
            onGameReady={setPhaserGame}
          />

          {status !== 'PLAYING' && (
            <div className="endgame-backdrop">
              <div
                className={`endgame-card ${
                  status === 'VICTORY' ? 'endgame-card--victory' : 'endgame-card--defeat'
                }`}
              >
                <h2
                  className={`endgame-title ${
                    status === 'VICTORY' ? 'endgame-title--victory' : 'endgame-title--defeat'
                  }`}
                >
                  {status === 'VICTORY' ? '¡VICTORIA!' : 'DERROTA'}
                </h2>
                <p className="endgame-desc">
                  {status === 'VICTORY'
                    ? levelIndex + 1 < LEVEL_PRESETS.length
                      ? `Nivel ${levelIndex + 1} conquistado (+100 monedas). Nivel ${levelIndex + 2} habilitado.`
                      : '¡Completaste toda la campaña de 100 niveles! (+100 monedas)'
                    : 'Perdiste todas tus torres en este sector (-50 monedas). Inténtalo de nuevo.'}
                </p>

                <div className="endgame-actions">
                  {status === 'VICTORY' && levelIndex + 1 < LEVEL_PRESETS.length && (
                    <button
                      type="button"
                      onClick={() => void handleEndgameTransition('NEXT_LEVEL')}
                      className="endgame-btn endgame-btn--primary"
                    >
                      Siguiente Nivel
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => void handleEndgameTransition('RESTART')}
                    className="endgame-btn endgame-btn--secondary"
                  >
                    Reintentar
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleEndgameTransition('MENU')}
                    className="endgame-btn endgame-btn--ghost"
                  >
                    Ver Niveles
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {isTutorialOpen && (
        <LevelOneTutorialModal
          isOpen={isTutorialOpen}
          onClose={handleCloseTutorial}
        />
      )}

      <AdVideoModal
        isOpen={adModalState.isOpen}
        outcome={adModalState.outcome}
        durationSeconds={adModalState.durationSeconds}
        onCompleteAd={handleCompleteAd}
        onGoPremium={handleGoPremiumFromAd}
      />

      <PremiumModal
        isOpen={isPremiumModalOpen}
        username={username}
        tierLabel={tierLabel}
        isAdFree={isAdFree}
        isLoggedIn={Boolean(userId)}
        onClose={() => setIsPremiumModalOpen(false)}
        onPurchasePremium={handlePurchasePremium}
        onRestorePurchase={handleRestorePurchase}
      />
    </div>
  );
}

export default App;