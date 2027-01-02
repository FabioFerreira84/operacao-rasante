import { useEffect, useRef, useState } from 'react';
import { GameEngine } from './game/engine';
import { renderGame } from './game/render';
import { installErrorTelemetry, trackEvent } from './game/telemetry';
import { GAME_HEIGHT, GAME_WIDTH, type GameMode, type HudSnapshot } from './game/types';

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<GameEngine | null>(null);
  const dragOriginRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    planeStartX: number;
  } | null>(null);

  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'error'>('idle');

  const [hud, setHud] = useState<HudSnapshot>({
    phase: 'menu',
    mode: 'normal',
    score: 0,
    highScore: 0,
    sector: 1,
    biomeName: 'Manhã',
    fuel: 100,
    multiplier: 1,
    speedPct: 0.4,
    muted: false,
    seedLabel: '',
    deathReason: '',
    maxMultiplier: 1,
    ghostAvailable: false,
    distanceMeters: 0,
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const syncCanvasSize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.round(GAME_WIDTH * dpr);
      const targetH = Math.round(GAME_HEIGHT * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    syncCanvasSize();

    const uninstallErrors = installErrorTelemetry();
    trackEvent('session_start');
    const engine = new GameEngine(
      (state, river) => renderGame(ctx, state, river),
      (snapshot) => setHud(snapshot),
    );
    engineRef.current = engine;
    setHud(engine.getHudSnapshot());
    engine.attachLoop();

    const onKeyDown = (e: KeyboardEvent) => {
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space', ' '].includes(e.key)) {
        e.preventDefault();
      }
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') engine.input.left = true;
      if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') engine.input.right = true;
      if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') engine.input.up = true;
      if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') engine.input.down = true;
      if (e.key === ' ' || e.key === 'z' || e.key === 'Z') engine.input.fire = true;
      if (e.key === 'm' || e.key === 'M') engine.toggleMute();
      if (e.key === 'p' || e.key === 'P' || e.key === 'Escape') engine.togglePause();
      if (
        !e.repeat &&
        (e.key === 'Enter' || e.key === ' ' || e.key === 'r' || e.key === 'R') &&
        engine.state.phase === 'gameover'
      ) {
        engine.startGame(engine.state.mode);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') engine.input.left = false;
      if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') engine.input.right = false;
      if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') engine.input.up = false;
      if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') engine.input.down = false;
      if (e.key === ' ' || e.key === 'z' || e.key === 'Z') engine.input.fire = false;
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        engine.clearInputs();
        if (engine.state.phase === 'playing') {
          engine.pauseGame();
        }
      }
    };

    const onWindowBlur = () => {
      engine.clearInputs();
      if (engine.state.phase === 'playing') {
        engine.pauseGame();
      }
    };

    window.addEventListener('keydown', onKeyDown, { passive: false });
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onWindowBlur);
    window.addEventListener('resize', syncCanvasSize);
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onWindowBlur);
      window.removeEventListener('resize', syncCanvasSize);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      uninstallErrors();
      engine.detachLoop();
      engineRef.current = null;
    };
  }, []);

  const toLogical = (clientX: number, clientY: number) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return { x: GAME_WIDTH / 2, y: GAME_HEIGHT / 2 };
    return {
      x: ((clientX - rect.left) / rect.width) * GAME_WIDTH,
      y: ((clientY - rect.top) / rect.height) * GAME_HEIGHT,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const engine = engineRef.current;
    if (!engine || engine.state.phase !== 'playing') return;
    engine.audio.unlock();
    const pos = toLogical(e.clientX, e.clientY);
    dragOriginRef.current = {
      pointerId: e.pointerId,
      startX: pos.x,
      startY: pos.y,
      planeStartX: engine.state.player.x,
    };
    engine.input.pointerActive = true;
    engine.input.pointerTargetX = engine.state.player.x;
    engine.input.pointerSpeedMod = 0;
    engine.state.touchOrigin = { x: pos.x, y: pos.y };
    engine.state.touchCurrent = { x: pos.x, y: pos.y };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const engine = engineRef.current;
    const drag = dragOriginRef.current;
    if (!engine || !drag || drag.pointerId !== e.pointerId) return;
    const pos = toLogical(e.clientX, e.clientY);
    // Relative horizontal drag keeps finger safely below the hydroplane
    const deltaX = (pos.x - drag.startX) * 1.15;
    const deltaY = drag.startY - pos.y; // drag up = accelerate, down = brake
    engine.input.pointerTargetX = Math.max(16, Math.min(GAME_WIDTH - 16, drag.planeStartX + deltaX));
    engine.input.pointerSpeedMod = Math.max(-1, Math.min(1, deltaY / 85));
    engine.state.touchCurrent = { x: pos.x, y: pos.y };
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const engine = engineRef.current;
    const drag = dragOriginRef.current;
    if (!engine || !drag || drag.pointerId !== e.pointerId) return;
    dragOriginRef.current = null;
    engine.input.pointerActive = false;
    engine.input.pointerTargetX = null;
    engine.input.pointerSpeedMod = 0;
    engine.state.touchOrigin = null;
    engine.state.touchCurrent = null;
  };

  const startMode = (mode: GameMode) => {
    setCopyStatus('idle');
    engineRef.current?.startGame(mode);
  };

  const shareResult = async () => {
    const modeTag = hud.mode === 'daily' ? `Rio Diário ${hud.seedLabel}` : 'Normal';
    const text = `Operação Rasante · ${modeTag}\nSetor ${hud.sector} (${hud.biomeName}) · ${hud.score.toLocaleString('pt-BR')} pts · Rasante máx ×${hud.maxMultiplier}`;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        setCopyStatus('copied');
        window.setTimeout(() => setCopyStatus('idle'), 1800);
      } else {
        setCopyStatus('error');
        window.setTimeout(() => setCopyStatus('idle'), 2200);
      }
    } catch (err) {
      console.warn('[Share] Failed to copy result to clipboard:', err);
      setCopyStatus('error');
      window.setTimeout(() => setCopyStatus('idle'), 2200);
    }
  };

  return (
    <main className="app-shell">
      <div className="stage">
        <canvas
          ref={canvasRef}
          className="game-canvas"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
        />

        {(hud.phase === 'playing' || hud.phase === 'paused') && (
          <button
            type="button"
            className="pause-btn"
            aria-label={hud.phase === 'paused' ? 'Retomar' : 'Pausar'}
            onClick={() => engineRef.current?.togglePause()}
          >
            {hud.phase === 'paused' ? '▶' : '⏸'}
          </button>
        )}

        <button
          type="button"
          className="mute-btn"
          aria-label={hud.muted ? 'Ativar som' : 'Silenciar'}
          onClick={() => engineRef.current?.toggleMute()}
        >
          {hud.muted ? '🔇' : '🔊'}
        </button>

        {hud.phase === 'paused' && (
          <div className="overlay">
            <div className="card">
              <div className="badge">PAUSADO</div>
              <h2 className="score-big">{hud.score.toLocaleString('pt-BR')}</h2>
              <div className="actions">
                <button
                  type="button"
                  className="btn primary"
                  onClick={() => engineRef.current?.resumeGame()}
                >
                  RETOMAR
                </button>
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() => engineRef.current?.returnToMenu()}
                >
                  MENU
                </button>
              </div>
            </div>
          </div>
        )}

        {hud.phase === 'menu' && (
          <div className="overlay">
            <div className="card">
              <div className="badge">AMAZÔNIA · ARCADE 2D</div>
              <h1 className="title">OPERAÇÃO<br />RASANTE</h1>
              <p className="subtitle">
                Passe perto das margens e inimigos para ativar o <strong>rasante</strong> (×5 + combustível).
              </p>

              <div className="actions">
                <button type="button" className="btn primary" onClick={() => startMode('normal')}>
                  JOGAR NORMAL
                </button>
                <button type="button" className="btn secondary" onClick={() => startMode('daily')}>
                  RIO DIÁRIO
                </button>
              </div>

              <div className="controls-hint">
                <span><strong>PC:</strong> ← → ↑ ↓ + Espaço</span>
                <span><strong>Mobile:</strong> arraste abaixo do avião (tiro auto)</span>
              </div>
            </div>
          </div>
        )}

        {hud.phase === 'gameover' && (
          <div className="overlay">
            <div className="card">
              <div className="badge danger">{hud.deathReason || 'FIM DE MISSÃO'}</div>
              <h2 className="score-big">{hud.score.toLocaleString('pt-BR')}</h2>
              <div className="stats-row">
                <div>
                  <span className="stat-label">RECORDE ({hud.mode === 'daily' ? 'DIÁRIO' : 'NORMAL'})</span>
                  <span className="stat-val">{hud.highScore.toLocaleString('pt-BR')}</span>
                </div>
                <div>
                  <span className="stat-label">SETOR</span>
                  <span className="stat-val">S{hud.sector} · {hud.biomeName}</span>
                </div>
              </div>
              {hud.mode === 'daily' && (
                <div className="seed-tag">
                  SEED: {hud.seedLabel} {hud.ghostAvailable ? '· GHOST ATIVO' : ''}
                </div>
              )}
              <div className="meta-line">
                Rasante máx: <strong>×{hud.maxMultiplier}</strong> · Distância: <strong>{hud.distanceMeters}m</strong>
              </div>

              <div className="actions">
                <button type="button" className="btn primary" onClick={() => startMode(hud.mode)}>
                  REINICIAR AGORA (ESPAÇO / R)
                </button>
                <button type="button" className="btn secondary" onClick={() => void shareResult()}>
                  {copyStatus === 'copied'
                    ? 'COPIADO!'
                    : copyStatus === 'error'
                      ? 'ERRO AO COPIAR'
                      : 'COPIAR RESULTADO'}
                </button>
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() => engineRef.current?.returnToMenu()}
                >
                  MENU
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
