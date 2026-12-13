import type { ListboxItem } from 'tui';

export type SettingsTab = 'look' | 'movement' | 'bhop' | 'crosshair' | 'hud' | 'health' | 'viewmodel' | 'bots';

/** One settings row and how it reads and writes its value. */
export type SettingRow =
  | { readonly kind: 'switch'; readonly id: string; readonly label: string; get(): boolean; set(v: boolean): void }
  | {
      readonly kind: 'slider';
      readonly id: string;
      readonly label: string;
      readonly min: number;
      readonly max: number;
      readonly step: number;
      get(): number;
      set(v: number): void;
    }
  | { readonly kind: 'select'; readonly id: string; readonly label: string; readonly items: readonly ListboxItem[]; get(): string; set(v: string): void }
  | { readonly kind: 'button'; readonly id: string; readonly label: string; press(): void };

export interface SettingsModel {
  readonly open: boolean;
  readonly tab: SettingsTab;
}

export interface SettingsActions {
  setOpen(open: boolean): void;
  setTab(tab: SettingsTab): void;
  /** A value changed: save and apply it live. */
  changed(): void;
}
