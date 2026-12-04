export type Platform = { mobile: false; os: 'other' } | { mobile: true; os: 'ios' | 'android' };

export function detectPlatform({
  userAgent,
  maxTouchPoints,
}: {
  userAgent: string;
  maxTouchPoints: number;
}): Platform {
  if (/android/i.test(userAgent)) {
    return { mobile: true, os: 'android' };
  }
  if (/iphone|ipad|ipod/i.test(userAgent) || (/macintosh/i.test(userAgent) && maxTouchPoints > 1)) {
    return { mobile: true, os: 'ios' };
  }
  if (/mobi/i.test(userAgent)) {
    return { mobile: true, os: 'android' };
  }
  return { mobile: false, os: 'other' };
}
