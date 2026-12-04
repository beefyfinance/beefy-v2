import { describe, expect, it } from 'vitest';
import { detectPlatform } from './platform.ts';

const ANDROID = { mobile: true, os: 'android' };
const IOS = { mobile: true, os: 'ios' };
const DESKTOP = { mobile: false, os: 'other' };

const MAC_SAFARI =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Safari/605.1.15';
const WINDOWS_CHROME =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

describe('detectPlatform', () => {
  it.each([
    {
      name: 'Android Chrome on a tablet',
      userAgent:
        'Mozilla/5.0 (Linux; Android 13; SM-X700) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      maxTouchPoints: 10,
      expected: ANDROID,
    },
    {
      name: 'iPhone Safari',
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Mobile/15E148 Safari/604.1',
      maxTouchPoints: 5,
      expected: IOS,
    },
    {
      name: 'iPad Safari before iPadOS 13',
      userAgent:
        'Mozilla/5.0 (iPad; CPU OS 12_5_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/12.1.2 Mobile/15E148 Safari/604.1',
      maxTouchPoints: 5,
      expected: IOS,
    },
    {
      name: 'iPod touch',
      userAgent:
        'Mozilla/5.0 (iPod; U; CPU like Mac OS X; en) AppleWebKit/420.1 (KHTML, like Gecko) Version/3.0 Mobile/3A101a Safari/419.3',
      maxTouchPoints: 5,
      expected: IOS,
    },
    {
      name: 'iPadOS 13+ reporting Macintosh with touch',
      userAgent: MAC_SAFARI,
      maxTouchPoints: 5,
      expected: IOS,
    },
    {
      name: 'desktop Mac Safari without touch',
      userAgent: MAC_SAFARI,
      maxTouchPoints: 0,
      expected: DESKTOP,
    },
    {
      name: 'desktop Mac Safari with a single touch point',
      userAgent: MAC_SAFARI,
      maxTouchPoints: 1,
      expected: DESKTOP,
    },
    {
      name: 'desktop Windows Chrome',
      userAgent: WINDOWS_CHROME,
      maxTouchPoints: 0,
      expected: DESKTOP,
    },
    {
      name: 'desktop Windows Chrome on a touch screen',
      userAgent: WINDOWS_CHROME,
      maxTouchPoints: 10,
      expected: DESKTOP,
    },
    {
      name: 'desktop Linux Firefox',
      userAgent: 'Mozilla/5.0 (X11; Linux x86_64; rv:121.0) Gecko/20100101 Firefox/121.0',
      maxTouchPoints: 0,
      expected: DESKTOP,
    },
  ])('detects $name', ({ userAgent, maxTouchPoints, expected }) => {
    expect(detectPlatform({ userAgent, maxTouchPoints })).toEqual(expected);
  });

  it.each([
    {
      name: 'Firefox OS',
      userAgent: 'Mozilla/5.0 (Mobile; rv:48.0) Gecko/48.0 Firefox/48.0',
      maxTouchPoints: 5,
    },
    {
      name: 'KaiOS',
      userAgent: 'Mozilla/5.0 (Mobile; Nokia_8110_4G; rv:48.0) Gecko/48.0 Firefox/48.0 KAIOS/2.5',
      maxTouchPoints: 0,
    },
  ])('treats an unrecognised mobile OS ($name) as Android', ({ userAgent, maxTouchPoints }) => {
    expect(detectPlatform({ userAgent, maxTouchPoints })).toEqual(ANDROID);
  });

  it('prefers android over the generic mobile match', () => {
    const userAgent =
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.6099.144 Mobile Safari/537.36';

    expect(detectPlatform({ userAgent, maxTouchPoints: 5 })).toEqual(ANDROID);
  });
});
