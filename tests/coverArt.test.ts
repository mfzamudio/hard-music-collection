import { describe, expect, it } from 'vitest';
import { pickBestItunesResult, upgradeItunesArtworkUrl } from '../src/services/coverArt';
import { sanitizeGoogleClientId } from '../src/services/googleDriveSync';

describe('coverArt matching and artwork upgrade', () => {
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
        artistName: 'UB40',
        collectionName: 'Labour of Love',
        artworkUrl100: 'https://example.com/ub40/100x100bb.jpg',
        primaryGenreName: 'Reggae',
      },
    ]);

    expect(picked).toEqual({
      coverImageUrl: 'https://example.com/ub40/400x400bb.jpg',
      primaryGenre: 'Reggae',
      source: 'itunes',
    });
  });

  it('matches Various Artists soundtrack compilations by album title', () => {
    const picked = pickBestItunesResult('Various', 'Saturday Night Fever (Original Movie Soundtrack)', [
      {
        artistName: 'Various Artists',
        collectionName: 'Saturday Night Fever (The Original Movie Soundtrack)',
        artworkUrl100: 'https://example.com/snf/100x100bb.jpg',
        primaryGenreName: 'Soundtrack',
      },
    ]);

    expect(picked?.coverImageUrl).toBe('https://example.com/snf/400x400bb.jpg');
    expect(picked?.primaryGenre).toBe('Soundtrack');
  });

  it('sanitizes accidental https:// prefix and whitespace from Google OAuth Client ID', () => {
    expect(
      sanitizeGoogleClientId(' https://1019472287209-3utabc.apps.googleusercontent.com/ '),
    ).toBe('1019472287209-3utabc.apps.googleusercontent.com');
  });
});
