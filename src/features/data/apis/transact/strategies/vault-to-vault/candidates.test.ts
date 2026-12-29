import { describe, expect, it } from 'vitest';
import type { TokenErc20 } from '../../../../entities/token.ts';
import { baseUsdc, baseWeth, erc20Token } from '../../helpers/same-balance.test-helper.ts';
import { selectRoutingTokens } from './candidates.ts';

const baseBtc = erc20Token(
  'base',
  'cbBTC',
  'cbBTC',
  '0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf',
  8
);
const baseDai = erc20Token('base', 'DAI', 'DAI', '0x50c5725949A6F0c72E6C4a641F24049A917DB0Cb', 18);
const baseUsdt = erc20Token(
  'base',
  'USDT',
  'USDT',
  '0xfde4C96c8593536E31F229EA8f37b2ADa2699bb2',
  6
);

const only =
  (...tokens: TokenErc20[]) =>
  (token: TokenErc20) =>
    tokens.includes(token);
const except =
  (...tokens: TokenErc20[]) =>
  (token: TokenErc20) =>
    !tokens.includes(token);

// WETH is the chain routing token, every token is eligible and none is a priority token unless overridden
function select(
  src: TokenErc20[],
  dst: TokenErc20[],
  overrides: Partial<Parameters<typeof selectRoutingTokens>[0]> = {}
) {
  return selectRoutingTokens({
    src,
    dst,
    chainTokens: [baseWeth],
    isEligible: () => true,
    isPriority: () => false,
    ...overrides,
  });
}

describe('selectRoutingTokens', () => {
  it('quotes the token both vaults hold against the chain token', () => {
    expect(select([baseUsdc, baseDai], [baseBtc, baseUsdc])).toEqual([baseUsdc, baseWeth]);
  });

  it('picks one token of a shared pair, the first in the destination order', () => {
    expect(select([baseUsdc, baseBtc], [baseBtc, baseUsdc])).toEqual([baseBtc, baseWeth]);
  });

  it('prefers a shared token on the priority list', () => {
    const isPriority = only(baseUsdc);

    expect(select([baseUsdc, baseBtc], [baseBtc, baseUsdc], { isPriority })).toEqual([
      baseUsdc,
      baseWeth,
    ]);
  });

  it('skips a shared token that is not eligible', () => {
    const coins = [baseUsdc, baseUsdt, baseDai];

    expect(select(coins, coins, { isEligible: except(baseUsdc) })).toEqual([baseUsdt, baseWeth]);
  });

  it('does not repeat the chain token when it is the shared token', () => {
    expect(select([baseWeth, baseUsdc], [baseWeth, baseBtc])).toEqual([baseWeth]);
  });

  it('quotes both tokens of a shared pair that includes the chain token', () => {
    expect(select([baseWeth, baseUsdc], [baseUsdc, baseWeth])).toEqual([baseUsdc, baseWeth]);
  });

  it('gives the chain token slot to a second shared token when the chain token is not eligible', () => {
    const isEligible = except(baseWeth);

    expect(select([baseUsdc, baseBtc], [baseBtc, baseUsdc], { isEligible })).toEqual([
      baseBtc,
      baseUsdc,
    ]);
  });

  it('quotes only the token itself when both vaults hold the same single token', () => {
    expect(select([baseUsdc], [baseUsdc])).toEqual([baseUsdc]);
  });

  it('falls to the chain token when that same single token is not eligible', () => {
    expect(select([baseUsdc], [baseUsdc], { isEligible: except(baseUsdc) })).toEqual([baseWeth]);
  });

  it('quotes the lone token of a single-token side against the chain token', () => {
    expect(select([baseUsdc], [baseBtc, baseDai])).toEqual([baseUsdc, baseWeth]);
    expect(select([baseBtc, baseDai], [baseUsdc])).toEqual([baseUsdc, baseWeth]);
  });

  it('prefers the destination token when both sides hold a different single token', () => {
    expect(select([baseUsdt], [baseUsdc])).toEqual([baseUsdc, baseWeth]);
  });

  it('uses the source token when the destination token is not eligible', () => {
    expect(select([baseUsdt], [baseUsdc], { isEligible: except(baseUsdc) })).toEqual([
      baseUsdt,
      baseWeth,
    ]);
  });

  it('quotes one lone token even when the chain token leaves a slot free', () => {
    expect(select([baseUsdt], [baseUsdc], { isEligible: except(baseWeth) })).toEqual([baseUsdc]);
  });

  it('does not treat a two-token side as single-token when one of its tokens is ineligible', () => {
    const isEligible = except(baseDai, baseUsdt);

    expect(select([baseUsdc, baseDai], [baseBtc, baseUsdt], { isEligible })).toEqual([baseWeth]);
  });

  it('leaves unrelated multi-token vaults on the chain token', () => {
    expect(select([baseUsdc, baseDai], [baseBtc, baseUsdt])).toEqual([baseWeth]);
  });

  it('returns nothing when unrelated vaults cannot use the chain token either', () => {
    const isEligible = except(baseWeth);

    expect(select([baseUsdc, baseDai], [baseBtc, baseUsdt], { isEligible })).toEqual([]);
  });
});
