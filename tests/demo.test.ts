import { describe, expect, it } from 'vitest';
import { parseDemoScenario } from '../src/core/demo.ts';

describe('?demo=<scenario>', () => {
  it('maps link names to scenarios', () => {
    expect(parseDemoScenario('cancelled')).toBe('CANCELLED_FIRST');
    expect(parseDemoScenario('too-tight')).toBe('TOO_TIGHT');
    expect(parseDemoScenario('BUS')).toBe('BUS');
    expect(parseDemoScenario('')).toBeNull(); // plain ?demo
    expect(parseDemoScenario('nonsense')).toBeNull();
  });
});
