import { CCTP_CONFIG } from '../../../../../../config/cctp/cctp-config.ts';
import type { TransactOption } from '../../../../../data/apis/transact/transact-types.ts';
import type { ChainId } from '../../../../../data/entities/chain.ts';
import { TransactMode } from '../../../../../data/reducers/wallet/transact-types.ts';

// Only point to routes that deliver native USDC for a direct deposit.
const destinations: Partial<Record<ChainId, string>> = {
  arbitrum: 'arbitrum',
  avax: 'avalanche',
  base: 'base',
  ethereum: 'ethereum',
  optimism: 'optimism',
};

export function getSolanaUsdcBridgeUrl(option: TransactOption): string | undefined {
  if (
    option.mode !== TransactMode.Deposit ||
    option.strategyId !== 'vault' ||
    option.vaultType !== 'standard' ||
    option.inputs.length !== 1
  ) {
    return undefined;
  }

  const [token] = option.inputs;
  const destination = destinations[option.chainId];
  const usdc = CCTP_CONFIG.chains[option.chainId]?.usdcAddress;
  if (
    !destination ||
    !usdc ||
    token.type !== 'erc20' ||
    token.chainId !== option.chainId ||
    token.address.toLowerCase() !== usdc.toLowerCase()
  ) {
    return undefined;
  }

  return `https://www.bitpont.com/bridge/solana/usdc/${destination}/usdc/`;
}
