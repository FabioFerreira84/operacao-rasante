# Operação Rasante

**Live Demo:** https://operacao-rasante.pachinko-defense.workers.dev

Retro River-Raid-inspired arcade shooter built with **React 19, TypeScript, Vite, HTML5 Canvas, and Vitest**.

## Highlights

- **Procedural river generation (`src/game/riverGen.ts`):** guaranteed navigable corridor widths, dynamic islands, fuel depots, bridges, and enemies.
- **Custom canvas engine & Web Audio (`src/game/engine.ts`, `src/game/render.ts`, `src/game/audio.ts`):** responsive controls, hit feedback, and synthesized arcade SFX.
- **Verified with Vitest:** `6/6` tests passing (`riverGen.test.ts`).

## Commands

```bash
npm install
npm test        # Vitest suite
npm run build   # tsc -b && vite build
npm run dev     # Local dev server
```
