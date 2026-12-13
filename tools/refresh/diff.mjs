#!/usr/bin/env node
// Write the diff report for the selected patch (tools/refresh/patch.mjs, POE_PATCH) to stdout.
//   - a patch with a `previous` patch: diff_patches.mjs — 1.0.0 against 0.5.0, mod by mod;
//   - 0.5.0, whose predecessor is the 0.5 Java baseline: diff_baseline.mjs — structure only.
//
// Usage: node tools/refresh/diff.mjs > docs/refresh-<patch>-diff.md
import { PATCH_INFO } from './patch.mjs';

await import(PATCH_INFO.previous ? './diff_patches.mjs' : './diff_baseline.mjs');
