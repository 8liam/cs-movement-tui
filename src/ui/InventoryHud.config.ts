// Slot layout for the bottom-right weapon and grenade panel.

import type { ItemKind } from '../viewmodel/Viewmodel.types';

/** Top to bottom, with the key that selects each (Viewmodel.config slots). */
export const INVENTORY_SLOTS = [
  { item: 'knife', key: '1', label: 'Knife' },
  { item: 'flashbang', key: '2', label: 'Flash' },
  { item: 'decoy', key: '3', label: 'Freeze' },
] as const satisfies ReadonlyArray<{ item: ItemKind; key: string; label: string }>;

export const INVENTORY_CLASS = {
  panel: 'hud-inventory',
  slot: 'hud-panel hud-slot',
  key: 'hud-slot-key',
  icon: 'hud-slot-icon',
  label: 'hud-slot-label',
  pips: 'hud-slot-pips',
  pip: 'hud-pip',
  active: 'is-active',
  empty: 'is-empty',
} as const;
