import { useState, type FormEvent } from 'react';

type AuthTab = 'LOGIN' | 'REGISTER' | 'RESET';

interface WelcomeScreenProps {
  activePlayerLabel?: string;
  initialGuestName?: string;
  onPlayAsGuest: (guestName?: string) => void;
  onLoginUser: (email: string, password: string) => Promise<void>;
  onRegisterUser: (email: string, password: string, username: string) => Promise<void>;
  onResetPassword: (email: string) => Promise<void>;
}

export const WelcomeScreen = ({
  activePlayerLabel,
  initialGuestName,
  onPlayAsGuest,
  onLoginUser,
  onRegisterUser,
  onResetPassword,
}: WelcomeScreenProps) => {
  const [showUserPanel, setShowUserPanel] = useState(false);
  const [tab, setTab] = useState<AuthTab>('LOGIN');
  const [guestName, setGuestName] = useState(() => initialGuestName?.trim() || 'Invitado');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'error' | 'success'; text: string } | null>(null);

  const handleGuestStart = () => {
    setFeedback(null);
    onPlayAsGuest(guestName.trim() || 'Invitado');
  };

  const handleFormSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setSubmitting(true);

    try {
      if (tab === 'LOGIN') {
        await onLoginUser(email.trim(), password);
      } else if (tab === 'REGISTER') {
        await onRegisterUser(email.trim(), password, username.trim() || 'Jugador');
      } else {
        await onResetPassword(email.trim());
        setFeedback({
          type: 'success',
          text: 'Se envió el enlace de recuperación a tu correo.',
        });
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Ocurrió un error al procesar la solicitud.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="welcome-screen">
      <div className="welcome-card">
        <p className="app-header__meta">
          {activePlayerLabel ? `Jugador actual: ${activePlayerLabel}` : 'Modo de acceso'}
        </p>

        <h2 className="endgame-title">CONQUISTA</h2>
        <p className="endgame-desc">
          Juega como invitado en este dispositivo o entra con tu cuenta para sincronizar en la nube y desbloquear CONQUISTA Premium sin anuncios.
        </p>

        <div className="welcome-guest-box">
          <input
            type="text"
            value={guestName}
            onChange={(e) => setGuestName(e.target.value)}
            placeholder="Nombre temporal de invitado"
            maxLength={20}
            className="welcome-input"
          />
          <button
            type="button"
            onClick={handleGuestStart}
            className="endgame-btn endgame-btn--secondary"
          >
            Jugar como invitado
          </button>
        </div>

        <button
          type="button"
          onClick={() => {
            setFeedback(null);
            setShowUserPanel((prev) => !prev);
          }}
          className="endgame-btn endgame-btn--primary"
        >
          {showUserPanel ? 'Ocultar opciones de cuenta' : 'Jugar como usuario'}
        </button>

        {showUserPanel && (
          <form onSubmit={handleFormSubmit} className="welcome-form">
            <div className="welcome-tabs">
              <button
                type="button"
                onClick={() => {
                  setTab('LOGIN');
                  setFeedback(null);
                }}
                className={`endgame-btn ${tab === 'LOGIN' ? 'endgame-btn--primary' : 'endgame-btn--ghost'}`}
              >
                Iniciar sesión
              </button>

              <button
                type="button"
                onClick={() => {
                  setTab('REGISTER');
                  setFeedback(null);
                }}
                className={`endgame-btn ${tab === 'REGISTER' ? 'endgame-btn--primary' : 'endgame-btn--ghost'}`}
              >
                Crear cuenta
              </button>

              <button
                type="button"
                onClick={() => {
                  setTab('RESET');
                  setFeedback(null);
                }}
                className={`endgame-btn ${tab === 'RESET' ? 'endgame-btn--primary' : 'endgame-btn--ghost'}`}
              >
                Recuperar contraseña
              </button>
            </div>

            {tab === 'REGISTER' && (
              <input
                type="text"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Nombre de usuario"
                maxLength={20}
                className="welcome-input"
              />
            )}

            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Correo electrónico"
              className="welcome-input"
            />

            {tab !== 'RESET' && (
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Contraseña (mín. 6 caracteres)"
                className="welcome-input"
              />
            )}

            {feedback && (
              <p className={feedback.type === 'error' ? 'welcome-error' : 'welcome-success'}>
                {feedback.text}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="endgame-btn endgame-btn--primary"
            >
              {submitting
                ? 'Procesando...'
                : tab === 'LOGIN'
                  ? 'Iniciar sesión'
                  : tab === 'REGISTER'
                    ? 'Crear cuenta'
                    : 'Enviar recuperación'}
            </button>
          </form>
        )}
      </div>
    </section>
  );
};