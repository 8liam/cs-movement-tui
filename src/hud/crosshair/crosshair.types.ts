import type { CrosshairSettings } from '@unsurf/cs-movement';

export interface CrosshairModel {
  readonly visible: boolean;
  readonly settings: Readonly<CrosshairSettings>;
}
