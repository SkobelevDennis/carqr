import { describe, expect, it } from 'vitest';
import { parseDurationToSeconds } from '../lib/duration.js';

describe('parseDurationToSeconds', () => {
  it('переводит секунды, минуты, часы и дни', () => {
    expect(parseDurationToSeconds('60s')).toBe(60);
    expect(parseDurationToSeconds('30m')).toBe(30 * 60);
    expect(parseDurationToSeconds('12h')).toBe(12 * 3600);
    expect(parseDurationToSeconds('7d')).toBe(7 * 86400);
  });

  it('отклоняет некорректные значения и ноль', () => {
    expect(() => parseDurationToSeconds('7')).toThrow();
    expect(() => parseDurationToSeconds('7w')).toThrow();
    expect(() => parseDurationToSeconds('abc')).toThrow();
    expect(() => parseDurationToSeconds('0d')).toThrow();
    expect(() => parseDurationToSeconds('')).toThrow();
  });
});
