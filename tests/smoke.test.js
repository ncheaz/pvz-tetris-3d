import { describe, it, expect } from 'vitest';
import pkg from '../package.json' with { type: 'json' };

describe('pvz-tetris-3d bootstrap', () => {
  it('declares Three.js and Vite in package manifest', () => {
    expect(pkg.name).toBe('pvz-tetris-3d');
    expect(pkg.dependencies.three).toBeTruthy();
    expect(pkg.devDependencies.vite).toBeTruthy();
  });
});
