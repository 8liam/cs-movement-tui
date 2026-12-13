// Item state machine for the viewmodel: slots, holster/draw, knife slashes,
// grenade pin pull / cocked hold / throw, inspect gating and idle loops.
// Pure logic, no three.js, so gameplay rules are unit-testable on their own.
//
// Two clocks per clip: its `ready` time gates gameplay (next attack, end of
// the draw, throw allowed, next grenade's draw) and its length is the visual
// end, after which the state falls back to idle. A clip can therefore keep
// settling while the player is already free to act. Time past a boundary is
// carried into the next state, so transitions land on the same clip time at
// any frame rate.
//
// An action can have variants (a second slash, another inspect): the clip is
// picked when its state starts (VariantPicker) and the state carries it, so
// every gate and length read afterwards is that clip's own. Idle can play
// the item's idle loops (IdleLooper); it is the only state that does, so
// inspects, attacks, draws and throws suppress them by construction.
//
// Knife attacks follow CS: a held button attacks again each time the gate
// opens, and a press shortly before the gate is buffered (KNIFE_ATTACK_INPUT).
// Either way the new slash starts at the gate's exact time, carrying the
// overshoot like every other transition. A slot picked after a throw's
// release waits and is drawn when the throw is ready.

import { COCKED_IDLE, DEFAULT_LOADOUT, DEPLOY_EASE, DEPLOY_RISE, DRAW_CLIP, GATE_EPSILON, HOLSTER_TIME, INSPECT_CLIP, KNIFE_ATTACK_INPUT, SLOT_ORDER, type DeployEase } from './Viewmodel.config';
import { smoothstep } from './ViewmodelClip';
import { LIBRARY, type ClipLibrary } from './ViewmodelData';
import { IdleLooper, VariantPicker, mulberry32, randomSeed, type Rng } from './clip-select';
import type { ClipId, ClipRequest, GrenadeKind, ItemEvent, ItemInput, ItemKind, ItemState, Loadout, LoadoutPatch, SlashClip } from './Viewmodel.types';

export const isGrenade = (item: ItemKind): item is GrenadeKind => item !== 'knife';

/** The draw's rise shape over x in [0, 1]. */
export function deployEase(ease: DeployEase, x: number): number {
  switch (ease) {
    case 'smoothstep':
      return smoothstep(x);
    case 'outCubic':
      return 1 - (1 - x) ** 3;
  }
}

/** A knife press made before the attack gate opened, `age` seconds ago. */
interface BufferedAttack {
  action: SlashClip;
  age: number;
}

export interface ItemControllerOptions {
  /** Clips, timing, variants and idle loops; the shipped ones by default. */
  library?: ClipLibrary;
  /** Random source for variant and idle-loop picks; seeded at random by default. */
  rng?: Rng;
}

export class ItemController {
  private readonly lib: ClipLibrary;
  private readonly variants: VariantPicker;
  private readonly idles: IdleLooper;
  private _item: ItemKind = 'knife';
  private _state: ItemState;
  /** Seconds into the current draw, kept while an inspect cuts the draw short, so the rise doesn't pop. */
  private deployT: number | null = 0;
  /** The draw clip deployT runs on. */
  private deployClip: ClipId;
  /** Attack buttons held down, for CS-style repeat. */
  private readonly held: Record<SlashClip, boolean> = { knifeSlashPrimary: false, knifeSlashSecondary: false };
  private buffered: BufferedAttack | null = null;
  /** Slot picked during a released throw's follow-through, drawn when the throw is ready. */
  private queuedSlot: ItemKind | null = null;
  private _loadout: Loadout = {
    knifeAttacks: DEFAULT_LOADOUT.knifeAttacks,
    grenades: { ...DEFAULT_LOADOUT.grenades },
  };

