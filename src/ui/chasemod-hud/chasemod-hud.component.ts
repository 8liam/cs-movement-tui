// Chasemod HUD for the terminal: scores and alive counts with the round timer
// (top centre), phase line, CT freeze countdown, immunity and decoy-freeze
// chips, kill feed (top right), round result banner and the hint line
// (bottom). Flash white-out is the app's overlay (MatchFrame.flash).

import { type Frame, type Rect, type StyleInput, text, widthOf } from 'tui';
import { HUD_TEXT } from '../ChasemodHud.config';
import { HUD_LAYOUT, HUD_STYLE } from './chasemod-hud.config';
import { buildHudText } from './chasemod-hud.model';
import type { ChasemodHudData, KillFeedEntry } from './chasemod-hud.types';

interface Span {
  readonly text: string;
  readonly style: StyleInput;
}

const width = (s: string): number => Number(widthOf(s));
const spansWidth = (spans: readonly Span[]): number => spans.reduce((n, s) => n + width(s.text), 0);

/** Draw spans left to right from column x; returns the column after them. */
function drawSpans(frame: Frame, rect: Rect, x: number, y: number, spans: readonly Span[]): number {
  let at = x;
  for (const s of spans) at = text(frame, at, y, s.text, s.style, rect);
  return at;
}

function centred(frame: Frame, rect: Rect, y: number, spans: readonly Span[]): void {
  if (y < rect.y || y >= rect.y + rect.rows) return;
  const x = rect.x + Math.max(0, Math.floor((rect.columns - spansWidth(spans)) / 2));
  drawSpans(frame, rect, x, y, spans);
}

function rightAligned(frame: Frame, rect: Rect, y: number, spans: readonly Span[]): void {
  if (y < rect.y || y >= rect.y + rect.rows) return;
  const x = rect.x + Math.max(0, rect.columns - HUD_LAYOUT.feedInset - spansWidth(spans));
  drawSpans(frame, rect, x, y, spans);
}

const padded = (s: string): string => `${' '.repeat(HUD_LAYOUT.pad)}${s}${' '.repeat(HUD_LAYOUT.pad)}`;

function feedSpans(line: KillFeedEntry): Span[] {
  const base = line.self ? HUD_STYLE.feedSelf : HUD_STYLE.feed;
  const pad: Span = { text: ' '.repeat(HUD_LAYOUT.pad), style: base };
  const victim: Span = { text: line.victim, style: HUD_STYLE.team[line.victimTeam] };
  if (line.attacker === null) return [pad, victim, { text: ` ${HUD_TEXT.died}`, style: base }, pad];
  const attacker: Span = { text: line.attacker, style: HUD_STYLE.team[line.attackerTeam ?? 't'] };
  return [pad, attacker, { text: ` ${HUD_TEXT.killedBy} `, style: base }, victim, pad];
}

export function drawChasemodHud(frame: Frame, rect: Rect, model: ChasemodHudData): void {
  if (rect.columns <= 0 || rect.rows <= 0) return;
  const t = buildHudText(model);
  const [sideT, sideCt] = t.sides;
  const gap: Span = { text: ' '.repeat(HUD_LAYOUT.gap), style: {} };

  // Top: T score and alive | timer | CT alive and score.
  centred(frame, rect, rect.y, [
    { text: padded(`${sideT.alive} `), style: HUD_STYLE.panel },
    { text: `${HUD_TEXT.team.t} ${sideT.score}${' '.repeat(HUD_LAYOUT.pad)}`, style: HUD_STYLE.team.t },
    gap,
    { text: padded(t.timer), style: t.timerLow ? HUD_STYLE.timerLow : HUD_STYLE.timer },
    gap,
    { text: `${' '.repeat(HUD_LAYOUT.pad)}${sideCt.score} ${HUD_TEXT.team.ct}`, style: HUD_STYLE.team.ct },
    { text: padded(` ${sideCt.alive}`), style: HUD_STYLE.panel },
  ]);

  const phase: Span[] = [{ text: `${' '.repeat(HUD_LAYOUT.pad)}${t.phase}`, style: HUD_STYLE.panel }];
  if (t.youAre !== null) {
    phase.push({ text: HUD_LAYOUT.separator, style: HUD_STYLE.panel }, { text: t.youAre.label, style: HUD_STYLE.team[t.youAre.team] });
  }
  phase.push({ text: ' '.repeat(HUD_LAYOUT.pad), style: HUD_STYLE.panel });
  centred(frame, rect, rect.y + 1, phase);

  t.chips.forEach((chip, i) => {
    centred(frame, rect, rect.y + HUD_LAYOUT.chipsRow + i, [{ text: padded(chip.text), style: HUD_STYLE.chip[chip.kind] }]);
  });

  model.feed.forEach((line, i) => rightAligned(frame, rect, rect.y + HUD_LAYOUT.feedRow + i, feedSpans(line)));

  if (t.freeze !== null) {
    const y = rect.y + Math.floor(rect.rows * HUD_LAYOUT.freezeAt);
    centred(frame, rect, y, [{ text: t.freeze.seconds, style: t.freeze.urgent ? HUD_STYLE.countdownUrgent : HUD_STYLE.countdown }]);
    centred(frame, rect, y + 1, [{ text: t.freeze.caption, style: HUD_STYLE.caption }]);
  }

  if (t.banner !== null) {
    const y = rect.y + Math.floor(rect.rows * HUD_LAYOUT.bannerAt);
    centred(frame, rect, y, [{ text: padded(t.banner.text), style: HUD_STYLE.team[t.banner.winner] }]);
    if (t.banner.note !== null) centred(frame, rect, y + 1, [{ text: padded(t.banner.note), style: HUD_STYLE.panel }]);
  }

  if (t.hint !== '') centred(frame, rect, rect.y + rect.rows - 1, [{ text: t.hint, style: HUD_STYLE.hint }]);
}
