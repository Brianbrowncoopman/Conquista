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
  const allowMockBilling =
    import.meta.env.DEV || import.meta.env.VITE_ENABLE_MOCK_BILLING === 'true';

  if (isCapacitorAndroidRuntime()) {
    // Aquí se conectará Google Play Billing (productId: PREMIUM_PRODUCT_ID)
    // y se validará el recibo en el backend antes de activar `isAdFree`.
    return {
      success: false,
      isAdFree: false,
      message:
        'Google Play Billing aún no está conectado en esta compilación de Android.',
    };
  }

  if (!allowMockBilling) {
    return {
      success: false,
      isAdFree: false,
      message:
        'Las compras de CONQUISTA Premium solo están disponibles mediante Google Play en Android.',
    };
  }

  if (userId) {
    try {
      await setPlayerAdFreeInCloud(userId, true);
      return {
        success: true,
        isAdFree: true,
        message:
          'Modo prueba: CONQUISTA Premium activado en tu cuenta. En producción requiere compra verificada.',
      };
    } catch {
      return {
        success: false,
        isAdFree: false,
        message: 'No se pudo actualizar el estado Premium en la nube.',
      };
    }
  }

  return {
    success: true,
    isAdFree: true,
    message:
      'Modo prueba: CONQUISTA Premium activado en esta sesión local. Inicia sesión con una cuenta para sincronizarlo.',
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