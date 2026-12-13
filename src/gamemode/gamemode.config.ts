// HNS chasemod constants. Source units (1u = 0.0254 m), y-up, seconds.
// Sources: "user" = the user's rule set, "Roblox" = /Users/bossman/Desktop/sourceshot
// GameConfig.luau, "ceLoFaN" = hidenseek-csgo hidenseek.sp, "CS 1.6" = ReGameDLL.
// Full citations in research-hns-rules.md and src/gamemode/README.md.

export const TEAMS = ['t', 'ct'] as const;

export const PHASES = ['waiting', 'freeze', 'active', 'roundEnd'] as const;

export const GRENADE_KINDS = ['flash', 'decoy'] as const;

export const KNIFE_ATTACKS = ['primary', 'secondary'] as const;

export const ROUND_CONFIG = {
  /** Roblox GameConfig.luau:57, ShookEagle hns_min_players 2. */
  minPlayers: 2,
  /** user rule; ceLoFaN, Exolent, Franc1sco all use 10 s. */
  ctFreezeTime: 10,
  /** user rule; Roblox GameConfig.luau:14. */
  roundTime: 90,
  /** Roblox GameConfig.luau:16. */
  roundEndTime: 5,
  /** user rule; ceLoFaN hns_maximum_win_streak, ipsvn maxTerroristWinStreak. */
  tWinStreakSwap: 5,
  /** user rule; every plugin swaps on CT win. */
  swapOnCtWin: true,
  /** Team sizes may differ by at most this much after a rebalance. Roblox TeamBalancer.luau:83-94. */
  maxTeamDiff: 1,
} as const;

export const PLAYER_CONFIG = {
  /** Roblox GameConfig.luau:19, engine default. */
  maxHp: 100,
  /** @unsurf/cs-movement standing hull is 72u tall; centre sits 36u above the origin. */
  hullCentreHeight: 36,
} as const;

export const LOADOUT = {
  /** user rule; Roblox GameConfig.luau:33-34, ceLoFaN. */
  t: { flash: 2, decoy: 1 },
  ct: { flash: 0, decoy: 0 },
} as const satisfies Record<(typeof TEAMS)[number], Record<(typeof GRENADE_KINDS)[number], number>>;

export const KNIFE_CONFIG = {
  /** user rule; Roblox GameConfig.luau:20. Two hits from 100 HP. */
  damage: 55,
  /** user rule; Roblox GameConfig.luau:23-24. Charged on every swing, hit or miss. */
  cooldown: { primary: 0.4, secondary: 1.0 },
  /** Roblox KNIFE_RANGE 6 + RANGE_SLACK 4 studs = 144u, origin to origin (HealthManager.luau:40,109). */
  maxRange: 144,
  /** user rule: a T who survives a stab cannot be stabbed again for this long. ipsvn ChaseMod uses 2 s. */
  hitImmunity: 3.5,
  /**
   * Seconds early a viewmodel-paced swing may pass the cooldown. A held or buffered
   * attack fires exactly on the clip gate, which equals the cooldown, but the swing
   * reaches the rules on a later frame and then a later 64 Hz step, so the gap
   * between steps can come in short by up to a frame plus a step (1/60 + 1/64 s).
   */
  viewmodelSlack: 0.05,
} as const;

export const THROW_CONFIG = {
  /** CS 1.6 wpn_flashbang.cpp:183-196 caps throw speed at 750 u/s. */
  speed: 750,
  /** CS 1.6 and Roblox GameConfig.luau:43: aim 10 degrees above the view. */
  pitchBiasDeg: 10,
  /** CS 1.6 adds the thrower's velocity; Roblox did not. */
  inheritVelocity: true,
  /** user rule (MUST fix): ceLoFaN hidenseek.sp:1515-1519 blocks throws until CTs are released. */
  allowDuringFreeze: false,
} as const;

export const GRENADE_PHYSICS = {
  /** Roblox GameConfig.luau:47 (unverified against CS). */
  gravity: 800,
  /** Roblox GameConfig.luau:48: velocity kept after a bounce (unverified against CS). */
  restitution: 0.45,
  /** Roblox GameConfig.luau:49: 4 studs/s. */
  restSpeed: 57.6,
  /** Roblox GrenadeServer.luau:108: only a floor this flat can hold a resting grenade. */
  restMinNormalY: 0.7,
  /** Push off a surface after a hit so the next trace does not start inside it. */
  surfaceEpsilon: 0.03125,
  /** Max trace/bounce iterations inside one step. */
  maxBouncesPerStep: 4,
} as const;

export const FLASH_CONFIG = {
  /** CS 1.6 wpn_flashbang.cpp:199. Roblox used 1.6 s (unverified CS:GO claim). */
  fuse: 1.5,
  /** CS 1.6 combat.cpp:56,67. Roblox used 5760u with no falloff. */
  radius: 1500,
  /** CS 1.6 combat.cpp:101, Roblox GrenadeServer.luau:138-141. */
  requireLos: true,
  /** Facing (dot >= 0): full white. Roblox GameConfig.luau:36 hold, report section 3 fade. */
  facing: { intensity: 1, hold: 2.5, fade: 3.0 },
  /**
   * Back turned. Roblox GameConfig.luau:37 hold and intensity. Fade keeps the CS 1.6
   * away/facing fade ratio (1.75 / 3, combat.cpp:135-146) applied to the 3 s facing fade.
   */
  away: { intensity: 0.5, hold: 0.8, fade: 1.75 },
} as const;

export const DECOY_CONFIG = {
  /** Roblox GameConfig.luau:41: detonates this long after coming to rest. */
  fuseAfterRest: 1.5,
  /**
   * Not from any source: a decoy that never rests (thrown into a pit) detonates at this
   * age so it cannot live forever.
   */
  maxLifetime: 6,
  /** user rule; ceLoFaN 175u, Roblox 172.8u. Inclusive: distance <= radius freezes. */
  radius: 175,
  /** user rule; ceLoFaN and Roblox GameConfig.luau:40. Re-freeze resets, never stacks. */
  freezeTime: 3,
  /** user rule: no line of sight check (Roblox, ceLoFaN, ipsvn, lhunter3). */
  requireLos: false,
} as const;
