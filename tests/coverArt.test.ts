import { describe, expect, it } from 'vitest';
import {
  formatTrackDuration,
  parseItunesLookupResponse,
  pickBestItunesResult,
  upgradeItunesArtworkUrl,
} from '../src/services/coverArt';
import { sanitizeGoogleClientId } from '../src/services/googleDriveSync';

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
});
