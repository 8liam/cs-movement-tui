// Knife, then each grenade with one pip per charge; the held item highlighted, empty slots hidden.
import { type Frame, type Rect, text } from 'tui';
import { INVENTORY_SLOTS } from '../../ui/InventoryHud.config';
import { INVENTORY_LAYOUT, INVENTORY_STYLE } from './inventory.config';
import type { InventoryModel } from './inventory.types';

export function drawInventory(frame: Frame, rect: Rect, model: InventoryModel): void {
  if (!model.visible) return;
  const rows = INVENTORY_SLOTS.flatMap((slot) => {
    const count = slot.item === 'knife' ? 1 : model.loadout.grenades[slot.item];
    if (count <= 0) return [];
    const pips = slot.item === 'knife' ? '' : INVENTORY_LAYOUT.pip.repeat(count);
    return [{ slot, body: ` ${slot.label.padEnd(INVENTORY_LAYOUT.labelCells)}${pips} ` }];
  });
  const width = Math.max(0, ...rows.map((r) => r.body.length)) + 3;
  const x = rect.x + rect.columns - width - INVENTORY_LAYOUT.margin;
  let y = rect.y + rect.rows - INVENTORY_LAYOUT.margin - rows.length;
  for (const { slot, body } of rows) {
    const active = slot.item === model.item;
    const at = text(frame, x, y, ` ${slot.key}`, active ? INVENTORY_STYLE.keyActive : INVENTORY_STYLE.key, rect);
    text(frame, at, y, body.padEnd(width - 2), active ? INVENTORY_STYLE.active : INVENTORY_STYLE.idle, rect);
    y++;
  }
}
