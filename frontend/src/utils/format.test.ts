import { describe, expect, it } from 'vitest';

import {
  formatBitRate,
  formatBytes,
  formatChannels,
  formatClock,
  formatDuration,
  formatRelativeTime,
  formatSampleRate,
} from './format';

describe('format utilities', () => {
  it('formats byte sizes', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1_048_576)).toBe('1.0 MB');
    expect(formatBytes(2 * 1024 ** 3, 0)).toBe('2 GB');
  });

  it('formats player clocks', () => {
    expect(formatClock(0)).toBe('0:00');
    expect(formatClock(75.9)).toBe('1:15');
    expect(formatClock(3_725)).toBe('1:02:05');
    expect(formatClock(Number.NaN)).toBe('0:00');
  });

  it('formats human durations', () => {
    expect(formatDuration(null)).toBe('—');
    expect(formatDuration(45_000)).toBe('45s');
    expect(formatDuration(192_000)).toBe('3m 12s');
    expect(formatDuration(3_840_000)).toBe('1h 4m');
  });

  it('formats relative times', () => {
    const now = new Date('2026-01-01T12:00:00Z');

    expect(formatRelativeTime('2026-01-01T11:59:50Z', now)).toBe('just now');
    expect(formatRelativeTime('2026-01-01T11:55:00Z', now)).toBe('5 minutes ago');
    expect(formatRelativeTime('2025-12-31T12:00:00Z', now)).toBe('yesterday');
  });

  it('formats audio properties', () => {
    expect(formatBitRate(128_000)).toBe('128 kbps');
    expect(formatBitRate(2_500_000)).toBe('2.5 Mbps');
    expect(formatSampleRate(44_100)).toBe('44.1 kHz');
    expect(formatSampleRate(16_000)).toBe('16 kHz');
    expect(formatChannels(1)).toBe('Mono');
    expect(formatChannels(6)).toBe('6 channels');
  });
});
