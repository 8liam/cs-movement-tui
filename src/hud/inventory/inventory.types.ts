import type { ItemKind, Loadout } from '../../viewmodel/Viewmodel.types';

export interface InventoryModel {
  readonly visible: boolean;
  readonly item: ItemKind;
  readonly loadout: Readonly<Loadout>;
}
