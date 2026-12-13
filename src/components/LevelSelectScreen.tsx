import { useEffect, useMemo, useRef, useState } from 'react';
import { LEVEL_PRESETS, TOTAL_LEVELS } from '../game/config/levelGenerator';
import './LevelSelectScreen.css';

interface LevelSelectScreenProps {
  unlockedLevel: number;
  completedLevels: number[];
  onSelectLevel: (levelIndex: number) => void;
  onResetProgress: () => void;
}

interface NodeCoords {
  levelNum: number;
  levelIndex: number;
  xPercent: number;
  yPx: number;
  tier: number; // 0 o 1 (torres 1 y 2 de tower-sheet.png)
  scale: number;
}

const MAP_IMAGE_SRC = '/assets/campaign-map.png';
const SPRITE_SHEET_SRC = '/assets/tower-sheet.png';

const COLS_PER_ROW = 5;
const ROW_HEIGHT_PX = 82;
const TOP_PADDING_Y = 48;
const BOTTOM_PADDING_Y = 60;
const SPRITE_COLS = 4;

let cachedTowerSprites: string[] | null = null;
let towerSpritesPromise: Promise<string[]> | null = null;

function loadCachedTowerSprites(): Promise<string[]> {
  if (cachedTowerSprites) {
    return Promise.resolve(cachedTowerSprites);
  }
  if (towerSpritesPromise) {
    return towerSpritesPromise;
  }

  towerSpritesPromise = new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const frames = buildCleanFourTowers(img);
        cachedTowerSprites = frames;
        resolve(frames);
      } catch {
        resolve([]);
      }
    };
    img.onerror = () => resolve([]);
    img.src = SPRITE_SHEET_SRC;
  });

  return towerSpritesPromise;
}

function computeSnakeNodes(): NodeCoords[] {
  const nodes: NodeCoords[] = [];
  const lanePercents = [13, 31.5, 50, 68.5, 87];

  for (let i = 0; i < TOTAL_LEVELS; i++) {
    const levelNum = i + 1;
    const row = Math.floor(i / COLS_PER_ROW);
    const colInRow = i % COLS_PER_ROW;
    const isReversedRow = row % 2 === 1;
    const laneIndex = isReversedRow ? COLS_PER_ROW - 1 - colInRow : colInRow;

    const progressRatio = i / Math.max(1, TOTAL_LEVELS - 1);
    // Solo torres 1 (índice 0) y 2 (índice 1) en todas las etapas
    const tier = i % 2;
    const scale = Number((0.84 + progressRatio * 0.2).toFixed(2));

    nodes.push({
      levelNum,
      levelIndex: i,
      xPercent: lanePercents[laneIndex],
      yPx: TOP_PADDING_Y + row * ROW_HEIGHT_PX,
      tier,
      scale,
    });
  }

  return nodes;
}

/**
 * Quita el fondo blanco exterior mediante flood-fill desde los bordes
 * para conservar intactos los brillos blancos internos de cada torre.
 */
