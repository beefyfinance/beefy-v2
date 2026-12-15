import BigNumber from 'bignumber.js';
import type { Namespace, TFunction } from 'react-i18next';
import {
  type Abi,
  type Address,
  decodeFunctionResult,
  encodeFunctionData,
  type Hex,
  isAddressEqual,
  maxUint128,
  parseEventLogs,
  type TransactionReceipt,
} from 'viem';
import { ERC20Abi } from '../../../../../config/abi/ERC20Abi.ts';
import { BIG_ZERO, fromWei, fromWeiToTokenAmount } from '../../../../../helpers/big-number.ts';
import icon from '../../../../../images/platforms/uniswap.svg?url';
import { fetchAllowanceAction } from '../../../actions/allowance.ts';
import { approve } from '../../../actions/wallet/approval.ts';
import {
  captureWalletErrors,
  selectVaultTokensToRefresh,
  sendTransaction,
  txStart,
} from '../../../actions/wallet/common.ts';
import { stepperSetCurrentStepZapDetails } from '../../../actions/wallet/stepper.ts';
import { withZapDetails } from '../../../actions/wallet/transact.ts';
import type { ChainEntity } from '../../../entities/chain.ts';
import { isTokenErc20, type TokenErc20 } from '../../../entities/token.ts';
import {
  isCowcentratedLikeVault,
  type VaultCowcentratedLike,
  type VaultEntity,
} from '../../../entities/vault.ts';
import type { Step } from '../../../reducers/wallet/stepper-types.ts';
import { selectAllowanceByTokenAddress } from '../../../selectors/allowances.ts';
import { selectChainById } from '../../../selectors/chains.ts';
import { selectIsGeoCountrySettled } from '../../../selectors/data-loader/restrictions.ts';
import { selectIsZapLoaded } from '../../../selectors/data-loader/zap.ts';
import { selectTokenByAddress, selectTokenPriceByAddress } from '../../../selectors/tokens.ts';
import { selectTransactSlippage } from '../../../selectors/transact.ts';
import { selectZapByChainId } from '../../../selectors/zap.ts';
import type { BeefyStateFn, BeefyThunk } from '../../../store/types.ts';
import { featureFlag_disableUniswapV3Migrator } from '../../../utils/feature-flags.ts';
import { getTransactApi } from '../../instances.ts';
import { contractCall, fetchContract } from '../../rpc-contract/viem-contract.ts';
import {
  type DepositOption,
  type DepositQuote,
  isZapQuote,
} from '../../transact/transact-types.ts';
import type {
  BaseUserData,
  ExecuteFn,
  Migrator,
  UpdateFn,
  UpdateResult,
} from '../migration-types.ts';

const id = 'uniswap-v3';

/** each matched against the factory of every active uniswap CLM pool on that chain */
const POSITION_MANAGERS: Partial<Record<ChainEntity['id'], Address>> = {
  arbitrum: '0xC36442b4a4522E871399CD717aBDD847Ab11FE88',
  avax: '0x655C406EBFa14EE2006250925e54ec43AD184f8B',
  base: '0x03a520b32C04BF3bEEf7BEb72E919cf822Ed34f1',
  bsc: '0x7b8A01B39D58278b5DE7e48c8449c9f4F5170613',
  ethereum: '0xC36442b4a4522E871399CD717aBDD847Ab11FE88',
  monad: '0x7197e214c0b767cfb76fb734ab638e2c192f4e53',
  optimism: '0xC36442b4a4522E871399CD717aBDD847Ab11FE88',
  polygon: '0xC36442b4a4522E871399CD717aBDD847Ab11FE88',
  robinhood: '0x73991a25c818bf1f1128deaab1492d45638de0d3',
};

// wallets can hold many closed NFTs; also keeps one exit multicall within a sane gas limit
const MAX_SCANNED_NFTS = 200;
const MAX_POSITIONS_PER_MIGRATION = 20;
const EXIT_DEADLINE_SECONDS = 20 * 60;
// fees keep accruing between the card refresh and the exit
const APPROVAL_BUFFER = 1.05;
// the deposit form asks for explicit confirmation from here; the migration has no such prompt
const MAX_PRICE_IMPACT = 5 / 100;
const ZAP_DATA_TIMEOUT_MS = 15_000;
const ALLOWANCE_RETRIES = 3;
const ALLOWANCE_RETRY_MS = 2_000;

