import BigNumber from 'bignumber.js';
import { fetchBridgeConfig } from '../../actions/bridge.ts';
import type { BeefyBridgeConfig, BeefyCommonBridgeChainConfig } from '../../apis/config-types.ts';
import {
  chainTokens,
  erc20Token,
  nativeToken,
} from '../../apis/transact/helpers/same-balance.test-helper.ts';
import type { ChainEntity } from '../../entities/chain.ts';
import { bridgeSlice } from './bridge.ts';
import { type BridgeState, FormStep } from './bridge-types.ts';

const BRIDGE_TOKEN_ADDRESS = '0x1111111111111111111111111111111111111111';

function bridgeChain(
  extra: Partial<BeefyCommonBridgeChainConfig> = {}
): BeefyCommonBridgeChainConfig {
  return {
    bridge: '0x2222222222222222222222222222222222222222',
    time: { outgoing: 1, incoming: 1 },
    gasLimits: { outgoing: new BigNumber(1), incoming: new BigNumber(1) },
    ...extra,
  };
}

/**
 * optimism is listed first but sonic only sends to ethereum, so the first chain is not always reachable
 * polygon only receives, so not every chain is a valid origin
 */
const config: BeefyBridgeConfig = {
  source: {
    id: 'mooBIFI',
    symbol: 'mooBIFI',
    chainId: 'ethereum',
    oracleId: 'mooBIFI',
    address: BRIDGE_TOKEN_ADDRESS,
    decimals: 18,
  },
  tokens: {
    optimism: BRIDGE_TOKEN_ADDRESS,
    ethereum: BRIDGE_TOKEN_ADDRESS,
    base: BRIDGE_TOKEN_ADDRESS,
    sonic: BRIDGE_TOKEN_ADDRESS,
    polygon: BRIDGE_TOKEN_ADDRESS,
  },
  bridges: [
    {
      id: 'axelar',
      title: 'Axelar',
      chains: {
        optimism: bridgeChain(),
        ethereum: bridgeChain(),
        base: bridgeChain(),
        polygon: bridgeChain({ sendDisabled: true }),
      },
    },
    {
      id: 'layer-zero',
      title: 'LayerZero',
      chains: {
        ethereum: bridgeChain({ sendDisabled: true }),
        sonic: bridgeChain({ receiveDisabled: true }),
      },
    },
  ],
};

function bridgeToken(chainId: ChainEntity['id']) {
  return erc20Token(chainId, 'mooBIFI', 'mooBIFI', BRIDGE_TOKEN_ADDRESS, 18);
}

/** `entities.tokens` for every chain in the bridge config */
export function makeBridgeTokens() {
  const chainIds = Object.keys(config.tokens) as ChainEntity['id'][];
  return {
    byChainId: Object.fromEntries(
      chainIds.map(chainId => [
        chainId,
        chainTokens(nativeToken(chainId, 'ETH'), bridgeToken(chainId)),
      ])
    ),
  };
}

export function makeBridgeState(from: ChainEntity['id'], to: ChainEntity['id']): BridgeState {
  const loaded = bridgeSlice.reducer(
    undefined,
    fetchBridgeConfig.fulfilled({ config }, 'req', undefined)
  );
  return {
    ...loaded,
    form: {
      step: FormStep.Preview,
      from,
      to,
      input: {
        token: bridgeToken(from),
        amount: new BigNumber(5),
        max: true,
      },
      receiverIsDifferent: true,
      receiverAddress: '0x3333333333333333333333333333333333333333',
    },
  };
}