function buildCleanFourTowers(img: HTMLImageElement): string[] {
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  if (w === 0 || h === 0) return [];

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return [];

  ctx.drawImage(img, 0, 0);
  const imgData = ctx.getImageData(0, 0, w, h);
  const data = imgData.data;

  const isBgWhite = (idx: number) => {
    const r = data[idx];
    const g = data[idx + 1];
    const b = data[idx + 2];
    return r >= 232 && g >= 232 && b >= 232;
  };

  const visited = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  let head = 0;
  let tail = 0;

  const pushIfWhite = (x: number, y: number) => {
    if (x < 0 || x >= w || y < 0 || y >= h) return;
    const p = y * w + x;
    if (visited[p]) return;
    if (isBgWhite(p * 4)) {
      visited[p] = 1;
      queue[tail++] = p;
    }
  };

  for (let x = 0; x < w; x++) {
    pushIfWhite(x, 0);
    pushIfWhite(x, h - 1);
  }
  for (let y = 0; y < h; y++) {
    pushIfWhite(0, y);
    pushIfWhite(w - 1, y);
  }

  while (head < tail) {
    const p = queue[head++];
    const x = p % w;
    const y = (p - x) / w;
    pushIfWhite(x + 1, y);
    pushIfWhite(x - 1, y);
    pushIfWhite(x, y + 1);
    pushIfWhite(x, y - 1);
  }

  for (let p = 0; p < w * h; p++) {
    if (visited[p]) {
      data[p * 4 + 3] = 0;
    }
  }

  ctx.putImageData(imgData, 0, 0);

  const cellW = w / SPRITE_COLS;
  const result: string[] = [];

  for (let c = 0; c < SPRITE_COLS; c++) {
    const startX = Math.floor(c * cellW);
    const endX = Math.floor((c + 1) * cellW);

    let minX = endX;
    let maxX = startX;
    let minY = h;
    let maxY = 0;

    for (let y = 0; y < h; y++) {
      for (let x = startX; x < endX; x++) {
        const alpha = data[(y * w + x) * 4 + 3];
        if (alpha > 20) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }

    if (maxX <= minX || maxY <= minY) {
      minX = startX;
      maxX = endX - 1;
      minY = 0;
      maxY = h - 1;
    }

    const pad = 4;
    const sx = Math.max(startX, minX - pad);
    const sy = Math.max(0, minY - pad);
    const sw = Math.min(endX - sx, maxX - minX + 1 + pad * 2);
    const sh = Math.min(h - sy, maxY - minY + 1 + pad * 2);

    const outCanvas = document.createElement('canvas');
    outCanvas.width = sw;
    outCanvas.height = sh;
    const outCtx = outCanvas.getContext('2d');
    if (!outCtx) continue;

    outCtx.drawImage(canvas, sx, sy, sw, sh, 0, 0, sw, sh);
    result.push(outCanvas.toDataURL('image/png'));
  }

  return result;
}

export const LevelSelectScreen = ({
  unlockedLevel,
  completedLevels,
  onSelectLevel,
  onResetProgress,
}: LevelSelectScreenProps) => {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const [mapImageLoaded, setMapImageLoaded] = useState(true);
  const [towerSprites, setTowerSprites] = useState<string[]>(() => cachedTowerSprites ?? []);

  const completedSet = useMemo(() => new Set(completedLevels), [completedLevels]);
  const progressPercent = Math.round((completedLevels.length / TOTAL_LEVELS) * 100);

  const nodes = useMemo(() => computeSnakeNodes(), []);
  const totalRows = Math.ceil(TOTAL_LEVELS / COLS_PER_ROW);
  const canvasHeight = TOP_PADDING_Y + (totalRows - 1) * ROW_HEIGHT_PX + BOTTOM_PADDING_Y;

  useEffect(() => {
    if (cachedTowerSprites) return;
    let active = true;
    void loadCachedTowerSprites().then((frames) => {
      if (active) {
        setTowerSprites(frames);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const targetNode = nodes[Math.max(0, Math.min(TOTAL_LEVELS - 1, unlockedLevel - 1))];
    if (viewportRef.current && targetNode) {
      const desiredTop = Math.max(0, targetNode.yPx - viewportRef.current.clientHeight * 0.45);
      viewportRef.current.scrollTo({ top: desiredTop, behavior: 'smooth' });
    }
  }, [nodes, unlockedLevel]);

  return (
    <div className="level-select-wrapper">
      <div className="campaign-bar">
        <div className="campaign-bar__row">
          <h2 className="campaign-bar__title">Campaña</h2>
          <span className="campaign-bar__stat">
            <strong>{completedLevels.length}</strong> / {TOTAL_LEVELS} ({progressPercent}%)
          </span>
        </div>

        <div className="campaign-progress-track">
          <div
            className="campaign-progress-value"
            style={{ width: `${progressPercent}%` }}
          />
        </div>

        <div className="campaign-bar__actions">
          <button
            type="button"
            className="btn-play-compact"
            onClick={() => onSelectLevel(unlockedLevel - 1)}
          >
            Jugar Nivel {unlockedLevel}
          </button>

          {completedLevels.length > 0 && (
            <button
              type="button"
              className="btn-reset-subtle"
              onClick={onResetProgress}
            >
              Reiniciar
            </button>
          )}
        </div>
      </div>

      <div ref={viewportRef} className="campaign-map-viewport">
        <div className="campaign-map-canvas" style={{ height: `${canvasHeight}px` }}>
          {mapImageLoaded && (
            <img
              src={MAP_IMAGE_SRC}
              alt=""
              aria-hidden="true"
              className="campaign-map-image"
              onError={() => setMapImageLoaded(false)}
            />
          )}

          <div className="campaign-map-scrim" />

          <svg
            className="campaign-paths-svg"
            viewBox={`0 0 1000 ${canvasHeight}`}
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            {nodes.slice(0, -1).map((node, idx) => {
              const next = nodes[idx + 1];
              const x1 = node.xPercent * 10;
              const y1 = node.yPx;
              const x2 = next.xPercent * 10;
              const y2 = next.yPx;

              const isCompletedPath =
                completedSet.has(node.levelNum) && completedSet.has(next.levelNum);
              const isCurrentFrontier =
                node.levelNum < unlockedLevel && next.levelNum === unlockedLevel;

              const strokeColor = isCompletedPath
                ? 'rgba(169, 189, 210, 0.72)'
                : isCurrentFrontier
                  ? 'rgba(255, 148, 31, 0.85)'
                  : 'rgba(169, 189, 210, 0.25)';

              const strokeWidth = isCompletedPath || isCurrentFrontier ? 3 : 2.2;

              const pathD =
                y1 === y2
                  ? `M ${x1} ${y1} L ${x2} ${y2}`
                  : `M ${x1} ${y1} C ${x1} ${(y1 + y2) / 2}, ${x2} ${(y1 + y2) / 2}, ${x2} ${y2}`;

              return (
                <g key={`path-${node.levelNum}-${next.levelNum}`}>
                  <path
                    d={pathD}
                    fill="none"
                    stroke="rgba(8, 20, 38, 0.72)"
                    strokeWidth={strokeWidth + 2.5}
                    strokeLinecap="round"
                  />
                  <path
                    d={pathD}
                    fill="none"
                    stroke={strokeColor}
                    strokeWidth={strokeWidth}
                    strokeLinecap="round"
                    strokeDasharray={isCompletedPath || isCurrentFrontier ? undefined : '5 6'}
                  />
                </g>
              );
            })}
          </svg>

          {nodes.map((node) => {
            const preset = LEVEL_PRESETS[node.levelIndex];
            const levelNum = preset ? preset.id : node.levelNum;
            const isUnlocked = levelNum <= unlockedLevel;
            const isCompleted = completedSet.has(levelNum);
            const isCurrent = levelNum === unlockedLevel && !isCompleted;

            const stateClass = !isUnlocked
              ? 'map-node--locked'
              : isCompleted
                ? 'map-node--completed'
                : isCurrent
                  ? 'map-node--current'
                  : 'map-node--unlocked';

            const frameSrc = towerSprites[node.tier];

            return (
              <button
                key={levelNum}
                type="button"
                disabled={!isUnlocked}
                onClick={() => onSelectLevel(node.levelIndex)}
                aria-label={`Nivel ${levelNum}`}
                style={{
                  left: `${node.xPercent}%`,
                  top: `${node.yPx}px`,
                  transform: `translate(-50%, -50%) scale(${node.scale})`,
                }}
                className={`map-node ${stateClass}`}
              >
                {frameSrc && (
                  <img
                    src={frameSrc}
                    alt=""
                    aria-hidden="true"
                    className="map-node__sprite"
                  />
                )}

                {isCompleted && <span className="map-node__check">✓</span>}
                <span className="map-node__number">{levelNum}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