type Position = {
  tokenId: bigint;
  liquidity: bigint;
};

type ExitAmounts = {
  /** principal only, what decreaseLiquidity's mins guard */
  principal0: bigint;
  principal1: bigint;
  /** principal plus fees, what collect pays out */
  collected0: bigint;
  collected1: bigint;
};

type UserData = BaseUserData & {
  positions: Position[];
  amount0: BigNumber;
  amount1: BigNumber;
};

type Target = {
  vault: VaultCowcentratedLike;
  manager: Address;
  token0: TokenErc20;
  token1: TokenErc20;
};

function resolveTarget(vault: VaultEntity, getState: BeefyStateFn): Target | undefined {
  const manager = POSITION_MANAGERS[vault.chainId];
  if (!manager || !isCowcentratedLikeVault(vault) || vault.tokenProviderId !== 'uniswap') {
    return undefined;
  }
  const state = getState();
  const [token0, token1] = vault.depositTokenAddresses.map(address =>
    selectTokenByAddress(state, vault.chainId, address)
  );
  // native-style tokens (e.g. arc's USDC) can't be approved to the zap
  if (!isTokenErc20(token0) || !isTokenErc20(token1)) {
    return undefined;
  }
  return { vault, manager, token0, token1 };
}

/** liquid or fee-holding NFTs in the wallet that sit in this CLM's exact pool */
async function findPositions(
  { vault, manager, token0, token1 }: Target,
  walletAddress: Address
): Promise<Position[]> {
  const npm = fetchContract(manager, NonfungiblePositionManagerAbi, vault.chainId);
  const pool = fetchContract(vault.poolAddress, UniswapV3PoolAbi, vault.chainId);
  const [count, poolFee, poolFactory, npmFactory] = await Promise.all([
    npm.read.balanceOf([walletAddress]),
    pool.read.fee(),
    pool.read.factory(),
    npm.read.factory(),
  ]);
  if (count === 0n || !isAddressEqual(poolFactory, npmFactory)) {
    return [];
  }

  // newest NFTs are last, and the most likely to still hold liquidity
  const scanned = count > BigInt(MAX_SCANNED_NFTS) ? BigInt(MAX_SCANNED_NFTS) : count;
  const tokenIds = await Promise.all(
    Array.from({ length: Number(scanned) }, (_, i) =>
      npm.read.tokenOfOwnerByIndex([walletAddress, count - 1n - BigInt(i)])
    )
  );
  const details = await Promise.all(tokenIds.map(tokenId => npm.read.positions([tokenId])));

  return tokenIds
    .map((tokenId, i) => {
      const [, , posToken0, posToken1, fee, , , liquidity, , , owed0, owed1] = details[i];
      return { tokenId, posToken0, posToken1, fee, liquidity, owed: owed0 + owed1 };
    })
    .filter(
      p =>
        p.fee === poolFee &&
        isAddressEqual(p.posToken0, token0.address as Address) &&
        isAddressEqual(p.posToken1, token1.address as Address) &&
        // owed is only stale while liquidity > 0, so a closed NFT with owed 0 is truly empty
        (p.liquidity > 0n || p.owed > 0n)
    )
    .slice(0, MAX_POSITIONS_PER_MIGRATION)
    .map(({ tokenId, liquidity }) => ({ tokenId, liquidity }));
}

type ExitMins = { min0: bigint; min1: bigint };

