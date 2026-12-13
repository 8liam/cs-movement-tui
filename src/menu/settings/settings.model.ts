// The rows each settings tab shows, bound to the live settings objects.

import { DEFAULT_SETTINGS } from '@unsurf/cs-movement';
import type { GameSettings } from '../../app/app.types';
import { RENDER_SCALES } from '../../app/app.config';
import { BOT_DIFFICULTIES, type BotDifficulty } from '../../chasemod/chasemod.config';
import { MOUSE_MODES, type MouseMode } from '../../input/input.config';
import { DIFFICULTY_CHOICES } from '../home/home.config';
import { MOVEMENT_PRESETS, ROWS, SETTINGS_IDS } from './settings.config';
import type { SettingRow, SettingsTab } from './settings.types';

type RowKey = keyof typeof ROWS;
type RangeKey = { [K in RowKey]: (typeof ROWS)[K] extends { min: number } ? K : never }[RowKey];

const id = (key: RowKey): string => SETTINGS_IDS.rowPrefix + key;

const toggle = (key: RowKey, get: () => boolean, set: (v: boolean) => void): SettingRow => ({ kind: 'switch', id: id(key), label: ROWS[key].label, get, set });

const slider = (key: RangeKey, get: () => number, set: (v: number) => void): SettingRow => {
  const r = ROWS[key];
  return { kind: 'slider', id: id(key), label: r.label, min: r.min, max: r.max, step: r.step, get, set };
};

const isMouseMode = (v: string): v is MouseMode => (MOUSE_MODES as readonly string[]).includes(v);
const isDifficulty = (v: string): v is BotDifficulty => (BOT_DIFFICULTIES as readonly string[]).includes(v);

function applyPreset(s: GameSettings['movement'], preset: keyof typeof MOVEMENT_PRESETS): void {
  const p = MOVEMENT_PRESETS[preset];
  s.autobhop = p.autobhop;
  s.bhopSpeedClamp = p.bhopSpeedClamp;
  s.noPrestrafe = p.noPrestrafe;
  s.airAccelerate = p.airAccelerate;
  s.perf = { ...p.perf };
  s.stamina = { ...DEFAULT_SETTINGS.stamina, ...(p.staminaEnabled === null ? {} : { enabled: p.staminaEnabled }) };
}

export function settingsRows(tab: SettingsTab, g: GameSettings): SettingRow[] {
  const s = g.movement;
  const t = g.terminal;
  const ch = s.crosshair;
  switch (tab) {
    case 'look':
      return [
        slider('sensitivity', () => s.sensitivity, (v) => (s.sensitivity = v)),
        slider('fov', () => s.fov, (v) => (s.fov = v)),
        toggle('viewPunch', () => s.viewPunch, (v) => (s.viewPunch = v)),
        {
          kind: 'select',
          id: id('mouseMode'),
          label: ROWS.mouseMode.label,
          items: ROWS.mouseMode.items,
          get: () => t.mouseMode,
          set: (v) => {
            if (isMouseMode(v)) t.mouseMode = v;
          },
        },
        slider('mouseScale', () => t.mouseScale, (v) => (t.mouseScale = v)),
        {
          kind: 'select',
          id: id('renderScale'),
          label: ROWS.renderScale.label,
          items: ROWS.renderScale.items,
          get: () => String(t.renderScale),
          set: (v) => {
            const n = Number(v);
            if (RENDER_SCALES.some((scale) => scale === n)) t.renderScale = n;
          },
        },
      ];
    case 'movement':
      return [
        { kind: 'button', id: id('presetHns'), label: ROWS.presetHns.label, press: () => applyPreset(s, 'hns') },
        { kind: 'button', id: id('presetChasemod'), label: ROWS.presetChasemod.label, press: () => applyPreset(s, 'chasemod') },
        toggle('autobhop', () => s.autobhop, (v) => (s.autobhop = v)),
        toggle('bhopSpeedClamp', () => s.bhopSpeedClamp, (v) => (s.bhopSpeedClamp = v)),
        toggle('noPrestrafe', () => s.noPrestrafe, (v) => (s.noPrestrafe = v)),
        slider('airAccelerate', () => s.airAccelerate, (v) => (s.airAccelerate = v)),
        slider('runSpeed', () => s.runSpeed, (v) => (s.runSpeed = v)),
        slider('walkSpeed', () => s.walkSpeed, (v) => (s.walkSpeed = v)),
        slider('crouchSpeed', () => s.crouchSpeed, (v) => (s.crouchSpeed = v)),
        {
          kind: 'select',
          id: id('tickRate'),
          label: ROWS.tickRate.label,
          items: ROWS.tickRate.items,
          get: () => String(s.tickRate),
          set: (v) => {
            const n = Number(v);
            if (ROWS.tickRate.items.some((item) => Number(item.value) === n)) s.tickRate = n;
          },
        },
      ];
    case 'bhop':
      return [
        toggle('perf', () => s.perf.enabled, (v) => (s.perf.enabled = v)),
        slider('perfMaxAirSpeed', () => s.perf.maxAirSpeed, (v) => (s.perf.maxAirSpeed = v)),
        toggle('stamina', () => s.stamina.enabled, (v) => (s.stamina.enabled = v)),
        slider('staminaJumpCost', () => s.stamina.jumpCost, (v) => (s.stamina.jumpCost = v)),
        slider('staminaLandCost', () => s.stamina.landCost, (v) => (s.stamina.landCost = v)),
        slider('staminaRecovery', () => s.stamina.recoveryRate, (v) => (s.stamina.recoveryRate = v)),
        slider('staminaMaxPenalty', () => s.stamina.maxPenalty, (v) => (s.stamina.maxPenalty = v)),
      ];
    case 'crosshair': {
      const colors = ROWS.crosshairColor.items;
      // Keep a custom colour from the web game selectable instead of dropping it.
      const items = colors.some((c) => c.value === ch.color) ? colors : [...colors, { value: ch.color, label: ch.color }];
      return [
        { kind: 'select', id: id('crosshairColor'), label: ROWS.crosshairColor.label, items, get: () => ch.color, set: (v) => (ch.color = v) },
        slider('crosshairSize', () => ch.size, (v) => (ch.size = v)),
        slider('crosshairThickness', () => ch.thickness, (v) => (ch.thickness = v)),
        slider('crosshairGap', () => ch.gap, (v) => (ch.gap = v)),
        toggle('crosshairOutline', () => ch.outline, (v) => (ch.outline = v)),
        toggle('crosshairDot', () => ch.dot, (v) => (ch.dot = v)),
        toggle('crosshairTStyle', () => ch.tStyle, (v) => (ch.tStyle = v)),
      ];
    }
    case 'hud':
      return [
        toggle('showSpeed', () => s.showSpeed, (v) => (s.showSpeed = v)),
        toggle('showFps', () => s.showFps, (v) => (s.showFps = v)),
        toggle('showDebug', () => s.showDebug, (v) => (s.showDebug = v)),
      ];
    case 'health':
      return [toggle('fallDamage', () => g.health.fallDamageEnabled, (v) => (g.health.fallDamageEnabled = v))];
    case 'viewmodel':
      return [toggle('viewmodelEnabled', () => g.viewmodel.enabled, (v) => (g.viewmodel.enabled = v))];
    case 'bots':
      return [
        {
          kind: 'select',
          id: id('botDifficulty'),
          label: ROWS.botDifficulty.label,
          items: DIFFICULTY_CHOICES,
          get: () => g.bots.difficulty,
          set: (v) => {
            if (isDifficulty(v)) g.bots.difficulty = v;
          },
        },
      ];
  }
}
