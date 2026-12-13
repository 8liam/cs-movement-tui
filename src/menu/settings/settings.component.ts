// Settings dialog: a tab row, then one control per setting. Every change is
// saved and applied at once through actions.changed().

import { Button, center, Dialog, type Frame, Select, Slider, split, Switch, Tabs, text } from 'tui';
import type { GameSettings } from '../../app/app.types';
import { HOME_STYLE } from '../home/home.config';
import { SETTINGS_IDS, SETTINGS_LAYOUT, SETTINGS_TABS, SETTINGS_TEXT } from './settings.config';
import { settingsRows } from './settings.model';
import type { SettingRow, SettingsActions, SettingsModel, SettingsTab } from './settings.types';

const isTab = (v: string): v is SettingsTab => SETTINGS_TABS.some((t) => t.value === v);

const formatNumber = (v: number): string => (Number.isInteger(v) ? String(v) : v.toFixed(2).replace(/0$/, ''));

function drawRow(frame: Frame, row: SettingRow, rect: { x: number; y: number; columns: number; rows: number }, changed: () => void): void {
  switch (row.kind) {
    case 'switch':
      Switch.Root(frame, { id: row.id, label: row.label, checked: row.get(), onCheckedChange: (v) => (row.set(v), changed()) }, (root) =>
        Switch.Content(root, rect),
      );
      return;
    case 'slider':
      Slider.Root(
        frame,
        { id: row.id, label: row.label, value: row.get(), min: row.min, max: row.max, step: row.step, format: formatNumber, onValueChange: (v) => (row.set(v), changed()) },
        (root) => Slider.Content(root, rect),
      );
      return;
    case 'select':
      Select.Root(frame, { id: row.id, label: row.label, items: row.items, value: row.get(), onValueChange: (v) => (row.set(v), changed()) }, (root) =>
        Select.Content(root, rect),
      );
      return;
    case 'button':
      Button.Root(frame, { id: row.id, label: row.label, onPress: () => (row.press(), changed()) }, (root) => Button.Content(root, rect));
      return;
  }
}

export function drawSettings(frame: Frame, settings: GameSettings, model: SettingsModel, actions: SettingsActions): void {
  const area = center(frame.rect, Math.min(SETTINGS_LAYOUT.width, frame.rect.columns), Math.min(SETTINGS_LAYOUT.height, frame.rect.rows));
  Dialog.Root(
    frame,
    { id: SETTINGS_IDS.dialog, label: SETTINGS_TEXT.title.trim(), title: SETTINGS_TEXT.title, open: model.open, onOpenChange: (open) => actions.setOpen(open) },
    (root) =>
      Dialog.Content(root, area, (content) => {
        const inner = { ...content.rect, x: content.rect.x + 1, columns: content.rect.columns - 2 };
        const [tabsRow, , body, hint] = split(inner, 'rows', [1, 1, -1, 1]);
        if (tabsRow === undefined || body === undefined || hint === undefined) return;
        Tabs.Root(
          frame,
          {
            id: SETTINGS_IDS.tabs,
            label: SETTINGS_TEXT.title.trim(),
            items: SETTINGS_TABS,
            value: model.tab,
            onValueChange: (v) => {
              if (isTab(v)) actions.setTab(v);
            },
          },
          (tabs) => Tabs.List(tabs, tabsRow),
        );
        const rows = settingsRows(model.tab, settings);
        rows.slice(0, body.rows).forEach((row, i) => drawRow(frame, row, { x: body.x, y: body.y + i, columns: body.columns, rows: 1 }, actions.changed));
        text(frame, hint.x, hint.y, SETTINGS_TEXT.hint, HOME_STYLE.label, hint);
      }),
  );
}