  constructor(opts: ItemControllerOptions = {}) {
    this.lib = opts.library ?? LIBRARY;
    const rng = opts.rng ?? mulberry32(randomSeed());
    this.variants = new VariantPicker(this.lib.variants, rng);
    this.idles = new IdleLooper(this.lib.idles, (clip) => this.lib.length(clip), rng);
    this.deployClip = this.variants.pick(DRAW_CLIP[this._item]);
    this._state = { kind: 'drawing', t: 0, clip: this.deployClip };
  }

  get item(): ItemKind {
    return this._item;
  }

  get state(): Readonly<ItemState> {
    return this._state;
  }

  get loadout(): Readonly<Loadout> {
    return this._loadout;
  }

  /** Knife is always holdable; grenades need at least one in the slot. */
  available(item: ItemKind): boolean {
    return !isGrenade(item) || this._loadout.grenades[item] > 0;
  }

  setLoadout(patch: LoadoutPatch): ItemEvent[] {
    if (patch.knifeAttacks !== undefined) this._loadout.knifeAttacks = patch.knifeAttacks;
    for (const [kind, n] of Object.entries(patch.grenades ?? {}) as [GrenadeKind, number | undefined][]) {
      if (n !== undefined) this._loadout.grenades[kind] = Math.max(0, Math.floor(n));
    }
    // Holding a grenade that was just taken away: put it down.
    if (!this.available(this._item) && this._state.kind !== 'throwing') {
      return this.handle({ type: 'select', item: this.nextAvailable(this._item, 1) });
    }
    return [];
  }

  handle(input: ItemInput): ItemEvent[] {
    const s = this._state;
    switch (input.type) {
      case 'select':
        return this.switchTo(input.item);
      case 'cycle':
        return this.switchTo(this.nextAvailable(this.activeTarget(), input.dir));
      case 'inspect':
        // Ignore a re-press mid-inspect rather than restarting, as CS does.
        // An inspect may cut a draw short; the crossfade carries the hand over.
        if (s.kind === 'idle' || s.kind === 'drawing') this._state = { kind: 'inspecting', t: 0, clip: this.variants.pick(INSPECT_CLIP[this._item]) };
        return [];
      case 'primaryDown':
        this.held.knifeSlashPrimary = true;
        if (this._item === 'knife') return this.pressAttack('knifeSlashPrimary');
        if (this.ready()) this._state = { kind: 'pinPull', t: 0, releaseQueued: false, clip: this.variants.pick('pinPull') };
        return [];
      case 'secondaryDown':
        this.held.knifeSlashSecondary = true;
        return this._item === 'knife' ? this.pressAttack('knifeSlashSecondary') : [];
      case 'primaryUp': {
        // Only the release of a press seen here throws. After releaseButtons
        // (Esc, tab out) a cocked grenade stays held: a menu click's mouseup
        // must not throw it. The next click after re-locking throws.
        const pressed = this.held.knifeSlashPrimary;
        this.held.knifeSlashPrimary = false;
        if (!pressed) return [];
        if (s.kind === 'pinPull') s.releaseQueued = true;
        else if (s.kind === 'cocked') this.startThrow(0);
        return [];
      }
      case 'secondaryUp':
        this.held.knifeSlashSecondary = false;
        return [];
      case 'releaseButtons':
        this.held.knifeSlashPrimary = false;
        this.held.knifeSlashSecondary = false;
        this.buffered = null;
        return [];
    }
  }

  /** A knife attack press: attack now if the gate is open, else buffer it. */
  private pressAttack(action: SlashClip): ItemEvent[] {
    if (!this._loadout.knifeAttacks) return [];
    if (this.ready()) return [this.slash(action, 0)];
    this.buffered = { action, age: 0 };
    return [];
  }

