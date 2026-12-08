// To run: npm run clm ethereum 0xclm 0xpool 0xvault clm-id

import { join as pathJoin } from 'node:path';
import { type Abi, type Address, getContract } from 'viem';
import { BeefyCowcentratedLiquidityVaultAbi } from '../src/config/abi/BeefyCowcentratedLiquidityVaultAbi.ts';
import { ERC20Abi } from '../src/config/abi/ERC20Abi.ts';
import { StratAbi } from '../src/config/abi/StrategyAbi.ts';
import type { VaultConfig, VaultRisksConfig } from '../src/features/data/apis/config-types.ts';
import { type AppChainId, addressBookToAppId } from './common/config.ts';
import { loadJson, saveJson } from './common/files.ts';
import { isValidChecksumAddress } from './common/utils.ts';
import { sortVaultKeys } from './common/vault-fields.ts';
import { getViemClient } from './common/viem.ts';

const tickSpacingAbi = [
  {
    inputs: [],
    name: 'tickSpacing',
    outputs: [{ internalType: 'int24', name: '', type: 'int24' }],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [],
    name: 'fee',
    outputs: [{ internalType: 'uint24', name: '', type: 'uint24' }],
    stateMutability: 'view',
    type: 'function',
  },
] as const satisfies Abi;

// Which platforms **only** send fee rewards to the reward pool
// i.e. strategies that do not call pool.collect()
// Do not add ramses/shadow/nuri etc here as the protocol fees can be set 0-100%
const poolPlatforms = ['aerodrome', 'velodrome'];

function providerToPlatformId(provider: string) {
  return provider === 'up33' ? 'up' : provider;
}

async function vaultData(chain: AppChainId, vaultAddress: string, id: string) {
  const viemClient = getViemClient(chain);
  const abi = [...BeefyCowcentratedLiquidityVaultAbi, ...StratAbi];
  const vaultContract = getContract({
    client: viemClient,
    address: vaultAddress as Address,
    abi,
  });

  const [want, wants, mooToken] = await Promise.all([
    vaultContract.read.want(),
    vaultContract.read.wants(),
    vaultContract.read.symbol(),
  ]);

  const params = {
    want,
    wants,
    mooToken,
  };

  const token0Contract = getContract({
    client: viemClient,
    address: params.wants[0],
    abi: ERC20Abi,
  });
  const token1Contract = getContract({
    client: viemClient,
    address: params.wants[1],
    abi: ERC20Abi,
  });

  const poolContract = getContract({
    client: viemClient,
    address: params.want,
    abi: tickSpacingAbi,
  });

  const [token0, token1, tickSpacing] = await Promise.all([
    token0Contract.read.symbol(),
    token1Contract.read.symbol(),
    poolContract.read.tickSpacing(),
  ]);

  let feeTier = '1';
  try {
    const fee = await poolContract.read.fee();
    feeTier = (Number(fee) / 10000).toString();
  } catch {
    console.log("Pool has no fee(), set '1'");
  }

  const tokens = { token0, token1, feeTier, tickSpacing: Number(tickSpacing) };

  const provider = params.mooToken.startsWith('cowAerodrome')
    ? 'aerodrome'
    : params.mooToken.startsWith('cowVelodrome')
      ? 'velodrome'
      : params.mooToken.startsWith('cowUniswap')
        ? 'uniswap'
        : params.mooToken.startsWith('cowRamses')
          ? 'ramses'
          : params.mooToken.startsWith('cowPancake')
            ? 'pancakeswap'
            : id.substring(0, id.indexOf('-'));
  const platform = providerToPlatformId(provider);

  const earnedToken =
    provider === 'aerodrome'
      ? ['AERO']
      : provider === 'velodrome'
        ? ['VELOV2']
        : provider === 'nuri'
          ? ['NURI']
          : [];

  const earnedTokenAddress =
    provider === 'aerodrome'
      ? ['0x940181a94A35A4569E4529A3CDfB74e38FD98631']
      : provider === 'velodrome' && chain === 'optimism'
        ? ['0x9560e827aF36c94D2Ac33a39bCE1Fe78631088Db']
        : provider === 'velodrome'
          ? ['0x7f9AdFbd38b669F03d1d11000Bc76b9AaEA28A81']
          : provider === 'nuri'
            ? ['0xAAAE8378809bb8815c08D3C59Eb0c7D1529aD769']
            : [];

  const strategyTypeId = poolPlatforms.includes(provider) ? 'pool' : 'compounds';

  return {
    ...params,
    ...tokens,
    provider,
    platform,
    earnedToken,
    earnedTokenAddress,
    strategyTypeId,
  };
}

