import { useState } from 'react';
import { PREMIUM_PRODUCT_ID } from '../services/billingService';

interface PremiumModalProps {
  isOpen: boolean;
  username: string;
  tierLabel: string;
  isAdFree: boolean;
  isLoggedIn: boolean;
  onClose: () => void;
  onPurchasePremium: () => Promise<{ success: boolean; message: string }>;
  onRestorePurchase: () => Promise<{ success: boolean; message: string }>;
}

export const PremiumModal = ({
  isOpen,
  username,
  tierLabel,
  isAdFree,
  isLoggedIn,
  onClose,
  onPurchasePremium,
  onRestorePurchase,
}: PremiumModalProps) => {
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'info'; text: string } | null>(null);

  if (!isOpen) return null;

  const handleBuy = async () => {
    setLoading(true);
    setFeedback(null);
    try {
      const res = await onPurchasePremium();
      setFeedback({ type: res.success ? 'ok' : 'info', text: res.message });
    } catch (err) {
      setFeedback({
        type: 'info',
        text: err instanceof Error ? err.message : 'No se pudo completar la compra.',
      });
    } finally {
      setLoading(false);
    }
  };

  const handleRestore = async () => {
    setLoading(true);
    setFeedback(null);
    try {
      const res = await onRestorePurchase();
      setFeedback({ type: res.success ? 'ok' : 'info', text: res.message });
    } catch (err) {
      setFeedback({
        type: 'info',
        text: err instanceof Error ? err.message : 'No se pudo restaurar la compra.',
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="endgame-backdrop">
      <div className="endgame-card">
        <span className="app-header__badge">
          {username} • {tierLabel}
        </span>

        <h2 className="endgame-title">CONQUISTA Premium</h2>
        <p className="endgame-desc">
          Pago único para eliminar todos los videos publicitarios de forma permanente. Juega sin interrupciones al ganar o perder.
        </p>

        <p className="app-header__meta">
          Producto: <span className="app-header__badge">{PREMIUM_PRODUCT_ID}</span> •{' '}
          {isLoggedIn ? 'Sincronizado con Firebase' : 'Modo invitado (local)'}
        </p>

        {feedback && (
          <p className={feedback.type === 'ok' ? 'welcome-success' : 'welcome-error'}>
            {feedback.text}
          </p>
        )}

        <div className="endgame-actions">
          {!isAdFree ? (
            <button
              type="button"
              disabled={loading}
              onClick={() => void handleBuy()}
              className="endgame-btn endgame-btn--primary"
            >
              {loading ? 'Procesando...' : 'Comprar Premium (Pago único)'}
            </button>
          ) : (
            <span className="app-header__badge">✓ Sin anuncios activo</span>
          )}

          <button
            type="button"
            disabled={loading}
            onClick={() => void handleRestore()}
            className="endgame-btn endgame-btn--secondary"
          >
            Restaurar compra
          </button>

          <button
            type="button"
            onClick={onClose}
            className="endgame-btn endgame-btn--ghost"
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
};