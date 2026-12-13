// Bottom-right item list. Slots and labels come from ui/InventoryHud.config.

export const INVENTORY_LAYOUT = {
  margin: 1,
  pip: '●',
  /** Width of the label column, cells. */
  labelCells: 7,
} as const;

export const INVENTORY_STYLE = {
  idle: { fg: '#b4b4b4', bg: '#16181d' },
  active: { fg: '#ffffff', bg: '#3b3470', bold: true },
  key: { fg: '#8b7cf6', bg: '#16181d' },
  keyActive: { fg: '#ffffff', bg: '#3b3470' },
} as const;
