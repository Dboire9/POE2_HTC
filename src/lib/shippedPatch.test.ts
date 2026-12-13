import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SHIPPED_PATCH, SHIPPED_PATCH_DIR } from '../../packages/engine/src/loadPatch.ts';

// The patch the site ships is named ONCE, in data/shipped-patch.json. Every other place that needs it reads it
// from there; this file holds the ones that cannot (a tsconfig path, a workflow) to the same answer, so a
// patch bump is one edit and a missed place fails here rather than shipping the old data or an empty price
// sheet. Exact-value tests do not use it: they read the frozen data/patches/0.5.0.

const ROOT = join(import.meta.dirname, '..', '..');
const read = (rel: string): string => readFileSync(join(ROOT, rel), 'utf8');

describe('the one place that names the shipped patch', () => {
  it('is data/shipped-patch.json, and the folder it names holds the whole patch', () => {
    expect(JSON.parse(read('data/shipped-patch.json')).patch).toBe(SHIPPED_PATCH);
    expect(SHIPPED_PATCH_DIR).toBe(join(ROOT, 'data', 'patches', SHIPPED_PATCH));
    for (const f of ['mods.json', 'base_items.json', 'prices.json', 'essences.json']) {
      expect(existsSync(join(SHIPPED_PATCH_DIR, f)), f).toBe(true);
    }
    // The files agree with the folder: a sheet copied from another patch and not relabelled would price the wrong game.
    for (const f of ['mods.json', 'base_items.json', 'prices.json']) {
      expect(JSON.parse(readFileSync(join(SHIPPED_PATCH_DIR, f), 'utf8')).patch, f).toBe(SHIPPED_PATCH);
    }
  });

  it('is what tsc and tsx resolve `@shipped/*` to (tsconfig cannot read the file, so this holds it)', () => {
    expect(read('tsconfig.json')).toContain(`"@shipped/*": ["./data/patches/${SHIPPED_PATCH}/*"]`);
  });

  it('is what Vite and Vitest alias `@shipped` to, by reading the file rather than spelling a version', () => {
    for (const f of ['vite.config.ts', 'vitest.config.ts']) {
      expect(read(f), f).toContain('shipped-patch.json');
      expect(read(f), f).not.toMatch(/data\/patches\/\d/);
      expect(read(f), f).not.toMatch(/['"]\d+\.\d+\.\d+['"]/); // no spelled-out version, however the path is assembled
    }
    // The app fetches through the alias, never a path with a version in it.
    const engine = read('src/lib/engine.ts');
    expect(engine).toMatch(/from '@shipped\/mods\.json\?url'/);
    expect(engine).not.toMatch(/data\/patches\/\d/);
  });

  it('is what the price bot and the streamer job default to, and the workflow reads', () => {
    for (const f of ['tools/refresh/prices.mjs', 'tools/streamers/fetch.mjs']) {
      expect(read(f), f).toContain('shipped-patch.json');
      expect(read(f), f).not.toMatch(/arg\('patch', '\d/);
    }
    const workflow = read('.github/workflows/refresh-prices.yml');
    expect(workflow).toContain('shipped-patch.json');
    expect(workflow).not.toMatch(/data\/patches\/\d/);
  });
});
