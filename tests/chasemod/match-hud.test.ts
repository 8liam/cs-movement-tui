import { describe, expect, it } from 'vitest';
import { createTestApp, type Frame } from 'tui';
import { createGamemodeState, addPlayer, playerView } from '../../src/gamemode';
import { HUD_TEXT, HUD_TIMING } from '../../src/ui/ChasemodHud.config';
import { drawChasemodHud } from '../../src/ui/chasemod-hud/chasemod-hud.component';
import { ChasemodHudFeed, buildHudText, clock } from '../../src/ui/chasemod-hud/chasemod-hud.model';
import type { ChasemodHudData } from '../../src/ui/chasemod-hud/chasemod-hud.types';

function model(feed: ChasemodHudFeed, spectating = false): ChasemodHudData {
  let s = createGamemodeState();
  s = addPlayer(s, 'you');
  s = addPlayer(s, 'bot01');
  return feed.data({ view: playerView(s, 'you'), time: s.time, alive: { t: 1, ct: 1 }, spectating });
}

describe('chasemod HUD model', () => {
  it('formats the clock like the web HUD', () => {
    expect(clock(90)).toBe('1:30');
    expect(clock(9.2)).toBe('0:10');
    expect(clock(0)).toBe('0:00');
  });

  it('ages kill feed lines out and caps them', () => {
    const feed = new ChasemodHudFeed();
    for (let i = 0; i < HUD_TIMING.killFeedMax + 2; i++) {
      feed.killFeed({ attacker: 'Bot 1', attackerTeam: 'ct', victim: HUD_TEXT.you, victimTeam: 't' });
    }
    expect(model(feed).feed).toHaveLength(HUD_TIMING.killFeedMax);
    expect(model(feed).feed[0]?.self).toBe(true);
    feed.update(HUD_TIMING.killFeedLife + 0.1);
    expect(model(feed).feed).toHaveLength(0);
  });

  it('shows and hides the round banner', () => {
    const feed = new ChasemodHudFeed();
    feed.showResult({ winner: 't', reason: 'timer' }, true);
    const t = buildHudText(model(feed));
    expect(t.banner?.text).toBe(HUD_TEXT.result.timer);
    expect(t.banner?.note).toBe(HUD_TEXT.swapNote);
    feed.hideResult();
    expect(buildHudText(model(feed)).banner).toBeNull();
  });
});

describe('drawChasemodHud', () => {
  it('draws counts, phase, kill feed, banner and the spectating hint', () => {
    const feed = new ChasemodHudFeed();
    feed.killFeed({ attacker: 'Bot 1', attackerTeam: 'ct', victim: HUD_TEXT.you, victimTeam: 't' });
    feed.showResult({ winner: 'ct', reason: 'elimination' }, false);
    const data = model(feed, true);
    const app = createTestApp({ columns: 120, rows: 30, view: (frame: Frame) => drawChasemodHud(frame, frame.rect, data) });
    app.settle();
    const screen = app.screen().join('\n');
    expect(screen).toContain(`1 ${HUD_TEXT.alive}`);
    expect(screen).toContain(HUD_TEXT.phase[data.view.phase]);
    expect(screen).toContain(`Bot 1 ${HUD_TEXT.killedBy} ${HUD_TEXT.you}`);
    expect(screen).toContain(HUD_TEXT.result.elimination);
    expect(screen).toContain(HUD_TEXT.spectating.slice(0, 20));
  });

  it('survives a tiny rect', () => {
    const data = model(new ChasemodHudFeed());
    const app = createTestApp({ columns: 10, rows: 2, view: (frame: Frame) => drawChasemodHud(frame, frame.rect, data) });
    app.settle();
  });
});
