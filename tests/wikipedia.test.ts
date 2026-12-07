import { describe, expect, it } from 'vitest';
import { parseWikipediaAlbumHtml } from '../src/services/wikipedia';

describe('parseWikipediaAlbumHtml', () => {
  it('extracts infobox cover, genre, label, and Side one/Side two tracklist tables', () => {
    const html = `
      <table class="infobox vevent">
        <tr><td class="infobox-image"><img src="//thumb.wikimedia.org/wikipedia/en/thumb/3/3b/EmotionalRescue.jpg/250px-EmotionalRescue.jpg?utm_source=en.wikipedia.org" /></td></tr>
        <tr><th colspan="2">Studio album by the Rolling Stones</th></tr>
        <tr><th>Genre</th><td><a href="/wiki/Rock_music">Rock</a>, disco</td></tr>
        <tr><th>Label</th><td><a href="/wiki/Rolling_Stones_Records">Rolling Stones</a></td></tr>
      </table>
      <table class="tracklist">
        <caption>Side one</caption>
        <tbody>
          <tr><th class="tracklist-number-header">No.</th><th>Title</th><th class="tracklist-length-header">Length</th></tr>
          <tr><th>1.</th><td>"<a href="/wiki/Dance">Dance (Pt. 1)</a>"[1]</td><td class="tracklist-length">4:22</td></tr>
          <tr><th>2.</th><td>"Summer Romance"</td><td class="tracklist-length">3:14</td></tr>
          <tr class="tracklist-total-length"><th colspan="2">Total length:</th><td>7:36</td></tr>
        </tbody>
      </table>
      <table class="tracklist">
        <caption>Side two</caption>
        <tbody>
          <tr><th class="tracklist-number-header">No.</th><th>Title</th><th class="tracklist-length-header">Length</th></tr>
          <tr><th>1.</th><td>"Emotional Rescue"</td><td class="tracklist-length">5:39</td></tr>
        </tbody>
      </table>
    `;

    const parsed = parseWikipediaAlbumHtml(html, 'Emotional Rescue', 'en');
    expect(parsed).not.toBeNull();
    expect(parsed?.coverImageUrl).toBe(
      'https://thumb.wikimedia.org/wikipedia/en/thumb/3/3b/EmotionalRescue.jpg/250px-EmotionalRescue.jpg',
    );
    expect(parsed?.primaryGenre).toBe('Rock');
    expect(parsed?.label).toBe('Rolling Stones');
    expect(parsed?.tracklist).toHaveLength(3);
    expect(parsed?.tracklist[0]).toMatchObject({
      discNumber: 1,
      sideLabel: 'Side one',
      trackNumber: 1,
      title: 'Dance (Pt. 1)',
      durationMs: 262000,
    });
    expect(parsed?.tracklist[2]).toMatchObject({
      discNumber: 2,
      sideLabel: 'Side two',
      trackNumber: 1,
      title: 'Emotional Rescue',
      durationMs: 339000,
    });
  });

  it('extracts tracks from fallback <ol> list on Spanish Wikipedia pages', () => {
    const html = `
      <table class="infobox">
        <tr><th colspan="2">Álbum de estudio de Julio Iglesias</th></tr>
        <tr><th>Discográfica</th><td>Columbia</td></tr>
      </table>
      <div class="mw-heading"><h2>Lista de canciones</h2></div>
      <ol>
        <li>La vida sigue igual – 3:36</li>
        <li>Yo canto (3:20)</li>
      </ol>
    `;

    const parsed = parseWikipediaAlbumHtml(html, 'Yo canto', 'es');
    expect(parsed?.label).toBe('Columbia');
    expect(parsed?.tracklist).toHaveLength(2);
    expect(parsed?.tracklist[0]).toMatchObject({ title: 'La vida sigue igual', durationMs: 216000 });
    expect(parsed?.tracklist[1]).toMatchObject({ title: 'Yo canto', durationMs: 200000 });
  });

  it('rejects non-music Wikipedia pages', () => {
    const html = `
      <table class="infobox">
        <tr><td class="infobox-image"><img src="//upload.wikimedia.org/city.jpg" /></td></tr>
        <tr><th>Country</th><td>Colombia</td></tr>
      </table>
      <p>Bogotá is the capital city of Colombia.</p>
    `;
    expect(parseWikipediaAlbumHtml(html, 'Bogotá', 'en')).toBeNull();
  });
});
