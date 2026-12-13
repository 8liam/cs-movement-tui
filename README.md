# cs-movement-tui

A terminal port of the HNS movement sandbox. Source-engine movement
(bhop, surf, air strafe, ladders) from [`@unsurf/cs-movement`](https://github.com/unsurf/cs-movement),
a software 3D renderer drawing half-block pixels, and the offline chasemod
match with bots.

Work in progress.

```bash
npm install
npm start
npm test
```

Needs Node 24+ and a truecolor terminal. A terminal with the kitty keyboard
protocol (Ghostty, kitty, WezTerm, iTerm2) reports key releases, so held keys
move smoothly.
