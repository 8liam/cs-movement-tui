import { DEFAULT_SETTINGS, PlayerController, World, brushFromAABB, vec3 } from '@unsurf/cs-movement';
import { describe, expect, it } from 'vitest';
import { createSceneRenderer } from '../../src/render/scene-renderer';
import type { Fog, PaintedBrush, RenderScene, ViewCamera } from '../../src/render/render.types';

const SKY = 0x336699;
const FOG: Fog = { color: SKY, near: 10_000, far: 20_000 };
const RED = 0xff2020;
const BLUE = 0x2020ff;
const W = 64;
const H = 48;

function painted(min: [number, number, number], max: [number, number, number], color: number): PaintedBrush {
  return { brush: brushFromAABB(vec3(...min), vec3(...max)), color };
}

function camera(yaw: number, pitch = 0): ViewCamera {
  return { position: { x: 0, y: 64, z: 0 }, yaw, pitch, fov: 90 };
}

function channels(c: number): { r: number; g: number; b: number } {
  return { r: (c >> 16) & 0xff, g: (c >> 8) & 0xff, b: c & 0xff };
}

describe('scene renderer', () => {
  it('draws a box in front at the centre and sky at the corners', () => {
    const renderer = createSceneRenderer();
    renderer.resize(W, H);
    const world = renderer.prepareWorld([painted([-32, 32, -232], [32, 96, -168], RED)]);
    expect(world.triangleCount).toBe(12);
    const scene: RenderScene = { world, boxes: [], sky: SKY, fog: FOG };
    const fb = renderer.render(camera(0), scene);
    const centre = (H / 2) * W + W / 2;
    expect(fb.depth[centre]).toBeGreaterThan(160);
    expect(fb.depth[centre]).toBeLessThan(180);
    expect(fb.color[centre]).not.toBe(SKY);
    for (const i of [0, W - 1, (H - 1) * W, H * W - 1]) {
      expect(fb.depth[i]).toBe(Infinity);
      expect(fb.color[i]).toBe(SKY);
    }
  });

  it('looks where PlayerController walks: yaw 0 sees the -Z wall, yaw 90 the -X wall', () => {
    // Walk a player forward at each yaw and record which way it went.
    const walked = (yaw: number): { x: number; z: number } => {
      const physics = new World();
      physics.solids = [brushFromAABB(vec3(-4096, -64, -4096), vec3(4096, 0, 4096))];
      const player = new PlayerController(physics, { ...DEFAULT_SETTINGS }, vec3(0, 0, 0));
      player.yaw = yaw;
      player.input.forward = true;
      for (let i = 0; i < 32; i++) player.tick(1 / 64);
      return { x: player.origin.x, z: player.origin.z };
    };
    const at0 = walked(0);
    const at90 = walked(90);
    expect(at0.z).toBeLessThan(-10);
    expect(Math.abs(at0.x)).toBeLessThan(1);
    expect(at90.x).toBeLessThan(-10);
    expect(Math.abs(at90.z)).toBeLessThan(1);

    const renderer = createSceneRenderer();
    renderer.resize(W, H);
    const world = renderer.prepareWorld([
      painted([-64, 0, -320], [64, 128, -300], RED), // -Z
      painted([-320, 0, -64], [-300, 128, 64], BLUE), // -X
    ]);
    const scene: RenderScene = { world, boxes: [], sky: SKY, fog: FOG };
    const centre = (H / 2) * W + W / 2;
    const c0 = channels(renderer.render(camera(0), scene).color[centre] ?? 0);
    expect(c0.r).toBeGreaterThan(c0.b);
    const c90 = channels(renderer.render(camera(90), scene).color[centre] ?? 0);
    expect(c90.b).toBeGreaterThan(c90.r);
  });

  it('positive pitch looks up', () => {
    const renderer = createSceneRenderer();
    renderer.resize(W, H);
    const world = renderer.prepareWorld([painted([-64, 300, -64], [64, 320, 64], RED)]);
    const scene: RenderScene = { world, boxes: [], sky: SKY, fog: FOG };
    const centre = (H / 2) * W + W / 2;
    expect(renderer.render(camera(0, 89), scene).depth[centre]).toBeLessThan(Infinity);
    expect(renderer.render(camera(0, -89), scene).depth[centre]).toBe(Infinity);
  });

  it('drops faces shared between touching brushes', () => {
    const renderer = createSceneRenderer();
    const world = renderer.prepareWorld([painted([0, 0, 0], [64, 64, 64], RED), painted([64, 0, 0], [128, 64, 64], RED)]);
    expect(world.triangleCount).toBe(20);
  });

  it('draws dynamic boxes and clips geometry crossing the near plane', () => {
    const renderer = createSceneRenderer();
    renderer.resize(W, H);
    const world = renderer.prepareWorld([painted([-4096, -64, -4096], [4096, 0, 4096], RED)]);
    const scene: RenderScene = {
      world,
      boxes: [{ min: { x: -16, y: 32, z: -116 }, max: { x: 16, y: 96, z: -84 }, color: BLUE }],
      sky: SKY,
      fog: FOG,
    };
    const fb = renderer.render(camera(0), scene);
    const centre = (H / 2) * W + W / 2;
    const c = channels(fb.color[centre] ?? 0);
    expect(c.b).toBeGreaterThan(c.r);
    // The floor runs under the camera, so it is near-clipped yet fills the bottom row.
    expect(fb.depth[(H - 1) * W + 2]).toBeLessThan(Infinity);
    expect(fb.depth[2]).toBe(Infinity);
  });
});
