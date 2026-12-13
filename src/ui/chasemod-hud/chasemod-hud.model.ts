// Headless half of the chasemod HUD: the kill feed and round banner the web
// ChasemodHud kept in the DOM, and the text it derived from the player view.

import type { RoundResult } from '../../gamemode';
import { HUD_TEXT, HUD_TIMING } from '../ChasemodHud.config';
import { HUD_LAYOUT } from './chasemod-hud.config';
import type { ChasemodHudModel, KillFeedLine } from '../ChasemodHud.types';
import type { ChasemodHudData, HudChip, HudText, KillFeedEntry, RoundBanner } from './chasemod-hud.types';

/** m:ss, rounding up like the web HUD. */
export function clock(s: number): string {
  const whole = Math.ceil(s);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

/** Kill feed lines that age out, and the round result banner. */
export class ChasemodHudFeed {
  private readonly lines: Array<{ line: KillFeedLine; self: boolean; age: number }> = [];
  private banner: RoundBanner | null = null;

  killFeed(line: KillFeedLine): void {
    this.lines.push({ line, self: line.attacker === HUD_TEXT.you || line.victim === HUD_TEXT.you, age: 0 });
    while (this.lines.length > HUD_TIMING.killFeedMax) this.lines.shift();
  }

  showResult(result: RoundResult, swap: boolean): void {
    this.banner = { result, swap };
  }

  hideResult(): void {
    this.banner = null;
  }

  update(dt: number): void {
    for (let i = this.lines.length - 1; i >= 0; i--) {
      const l = this.lines[i];
      if (l === undefined) continue;
      l.age += dt;
      if (l.age > HUD_TIMING.killFeedLife) this.lines.splice(i, 1);
    }
  }

  clear(): void {
    this.lines.length = 0;
    this.banner = null;
  }

  data(model: ChasemodHudModel): ChasemodHudData {
    const feed: KillFeedEntry[] = this.lines.map((l) => ({ ...l.line, self: l.self, age: l.age }));
    return { ...model, feed, banner: this.banner };
  }
}

/** The text of every HUD part, same rules as the web HUD's update(). */
export function buildHudText(m: ChasemodHudData): HudText {
  const v = m.view;
  const phase = v.phase === 'active' ? `${HUD_TEXT.phase.active} ${v.round}` : HUD_TEXT.phase[v.phase];
  const freeze = v.ctFreeze;
  const frozenLeft = v.frozenUntil === null ? 0 : Math.max(0, v.frozenUntil - m.time);
  const chips: HudChip[] = [];
  if (v.alive && v.team === 't' && v.knifeImmuneTimeLeft > 0) {
    chips.push({ kind: 'immune', text: `${HUD_TEXT.immune} ${v.knifeImmuneTimeLeft.toFixed(1)}${HUD_TEXT.seconds}` });
  }
  if (frozenLeft > 0) chips.push({ kind: 'frozen', text: `${HUD_TEXT.decoyFrozen} ${frozenLeft.toFixed(1)}${HUD_TEXT.seconds}` });
  const b = m.banner;
  return {
    timer: v.phaseTimeLeft === null ? '' : clock(v.phaseTimeLeft),
    timerLow: v.phase === 'active' && v.phaseTimeLeft !== null && v.phaseTimeLeft <= HUD_TIMING.timerLowBelow,
    phase,
    youAre: v.team === null ? null : { label: `${HUD_TEXT.youAre} ${HUD_TEXT.team[v.team]}`, team: v.team },
    sides: [
      { team: 't', score: String(v.scores.t), alive: `${m.alive.t} ${HUD_TEXT.alive}` },
      { team: 'ct', score: String(v.scores.ct), alive: `${m.alive.ct} ${HUD_TEXT.alive}` },
    ],
    freeze:
      freeze === null
        ? null
        : {
            seconds: String(Math.ceil(freeze.timeLeft)),
            caption: `${HUD_TEXT.frozenTitle}${HUD_LAYOUT.separator}${HUD_TEXT.frozenHint}`,
            urgent: freeze.timeLeft <= HUD_TIMING.urgentBelow,
          },
    chips,
    hint: m.spectating ? HUD_TEXT.spectating : v.team === 'ct' ? HUD_TEXT.ctKnifeHint : v.team === 't' ? HUD_TEXT.tKnifeHint : '',
    banner: b === null ? null : { text: HUD_TEXT.result[b.result.reason], note: b.swap ? HUD_TEXT.swapNote : null, winner: b.result.winner },
  };
}