/** per NFT: [decreaseLiquidity (only when liquid)], collect everything to the wallet; no burn */
function buildExitCalls(
  positions: Position[],
  walletAddress: Address,
  deadline: bigint,
  mins?: ExitMins[]
): Hex[] {
  return positions.flatMap((position, i) => {
    const collect = encodeFunctionData({
      abi: NonfungiblePositionManagerAbi,
      functionName: 'collect',
      args: [
        {
          tokenId: position.tokenId,
          recipient: walletAddress,
          amount0Max: maxUint128,
          amount1Max: maxUint128,
        },
      ],
    });
    // decreaseLiquidity(0) reverts, fee-only NFTs just collect
    if (position.liquidity === 0n) {
      return [collect];
    }
    const decrease = encodeFunctionData({
      abi: NonfungiblePositionManagerAbi,
      functionName: 'decreaseLiquidity',
      args: [
        {
          tokenId: position.tokenId,
          liquidity: position.liquidity,
          amount0Min: mins?.[i].min0 ?? 0n,
          amount1Min: mins?.[i].min1 ?? 0n,
          deadline,
        },
      ],
    });
    return [decrease, collect];
  });
}

/** exact principal + fees the exit pays now, by simulating it as the owner */
async function simulateExit(
  { vault, manager }: Target,
  positions: Position[],
  walletAddress: Address
): Promise<ExitAmounts[]> {
  const npm = fetchContract(manager, NonfungiblePositionManagerAbi, vault.chainId, false);
  const deadline = BigInt(Math.floor(Date.now() / 1000) + EXIT_DEADLINE_SECONDS);
  const calls = buildExitCalls(positions, walletAddress, deadline);
  const { result } = await npm.simulate.multicall([calls], { account: walletAddress });

  let index = 0;
  return positions.map(position => {
    let principal0 = 0n;
    let principal1 = 0n;
    if (position.liquidity > 0n) {
      [principal0, principal1] = decodeFunctionResult({
        abi: NonfungiblePositionManagerAbi,
        functionName: 'decreaseLiquidity',
        data: result[index++],
      });
    }
    const [collected0, collected1] = decodeFunctionResult({
      abi: NonfungiblePositionManagerAbi,
      functionName: 'collect',
      data: result[index++],
    });
    return { principal0, principal1, collected0, collected1 };
  });
}

function sumCollected(exits: ExitAmounts[]) {
  return exits.reduce(
    (sum, exit) => ({
      amount0: sum.amount0 + exit.collected0,
      amount1: sum.amount1 + exit.collected1,
    }),
    { amount0: 0n, amount1: 0n }
  );
}

/** the dual-token zap is the only CLM entry that rebalances any ratio, single-sided included */
function isDualDepositOption(option: DepositOption, vault: VaultEntity): boolean {
  if (option.chainId !== vault.chainId || option.boostId) {
    return false;
  }
  if (option.strategyId === 'cowcentrated-dual') {
    return true;
  }
  return (
    (option.strategyId === 'gov-composer' || option.strategyId === 'vault-composer') &&
    option.underlyingOption.strategyId === 'cowcentrated-dual'
  );
}

async function findDualDepositOption(
  vault: VaultEntity,
  getState: BeefyStateFn
): Promise<DepositOption | undefined> {
  const api = await getTransactApi();
  const options = await api.fetchDepositOptionsFor(vault.id, getState);
  return options.find(option => isDualDepositOption(option, vault));
}

async function quoteDeposit(
  { vault, token0, token1 }: Target,
  amount0: BigNumber,
  amount1: BigNumber,
  getState: BeefyStateFn
): Promise<DepositQuote> {
  const option = await findDualDepositOption(vault, getState);
  if (!option) {
    throw new Error(`${id}: no dual-token deposit route for ${vault.id}`);
  }
  const api = await getTransactApi();
  const [quote] = await api.fetchDepositQuotesFor(
    [option],
    [
      { token: token0, amount: amount0, max: false },
      { token: token1, amount: amount1, max: false },
    ],
    getState
  );
  return quote;
}

function sumCollectEvents(
  receipt: TransactionReceipt,
  manager: Address,
  walletAddress: Address,
  positions: Position[]
) {
  const tokenIds = new Set(positions.map(p => p.tokenId));
  return parseEventLogs({
    abi: NonfungiblePositionManagerAbi,
    eventName: 'Collect',
    logs: receipt.logs,
  })
    .filter(
      log =>
        isAddressEqual(log.address, manager) &&
        isAddressEqual(log.args.recipient, walletAddress) &&
        tokenIds.has(log.args.tokenId)
    )
    .reduce(
      (sum, log) => ({
        amount0: sum.amount0 + log.args.amount0,
        amount1: sum.amount1 + log.args.amount1,
      }),
      { amount0: 0n, amount1: 0n }
    );
}

