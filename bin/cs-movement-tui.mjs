#!/usr/bin/env node
// Runs the TypeScript sources through tsx, so src/ paths (maps, Swift helper) resolve as in the repo.
import { register } from 'tsx/esm/api';

register();
await import('../src/main.ts');
