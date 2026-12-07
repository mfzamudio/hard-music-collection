import { describe, expect, it } from 'vitest';
import {
  formatTrackDuration,
  parseItunesLookupResponse,
  pickBestItunesResult,
  upgradeItunesArtworkUrl,
} from '../src/services/coverArt';
import { sanitizeGoogleClientId } from '../src/services/googleDriveSync';
import {
  parseDurationToMs,
  parseGeminiCoverPayload,
  parseGeminiTracklistPayload,
} from '../src/services/geminiVision';

describe('coverArt matching, tracklist parsing, and artwork upgrade', () => {
  it('upgrades iTunes 100x100bb thumbnail URL to 400x400bb', () => {
    const raw = 'https://is1-ssl.mzstatic.com/image/thumb/Music125/v4/test/100x100bb.jpg';
    expect(upgradeItunesArtworkUrl(raw)).toBe(
      'https://is1-ssl.mzstatic.com/image/thumb/Music125/v4/test/400x400bb.jpg',
    );
  });

  it('picks the closest album match over unrelated compilations', () => {
    const picked = pickBestItunesResult('UB40', 'Labour of Love', [
      {
        artistName: 'Some Tribute Band',
        collectionName: 'Reggae Hits Vol. 1',
        artworkUrl100: 'https://example.com/a/100x100bb.jpg',
        primaryGenreName: 'Reggae',
      },
      {
        collectionId: 723495499,
        artistName: 'UB40',
        collectionName: 'Labour of Love',
        artworkUrl100: 'https://example.com/ub40/100x100bb.jpg',
        primaryGenreName: 'Reggae',
      },
    ]);

    expect(picked).toEqual({
      collectionId: 723495499,
      coverImageUrl: 'https://example.com/ub40/400x400bb.jpg',
      primaryGenre: 'Reggae',
      source: 'itunes',
    });
  });

  it('matches Various Artists soundtrack compilations by album title', () => {
    const picked = pickBestItunesResult('Various', 'Saturday Night Fever (Original Movie Soundtrack)', [
      {
        collectionId: 1440858695,
        artistName: 'Various Artists',
        collectionName: 'Saturday Night Fever (The Original Movie Soundtrack)',
        artworkUrl100: 'https://example.com/snf/100x100bb.jpg',
        primaryGenreName: 'Soundtrack',
      },
    ]);

    expect(picked?.coverImageUrl).toBe('https://example.com/snf/400x400bb.jpg');
    expect(picked?.primaryGenre).toBe('Soundtrack');
  });

  it('parses iTunes UPC lookup response and filters tracks to primary collectionId only', () => {
    const parsed = parseItunesLookupResponse([
      {
        wrapperType: 'collection',
        collectionId: 100,
        artistName: 'UB40',
        collectionName: 'Labour of Love',
        releaseDate: '1983-09-12T07:00:00Z',
        primaryGenreName: 'Reggae',
        artworkUrl100: 'https://example.com/ub40/100x100bb.jpg',
        copyright: '℗ 1983 Virgin Records Ltd.',
      },
      {
        wrapperType: 'track',
        collectionId: 100,
        discNumber: 1,
        trackNumber: 2,
        trackName: 'Keep On Moving',
        trackTimeMillis: 278800,
      },
      {
        wrapperType: 'track',
        collectionId: 100,
        discNumber: 1,
        trackNumber: 1,
        trackName: 'Cherry Oh Baby',
        trackTimeMillis: 198627,
      },
      // Track belonging to a different edition returned under the same UPC must be excluded
      {
        wrapperType: 'track',
        collectionId: 999,
        discNumber: 1,
        trackNumber: 1,
        trackName: 'Bonus Deluxe Duplicate',
        trackTimeMillis: 200000,
      },
    ]);

    expect(parsed?.artist).toBe('UB40');
    expect(parsed?.releaseYear).toBe(1983);
    expect(parsed?.label).toBe('Virgin Records Ltd.');
    expect(parsed?.tracklist).toHaveLength(2);
    expect(parsed?.tracklist[0].title).toBe('Cherry Oh Baby');
    expect(parsed?.tracklist[1].title).toBe('Keep On Moving');
    expect(formatTrackDuration(198627)).toBe('3:19');
    expect(formatTrackDuration(278800)).toBe('4:39');
  });

  it('sanitizes accidental https:// prefix and whitespace from Google OAuth Client ID', () => {
    expect(
      sanitizeGoogleClientId(' https://1019472287209-3utabc.apps.googleusercontent.com/ '),
    ).toBe('1019472287209-3utabc.apps.googleusercontent.com');
  });

  it('penalizes karaoke/tribute knockoffs and rejects unrelated Greatest Hits for self-titled vintage albums', () => {
    const rolling = pickBestItunesResult(
      'The Rolling Stones',
      'Emotional Rescue',
      [
        {
          collectionId: 1,
          artistName: 'Karaoke Tribute Band',
          collectionName: 'Emotional Rescue (Karaoke Tribute)',
          artworkUrl100: 'https://example.com/karaoke/100x100bb.jpg',
          releaseDate: '2015-01-01T00:00:00Z',
        },
        {
          collectionId: 2,
          artistName: 'The Rolling Stones',
          collectionName: 'Emotional Rescue',
          artworkUrl100: 'https://example.com/rs/100x100bb.jpg',
          releaseDate: '1980-06-20T00:00:00Z',
        },
      ],
      1980,
    );
    expect(rolling?.collectionId).toBe(2);

    const julio = pickBestItunesResult(
      'Julio Iglesias',
      'Julio Iglesias',
      [
        {
          collectionId: 3,
          artistName: 'Julio Iglesias',
          collectionName: 'My Life: The Greatest Hits',
          artworkUrl100: 'https://example.com/julio-gh/100x100bb.jpg',
          releaseDate: '1998-01-01T00:00:00Z',
        },
      ],
      1969,
    );
    expect(julio).toBeNull();
  });

  it('parses multi-release Gemini Vision JSON arrays and legacy single objects', () => {
    const multiJson = JSON.stringify({
      items: [
        { artist: 'Green Day', title: "Greatest Hits: God's Favorite Band", format: 'cd', releaseYear: 2017 },
        { artist: 'The Rolling Stones', title: 'Emotional Rescue', format: 'vinyl', releaseYear: 1980 },
        { artist: 'UB40', title: 'Labour of Love', format: 'vinyl', releaseYear: 1983 },
      ],
    });
    const parsedMulti = parseGeminiCoverPayload(multiJson);
    expect(parsedMulti).toHaveLength(3);
    expect(parsedMulti[0].artist).toBe('Green Day');
    expect(parsedMulti[1].releaseYear).toBe(1980);

    const singleLegacy = '```json\n{"artist":"The Doors","title":"The Doors","format":"vinyl"}\n```';
    const parsedSingle = parseGeminiCoverPayload(singleLegacy);
    expect(parsedSingle).toHaveLength(1);
    expect(parsedSingle[0].artist).toBe('The Doors');
  });

  it('parses AI tracklist photo JSON including Side A/B labels and mm:ss durations', () => {
    const raw = JSON.stringify({
      tracks: [
        { side: 'B', trackNumber: 1, title: 'La Vida Sigue Igual', duration: '3:36' },
        { side: 'A', trackNumber: 1, title: 'Yo Canto', duration: '3:20' },
        { side: 'A', trackNumber: 2, title: 'Gwendolyne', duration: null },
      ],
    });
    const tracks = parseGeminiTracklistPayload(raw);
    expect(tracks).toHaveLength(3);
    expect(tracks[0]).toMatchObject({ discNumber: 1, trackNumber: 1, title: 'Yo Canto', durationMs: 200000 });
    expect(tracks[1]).toMatchObject({ discNumber: 1, trackNumber: 2, title: 'Gwendolyne', durationMs: undefined });
    expect(tracks[2]).toMatchObject({ discNumber: 2, trackNumber: 1, title: 'La Vida Sigue Igual', durationMs: 216000 });
    expect(parseDurationToMs('1:02:05')).toBe(3725000);
  });
});
