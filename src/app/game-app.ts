// The terminal app: menu, map loading, and per-frame wiring of input, the
// session's fixed-tick loop and its drawing. runApp gets view and keys.

import { type Frame, type Key, paint } from 'tui';
import { MATCH_SETUP } from '../chasemod/chasemod.config';
import type { MatchSetup } from '../chasemod/chasemod.types';
import { clampBots, loadSetup, saveSetup } from '../chasemod/match-setup';
import { InputController } from '../input/input-controller';
import type { HeldFn, MoveInput } from '../input/input.types';
import type { MapId } from '../map/map.types';
import { drawHome } from '../menu/home/home.component';
import { HOME_STYLE } from '../menu/home/home.config';
import type { HomeActions, LoadStatus, ModeChoice } from '../menu/home/home.types';
import { drawSettings } from '../menu/settings/settings.component';
import type { SettingsActions, SettingsTab } from '../menu/settings/settings.types';
import type { ItemInput } from '../viewmodel/Viewmodel.types';
import { MS_PER_SECOND } from './app.config';
import type { GameDeps, GameSettings, LaunchOptions } from './app.types';
import { loadGameSettings, saveGameSettings } from './game-settings';
import { GameSession } from './game-session';

const NO_MOVE: MoveInput = { forward: false, back: false, left: false, right: false, duck: false, walk: false };

export interface GameAppHooks {
  /** Ctrl+C or Quit: stop the terminal app. */
  quit(): void;
}

/** A read-only look at the app's state, for main and tests. */
export interface GameAppState {
  readonly session: GameSession | null;
  readonly menuOpen: boolean;
  readonly settingsOpen: boolean;
  readonly status: LoadStatus;
  readonly setup: MatchSetup;
  readonly settings: GameSettings;
}

export interface GameApp {
  view(frame: Frame): void;
  keys(key: Key, frame: Frame): boolean;
  state(): GameAppState;
  dispose(): void;
}

const sameSetup = (a: MatchSetup, b: MatchSetup): boolean => JSON.stringify(a) === JSON.stringify(b);

