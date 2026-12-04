import type { EIP1193Provider } from 'viem';
import { isRecord } from '../../../../../helpers/object.ts';
import browserWalletIcon from '../../../../../images/wallets/browser-wallet.svg';
import type { DiscoveredWallet } from './discovery-types.ts';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RDNS_PATTERN = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/;
const MAX_RDNS_LENGTH = 255;
const MAX_NAME_LENGTH = 64;
const CONTROL_CHARACTERS = /\p{Cc}/gu;

const MAX_ICON_BYTES = 65536;
const BASE64_PATTERN = /^[A-Za-z0-9+/]*={0,2}$/;
const RASTER_MAGIC_BYTES = new Map<string, (bytes: string) => boolean>([
  ['data:image/png;base64,', bytes => bytes.startsWith('\x89PNG\r\n\x1a\n')],
  ['data:image/jpeg;base64,', bytes => bytes.startsWith('\xff\xd8\xff')],
  ['data:image/gif;base64,', bytes => bytes.startsWith('GIF87a') || bytes.startsWith('GIF89a')],
  ['data:image/webp;base64,', bytes => bytes.startsWith('RIFF') && bytes.slice(8, 12) === 'WEBP'],
]);
const SVG_BASE64_PREFIX = 'data:image/svg+xml;base64,';
const SVG_PERCENT_PREFIXES = [
  'data:image/svg+xml,',
  'data:image/svg+xml;charset=utf-8,',
  'data:image/svg+xml;utf8,',
];
const SVG_FORBIDDEN_CONTENT =
  /<script|<foreignobject|<iframe|<object|<embed|@import|javascript:|[\s/"']on[a-z]+\s*=/i;
const SVG_ATTRIBUTE_REFERENCE = /\b(?:href|src)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]*))/gi;
const SVG_URL_REFERENCE = /url\(([^)]*)/gi;
const SVG_ALLOWED_REFERENCE = /^(?:#|data:image\/(?:png|jpeg|gif|webp);base64,)/i;

export type ValidAnnouncement = {
  uuid: string;
  wallet: DiscoveredWallet;
};

export function isEip1193Provider(value: unknown): value is EIP1193Provider {
  return (
    typeof value === 'object' &&
    value !== null &&
    'request' in value &&
    typeof value.request === 'function' &&
    'on' in value &&
    typeof value.on === 'function'
  );
}

export function validateAnnouncement(detail: unknown): ValidAnnouncement | undefined {
  if (!isRecord(detail)) {
    return reject('invalid-detail');
  }
  const { info, provider } = detail;
  if (!isRecord(info)) {
    return reject('invalid-info');
  }
  const { uuid, name, rdns, icon } = info;
  if (typeof uuid !== 'string' || !UUID_PATTERN.test(uuid)) {
    return reject('invalid-uuid', rdns);
  }
  const sanitisedName = typeof name === 'string' ? name.replace(CONTROL_CHARACTERS, '').trim() : '';
  const nameLength = [...sanitisedName].length;
  if (nameLength < 1 || nameLength > MAX_NAME_LENGTH) {
    return reject('invalid-name', rdns);
  }
  if (typeof rdns !== 'string' || rdns.length > MAX_RDNS_LENGTH || !RDNS_PATTERN.test(rdns)) {
    return reject('invalid-rdns', rdns);
  }
  if (!isEip1193Provider(provider)) {
    return reject('invalid-provider', rdns);
  }

  return {
    uuid,
    wallet: {
      id: `eip6963:${rdns}`,
      name: sanitisedName,
      icon: resolveIcon(icon, rdns),
      rdns,
      provider,
      source: 'eip6963',
    },
  };
}

function reject(reason: string, rdns?: unknown): undefined {
  console.warn(
    '[wallet] announcement-rejected',
    typeof rdns === 'string' ? { reason, rdns } : { reason }
  );
  return undefined;
}

function resolveIcon(icon: unknown, rdns: string): string {
  const reason = typeof icon === 'string' ? iconRejection(icon) : 'not-a-string';
  if (typeof icon === 'string' && reason === undefined) {
    return icon;
  }
  console.warn('[wallet] announcement-icon-rejected', { rdns, reason });
  return browserWalletIcon;
}

function iconRejection(icon: string): string | undefined {
  const comma = icon.indexOf(',');
  const prefix = icon.slice(0, comma + 1);
  const payload = icon.slice(comma + 1);

  const hasMagicBytes = RASTER_MAGIC_BYTES.get(prefix);
  if (hasMagicBytes || prefix === SVG_BASE64_PREFIX) {
    const bytes = decodeBase64(payload);
    if (bytes === undefined) {
      return 'invalid-base64';
    }
    if (bytes.length > MAX_ICON_BYTES) {
      return 'too-large';
    }
    if (hasMagicBytes) {
      return hasMagicBytes(bytes) ? undefined : 'magic-bytes-mismatch';
    }
    return svgRejection(decodeUtf8(bytes));
  }

  if (SVG_PERCENT_PREFIXES.includes(prefix)) {
    const text = decodePercent(payload);
    if (text === undefined) {
      return 'invalid-percent-encoding';
    }
    if (new TextEncoder().encode(text).length > MAX_ICON_BYTES) {
      return 'too-large';
    }
    return svgRejection(text);
  }

  return 'unsupported-format';
}

function decodeBase64(payload: string): string | undefined {
  if (payload.length % 4 !== 0 || !BASE64_PATTERN.test(payload)) {
    return undefined;
  }
  return atob(payload);
}

function decodePercent(payload: string): string | undefined {
  try {
    return decodeURIComponent(payload);
  } catch {
    return undefined;
  }
}

function decodeUtf8(bytes: string): string {
  return new TextDecoder().decode(Uint8Array.from(bytes, char => char.charCodeAt(0)));
}

function svgRejection(text: string): string | undefined {
  if (SVG_FORBIDDEN_CONTENT.test(text)) {
    return 'svg-forbidden-content';
  }
  const references = [
    ...Array.from(
      text.matchAll(SVG_ATTRIBUTE_REFERENCE),
      match => match[1] ?? match[2] ?? match[3]
    ),
    ...Array.from(text.matchAll(SVG_URL_REFERENCE), match => unquote(match[1])),
  ];
  if (references.some(reference => !SVG_ALLOWED_REFERENCE.test(reference))) {
    return 'svg-disallowed-reference';
  }
  return undefined;
}

function unquote(value: string): string {
  const trimmed = value.trim();
  const quote = trimmed[0];
  if ((quote === '"' || quote === "'") && trimmed.length > 1 && trimmed.endsWith(quote)) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}
