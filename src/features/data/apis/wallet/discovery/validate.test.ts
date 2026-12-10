import type { MockInstance } from 'vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import browserWalletIcon from '../../../../../images/wallets/browser-wallet.svg';
import { isEip1193Provider, validateAnnouncement } from './validate.ts';

describe('isEip1193Provider', () => {
  const noop = () => undefined;

  it('accepts an object with request and on functions', () => {
    expect(isEip1193Provider({ request: noop, on: noop })).toBe(true);
  });

  it.each([
    ['undefined', undefined],
    ['null', null],
    ['a string', 'provider'],
    ['a function', Object.assign(noop, { request: noop, on: noop })],
    ['an object without request', { on: noop }],
    ['an object without on', { request: noop }],
    ['an object with a non-function request', { request: 'x', on: noop }],
  ])('rejects %s', (_, value) => {
    expect(isEip1193Provider(value)).toBe(false);
  });
});

describe('validateAnnouncement', () => {
  const noop = () => undefined;
  const UUID = '350670db-19fa-4704-a166-e52e178b59d2';
  const RDNS = 'io.metamask';
  const MAX_ICON_BYTES = 65536;
  const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  const JPEG_MAGIC = [0xff, 0xd8, 0xff];

  const ascii = (text: string) => Array.from(text, char => char.charCodeAt(0));
  const toBase64 = (bytes: ArrayLike<number>) => {
    let binary = '';
    for (let i = 0; i < bytes.length; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary);
  };
  const padded = (bytes: number[], length: number) => {
    const out = new Uint8Array(length);
    out.set(bytes);
    return out;
  };
  const raster = (type: string, bytes: ArrayLike<number>) =>
    `data:image/${type};base64,${toBase64(bytes)}`;
  const svg = (body: string) => `<svg xmlns="http://www.w3.org/2000/svg">${body}</svg>`;
  const svgBase64 = (text: string) => `data:image/svg+xml;base64,${btoa(text)}`;
  const svgEncoded = (text: string, params: string = '') =>
    `data:image/svg+xml${params},${encodeURIComponent(text)}`;
  const svgWithComment = (comment: string) => svg(`<!--${comment}-->`);
  const svgOfBytes = (length: number) =>
    svgWithComment('a'.repeat(length - svgWithComment('').length));

  const PNG_BYTES = [...PNG_MAGIC, 0x00, 0x00, 0x00, 0x0d, ...ascii('IHDR')];
  const PNG_ICON = raster('png', PNG_BYTES);
  const SIMPLE_SVG = svg('<rect width="32" height="32" fill="#000"/>');

  const makeProvider = () => ({ request: noop, on: noop });
  const makeDetail = (info: Record<string, unknown> = {}) => ({
    info: { uuid: UUID, name: 'MetaMask', icon: PNG_ICON, rdns: RDNS, ...info },
    provider: makeProvider(),
  });
  const iconOf = (icon: unknown) => validateAnnouncement(makeDetail({ icon }))?.wallet.icon;

  let warn: MockInstance<typeof console.warn>;

  beforeEach(() => {
    warn = vi.spyOn(console, 'warn').mockImplementation(noop);
  });

  afterEach(() => {
    warn.mockRestore();
  });

  it('returns the uuid and the wallet for a valid announcement', () => {
    const provider = makeProvider();
    const result = validateAnnouncement({ ...makeDetail(), provider });

    expect(result).toEqual({
      uuid: UUID,
      wallet: {
        id: 'eip6963:io.metamask',
        name: 'MetaMask',
        icon: PNG_ICON,
        rdns: 'io.metamask',
        provider,
        source: 'eip6963',
      },
    });
    expect(result?.wallet.provider).toBe(provider);
  });

  it.each([
    ['a lowercase uuid', UUID],
    ['an uppercase uuid', UUID.toUpperCase()],
  ])('returns %s as given', (_, uuid) => {
    expect(validateAnnouncement(makeDetail({ uuid }))?.uuid).toBe(uuid);
  });

  it.each([
    ['an uppercase uuid', makeDetail({ uuid: UUID.toUpperCase() })],
    ['an rdns of exactly 255 characters', makeDetail({ rdns: `${'a'.repeat(251)}.com` })],
    ['an rdns with digits and hyphens', makeDetail({ rdns: 'com.crypto-2.wallet' })],
  ])('accepts %s', (_, detail) => {
    expect(validateAnnouncement(detail)).toBeDefined();
  });

  it.each<[string, unknown]>([
    ['undefined', undefined],
    ['null', null],
    ['a string', 'announcement'],
    ['missing info', { provider: makeProvider() }],
    ['null info', { info: null, provider: makeProvider() }],
    ['a non-hex uuid', makeDetail({ uuid: '350670dg-19fa-4704-a166-e52e178b59d2' })],
    ['a wrongly grouped uuid', makeDetail({ uuid: '350670d-b19fa-4704-a166-e52e178b59d2' })],
    ['a non-string uuid', makeDetail({ uuid: 350670 })],
    ['an uppercase rdns', makeDetail({ rdns: 'io.MetaMask' })],
    ['a single-label rdns', makeDetail({ rdns: 'metamask' })],
    ['an rdns with bad characters', makeDetail({ rdns: 'io.meta_mask' })],
    ['an rdns with an empty label', makeDetail({ rdns: 'io..metamask' })],
    ['an rdns over 255 characters', makeDetail({ rdns: `${'a'.repeat(252)}.com` })],
    ['a non-string rdns', makeDetail({ rdns: 42 })],
    ['a non-string name', makeDetail({ name: 42 })],
    ['an empty name', makeDetail({ name: '' })],
    ['a whitespace-only name', makeDetail({ name: ' \t\n ' })],
    ['a name of only control characters', makeDetail({ name: '\u0000\u0007\u001b\u007f' })],
    ['a name of 65 code points after sanitising', makeDetail({ name: `\u0000${'a'.repeat(65)}` })],
    ['a missing provider', { ...makeDetail(), provider: undefined }],
    ['a provider without request', { ...makeDetail(), provider: { on: noop } }],
    ['a provider without on', { ...makeDetail(), provider: { request: noop } }],
  ])('drops an announcement with %s', (_, detail) => {
    expect(validateAnnouncement(detail)).toBeUndefined();
  });

  it.each([
    ['Meta\u0000Mask\u0007', 'MetaMask'],
    ['  MetaMask \n', 'MetaMask'],
    ['\u001bMeta Mask\u007f', 'Meta Mask'],
    ['a'.repeat(64), 'a'.repeat(64)],
    [`\u0000${'\u{1F98A}'.repeat(64)}`, '\u{1F98A}'.repeat(64)],
  ])('sanitises the name %j to %j', (name, expected) => {
    expect(validateAnnouncement(makeDetail({ name }))?.wallet.name).toBe(expected);
  });

  describe('raster icons', () => {
    it.each<[string, unknown]>([
      ['a non-string icon', 42],
      ['a missing icon', undefined],
      ['a non-data URI', 'icon.png'],
      ['an http URL', 'http://example.com/icon.png'],
      ['an https URL', 'https://example.com/icon.png'],
      ['a text/html data URI', 'data:text/html,<script>alert(1)</script>'],
      ['a bmp data URI', raster('bmp', ascii('BM'))],
      ['an uppercase type', PNG_ICON.replace('image/png', 'image/PNG')],
      ['an uppercase scheme', PNG_ICON.replace('data:', 'DATA:')],
      ['base64 with a bad character', 'data:image/png;base64,iVBO*w0KGgo='],
      ['base64 with a bad length', 'data:image/png;base64,iVBORw0KGgo'],
      ['base64 with misplaced padding', 'data:image/png;base64,iVBO=w0KGgo='],
      ['base64 with too much padding', 'data:image/png;base64,iVBORw0KG==='],
      ['a png over 64 KiB', raster('png', padded(PNG_MAGIC, MAX_ICON_BYTES + 1))],
      ['png bytes declared as jpeg', raster('jpeg', PNG_BYTES)],
      ['random bytes declared as png', raster('png', [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])],
      ['an unknown gif version', raster('gif', [...ascii('GIF88a'), 1, 0, 1, 0])],
      [
        'riff bytes without webp declared as webp',
        raster('webp', [...ascii('RIFF'), 0x24, 0, 0, 0, ...ascii('WAVEfmt ')]),
      ],
    ])('replaces %s with the placeholder', (_, icon) => {
      expect(iconOf(icon)).toBe(browserWalletIcon);
    });

    it.each([
      ['png', PNG_ICON],
      ['jpeg', raster('jpeg', [...JPEG_MAGIC, 0xe0, 0x00, 0x10, ...ascii('JFIF')])],
      ['gif87a', raster('gif', [...ascii('GIF87a'), 1, 0, 1, 0])],
      ['gif89a', raster('gif', [...ascii('GIF89a'), 1, 0, 1, 0])],
      ['webp', raster('webp', [...ascii('RIFF'), 0x24, 0, 0, 0, ...ascii('WEBPVP8 ')])],
      ['png of exactly 64 KiB', raster('png', padded(PNG_MAGIC, MAX_ICON_BYTES))],
    ])('keeps a %s icon', (_, icon) => {
      expect(iconOf(icon)).toBe(icon);
    });
  });

  describe('svg icons', () => {
    it.each([
      ['invalid percent-encoding', 'data:image/svg+xml,%E0%A4%A'],
      ['an unsupported charset', svgEncoded(SIMPLE_SVG, ';charset=utf-16')],
      ['a base64 payload over 64 KiB', svgBase64(svgOfBytes(MAX_ICON_BYTES + 1))],
      ['a percent-encoded payload over 64 KiB', svgEncoded(svgOfBytes(MAX_ICON_BYTES + 1))],
      [
        'a percent-encoded payload over 64 KiB in UTF-8 bytes',
        svgEncoded(svgWithComment('é'.repeat(MAX_ICON_BYTES / 2))),
      ],
    ])('replaces %s with the placeholder', (_, icon) => {
      expect(iconOf(icon)).toBe(browserWalletIcon);
    });

    const rejected: [string, string][] = [
      ['<script>', svg('<script>alert(1)</script>')],
      ['<SCRIPT>', svg('<SCRIPT>alert(1)</SCRIPT>')],
      ['onload=', svg('<rect onload="alert(1)"/>')],
      ['ONLOAD =', svg('<rect ONLOAD ="alert(1)"/>')],
      ['<svg/onload=...>', '<svg/onload=alert(1)>'],
      ['<foreignObject>', svg('<foreignObject><div/></foreignObject>')],
      ['<iframe>', svg('<iframe/>')],
      ['<object>', svg('<object/>')],
      ['<embed>', svg('<embed/>')],
      ['@import', svg('<style>@import "https://evil.example/a.css";</style>')],
      ['javascript:', svg('<set attributeName="href" to="javascript:alert(1)"/>')],
      ['an external href', svg('<image href="https://evil.example/a.png"/>')],
      ['an external xlink:href', svg('<image xlink:href="https://evil.example/a.png"/>')],
      ['an external src', svg('<image src="https://evil.example/a.png"/>')],
      ['a single-quoted external href', svg("<image href='https://evil.example/a.png'/>")],
      ['an unquoted external href', svg('<image href=https://evil.example/a.png />')],
      ['a protocol-relative href', svg('<image href="//evil.example/a.png"/>')],
      ['a relative href', svg('<image href="a.png"/>')],
      ['an entity-encoded href', svg('<image href="&#104;ttps://evil.example/a.png"/>')],
      ['url(https://...)', svg('<rect fill="url(https://evil.example/a.svg#p)"/>')],
      ["url('//x')", svg("<style>rect{fill:url('//x')}</style><rect/>")],
      ['a nested svg data URI', svg('<image href="data:image/svg+xml;base64,PHN2Zy8+"/>')],
    ];

    describe.each([
      ['base64', svgBase64],
      ['percent-encoded', svgEncoded],
    ])('%s', (_, encode) => {
      it.each(rejected)('replaces an svg containing %s with the placeholder', (_, text) => {
        expect(iconOf(encode(text))).toBe(browserWalletIcon);
      });
    });

    const cryptoComSvg =
      '<svg width="32" height="32" viewBox="0 0 32 32" fill="none" ' +
      'xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">' +
      '<rect width="32" height="32" fill="url(#pattern0)"/>' +
      '<defs><pattern id="pattern0" patternContentUnits="objectBoundingBox" width="1" height="1">' +
      '<use xlink:href="#image0" transform="scale(0.0078125)"/></pattern>' +
      `<image id="image0" width="128" height="128" xlink:href="data:image/png;base64,${toBase64(PNG_BYTES)}"/>` +
      '</defs></svg>';

    it.each([
      ['base64', svgBase64(SIMPLE_SVG)],
      ['percent-encoded', svgEncoded(SIMPLE_SVG)],
      ['percent-encoded with charset=utf-8', svgEncoded(SIMPLE_SVG, ';charset=utf-8')],
      ['percent-encoded with utf8', svgEncoded(SIMPLE_SVG, ';utf8')],
      [
        'containing <style>',
        svgEncoded(svg('<style>.a{fill:#000}</style><rect class="a" width="1" height="1"/>')),
      ],
      [
        'with url(#grad) and fill="url(#a)"',
        svgEncoded(
          svg(
            '<defs><linearGradient id="grad"/><linearGradient id="a"/></defs>' +
              '<style>.b{fill:url(#grad)}</style><rect class="b"/><rect fill="url(#a)"/>'
          )
        ),
      ],
      ['with a quoted, padded url fragment', svgEncoded(svg(`<rect style="fill:url( '#a' )"/>`))],
      ['with fragment hrefs', svgBase64(svg(`<use href="#a"/><use xlink:href='#b'/>`))],
      ['with an embedded raster', svgEncoded(cryptoComSvg)],
      ['of exactly 64 KiB base64-encoded', svgBase64(svgOfBytes(MAX_ICON_BYTES))],
      ['of exactly 64 KiB percent-encoded', svgEncoded(svgOfBytes(MAX_ICON_BYTES))],
    ])('keeps an svg icon %s', (_, icon) => {
      expect(iconOf(icon)).toBe(icon);
    });
  });

  describe('logging', () => {
    it('logs one rejection warning for a dropped announcement', () => {
      validateAnnouncement(makeDetail({ rdns: 'metamask' }));

      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledWith('[wallet] announcement-rejected', {
        reason: expect.any(String),
        rdns: 'metamask',
      });
    });

    it('logs the rejection without an rdns when there is none', () => {
      validateAnnouncement(undefined);

      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledWith('[wallet] announcement-rejected', {
        reason: expect.any(String),
      });
    });

    it('logs one icon warning for a replaced icon', () => {
      validateAnnouncement(makeDetail({ icon: 'https://example.com/icon.png' }));

      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledWith('[wallet] announcement-icon-rejected', {
        rdns: RDNS,
        reason: expect.any(String),
      });
    });

    it('logs nothing for a valid announcement', () => {
      validateAnnouncement(makeDetail());

      expect(warn).not.toHaveBeenCalled();
    });
  });
});
