import { useState, useEffect } from 'react';

interface LevelOneTutorialModalProps {
  isOpen: boolean;
  onClose: () => void;
}

interface TutorialStep {
  badge: string;
  title: string;
  description: string;
  bullets: Array<{
    title: string;
    detail: string;
    accent?: 'cyan' | 'orange' | 'green' | 'gold';
  }>;
}

const TUTORIAL_STEPS: TutorialStep[] = [
  {
    badge: 'Paso 1 de 4 · Conquista básica',
    title: 'Envía tropas y domina el mapa',
    description:
      'Tu objetivo es conquistar todas las torres del sector antes de quedarte sin tropas ni bases.',
    bullets: [
      {
        title: 'Conecta tus torres',
        detail:
          'Mantén presionada una torre tuya (azul) y arrastra el dedo o cursor hacia otra torre neutral, enemiga o aliada.',
        accent: 'cyan',
      },
      {
        title: 'Envío inicial y flujo continuo',
        detail:
          'Al crear una ruta se envía la mitad de tus unidades de inmediato y luego sigue un flujo constante mientras la ruta esté activa.',
        accent: 'green',
      },
      {
        title: 'Conquista o refuerza',
        detail:
          'Si llegan más unidades que las que defiende una torre rival, pasa a ser tuya. Si la envías a una torre tuya, la refuerzas.',
        accent: 'gold',
      },
    ],
  },
  {
    badge: 'Paso 2 de 4 · Estrategia avanzada',
    title: 'Rutas, bloqueos y Motores',
    description:
      'Planifica bien tus líneas de suministro para multiplicar el poder de tu red de torres.',
    bullets: [
      {
        title: 'Caminos despejados',
        detail:
          'No puedes trazar una ruta que atraviese por encima de una torre neutral o enemiga; debes conquistarla o rodearla.',
        accent: 'orange',
      },
      {
        title: 'Límite de rutas salientes',
        detail:
          'Cada torre tiene un máximo de rutas salientes simultáneas según su tamaño/nivel.',
        accent: 'cyan',
      },
      {
        title: 'Efecto Motor (x1.5 hasta x2.1)',
        detail:
          'Si conectas 3 o más torres tuyas formando un ciclo cerrado (un triángulo o circuito), activas un Motor que multiplica los refuerzos entre tus torres.',
        accent: 'green',
      },
    ],
  },
  {
    badge: 'Paso 3 de 4 · Barra táctica',
    title: 'Poderes especiales y monedas',
    description:
      'Ganas monedas al superar niveles y puedes invertirlas en poderes decisivos durante la batalla:',
    bullets: [
      {
        title: '❄ Congelar (50m)',
        detail:
          'Cubre las torres enemigas con iglús durante 7 segundos: detiene su producción, sus rutas y el avance de sus tropas.',
        accent: 'cyan',
      },
      {
        title: '💣 Ataque -10 (60m)',
        detail:
          'Lanza una bomba sobre la torre más fuerte de cada facción enemiga y le resta 10 unidades al instante.',
        accent: 'orange',
      },
      {
        title: '🛡 Refuerzo x10 (70m) y Reiniciar',
        detail:
          'Suma +10 unidades a tu torre más débil. Si una partida se complica, usa «Reiniciar» a la derecha para volver a intentarlo.',
        accent: 'green',
      },
    ],
  },
  {
    badge: 'Paso 4 de 4 · Menú superior',
    title: 'Navegación y cuenta',
    description:
      'Desde la barra superior puedes controlar tu progreso en cualquier momento:',
    bullets: [
      {
        title: 'Niveles',
        detail:
          'Regresa al mapa de 100 niveles para elegir otra etapa desbloqueada o revisar tus estrellas.',
        accent: 'cyan',
      },
      {
        title: '★ Premium',
        detail:
          'Activa el pase sin anuncios para avanzar de nivel sin interrupciones.',
        accent: 'gold',
      },
      {
        title: 'Modo / Salir y Ayuda (?)',
        detail:
          'Cambia entre modo Invitado o tu cuenta sincronizada en la nube. En la Etapa 1 siempre tendrás el botón «?» para repasar esta guía.',
        accent: 'green',
      },
    ],
  },
];

export function LevelOneTutorialModal({
  isOpen,
  onClose,
}: LevelOneTutorialModalProps) {
  const [stepIndex, setStepIndex] = useState(0);

  useEffect(() => {
    if (isOpen) {
      setStepIndex(0);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const currentStep = TUTORIAL_STEPS[stepIndex];
  const isFirst = stepIndex === 0;
  const isLast = stepIndex === TUTORIAL_STEPS.length - 1;

  return (
    <div
      className="tutorial-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="tutorial-modal-title"
    >
      <div className="tutorial-card">
        <div className="tutorial-card__top">
          <span className="tutorial-card__badge">{currentStep.badge}</span>
          <button
            type="button"
            onClick={onClose}
            className="tutorial-card__skip"
          >
            Saltar
          </button>
        </div>

        <h2 id="tutorial-modal-title" className="tutorial-card__title">
          {currentStep.title}
        </h2>
        <p className="tutorial-card__desc">{currentStep.description}</p>

        <div className="tutorial-card__list">
          {currentStep.bullets.map((item) => (
            <div
              key={item.title}
              className={`tutorial-item tutorial-item--${item.accent ?? 'cyan'}`}
            >
              <div className="tutorial-item__title">{item.title}</div>
              <div className="tutorial-item__detail">{item.detail}</div>
            </div>
          ))}
        </div>

        <div className="tutorial-dots" aria-hidden="true">
          {TUTORIAL_STEPS.map((_, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => setStepIndex(idx)}
              className={`tutorial-dot ${idx === stepIndex ? 'tutorial-dot--active' : ''}`}
            />
          ))}
        </div>

        <div className="tutorial-actions">
          {!isFirst && (
            <button
              type="button"
              onClick={() => setStepIndex((prev) => Math.max(0, prev - 1))}
              className="tutorial-btn tutorial-btn--secondary"
            >
              Anterior
            </button>
          )}

          {!isLast ? (
            <button
              type="button"
              onClick={() =>
                setStepIndex((prev) => Math.min(TUTORIAL_STEPS.length - 1, prev + 1))
              }
              className="tutorial-btn tutorial-btn--primary"
            >
              Siguiente
            </button>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="tutorial-btn tutorial-btn--start"
            >
              ¡A conquistar!
            </button>
          )}
        </div>
      </div>
    </div>
  );
}