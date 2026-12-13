// The real modules behind GameDeps. Only main.ts imports this, so tests never
// load the renderer, maps, viewmodel or match.
import { ChasemodMatch } from '../chasemod/match';
import { availableMaps, loadMap } from '../map/load-map';
import { blitFramebuffer } from '../render/blit';
import { createSceneRenderer } from '../render/scene-renderer';
import { drawChasemodHud } from '../ui/chasemod-hud/chasemod-hud.component';
import { createTerminalViewmodel } from '../viewmodel/terminal-viewmodel';
import type { GameDeps } from './app.types';

export const realDeps: GameDeps = {
  createRenderer: createSceneRenderer,
  blit: blitFramebuffer,
  loadMap: (id) => loadMap(id),
  availableMaps: () => availableMaps(),
  createViewmodel: createTerminalViewmodel,
  createMatch: (deps, team, bots) => new ChasemodMatch(deps, team, bots),
  drawMatchHud: drawChasemodHud,
};