  /**
   * Start a held or buffered knife attack if the gate is open. `over` is how
   * far past the gate this step ended, carried into the new slash; a buffered
   * press counts if it came at most the buffer time before the gate opened.
   */
  private repeatAttack(events: ItemEvent[]): boolean {
    if (this._item !== 'knife' || !this._loadout.knifeAttacks) {
      this.buffered = null;
      return false;
    }
    const over = this.gateOverrun();
    const b = this.buffered;
    if (over === null) {
      if (b && b.age > KNIFE_ATTACK_INPUT.buffer + GATE_EPSILON) this.buffered = null;
      return false;
    }
    const fresh = b !== null && b.age - over <= KNIFE_ATTACK_INPUT.buffer + GATE_EPSILON;
    this.buffered = null;
    const action = this.held.knifeSlashPrimary ? 'knifeSlashPrimary' : this.held.knifeSlashSecondary ? 'knifeSlashSecondary' : fresh && b ? b.action : null;
    if (action === null) return false;
    events.push(this.slash(action, over));
    return true;
  }

  /** How far the rig is lowered for a draw or holster: 1 = out of view, 0 = in place. */
  deploy(): number {
    const s = this._state;
    if (s.kind === 'holstering') return s.from + (1 - s.from) * smoothstep(Math.min(1, s.t / HOLSTER_TIME));
    if (this.deployT !== null) {
      const rise = DEPLOY_RISE[this._item] ?? this.lib.length(this.deployClip);
      return 1 - deployEase(DEPLOY_EASE[this._item], Math.min(1, this.deployT / rise));
    }
    return 0;
  }

  private slash(action: SlashClip, t: number): ItemEvent {
    this._state = { kind: 'slashing', t, clip: this.variants.pick(action), action };
    return { type: 'slash', action };
  }

  private startThrow(t: number): void {
    this._state = { kind: 'throwing', t, released: false, clip: this.variants.pick('throw') };
  }

  private startDraw(t: number): void {
    this.queuedSlot = null;
    this.deployClip = this.variants.pick(DRAW_CLIP[this._item]);
    this._state = { kind: 'drawing', t, clip: this.deployClip };
    this.deployT = t;
  }

  /** Back to idle, `carry` seconds past the clip that just ended, on the item's idle loops if it has any. */
  private toIdle(carry: number): void {
    this._state = { kind: 'idle', loop: this.idles.start(this._item, carry) };
  }

  update(dt: number): ItemEvent[] {
    const s = this._state;
    const events: ItemEvent[] = [];
    if (this.buffered) this.buffered.age += dt;
    if (this.deployT !== null) {
      this.deployT += dt;
      if (this.deployT >= this.lib.length(this.deployClip)) this.deployT = null;
    }
    switch (s.kind) {
      case 'idle':
        if (s.loop) this.idles.advance(this._item, s.loop, dt);
        this.repeatAttack(events);
        break;
      case 'cocked':
        s.t += dt;
        break;
      case 'drawing':
      case 'inspecting':
      case 'slashing': {
        s.t += dt;
        // The gate can open before the clip ends: attack from there.
        if (this.repeatAttack(events)) break;
        const end = this.lib.length(s.clip);
        if (s.t >= end) this.toIdle(s.t - end);
        break;
      }
      case 'holstering':
        s.t += dt;
        // Slack as on the attack gates: three 1/60 s steps sum a hair under 0.05.
        if (s.t >= HOLSTER_TIME - GATE_EPSILON) {
          this._item = s.next;
          this.startDraw(Math.max(0, s.t - HOLSTER_TIME));
          events.push({ type: 'switched', item: s.next });
          this.repeatAttack(events);
        }
        break;
      case 'pinPull': {
        const before = s.t;
        s.t += dt;
        const ready = this.lib.ready(s.clip);
        if (s.releaseQueued && s.t >= ready) {
          // Carry the overshoot only if the gate opened during this step.
          this.startThrow(before < ready ? s.t - ready : 0);
        } else if (s.t >= this.lib.length(s.clip)) {
          this._state = { kind: 'cocked', clip: s.clip, t: s.t - this.lib.length(s.clip) };
        }
        break;
      }
      case 'throwing': {
        s.t += dt;
        const kind = this._item;
        if (!s.released && s.t >= this.lib.flagTime(s.clip, 'release') && isGrenade(kind)) {
          // Commit at release: a switch during the follow-through can't undo it.
          s.released = true;
          this._loadout.grenades[kind] = Math.max(0, this._loadout.grenades[kind] - 1);
          events.push({ type: 'throw', kind });
        }
        const ready = this.lib.ready(s.clip);
        if (s.t >= ready) {
          const queued = this.queuedSlot;
          const next = queued !== null && this.available(queued) ? queued : this.available(kind) ? kind : this.nextAvailable(kind, 1);
          this._item = next;
          this.startDraw(s.t - ready);
          if (next !== kind) events.push({ type: 'switched', item: next });
          this.repeatAttack(events);
        }
        break;
      }
    }
    return events;
  }

