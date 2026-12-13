// Home and pause screen: Play/Resume, Settings, Quit, then the match setup
// (team, bot count, map, bot difficulty). Drawn every frame while the menu is open.

import { Button, center, drawBox, type Frame, paint, RadioGroup, Select, Slider, split, text } from 'tui';
import { BOT_DIFFICULTIES, type BotDifficulty } from '../../chasemod/chasemod.config';
import { isMapId } from '../../app/game-settings';
import { BRAND, DIFFICULTY_CHOICES, HOME_IDS, HOME_LAYOUT, HOME_STYLE, HOME_TEXT, MAP_NAMES, MODE_CHOICES } from './home.config';
import type { HomeActions, HomeModel, ModeChoice } from './home.types';

const isMode = (v: string): v is ModeChoice => MODE_CHOICES.some((c) => c.value === v);
const isDifficulty = (v: string): v is BotDifficulty => (BOT_DIFFICULTIES as readonly string[]).includes(v);

export function drawHome(frame: Frame, model: HomeModel, actions: HomeActions): void {
  if (model.context === 'home') paint(frame, frame.rect, HOME_STYLE.backdrop);
  const outer = center(frame.rect, Math.min(HOME_LAYOUT.width, frame.rect.columns), Math.min(HOME_LAYOUT.height, frame.rect.rows));
  paint(frame, outer, HOME_STYLE.panel);
  const box = drawBox(frame.cells, outer, {
    border: 'rounded',
    style: frame.styles.style(HOME_STYLE.border),
    title: ` ${model.context === 'home' ? HOME_TEXT.homeEyebrow : HOME_TEXT.pauseEyebrow} `,
    titleStyle: frame.styles.style(HOME_STYLE.eyebrow),
  });
  const [header, , body, , footer] = split(box, 'rows', [2, 1, -1, 1, 2]);
  if (header === undefined || body === undefined || footer === undefined) return;

  const x = text(frame, header.x + 1, header.y, BRAND.wordmark, HOME_STYLE.wordmark, header);
  text(frame, x + 1, header.y, BRAND.subtitle, HOME_STYLE.subtitle, header);
  text(frame, header.x + 1, header.y + 1, BRAND.tagline, HOME_STYLE.eyebrow, header);

  const [nav, , setup] = split(body, 'columns', [HOME_LAYOUT.navColumns, HOME_LAYOUT.gap, -1]);
  if (nav === undefined || setup === undefined) return;

  const busy = model.status.phase === 'loading';
  const navRow = (i: number) => ({ x: nav.x + 1, y: nav.y + i * 2, columns: nav.columns - 1, rows: 1 });
  Button.Root(frame, { id: HOME_IDS.play, label: model.context === 'home' ? HOME_TEXT.play : HOME_TEXT.resume, disabled: busy, onPress: () => actions.play() }, (root) =>
    Button.Content(root, navRow(0)),
  );
  Button.Root(frame, { id: HOME_IDS.settings, label: HOME_TEXT.settings, onPress: () => actions.openSettings() }, (root) =>
    Button.Content(root, navRow(1)),
  );
  Button.Root(frame, { id: HOME_IDS.quit, label: HOME_TEXT.quit, onPress: () => actions.quit() }, (root) => Button.Content(root, navRow(2)));

  let y = setup.y;
  text(frame, setup.x, y++, HOME_TEXT.modeLabel, HOME_STYLE.label, setup);
  RadioGroup.Root(
    frame,
    {
      id: HOME_IDS.mode,
      label: HOME_TEXT.modeLabel,
      items: MODE_CHOICES,
      value: model.mode,
      onValueChange: (v) => {
        if (isMode(v)) actions.setMode(v);
      },
    },
    (root) => RadioGroup.Content(root, { x: setup.x, y, columns: setup.columns, rows: MODE_CHOICES.length }),
  );
  y += MODE_CHOICES.length + 1;

  const row = () => ({ x: setup.x, y: y++, columns: setup.columns, rows: 1 });
  Slider.Root(
    frame,
    {
      id: HOME_IDS.bots,
      label: HOME_TEXT.botsLabel,
      value: model.bots,
      min: model.minBots,
      max: model.maxBots,
      step: 1,
      disabled: model.mode === 'sandbox',
      onValueChange: (v) => actions.setBots(v),
    },
    (root) => Slider.Content(root, row()),
  );
  Select.Root(
    frame,
    {
      id: HOME_IDS.map,
      label: HOME_TEXT.mapLabel,
      items: model.maps.map((id) => ({ value: id, label: MAP_NAMES[id] })),
      value: model.map,
      onValueChange: (v) => {
        if (isMapId(v)) actions.setMap(v);
      },
    },
    (root) => Select.Content(root, row()),
  );
  Select.Root(
    frame,
    {
      id: HOME_IDS.difficulty,
      label: HOME_TEXT.difficultyLabel,
      items: DIFFICULTY_CHOICES,
      value: model.difficulty,
      onValueChange: (v) => {
        if (isDifficulty(v)) actions.setDifficulty(v);
      },
    },
    (root) => Select.Content(root, row()),
  );

  const status = model.status;
  const line =
    status.phase === 'loading' ? HOME_TEXT.loading : status.phase === 'error' ? HOME_TEXT.failed + status.message : model.context === 'home' ? HOME_TEXT.homeHint : HOME_TEXT.pauseHint;
  text(frame, footer.x + 1, footer.y, line, status.phase === 'error' ? HOME_STYLE.error : HOME_STYLE.label, footer);
  text(frame, footer.x + 1, footer.y + 1, HOME_TEXT.controls, HOME_STYLE.label, footer);
}
