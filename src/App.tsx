import { useState, useCallback, useEffect } from 'react';
import Phaser from 'phaser';
import { GameCanvas } from './components/GameCanvas';
import { LevelSelectScreen } from './components/LevelSelectScreen';
import { WelcomeScreen } from './components/WelcomeScreen';
import { SplashScreen } from './components/SplashScreen';
import { AdVideoModal } from './components/AdVideoModal';
import { PremiumModal } from './components/PremiumModal';
import { getDifficultyForLevel, getEnemyCountForLevel, LEVEL_PRESETS } from './game/config/levelGenerator';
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

type PendingEndgameAction = 'NEXT_LEVEL' | 'RESTART' | 'MENU';

function loadSavedGuestName(): string {
  try {
    const raw = window.localStorage.getItem(GUEST_NAME_STORAGE_KEY);
    return raw && raw.trim() ? raw.trim() : 'Invitado';
  } catch {
    return 'Invitado';
  }
}

export function App() {
  const [showSplash, setShowSplash] = useState<boolean>(true);
  const [progress, setProgress] = useState<ProgressState>(() => loadProgress());
  const [screen, setScreen] = useState<'WELCOME' | 'MENU' | 'BATTLE'>('WELCOME');
  const [levelIndex, setLevelIndex] = useState(0);
  const [status, setStatus] = useState<'PLAYING' | 'VICTORY' | 'DEFEAT'>('PLAYING');
  const [gameKey, setGameKey] = useState(0);
  const [battleScene, setBattleScene] = useState<BattleScene | null>(null);
  const [phaserGame, setPhaserGame] = useState<Phaser.Game | null>(null);
  const [freezeLeft, setFreezeLeft] = useState(0);

  const [userId, setUserId] = useState<string | null>(null);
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

  const currentPreset = LEVEL_PRESETS[levelIndex] || LEVEL_PRESETS[0];

  const handleFinishSplash = useCallback(() => {
    setShowSplash(false);
  }, []);

  useEffect(() => {
    const unsubscribe = subscribeToAuthState(async (firebaseUser) => {
      if (!firebaseUser) {
        setUserId(null);
        setIsAdFree(false);
        return;
      }

      setUserId(firebaseUser.uid);
      try {
        const profile = await loadOrCreatePlayerProfile(firebaseUser);
        setUsername(profile.username);
        setIsAdFree(profile.isAdFree);
        const synced = saveProgress({
          unlockedLevel: profile.unlockedLevel,
          completedLevels: profile.completedLevels,
          coins: profile.coins,
        });
        setProgress(synced);
      } catch {
        const displayFallback =
          firebaseUser.displayName?.trim() ||
          firebaseUser.email?.split('@')[0] ||
          'Jugador';
        setUsername(displayFallback);
      }
    });

    return () => unsubscribe();
  }, []);

  const persistProgressForCurrentPlayer = useCallback(
    async (nextProgress: ProgressState, nextUsername = username, nextAdFree = isAdFree) => {
      saveProgress(nextProgress);
      setProgress(nextProgress);

      if (userId) {
        await savePlayerProgressToCloud(userId, nextUsername, nextProgress, nextAdFree);
      }
    },
    [userId, username, isAdFree]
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

  useEffect(() => {
    if (screen !== 'BATTLE') {
      setFreezeLeft(0);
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
    const localState = loadProgress();
    setProgress(localState);
    setScreen('MENU');
  };

  const handleLoginUser = async (email: string, password: string) => {
    const { user, profile } = await loginWithEmail(email, password);
    const syncedProgress = saveProgress({
      unlockedLevel: profile.unlockedLevel,
      completedLevels: profile.completedLevels,
      coins: profile.coins,
    });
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
    const syncedProgress = saveProgress({
      unlockedLevel: profile.unlockedLevel,
      completedLevels: profile.completedLevels,
      coins: profile.coins,
    });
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
    setStatus('PLAYING');
    setBattleScene(null);
    setPhaserGame(null);
    setIsPremiumModalOpen(false);
    setAdModalState((prev) => ({ ...prev, isOpen: false, pendingAction: null }));
    setScreen('WELCOME');
  };

  const handleSelectLevel = (selectedIndex: number) => {
    const targetLevelNumber = selectedIndex + 1;
    if (targetLevelNumber > progress.unlockedLevel) return;

    setLevelIndex(selectedIndex);
    setStatus('PLAYING');
    setBattleScene(null);
    setPhaserGame(null);
    setGameKey((prev) => prev + 1);
    setScreen('BATTLE');
  };

  const handleGameOver = useCallback(
    async (victory: boolean) => {
      if (victory) {
        const completedLevelNumber = levelIndex + 1;
        const updated = completeLevelProgress(completedLevelNumber);
        await persistProgressForCurrentPlayer(updated);
        setStatus('VICTORY');
      } else {
        const updated = applyDefeatCoinsPenalty();
        await persistProgressForCurrentPlayer(updated);
        setStatus('DEFEAT');
      }
    },
    [levelIndex, persistProgressForCurrentPlayer]
  );

  const handleSpendCoins = async (cost: number) => {
    const updated = spendCoinsProgress(cost);
    await persistProgressForCurrentPlayer(updated);
  };

  const handleFreezeEnemy = () => {
    if (progress.coins < POWER_COSTS.FREEZE) return;
    void handleSpendCoins(POWER_COSTS.FREEZE);
    setFreezeLeft(7);

    const activeScene = resolveActiveBattleScene();
    if (activeScene && typeof activeScene.freezeEnemies === 'function') {
      activeScene.freezeEnemies(7);
    } else {
      phaserGame?.events.emit('POWER_FREEZE');
    }
  };

  const handleDamageEnemy = () => {
    if (progress.coins < POWER_COSTS.DAMAGE_ENEMY) return;
    void handleSpendCoins(POWER_COSTS.DAMAGE_ENEMY);

    const activeScene = resolveActiveBattleScene();
    if (activeScene && typeof activeScene.damageEnemyTowers === 'function') {
      activeScene.damageEnemyTowers(10);
    } else {
      phaserGame?.events.emit('POWER_DAMAGE_ENEMY');
    }
  };

  const handleReinforceWeakest = () => {
    if (progress.coins < POWER_COSTS.REINFORCE_WEAKEST) return;
    void handleSpendCoins(POWER_COSTS.REINFORCE_WEAKEST);

    const activeScene = resolveActiveBattleScene();
    if (activeScene && typeof activeScene.reinforceLowestPlayerTower === 'function') {
      activeScene.reinforceLowestPlayerTower(15);
    } else {
      phaserGame?.events.emit('POWER_REINFORCE_WEAKEST');
    }
  };

  const restartLevel = () => {
    setStatus('PLAYING');
    setBattleScene(null);
    setPhaserGame(null);
    setGameKey((prev) => prev + 1);
  };

  const nextLevel = () => {
    const nextIdx = Math.min(LEVEL_PRESETS.length - 1, levelIndex + 1);
    setLevelIndex(nextIdx);
    setStatus('PLAYING');
    setBattleScene(null);
    setPhaserGame(null);
    setGameKey((prev) => prev + 1);
  };

  const handleBackToMenu = () => {
    setStatus('PLAYING');
    setBattleScene(null);
    setPhaserGame(null);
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
      await persistProgressForCurrentPlayer(progress, username, true);
    }
    return { success: result.success, message: result.message };
  };

  const handleRestorePurchase = async () => {
    const result = await restoreConquistaPurchases(userId, isAdFree);
    if (result.isAdFree) {
      setIsAdFree(true);
      await persistProgressForCurrentPlayer(progress, username, true);
    }
    return { success: result.success, message: result.message };
  };

  const handleResetProgress = async () => {
    const fresh = resetAllProgress();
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
        <div>
          <h1 className="app-header__title">
            {screen === 'WELCOME'
              ? 'Conquista'
              : screen === 'MENU'
                ? 'Conquista'
                : `Nivel ${currentPreset.id}`}
          </h1>
          <p className="app-header__meta">
            <span className="app-header__badge">{username}</span> •{' '}
            <span className="app-header__badge">{tierLabel}</span> •{' '}
            <span className="app-header__badge">{progress.coins}m</span>
            {screen === 'BATTLE' && (
              <>
                {' '}• <span className="app-header__badge">x{getDifficultyForLevel(currentPreset.id)}</span> •{' '}
                <span className="app-header__badge">{getEnemyCountForLevel(currentPreset.id)} riv.</span>
              </>
            )}
          </p>
        </div>

        <div className="app-header__actions">
          {screen === 'BATTLE' && (
            <button
              type="button"
              onClick={handleBackToMenu}
              className="btn-back-levels"
            >
              ← Niveles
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
                  disabled={progress.coins < POWER_COSTS.FREEZE}
                  title="Congelar enemigos 7s (50 monedas)"
                  aria-label={`Congelar enemigos 7 segundos, costo ${POWER_COSTS.FREEZE} monedas`}
                  className="tactical-power-btn tactical-power-btn--freeze"
                >
                  <span className="tactical-power-btn__icon-wrap">
                    <svg
                      viewBox="0 0 24 24"
                      className="tactical-power-btn__svg"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <line x1="12" y1="2" x2="12" y2="22" />
                      <line x1="2" y1="12" x2="22" y2="12" />
                      <path d="m17 7-5 5-5-5" />
                      <path d="m7 17 5-5 5 5" />
                      <path d="m17 17-5-5-5 5" />
                      <path d="m7 7 5 5 5-5" />
                    </svg>
                  </span>
                  <span className="tactical-power-btn__info">
                    <span className="tactical-power-btn__label">
                      {freezeLeft > 0 ? `${freezeLeft}s` : '7s'}
                    </span>
                    <span className="tactical-power-btn__cost">{POWER_COSTS.FREEZE}m</span>
                  </span>
                </button>

                <button
                  type="button"
                  onClick={handleDamageEnemy}
                  disabled={progress.coins < POWER_COSTS.DAMAGE_ENEMY}
                  title="Restar 10 unidades a torres enemigas (60 monedas)"
                  aria-label={`Restar 10 unidades a enemigos, costo ${POWER_COSTS.DAMAGE_ENEMY} monedas`}
                  className="tactical-power-btn tactical-power-btn--damage"
                >
                  <span className="tactical-power-btn__icon-wrap">
                    <svg
                      viewBox="0 0 24 24"
                      className="tactical-power-btn__svg"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z" />
                    </svg>
                  </span>
                  <span className="tactical-power-btn__info">
                    <span className="tactical-power-btn__label">-10u</span>
                    <span className="tactical-power-btn__cost">{POWER_COSTS.DAMAGE_ENEMY}m</span>
                  </span>
                </button>

                <button
                  type="button"
                  onClick={handleReinforceWeakest}
                  disabled={progress.coins < POWER_COSTS.REINFORCE_WEAKEST}
                  title="Sumar 15 unidades a tu torre con menor tropa (70 monedas)"
                  aria-label={`Sumar 15 unidades a menor torre aliada, costo ${POWER_COSTS.REINFORCE_WEAKEST} monedas`}
                  className="tactical-power-btn tactical-power-btn--reinforce"
                >
                  <span className="tactical-power-btn__icon-wrap">
                    <svg
                      viewBox="0 0 24 24"
                      className="tactical-power-btn__svg"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                      <path d="m9 12 3-3 3 3" />
                      <path d="M12 9v6" />
                    </svg>
                  </span>
                  <span className="tactical-power-btn__info">
                    <span className="tactical-power-btn__label">+15u</span>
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