  /** Which clip the state is in and how far through, or null for the still idle pose. */
  request(): ClipRequest {
    const s = this._state;
    switch (s.kind) {
      case 'drawing':
      case 'inspecting':
      case 'slashing':
      case 'pinPull':
      case 'throwing':
        return { name: s.clip, t: s.t };
      case 'cocked':
        // `since: 0`: the hold continues the pin pull's layer, it is not a new clip.
        return {
          name: s.clip,
          t: this.lib.length(s.clip),
          since: 0,
          overlay: { name: COCKED_IDLE.clip, t: COCKED_IDLE.phase + s.t, weight: smoothstep(Math.min(1, s.t / COCKED_IDLE.fadeIn)) },
        };
      case 'idle':
        return s.loop ? { name: s.loop.clip, t: s.loop.t, since: s.loop.t } : null;
      case 'holstering':
        return null;
    }
  }

  /** Attacks wait for the draw's and the last slash's ready time; attacking cancels inspect. */
  private ready(): boolean {
    return this.gateOverrun() !== null;
  }

  /** Seconds since the attack gate opened (0 if it opened at an unknown time), or null while it is shut. */
  private gateOverrun(): number | null {
    const s = this._state;
    let over: number;
    switch (s.kind) {
      case 'idle':
        return 0;
      case 'inspecting':
        // An inspect that cut a draw short still waits out the draw's gate.
        if (this.deployT === null) return 0;
        over = this.deployT - this.lib.ready(this.deployClip);
        break;
      case 'drawing':
      case 'slashing':
        over = s.t - this.lib.ready(s.clip);
        break;
      default:
        return null;
    }
    return over >= -GATE_EPSILON ? Math.max(0, over) : null;
  }

  /** The item the player is heading to: mid-holster that is the queued one, after a released throw the queued slot. */
  private activeTarget(): ItemKind {
    const s = this._state;
    if (s.kind === 'holstering') return s.next;
    if (s.kind === 'throwing' && s.released && this.queuedSlot !== null) return this.queuedSlot;
    return this._item;
  }

  private switchTo(item: ItemKind): ItemEvent[] {
    if (!this.available(item) || item === this.activeTarget()) return [];
    const s = this._state;
    // Once released, the throw is committed; the switch waits for the hand
    // and is drawn when the throw is ready (no holster: the hand is down).
    if (s.kind === 'throwing' && s.released) {
      this.queuedSlot = item === this._item ? null : item;
      return [];
    }
    // Switching mid-holster keeps the drop going toward the new target; a
    // switch mid-draw lowers from where the draw had got to.
    this._state =
      s.kind === 'holstering' ? { kind: 'holstering', t: s.t, next: item, from: s.from } : { kind: 'holstering', t: 0, next: item, from: this.deploy() };
    this.deployT = null;
    return [];
  }

  nextAvailable(from: ItemKind, dir: 1 | -1): ItemKind {
    const n = SLOT_ORDER.length;
    let i = SLOT_ORDER.indexOf(from);
    for (let step = 0; step < n; step++) {
      i = (i + dir + n) % n;
      if (this.available(SLOT_ORDER[i])) return SLOT_ORDER[i];
    }
    return 'knife';
  }
}