type Received = { amount0: bigint; amount1: bigint };

function assertPriceImpact(quote: DepositQuote, afterExit: boolean) {
  const impact = isZapQuote(quote) ? quote.priceImpact : 0;
  if (impact >= MAX_PRICE_IMPACT) {
    throw new Error(
      `Rebalancing into the vault would cost ${(impact * 100).toFixed(2)}% in price impact. ` +
        (afterExit
          ? 'The tokens are in your wallet: deposit them from the vault deposit form to review the swap.'
          : 'Your position was not touched: deposit from the vault deposit form to review the swap.')
    );
  }
}

/** an exit the zap can't fully pull would leave part of the position idle in the wallet */
async function assertAllowanceCovers(
  { vault, token0, token1 }: Target,
  walletAddress: Address,
  spender: Address,
  total: Received
) {
  // the payout can still grow between this check and the exit mining
  const margin = BigInt(Math.round(APPROVAL_BUFFER * 1_000_000));
  const isShort = async () => {
    const short = await Promise.all(
      [
        [token0, total.amount0],
        [token1, total.amount1],
      ].map(async ([token, amount]) => {
        if (amount === 0n) return false;
        const erc20 = fetchContract((token as TokenErc20).address, ERC20Abi, vault.chainId, false);
        const allowance = await erc20.read.allowance([walletAddress, spender]);
        return allowance * 1_000_000n < (amount as bigint) * margin;
      })
    );
    return short.some(Boolean);
  };

  // runs right after the approve steps mine, which a lagging RPC node may not show yet
  let short = await isShort();
  for (let retry = 0; short && retry < ALLOWANCE_RETRIES; retry++) {
    await new Promise(resolve => setTimeout(resolve, ALLOWANCE_RETRY_MS));
    short = await isShort();
  }
  if (short) {
    throw new Error(
      'Prices moved and the token approval no longer covers your position. Your position was not touched: start the migration again.'
    );
  }
}

