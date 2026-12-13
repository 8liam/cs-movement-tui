// Fakes for GameDeps, so app tests never load the real renderer, maps or match.
import { brushFromAABB, vec3 } from '@unsurf/cs-movement';
import type { GameDeps } from '../../src/app/app.types';
import type { MapData } from '../../src/map/map.types';
import type { Framebuffer, SceneRenderer } from '../../src/render/render.types';
import type { ViewmodelPort } from '../../src/viewmodel/viewmodel-port.types';
import type { ItemInput, ItemKind, Loadout } from '../../src/viewmodel/Viewmodel.types';

export const FLAT_MAP: MapData = {
  id: 'legacy',
  brushes: [{ brush: brushFromAABB(vec3(-8192, -64, -8192), vec3(8192, 0, 8192)), color: 0x808080 }],
  ladders: [],
  water: [],
  spawn: vec3(0, 1, 0),
  sky: 0x87ceeb,
};

export function fakeRenderer(): SceneRenderer & { renders: number } {
  let fb: Framebuffer = { width: 0, height: 0, color: new Uint32Array(0), depth: new Float32Array(0) };
  return {
    renders: 0,
    resize(width, height) {
      fb = { width, height, color: new Uint32Array(width * height), depth: new Float32Array(width * height) };
    },
    prepareWorld: (brushes) => ({ triangleCount: brushes.length * 12 }),
    render(_camera, scene) {
      this.renders++;
      fb.color.fill(scene.sky);
      return fb;
    },
  };
}

export function fakeViewmodel(): ViewmodelPort & { inputs: ItemInput[] } {
  let item: ItemKind = 'knife';
  const loadout: Loadout = { knifeAttacks: true, grenades: { flashbang: 2, decoy: 1 } };
  return {
    inputs: [],
    get item() {
      return item;
    },
    loadout,
    setLoadout: (patch) => Object.assign(loadout.grenades, patch.grenades ?? {}),
    onThrow: () => () => undefined,
    onSlash: () => () => undefined,
    select: (next) => (item = next),
    cycle: () => undefined,
    setTeam: () => undefined,
    dispatch(input) {
      this.inputs.push(input);
      if (input.type === 'select') item = input.item;
    },
    update: () => undefined,
    draw: () => undefined,
  };
}

export function fakeDeps(overrides: Partial<GameDeps> = {}): GameDeps {
  return {
    createRenderer: fakeRenderer,
    blit: () => undefined,
    loadMap: () => Promise.resolve(FLAT_MAP),
    availableMaps: () => ['legacy'],
    createViewmodel: fakeViewmodel,
    createMatch: () => {
      throw new Error('match not used in these tests');
    },
    drawMatchHud: () => undefined,
    ...overrides,
  };
}

/** Lets pending promise callbacks (the map load) run. */
export const flushPromises = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));
