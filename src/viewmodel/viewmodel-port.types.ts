// What the match and the app need from the first-person item (knife and
// grenades). The web game's Viewmodel class implemented this with three.js;
// the terminal one draws pixel art over the framebuffer instead.
import type { Framebuffer } from '../render/render.types';
import type { MotionPlayerState } from './viewmodel-motion.types';
import type { GrenadeKind, ItemInput, ItemKind, Loadout, LoadoutPatch, SlashClip, Team } from './Viewmodel.types';

export type ThrowListener = (kind: GrenadeKind) => void;
export type SlashListener = (clip: SlashClip) => void;

export interface ViewmodelPort {
  readonly item: ItemKind;
  readonly loadout: Readonly<Loadout>;
  setLoadout(patch: LoadoutPatch): void;
  onThrow(listener: ThrowListener): () => void;
  onSlash(listener: SlashListener): () => void;
  select(item: ItemKind): void;
  cycle(dir: 1 | -1): void;
  setTeam(team: Team): void;
  /** Replaces the web game's DOM bindings: the app forwards attack/select/inspect input here. */
  dispatch(input: ItemInput): void;
  update(dt: number, player: MotionPlayerState): void;
  /** Draws the held item over the finished scene. */
  draw(target: Framebuffer): void;
}
