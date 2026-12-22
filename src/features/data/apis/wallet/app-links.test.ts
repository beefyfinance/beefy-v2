import { describe, expect, it } from 'vitest';
import { formatAppLink } from './app-links.ts';

const URI =
  'wc:7f6e504bfad60b485450578e05678ed3e8e8c4751d3c6160be17160d63ec90f9@2?relay-protocol=irn&symKey=587d5484ce2a2a6ee3ba1962fdd7e8588e06200c46823bd18fbd67def96ad303&expiryTimestamp=1705999999';
const ENCODED_URI =
  'wc%3A7f6e504bfad60b485450578e05678ed3e8e8c4751d3c6160be17160d63ec90f9%402%3Frelay-protocol%3Dirn%26symKey%3D587d5484ce2a2a6ee3ba1962fdd7e8588e06200c46823bd18fbd67def96ad303%26expiryTimestamp%3D1705999999';

describe('formatAppLink', () => {
  it.each([
    { name: 'undefined', prefix: undefined },
    { name: 'empty', prefix: '' },
  ])('returns the raw URI when the prefix is $name', ({ prefix }) => {
    expect(formatAppLink(prefix, URI)).toBe(URI);
  });

  it.each([
    { prefix: 'trust://', base: 'trust://' },
    { prefix: 'okex://main', base: 'okex://main/' },
    { prefix: 'bnc://app.binance.com/cedefi/', base: 'bnc://app.binance.com/cedefi/' },
    { prefix: 'metamask://', base: 'metamask://' },
    { prefix: 'fireblocks-wc://', base: 'fireblocks-wc://' },
  ])('appends the wc path to the custom scheme $prefix', ({ prefix, base }) => {
    expect(formatAppLink(prefix, URI)).toBe(`${base}wc?uri=${ENCODED_URI}`);
  });

  it.each([
    { prefix: 'metamask:', base: 'metamask://' },
    { prefix: 'safe', base: 'safe://' },
    { prefix: 'foo:/bar', base: 'foobar://' },
  ])('turns $prefix without :// into a custom scheme', ({ prefix, base }) => {
    expect(formatAppLink(prefix, URI)).toBe(`${base}wc?uri=${ENCODED_URI}`);
  });

  it.each([
    { prefix: 'https://console.fireblocks.io/v2/', base: 'https://console.fireblocks.io/v2/' },
    { prefix: 'https://console.fireblocks.io/v2', base: 'https://console.fireblocks.io/v2/' },
    { prefix: 'http://wallet.example.com', base: 'http://wallet.example.com/' },
  ])('appends the wc path to the web link $prefix', ({ prefix, base }) => {
    expect(formatAppLink(prefix, URI)).toBe(`${base}wc?uri=${ENCODED_URI}`);
  });

  it('encodes every reserved character of the URI', () => {
    expect(formatAppLink('trust://', URI)).toBe(
      'trust://wc?uri=wc%3A7f6e504bfad60b485450578e05678ed3e8e8c4751d3c6160be17160d63ec90f9%402%3Frelay-protocol%3Dirn%26symKey%3D587d5484ce2a2a6ee3ba1962fdd7e8588e06200c46823bd18fbd67def96ad303%26expiryTimestamp%3D1705999999'
    );
  });
});
