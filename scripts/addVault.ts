// To run: npm run vault ethereum <0x12312312>

import { type Abi, type Address, getAddress, getContract } from 'viem';
import { ERC20Abi } from '../src/config/abi/ERC20Abi.ts';
import { StandardVaultAbi } from '../src/config/abi/StandardVaultAbi.ts';
import { StratAbi } from '../src/config/abi/StrategyAbi.ts';
import type { VaultConfig } from '../src/features/data/apis/config-types.ts';
import { convexStakedTokens } from '../src/features/data/apis/migration/convex.ts';
import { type AppChainId, addressBookToAppId } from './common/config.ts';
import { loadJson, saveJson } from './common/files.ts';
import { sortVaultKeys } from './common/vault-fields.ts';
import { getViemClient } from './common/viem.ts';

let vaultsFile = './src/config/vault/$chain.json';

// chains where l2-curve.ts finds gauges: its default factory has code, or it maps one
const curveFactoryChains = [
  'arbitrum',
  'avax',
  'base',
  'bsc',
  'fraxtal',
  'monad',
  'optimism',
  'plasma',
  'polygon',
];

async function vaultData(
  chain: AppChainId,
  vaultAddress: Address,
  id: string
): Promise<{
  mooToken: string;
  want: Address;
  tokenName: string;
  token: string;
  tokenDecimals: number;
  provider: string;
  platform: string;
  assets: string[];
  migrationIds: string[];
  oracleId: string;
  addLiquidityUrl: string;
  removeLiquidityUrl: string;
  points: string[];
}> {
  const viemClient = getViemClient(chain);
  const abi = [...StandardVaultAbi, ...StratAbi] as const satisfies Abi;

  const vaultContract = getContract({ address: vaultAddress, abi, client: viemClient });
  const [want, mooToken] = await Promise.all([
    vaultContract.read.want(),
    vaultContract.read.symbol(),
  ]);

  const tokenContract = getContract({ address: want, abi: ERC20Abi, client: viemClient });
  const [tokenSymbol, tokenDecimals] = await Promise.all([
    tokenContract.read.symbol(),
    tokenContract.read.decimals(),
  ]);

  const provider = mooToken.startsWith('mooCurveLend')
    ? 'curve-lend'
    : mooToken.startsWith('mooCurve') ||
        mooToken.startsWith('mooConvex') ||
        mooToken.startsWith('mooStakeDao')
      ? 'curve'
      : mooToken.startsWith('mooCake')
        ? 'pancakeswap'
        : mooToken.startsWith('mooThena')
          ? 'thena'
          : mooToken.startsWith('mooSwapX')
            ? 'swapx'
            : mooToken.startsWith('mooBeraPaw')
              ? 'kodiak'
              : id.substring(0, id.indexOf('-'));
  const platform = mooToken.startsWith('mooConvex')
    ? 'convex'
    : mooToken.startsWith('mooStakeDao')
      ? 'stakedao'
      : provider === 'swapx'
        ? 'ichi'
        : mooToken.startsWith('mooBeraPaw')
          ? 'berapaw'
          : provider === 'kodiak'
            ? 'infrared'
            : provider;
  // l2-convex only where Convex is deployed, l2-curve only where l2-curve.ts has a gauge factory
  const curveMigrationIds =
    chain === 'ethereum'
      ? convexStakedTokens.includes(tokenSymbol)
        ? ['ethereum-convex']
        : ['ethereum-convex', 'ethereum-curve']
      : [
          ...(['arbitrum', 'fraxtal', 'polygon'].includes(chain) ? ['l2-convex'] : []),
          ...(curveFactoryChains.includes(chain) ? ['l2-curve'] : []),
        ];
  // older StakeDAO vaults (Arbitrum) aren't ERC4626
  const migrationIds =
    platform === 'stakedao' && ['ethereum', 'base'].includes(chain)
      ? [...curveMigrationIds, 'stakedao']
      : ['curve', 'curve-lend'].includes(provider)
        ? curveMigrationIds
        : provider === 'swapx'
          ? ['sonic-swapx']
          : platform === 'berapaw'
            ? ['bera-kodiak']
            : provider === 'kodiak'
              ? ['bera-infrared', 'bera-kodiak']
              : provider === 'aavev3'
                ? ['aave-v3']
                : provider === 'aavev4'
                  ? ['aave-v4']
                  : provider === 'neverland'
                    ? ['neverland']
                    : provider === 'morpho'
                      ? ['morpho']
                      : provider === 'fx'
                        ? ['fx']
                        : provider === 'lithos'
                          ? ['plasma-lithos']
                          : [];

  let tokenName = tokenSymbol.slice(tokenSymbol.lastIndexOf(' ') + 1);
  let token = tokenSymbol;
  let assets = [tokenName];
  if (provider === 'pendle') {
    token = mooToken.slice(mooToken.indexOf('-') + 1);
    tokenName = token.replace('-', ' ');
    const date = tokenName.split(' ').pop() || '';
    tokenName = tokenName.replace(
      date,
      date.toLowerCase().replace(/[^0-9]/, month => month.toUpperCase())
    );
    assets = [tokenName.split(' ')[0]];
  }
  let oracleId = id;
  if (id.startsWith('stakedao')) oracleId = id.replace('stakedao-', 'curve-');

  const addLiquidityUrl =
    provider === 'pendle'
      ? `https://app.pendle.finance/trade/pools/${want}/zap/in?chain=${chain}`
      : provider === 'swapx'
        ? 'https://swapx.fi/earn'
        : provider === 'kodiak'
          ? `https://app.kodiak.finance/#/liquidity/pools/${want}`
          : 'XXX';
  const removeLiquidityUrl =
    provider === 'pendle'
      ? `https://app.pendle.finance/trade/pools/${want}/zap/out?chain=${chain}`
      : provider === 'swapx'
        ? 'https://swapx.fi/earn?ownerType=my-positions&filter=my-lp'
        : provider === 'kodiak'
          ? `https://app.kodiak.finance/#/liquidity/pools/${want}`
          : 'XXX';

  const points = chain === 'sonic' ? ['sonic-points'] : [];

  return {
    mooToken,
    want,
    tokenName,
    token,
    tokenDecimals,
    provider,
    platform,
    assets,
    migrationIds,
    oracleId,
    addLiquidityUrl,
    removeLiquidityUrl,
    points,
  };
}

