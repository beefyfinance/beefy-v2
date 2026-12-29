import { isTokenEqual, type TokenErc20 } from '../../../../entities/token.ts';

const MAX_ROUTING_TOKENS = 2;

type RoutingTokenInputs = {
  src: readonly TokenErc20[];
  dst: readonly TokenErc20[];
  chainTokens: readonly TokenErc20[];
  isEligible: (token: TokenErc20) => boolean;
  isPriority: (token: TokenErc20) => boolean;
};

// the pair's best token, quoted against the chain routing token so no route is worse than through it
export function selectRoutingTokens({
  src,
  dst,
  chainTokens,
  isEligible,
  isPriority,
}: RoutingTokenInputs): TokenErc20[] {
  // one and the same token on both sides moves without any swap, so nothing else can beat it
  if (src.length === 1 && dst.length === 1 && isTokenEqual(src[0], dst[0]) && isEligible(dst[0])) {
    return [dst[0]];
  }

  const chain = chainTokens.filter(isEligible);
  const isUsable = (token: TokenErc20) =>
    isEligible(token) && !chainTokens.some(other => isTokenEqual(other, token));

  const shared = dst.filter(
    token => src.some(other => isTokenEqual(token, other)) && isUsable(token)
  );
  // either side's lone token routes through the same swap, so one is enough
  const lone = [dst, src]
    .filter(tokens => tokens.length === 1)
    .map(tokens => tokens[0])
    .filter(isUsable)
    .slice(0, 1);
  // a slot the chain token can't fill goes to a second shared token
  const slots = Math.max(MAX_ROUTING_TOKENS - chain.length, 1);
  const pair = shared.length
    ? [...shared.filter(isPriority), ...shared.filter(token => !isPriority(token))].slice(0, slots)
    : lone;

  return [...pair, ...chain].slice(0, MAX_ROUTING_TOKENS);
}
