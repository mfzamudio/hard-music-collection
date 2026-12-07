import { describe, expect, it } from 'vitest';
import { cleanSongTitleForLyrics, formatTrackGroupLabel } from '../src/services/lyrics';

describe('lyrics helpers and vinyl side labeling', () => {
  it('strips remaster and version suffixes cleanly for lyrics lookup', () => {
    expect(cleanSongTitleForLyrics('Emotional Rescue (Remastered 2009)')).toBe('Emotional Rescue');
    expect(cleanSongTitleForLyrics('Red Red Wine - Single Version')).toBe('Red Red Wine');
    expect(cleanSongTitleForLyrics('Dance (Pt. 1)')).toBe('Dance (Pt. 1)');
  });

  it('formats single Vinyl LP sides as Side A / Side B (and Lado A / Lado B in Spanish)', () => {
    expect(
      formatTrackGroupLabel(1, {
        format: 'vinyl',
        totalGroups: 2,
        subFormat: 'LP (12")',
        explicitLabel: 'Side one',
        lang: 'en',
      }),
    ).toBe('Side A');

    expect(
      formatTrackGroupLabel(2, {
        format: 'vinyl',
        totalGroups: 2,
        subFormat: 'LP (12")',
        explicitLabel: 'Side two',
        lang: 'en',
      }),
    ).toBe('Side B');

    expect(
      formatTrackGroupLabel(2, {
        format: 'vinyl',
        totalGroups: 2,
        subFormat: 'LP (12")',
        lang: 'es',
      }),
    ).toBe('Lado B');
  });

  it('formats multi-disc Vinyl (2xLP / 4 sides) as Side 1, Side 2, Side 3, Side 4', () => {
    const labelsEn = [1, 2, 3, 4].map((n) =>
      formatTrackGroupLabel(n, {
        format: 'vinyl',
        totalGroups: 4,
        subFormat: '2xLP',
        lang: 'en',
      }),
    );
    expect(labelsEn).toEqual(['Side 1', 'Side 2', 'Side 3', 'Side 4']);

    expect(
      formatTrackGroupLabel(3, {
        format: 'vinyl',
        totalGroups: 4,
        explicitLabel: 'Side three',
        lang: 'es',
      }),
    ).toBe('Lado 3');
  });

  it('formats multi-disc CDs as Disc 1 / Disc 2 (Disco 1 / Disco 2 in Spanish)', () => {
    expect(
      formatTrackGroupLabel(2, {
        format: 'cd',
        totalGroups: 2,
        lang: 'en',
      }),
    ).toBe('Disc 2');
    expect(
      formatTrackGroupLabel(2, {
        format: 'cd',
        totalGroups: 2,
        lang: 'es',
      }),
    ).toBe('Disco 2');
  });
});