const orThrow = <T>(v: T | false | null | undefined, msg: string) => {
  if (!v) {
    throw new Error(msg);
  }
  return v;
};

const requireAddress = (address: string) =>
  orThrow(
    address !== '0x' && isValidChecksumAddress(address) && address,
    `Invalid address "${address}"`
  );
const maybeAddress = (address: string) => (isValidChecksumAddress(address) ? address : '0x');
const requireString = (str: string) => orThrow(str, 'Missing string');

// TODO review defaults
const defaultRisks: VaultRisksConfig = {
  complex: true,
  curated: false,
  notAudited: false,
  notBattleTested: false,
  notCorrelated: true,
  notTimelocked: false,
  notVerified: false,
  synthAsset: false,
};

async function generateVault() {
  const chain = addressBookToAppId(process.argv[2]);
  const clmAddress = requireAddress(process.argv[3]);
  const rewardPoolAddress = requireAddress(process.argv[4]);
  const vaultAddress = maybeAddress(process.argv[5]);
  const id = requireString(process.argv[6]);
  const vaultsFile = pathJoin(__dirname, '..', `src/config/vault/${chain}.json`);
  const createdAt = Math.trunc(Date.now() / 1000);

  const vault = await vaultData(chain, clmAddress, id);
  const token0 = vault.token0;
  const token1 = vault.token1;
  const symbol = `${token0}-${token1}`;

  const newVault: VaultConfig | undefined =
    vaultAddress === '0x'
      ? undefined
      : {
          id: `${id}-vault`,
          name: symbol,
          type: 'standard' as const,
          token: symbol,
          tokenAddress: clmAddress,
          tokenDecimals: 18,
          tokenProviderId: vault.provider,
          earnedToken: `mooC${vault.mooToken.substring(1)}`,
          earnedTokenAddress: vaultAddress,
          earnContractAddress: vaultAddress,
          oracle: 'lps',
          oracleId: id,
          status: 'active',
          platformId: vault.platform,
          assets: [token0, token1],
          risks: defaultRisks,
          strategyTypeId: vault.strategyTypeId,
          network: chain,
          createdAt: createdAt + 1,
          zaps: [
            {
              strategyId: 'vault-composer' as const,
            },
            {
              strategyId: 'reward-pool-to-vault' as const,
            },
          ],
        };

  const newRewardPool: VaultConfig = {
    id: `${id}-rp`,
    name: `${symbol} Reward Pool`,
    type: 'gov' as const,
    version: 2,
    token: vault.mooToken,
    tokenAddress: clmAddress,
    tokenDecimals: 18,
    tokenProviderId: vault.provider,
    earnedTokenAddresses: vault.earnedTokenAddress,
    earnedTokenDecimals: 18,
    earnedToken: `rC${vault.mooToken.substring(1)}`,
    earnContractAddress: rewardPoolAddress,
    oracle: 'lps',
    oracleId: id,
    status: 'active',
    createdAt,
    platformId: vault.platform,
    assets: [token0, token1],
    risks: defaultRisks,
    strategyTypeId: vault.strategyTypeId,
    network: chain,
    zaps: [
      {
        strategyId: 'gov-composer' as const,
      },
    ],
  };
  if (newVault) {
    newRewardPool.zaps?.push({
      strategyId: 'reward-pool-to-vault' as const,
    });
  }

  const newClm: VaultConfig = {
    id: id,
    name: symbol,
    token: `${symbol} ${vault.provider}`,
    tokenAddress: vault.want,
    tokenDecimals: 18,
    depositTokenAddresses: [vault.wants[0], vault.wants[1]],
    tokenProviderId: vault.provider,
    earnedToken: vault.mooToken,
    earnedTokenAddress: clmAddress,
    earnContractAddress: clmAddress,
    oracle: 'lps',
    oracleId: id,
    status: 'active',
    createdAt,
    platformId: 'beefy',
    assets: [token0, token1],
    risks: defaultRisks,
    strategyTypeId: vault.strategyTypeId,
    network: chain,
    type: 'cowcentrated' as const,
    feeTier: vault.feeTier,
    tickSpacing: vault.tickSpacing,
    zaps: [
      {
        strategyId: 'cowcentrated' as const,
      },
    ],
  };

  const vaultsToAdd = (newVault ? [newVault, newRewardPool, newClm] : [newRewardPool, newClm]).map(
    sortVaultKeys
  );
  const vaults = await loadJson<VaultConfig[]>(vaultsFile);
  const newVaults = [...vaultsToAdd, ...vaults];
  await saveJson(vaultsFile, newVaults, 'biome');
  console.log(`Added ${id} to ${chain} vault config`);
}

generateVault().catch(err => {
  console.error(err);
  process.exit(-1);
});
