export type PlatformKind = 'desktop' | 'mobile';

export function detectPlatform({
  userAgent,
  maxTouchPoints,
}: {
  userAgent: string;
  maxTouchPoints: number;
}): PlatformKind {
  const mobile =
    /android|iphone|ipad|ipod|mobi/i.test(userAgent) ||
    (/macintosh/i.test(userAgent) && maxTouchPoints > 1);
  return mobile ? 'mobile' : 'desktop';
}
