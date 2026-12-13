import { HULL_STAND_HEIGHT, type LadderVolume, type Vec3 } from '@unsurf/cs-movement';
import { yawToward } from './bot-strafe';
import { LADDER_BOT } from './chasemod.config';
import { flatDist } from './geom';

export type LadderPhase = 'approach' | 'climb' | 'exit' | 'done' | 'abort';
export type LadderDir = 'up' | 'down';

/** One ladder use: climb from the foot to the top ledge, or back down. */
export interface LadderTask {
  readonly ladder: LadderVolume;
  readonly foot: Vec3;
  readonly top: Vec3;
  readonly dir: LadderDir;
  readonly phase: LadderPhase;
  /** Seconds spent in the current phase. */
  readonly timer: number;
  readonly retries: number;
}

export interface LadderSense {
  readonly origin: Vec3;
  readonly onGround: boolean;
  readonly onLadder: boolean;
}

export interface LadderControl {
  readonly yaw: number;
  readonly pitch: number;
  readonly forward: boolean;
  readonly jump: boolean;
}

export function startLadder(ladder: LadderVolume, foot: Vec3, top: Vec3, dir: LadderDir): LadderTask {
  return { ladder, foot, top, dir, phase: 'approach', timer: 0, retries: 0 };
}

const centre = (l: LadderVolume): { x: number; z: number } => ({ x: (l.min.x + l.max.x) / 2, z: (l.min.z + l.max.z) / 2 });

/**
 * Ladder state machine, one tick. Follows the movement library's ladder rules:
 * from the ground the grip needs forward held while looking into the face
 * (against `facing`); once gripped, forward climbs along the 3D view, so
 * looking 45 degrees up while facing the wall is the fastest climb, and facing
 * away while looking down descends. Jump on a ladder pushes off along
 * `facing`, so it is only pressed to leave at the bottom.
 */
export function ladderStep(task: LadderTask, s: LadderSense, dt: number): { task: LadderTask; control: LadderControl } {
  const t = { ...task, timer: task.timer + dt };
  const into = yawToward({ x: -t.ladder.facing.x, z: -t.ladder.facing.z });
  const c = centre(t.ladder);
  const go = (phase: LadderPhase, extra: Partial<LadderTask> = {}): LadderTask => ({ ...t, ...extra, phase, timer: 0 });
  const hold: LadderControl = { yaw: into, pitch: 0, forward: false, jump: false };

  if (t.phase === 'done' || t.phase === 'abort') return { task: t, control: hold };

  if (t.dir === 'up') {
    if (t.phase === 'approach') {
      if (s.onLadder) return ladderStep(go('climb'), s, 0);
      if (t.timer > LADDER_BOT.approachTimeout) return { task: go('abort'), control: hold };
      // Aim at the middle of the face: square on from the foot point, still a grip from an angle.
      const yaw = yawToward({ x: c.x - s.origin.x, z: c.z - s.origin.z });
      const hangs = t.ladder.min.y > s.origin.y + HULL_STAND_HEIGHT;
      const jump = hangs && s.onGround && flatDist(s.origin, c) < LADDER_BOT.hangJumpDist + flatDist(t.foot, c);
      return { task: t, control: { yaw, pitch: 0, forward: true, jump } };
    }
    if (t.phase === 'climb') {
      if (!s.onLadder) {
        if (s.origin.y >= t.ladder.max.y - LADDER_BOT.topSlack) return ladderStep(go('exit'), s, 0);
        if (s.onGround) {
          if (t.retries >= LADDER_BOT.maxRetries) return { task: go('abort'), control: hold };
          return { task: go('approach', { retries: t.retries + 1 }), control: hold };
        }
      }
      if (t.timer > LADDER_BOT.climbTimeout) return { task: go('abort'), control: hold };
      return { task: t, control: { yaw: into, pitch: LADDER_BOT.climbPitch, forward: true, jump: false } };
    }
    // exit: over the lip and onto the ledge behind the ladder.
    if (s.onGround && flatDist(s.origin, t.top) < LADDER_BOT.exitReach) return { task: go('done'), control: hold };
    if (s.onGround && s.origin.y < t.top.y - LADDER_BOT.exitFall) return { task: go('abort'), control: hold };
    if (t.timer > LADDER_BOT.exitTimeout) return { task: go(s.onGround && s.origin.y >= t.top.y - LADDER_BOT.exitFall ? 'done' : 'abort'), control: hold };
    const yaw = s.onLadder ? into : yawToward({ x: t.top.x - s.origin.x, z: t.top.z - s.origin.z });
    return { task: t, control: { yaw, pitch: s.onLadder ? LADDER_BOT.climbPitch : 0, forward: true, jump: false } };
  }

  // Down: walk off the ledge toward the foot point (the hull drops into the
  // volume and grips mid-air), then face out and look down to descend.
  const out = yawToward({ x: t.foot.x - s.origin.x, z: t.foot.z - s.origin.z });
  const nearFoot = s.origin.y - t.foot.y < LADDER_BOT.dismountHeight;
  if (t.phase === 'approach') {
    if (s.onLadder) return ladderStep(go('climb'), s, 0);
    if (s.onGround && nearFoot) return { task: go('done'), control: hold };
    if (t.timer > LADDER_BOT.approachTimeout) return { task: go('abort'), control: hold };
    return { task: t, control: { yaw: out, pitch: -LADDER_BOT.climbPitch, forward: true, jump: false } };
  }
  if (!s.onLadder) {
    if (s.onGround) return { task: go(nearFoot ? 'done' : 'abort'), control: hold };
    return { task: t, control: { yaw: out, pitch: 0, forward: true, jump: false } };
  }
  if (t.timer > LADDER_BOT.climbTimeout) return { task: go('abort'), control: { ...hold, jump: true } };
  // At the bottom the floor stops the descent but the grip holds: push off.
  return { task: t, control: { yaw: out, pitch: -LADDER_BOT.climbPitch, forward: true, jump: nearFoot } };
}