async function waitForZapData(getState: BeefyStateFn): Promise<boolean> {
  // loaded by the vault page's transact form; the card may refresh before it,
  // and a geo-restricted vault offers no zap until the country is known
  const isReady = () => selectIsZapLoaded(getState()) && selectIsGeoCountrySettled(getState());
  for (let waited = 0; !isReady(); waited += 250) {
    if (waited >= ZAP_DATA_TIMEOUT_MS) {
      return false;
    }
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  return true;
}

function exitPositions(
  target: Target,
  walletAddress: Address,
  onReceived: (received: Received | Error) => void
): BeefyThunk {
  return captureWalletErrors(async (dispatch, getState) => {
    txStart(dispatch);
    const { vault, manager, token0, token1 } = target;

    // re-read: positions and prices move between the card refresh and this step
    const positions = await findPositions(target, walletAddress);
    if (!positions.length) {
      throw new Error('No Uniswap V3 position left to migrate');
    }
    const exits = await simulateExit(target, positions, walletAddress);
    const total = sumCollected(exits);

    // fail before liquidity leaves the pool if the deposit can't follow (not calm, no route)
    const preflight = await quoteDeposit(
      target,
      fromWei(total.amount0.toString(10), token0.decimals),
      fromWei(total.amount1.toString(10), token1.decimals),
      getState
    );
    assertPriceImpact(preflight, false);
    const zap = selectZapByChainId(getState(), vault.chainId);
    if (!zap) {
      throw new Error(`${id}: no zap on ${vault.chainId}`);
    }
    await assertAllowanceCovers(target, walletAddress, zap.manager as Address, total);

    const state = getState();
    const keep = BigInt(Math.floor((1 - selectTransactSlippage(state)) * 1_000_000));
    const mins = exits.map(exit => ({
      min0: (exit.principal0 * keep) / 1_000_000n,
      min1: (exit.principal1 * keep) / 1_000_000n,
    }));
    const deadline = BigInt(Math.floor(Date.now() / 1000) + EXIT_DEADLINE_SECONDS);
    // the wallet action holds one token amount, not an NFT count
    const shown =
      total.amount0 > 0n
        ? fromWeiToTokenAmount(total.amount0.toString(10), token0)
        : fromWeiToTokenAmount(total.amount1.toString(10), token1);

    await sendTransaction({
      dispatch,
      chain: selectChainById(state, vault.chainId),
      account: walletAddress,
      call: contractCall({
        address: manager,
        abi: NonfungiblePositionManagerAbi,
        functionName: 'multicall',
        args: [buildExitCalls(positions, walletAddress, deadline, mins)],
      }),
      additionalData: {
        spender: manager,
        amount: shown.amount,
        token: shown.token,
      },
      refreshOnSuccess: {
        walletAddress,
        chainId: vault.chainId,
        spenderAddress: vault.contractAddress,
        tokens: selectVaultTokensToRefresh(state, vault),
        migrationId: id,
        vaultId: vault.id,
      },
      hooks: {
        // runHook swallows throws, which would leave the zap step waiting forever
        onMined: receipt => {
          try {
            onReceived(sumCollectEvents(receipt, manager, walletAddress, positions));
          } catch (error) {
            onReceived(error instanceof Error ? error : new Error(String(error)));
          }
        },
        onError: failure => {
          onReceived(
            new Error(
              failure.stage === 'receipt'
                ? `Could not confirm the exit transaction ${failure.hash}. If it went through, the tokens are in your wallet: deposit them from the vault deposit form.`
                : 'The exit transaction failed; your position was not touched.'
            )
          );
        },
      },
    });
  });
}

function depositReceived(
  target: Target,
  walletAddress: Address,
  received: Promise<Received | Error>,
  t: TFunction<Namespace>
): BeefyThunk {
  return captureWalletErrors(async (dispatch, getState, extraArgument) => {
    const { vault, token0, token1 } = target;
    const outcome = await received;
    if (outcome instanceof Error) {
      throw new Error(
        `Could not read what the exit paid out; the tokens are in your wallet (${outcome.message})`
      );
    }
    const { amount0, amount1 } = outcome;
    const zap = selectZapByChainId(getState(), vault.chainId);
    if (!zap) {
      throw new Error(`${id}: no zap on ${vault.chainId}`);
    }

    // never the whole wallet balance: only what the exit paid
    // (capped by balance for fee-on-transfer tokens paying out less than Collect reports)
    const capped = async (token: TokenErc20, amount: bigint) => {
      if (amount === 0n) return BIG_ZERO;
      const erc20 = fetchContract(token.address, ERC20Abi, vault.chainId, false);
      const [balance, allowance] = await Promise.all([
        erc20.read.balanceOf([walletAddress]),
        erc20.read.allowance([walletAddress, zap.manager as Address]),
      ]);
      const input = balance < amount ? balance : amount;
      // depositing less would leave the rest idle in the wallet without notice
      if (allowance < input) {
        throw new Error(
          `The ${token.symbol} approval does not cover what the exit paid out. The tokens are in your wallet: deposit them from the vault deposit form.`
        );
      }
      return fromWei(input.toString(10), token.decimals);
    };
    const [input0, input1] = await Promise.all([capped(token0, amount0), capped(token1, amount1)]);
    if (input0.isZero() && input1.isZero()) {
      throw new Error('Nothing was received from the Uniswap V3 position');
    }

    const quote = await quoteDeposit(target, input0, input1, getState);
    assertPriceImpact(quote, true);
    const api = await getTransactApi();
    const step = await api.fetchDepositStep(quote, getState, t);
    // execute() could only estimate these, before the exit
    const zapDetails = withZapDetails(step, quote, getState()).extraInfo?.zapDetails;
    if (zapDetails) {
      dispatch(stepperSetCurrentStepZapDetails({ zapDetails }));
    }
    return step.action(dispatch, getState, extraArgument);
  });
}

const update: UpdateFn<typeof id, UserData> = async ({ vault, walletAddress, getState }) => {
  const empty: UpdateResult<typeof id, UserData> = {
    migrationId: id,
    data: { balance: BIG_ZERO, positions: [], amount0: BIG_ZERO, amount1: BIG_ZERO },
  };
  const target = featureFlag_disableUniswapV3Migrator()
    ? undefined
    : resolveTarget(vault, getState);
  if (!target) return empty;

  const positions = await findPositions(target, walletAddress);
  if (!positions.length) return empty;

  // a revert here (e.g. a frozen token) means the exit can't run, so there is nothing to offer
  const exits = await simulateExit(target, positions, walletAddress).catch(() => undefined);
  if (!exits) return empty;
  const withValue = positions.filter(
    (_, i) => exits[i].collected0 > 0n || exits[i].collected1 > 0n
  );
  if (!withValue.length) return empty;

  // only offer what the deposit can absorb, whatever the ratio (out-of-range is single-sided)
  if (!(await waitForZapData(getState))) return empty;
  if (!(await findDualDepositOption(vault, getState))) return empty;

  const { token0, token1 } = target;
  const total = sumCollected(exits);
  const amount0 = fromWei(total.amount0.toString(10), token0.decimals);
  const amount1 = fromWei(total.amount1.toString(10), token1.decimals);
  const state = getState();
  const price0 = selectTokenPriceByAddress(state, vault.chainId, token0.address);
  const price1 = selectTokenPriceByAddress(state, vault.chainId, token1.address);
  // zero hides the USD; half a position's value would mislead
  const isPriced = (amount0.isZero() || price0.gt(0)) && (amount1.isZero() || price1.gt(0));
  const usdValue = isPriced ? amount0.times(price0).plus(amount1.times(price1)) : BIG_ZERO;

  return {
    migrationId: id,
    data: {
      balance: new BigNumber(withValue.length),
      symbol: withValue.length === 1 ? 'Uniswap V3 position' : 'Uniswap V3 positions',
      usdValue,
      positions: withValue,
      amount0,
      amount1,
    },
  };
};

const execute: ExecuteFn<typeof id, UserData> = async ({
  vault,
  walletAddress,
  t,
  dispatch,
  getState,
  data: { amount0, amount1, usdValue, positions },
}) => {
  const target = resolveTarget(vault, getState);
  const zap = selectZapByChainId(getState(), vault.chainId);
  if (!target || !zap) {
    throw new Error(`${id}: ${vault.id} can't be migrated`);
  }
  const { token0, token1 } = target;
  const steps: Step[] = [];

  // approvals first, so backing out before the exit leaves the position untouched
  const estimated = [
    { token: token0, amount: amount0 },
    { token: token1, amount: amount1 },
  ];
  const needed = estimated.filter(({ amount }) => amount.gt(BIG_ZERO));
  const state = getState();
  const prices = estimated.map(({ token }) =>
    selectTokenPriceByAddress(state, vault.chainId, token.address)
  );
  // a liquid position's split follows the price: either side may end up holding all of its value
  const canShift =
    positions.some(position => position.liquidity > 0n) &&
    !!usdValue?.gt(BIG_ZERO) &&
    prices.every(price => price.gt(BIG_ZERO));
  const approvals = estimated
    .map(({ token, amount }, i) => ({
      token,
      amount: (canShift && usdValue ? BigNumber.max(amount, usdValue.div(prices[i])) : amount)
        .times(APPROVAL_BUFFER)
        .decimalPlaces(token.decimals, BigNumber.ROUND_UP),
    }))
    .filter(({ amount }) => amount.gt(BIG_ZERO));
  await dispatch(
    fetchAllowanceAction({
      chainId: vault.chainId,
      spenderAddress: zap.manager,
      tokens: approvals.map(({ token }) => token),
      walletAddress,
    })
  );
  for (const { token, amount: withBuffer } of approvals) {
    const allowance = selectAllowanceByTokenAddress(
      getState(),
      token.chainId,
      token.address,
      zap.manager
    );
    if (allowance.lt(withBuffer)) {
      steps.push({
        step: 'approve',
        message: t('Vault-ApproveMsg'),
        action: approve(token, zap.manager, withBuffer),
        pending: false,
      });
    }
  }

  // the zap step runs after the exit mines, from what the exit's Collect events paid out
  let resolveReceived: (received: Received | Error) => void = () => {};
  const received = new Promise<Received | Error>(resolve => {
    resolveReceived = resolve;
  });

  steps.push({
    step: 'migration',
    message: t('Vault-MigrationStart'),
    action: exitPositions(target, walletAddress, resolveReceived),
    pending: false,
    extraInfo: { vaultId: vault.id },
  });

  steps.push({
    step: 'zap-in',
    message: t('Vault-TxnConfirm', { type: t('Deposit-noun') }),
    action: depositReceived(target, walletAddress, received, t),
    pending: false,
    extraInfo: {
      zap: true,
      vaultId: vault.id,
      zapDetails: {
        inputs: needed,
        outputTokens: [selectTokenByAddress(getState(), vault.chainId, vault.depositTokenAddress)],
      },
    },
  });

  return { migrationId: id, steps };
};

const NonfungiblePositionManagerAbi = [
  {
    inputs: [{ name: 'owner', type: 'address' }],
    name: 'balanceOf',
    outputs: [{ name: '', type: 'uint256' }],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [
      { name: 'owner', type: 'address' },
      { name: 'index', type: 'uint256' },
    ],
    name: 'tokenOfOwnerByIndex',
    outputs: [{ name: '', type: 'uint256' }],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [],
    name: 'factory',
    outputs: [{ name: '', type: 'address' }],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [{ name: 'tokenId', type: 'uint256' }],
    name: 'positions',
    outputs: [
      { name: 'nonce', type: 'uint96' },
      { name: 'operator', type: 'address' },
      { name: 'token0', type: 'address' },
      { name: 'token1', type: 'address' },
      { name: 'fee', type: 'uint24' },
      { name: 'tickLower', type: 'int24' },
      { name: 'tickUpper', type: 'int24' },
      { name: 'liquidity', type: 'uint128' },
      { name: 'feeGrowthInside0LastX128', type: 'uint256' },
      { name: 'feeGrowthInside1LastX128', type: 'uint256' },
      { name: 'tokensOwed0', type: 'uint128' },
      { name: 'tokensOwed1', type: 'uint128' },
    ],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [
      {
        components: [
          { name: 'tokenId', type: 'uint256' },
          { name: 'liquidity', type: 'uint128' },
          { name: 'amount0Min', type: 'uint256' },
          { name: 'amount1Min', type: 'uint256' },
          { name: 'deadline', type: 'uint256' },
        ],
        name: 'params',
        type: 'tuple',
      },
    ],
    name: 'decreaseLiquidity',
    outputs: [
      { name: 'amount0', type: 'uint256' },
      { name: 'amount1', type: 'uint256' },
    ],
    stateMutability: 'payable',
    type: 'function',
  },
  {
    inputs: [
      {
        components: [
          { name: 'tokenId', type: 'uint256' },
          { name: 'recipient', type: 'address' },
          { name: 'amount0Max', type: 'uint128' },
          { name: 'amount1Max', type: 'uint128' },
        ],
        name: 'params',
        type: 'tuple',
      },
    ],
    name: 'collect',
    outputs: [
      { name: 'amount0', type: 'uint256' },
      { name: 'amount1', type: 'uint256' },
    ],
    stateMutability: 'payable',
    type: 'function',
  },
  {
    inputs: [{ name: 'data', type: 'bytes[]' }],
    name: 'multicall',
    outputs: [{ name: 'results', type: 'bytes[]' }],
    stateMutability: 'payable',
    type: 'function',
  },
  {
    anonymous: false,
    inputs: [
      { indexed: true, name: 'tokenId', type: 'uint256' },
      { indexed: false, name: 'recipient', type: 'address' },
      { indexed: false, name: 'amount0', type: 'uint256' },
      { indexed: false, name: 'amount1', type: 'uint256' },
    ],
    name: 'Collect',
    type: 'event',
  },
] as const satisfies Abi;

const UniswapV3PoolAbi = [
  {
    inputs: [],
    name: 'fee',
    outputs: [{ name: '', type: 'uint24' }],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [],
    name: 'factory',
    outputs: [{ name: '', type: 'address' }],
    stateMutability: 'view',
    type: 'function',
  },
] as const satisfies Abi;

export const migrator: Migrator<typeof id, UserData> = {
  id,
  name: 'Uniswap',
  icon,
  update,
  execute,
};
