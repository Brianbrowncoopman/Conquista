import { isCapacitorAndroidRuntime } from './adMobService';
import { setPlayerAdFreeInCloud } from './firebasePlayerService';

export const PREMIUM_PRODUCT_ID = 'conquista_premium_lifetime';

export interface BillingActionResult {
  success: boolean;
  isAdFree: boolean;
  message: string;
}

export async function purchaseConquistaPremium(
  userId: string | null
): Promise<BillingActionResult> {
  if (isCapacitorAndroidRuntime()) {
    // Aquí se conectará Google Play Billing (productId: PREMIUM_PRODUCT_ID)
    // cuando empaquetemos la app con Capacitor en Android.
  }

  if (userId) {
    await setPlayerAdFreeInCloud(userId, true);
    return {
      success: true,
      isAdFree: true,
      message: 'CONQUISTA Premium activado en tu cuenta. Ya no verás publicidad.',
    };
  }

  return {
    success: true,
    isAdFree: true,
    message:
      'CONQUISTA Premium activado en esta sesión local. Inicia sesión con una cuenta para guardarlo en la nube.',
  };
}

export async function restoreConquistaPurchases(
  userId: string | null,
  currentCloudAdFree: boolean
): Promise<BillingActionResult> {
  if (isCapacitorAndroidRuntime()) {
    // Aquí se consultarán las compras activas en Google Play Billing
    // para el producto PREMIUM_PRODUCT_ID.
  }

  if (userId) {
    if (currentCloudAdFree) {
      await setPlayerAdFreeInCloud(userId, true);
      return {
        success: true,
        isAdFree: true,
        message: 'Compra de CONQUISTA Premium restaurada desde tu cuenta.',
      };
    }
    return {
      success: false,
      isAdFree: false,
      message: 'No se encontró una compra previa de CONQUISTA Premium en esta cuenta.',
    };
  }

  return {
    success: false,
    isAdFree: false,
    message: 'Inicia sesión con tu cuenta de usuario para restaurar compras vinculadas.',
  };
}