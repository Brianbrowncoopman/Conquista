import type { AccountTier } from './firebasePlayerService';

export const VICTORY_AD_SECONDS = 5; // X segundos al ganar
export const DEFEAT_AD_SECONDS = VICTORY_AD_SECONDS + 2; // X + 2 segundos al perder

export interface AdRequestConfig {
  outcome: 'VICTORY' | 'DEFEAT';
  durationSeconds: number;
  isNativeAndroid: boolean;
}

export function shouldShowAdsForSession(tier: AccountTier, isAdFree: boolean): boolean {
  if (isAdFree || tier === 'PREMIUM') {
    return false;
  }
  return true;
}

export function getAdDurationForOutcome(outcome: 'VICTORY' | 'DEFEAT'): number {
  return outcome === 'VICTORY' ? VICTORY_AD_SECONDS : DEFEAT_AD_SECONDS;
}

export function isCapacitorAndroidRuntime(): boolean {
  const cap = (window as unknown as {
    Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string };
  }).Capacitor;

  if (!cap || typeof cap.isNativePlatform !== 'function') {
    return false;
  }
  return cap.isNativePlatform() && cap.getPlatform?.() === 'android';
}

export function buildAdRequestConfig(outcome: 'VICTORY' | 'DEFEAT'): AdRequestConfig {
  return {
    outcome,
    durationSeconds: getAdDurationForOutcome(outcome),
    isNativeAndroid: isCapacitorAndroidRuntime(),
  };
}

/**
 * Gancho futuro para invocar el SDK / plugin de AdMob en Android (Capacitor).
 * En entorno web devuelve `false` para que la UI muestre el reproductor/temporizador web.
 */
export async function tryShowNativeAndroidAd(_config: AdRequestConfig): Promise<boolean> {
  if (!isCapacitorAndroidRuntime()) {
    return false;
  }

  // Aquí se conectará el plugin nativo de AdMob cuando empaquetemos con Capacitor en Android.
  return false;
}