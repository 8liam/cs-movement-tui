import type { Vec3Like } from '../../render/render.types';

export interface DebugInfoModel {
  readonly visible: boolean;
  readonly origin: Vec3Like;
  readonly velocity: Vec3Like;
  readonly onGround: boolean;
  readonly surfing: boolean;
  readonly onLadder: boolean;
  readonly ducked: boolean;
}