async function generateVault() {
  const chain = addressBookToAppId(process.argv[2]);
  const vaultAddress = getAddress(process.argv[3]);
  const id = process.argv[4];
  vaultsFile = vaultsFile.replace('$chain', chain);

  const data = await vaultData(chain, vaultAddress, id);
  const vault: VaultConfig = {
    id: id,
    name: data.tokenName,
    type: 'standard' as const,
    token: data.token,
    tokenAddress: data.want,
    tokenDecimals: Number(data.tokenDecimals),
    tokenProviderId: data.provider,
    earnedToken: data.mooToken,
    earnedTokenAddress: vaultAddress,
    earnContractAddress: vaultAddress,
    oracle: 'lps',
    oracleId: data.oracleId,
    status: 'active',
    platformId: data.platform,
    assets: data.assets,
    migrationIds: data.migrationIds,
    strategyTypeId: 'multi-lp',
    risks: {
      // TODO review
      complex: false,
      curated: false,
      notAudited: false,
      notBattleTested: false,
      notCorrelated: false,
      notTimelocked: false,
      notVerified: false,
      synthAsset: false,
    },
    addLiquidityUrl: data.addLiquidityUrl,
    removeLiquidityUrl: data.removeLiquidityUrl,
    network: chain,
    createdAt: Math.floor(Date.now() / 1000),
  };

  if (data.points?.length > 0) vault.pointStructureIds = data.points;

  const newVault = sortVaultKeys(vault);
  const vaults = await loadJson<VaultConfig[]>(vaultsFile);
  const newVaults = [newVault, ...vaults];
  await saveJson(vaultsFile, newVaults, 'biome');
}

generateVault().catch(err => {
  console.error(err);
  process.exit(-1);
});