export function createGameApp(deps: GameDeps, launch: LaunchOptions, hooks: GameAppHooks): GameApp {
  const settings = loadGameSettings();
  const maps = deps.availableMaps();
  const firstMap = maps[0];
  if (firstMap === undefined) throw new Error('no maps available');
  const pickMap = (id: MapId | undefined): MapId => (id !== undefined && maps.includes(id) ? id : firstMap);

  let setup: MatchSetup = launch.setup ?? loadSetup('');
  let lastBots = setup.mode === 'match' ? setup.bots : MATCH_SETUP.defaultBots;
  let map: MapId = pickMap(launch.map ?? settings.terminal.map);
  let session: GameSession | null = null;
  let loadedMap: MapId | null = null;
  let menuOpen = true;
  let settingsOpen = false;
  let settingsTab: SettingsTab = 'look';
  let status: LoadStatus = { phase: 'idle' };
  let loadToken = 0;
  const pointerLock = deps.createPointerLock?.() ?? null;
  // Without the helper (other platforms, no swiftc), 'lock' looks by pointer cells instead.
  const input = new InputController(() =>
    settings.terminal.mouseMode === 'lock' && pointerLock?.available !== true ? 'move' : settings.terminal.mouseMode,
  );

  const dispatch = (items: readonly ItemInput[]): void => {
    for (const item of items) session?.viewmodel.dispatch(item);
  };

  const closeMenu = (): void => {
    menuOpen = false;
    settingsOpen = false;
    dispatch(input.reset());
  };

  const openMenu = (): void => {
    menuOpen = true;
    dispatch(input.reset());
  };

  const chooseSetup = (next: MatchSetup): void => {
    setup = next;
    if (next.mode === 'match') lastBots = next.bots;
    saveSetup(next);
  };

  const play = (): void => {
    if (status.phase === 'loading') return;
    if (session !== null && loadedMap === map) {
      if (!sameSetup(setup, session.setup)) session.applySetup(setup);
      closeMenu();
      return;
    }
    const token = ++loadToken;
    const id = map;
    status = { phase: 'loading' };
    deps
      .loadMap(id)
      .then((data) => {
        if (token !== loadToken) return;
        session?.dispose();
        session = new GameSession(deps, data, settings, setup);
        loadedMap = id;
        status = { phase: 'idle' };
        closeMenu();
      })
      .catch((error: unknown) => {
        if (token !== loadToken) return;
        status = { phase: 'error', message: error instanceof Error ? error.message : String(error) };
      });
  };

  const home: HomeActions = {
    play,
    openSettings: () => {
      settingsOpen = true;
    },
    quit: () => hooks.quit(),
    setMode: (mode: ModeChoice) =>
      chooseSetup(mode === 'sandbox' ? { mode: 'sandbox' } : { mode: 'match', team: mode, bots: lastBots }),
    setBots: (bots) => {
      if (setup.mode === 'match') chooseSetup({ ...setup, bots: clampBots(bots) });
    },
    setMap: (id) => {
      map = id;
      settings.terminal.map = id;
      saveGameSettings(settings);
    },
    setDifficulty: (difficulty) => {
      settings.bots.difficulty = difficulty;
      saveGameSettings(settings);
      session?.applyBotDifficulty();
    },
  };

  const settingsActions: SettingsActions = {
    setOpen: (open) => {
      settingsOpen = open;
    },
    setTab: (tab) => {
      settingsTab = tab;
    },
    changed: () => {
      saveGameSettings(settings);
      session?.applyBotDifficulty();
    },
  };

  if (launch.autoStart === true) play();

  function step(frame: Frame, s: GameSession): void {
    const held: HeldFn = (k) => frame.held(k);
    const dt = frame.delta / MS_PER_SECOND;
    let move = NO_MOVE;
    if (!menuOpen) {
      const m = settings.movement;
      const locked = pointerLock?.takeDelta();
      if (locked !== undefined) input.addPointerDelta(locked.dx, locked.dy);
      input.look(s.player, held, dt, { sensitivity: m.sensitivity, mYaw: m.mYaw, mouseScale: settings.terminal.mouseScale });
      dispatch(input.attackKeys(held));
      move = input.move(held, frame.time);
    }
    s.update(dt, { move, jump: () => !menuOpen && input.jumpForTick(held, settings.movement.autobhop) });
    s.draw(frame, frame.rect, dt);
  }

  return {
    view(frame) {
      pointerLock?.setLocked(session !== null && !menuOpen && settings.terminal.mouseMode === 'lock');
      if (session !== null) step(frame, session);
      else paint(frame, frame.rect, HOME_STYLE.backdrop);
      if (!menuOpen) return;
      drawHome(
        frame,
        {
          context: session === null ? 'home' : 'pause',
          mode: setup.mode === 'sandbox' ? 'sandbox' : setup.team,
          bots: lastBots,
          minBots: MATCH_SETUP.minBots,
          maxBots: MATCH_SETUP.maxBots,
          map,
          maps,
          difficulty: settings.bots.difficulty,
          status,
        },
        home,
      );
      drawSettings(frame, settings, { open: settingsOpen, tab: settingsTab }, settingsActions);
    },

    keys(key, frame) {
      const action = input.handleKey(key, frame.time);
      if (action?.type === 'quit') {
        hooks.quit();
        return true;
      }
      if (menuOpen) {
        if (action?.type === 'menu' && session !== null && !settingsOpen) {
          closeMenu();
          return true;
        }
        return false;
      }
      if (action === null) return key.name === 'mouse';
      switch (action.type) {
        case 'menu':
          openMenu();
          return true;
        case 'item':
          session?.viewmodel.dispatch(action.input);
          return true;
        case 'respawn':
          session?.respawn();
          return true;
      }
    },

    state: () => ({ session, menuOpen, settingsOpen, status, setup, settings }),

    dispose() {
      loadToken++;
      pointerLock?.dispose();
      session?.dispose();
      session = null;
    },
  };
}
