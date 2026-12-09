import type { Namespace, TFunction } from 'react-i18next';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BoostPromoEntity } from '../../../../entities/promo.ts';
import type { VaultStandard } from '../../../../entities/vault.ts';
import type * as walletSelectors from '../../../../selectors/wallet.ts';
import type { BeefyState } from '../../../../store/types.ts';
import { baseWeth, bn, erc20Token, makeState } from '../../helpers/same-balance.test-helper.ts';
import { SwapAggregator } from '../../swap/SwapAggregator.ts';
import type {
  AllowanceTokenAmount,
  VaultIdentityDepositOption,
  VaultIdentityWithdrawOption,
} from '../../transact-types.ts';
import { StandardVaultType } from '../../vaults/StandardVaultType.ts';
import type { ZapTransactHelpers } from '../IStrategy.ts';
import { VaultIdentityStrategy } from '../vault/VaultIdentityStrategy.ts';
import { BoostStrategy, withBoost, withBoostShares } from './BoostStrategy.ts';

// the withdraw order is built for a connected user
vi.mock('../../../../selectors/wallet.ts', async importOriginal => ({
  ...(await importOriginal<typeof walletSelectors>()),
  selectWalletAddress: () => USER,
  selectWalletAddressOrThrow: () => USER,
}));

// a vault holding 40 WETH against 20 shares: 1 share is worth 2 WETH; the user holds 10 receipts and `walletShares`
let walletShares = 0;
let vaultBalanceWei = 40_000000000000000000n;
afterEach(() => {
  walletShares = 0;
  vaultBalanceWei = 40_000000000000000000n;
});
vi.mock('../../../rpc-contract/viem-contract.ts', () => ({
  fetchContract: (address: string) => ({
    read: {
      getPricePerFullShare: async () => 2_000000000000000000n,
      balance: async () => vaultBalanceWei,
      totalSupply: async () => 20_000000000000000000n,
      balanceOf: async () =>
        address === BOOST ? 10_000000000000000000n : BigInt(walletShares) * 10n ** 18n,
    },
  }),
}));

const ROUTER = '0xaEFB7C930b9181A31a0CDF0409375b78C059395C';
const MANAGER = '0x000000000000000000000000000000000000beef';
const BOOST = '0x000000000000000000000000000000000000b005';
const USER = '0x0000000000000000000000000000000000000001';
const mooWeth = erc20Token(
  'base',
  'mooBaseWETH',
  'mooBaseWETH',
  '0x000000000000000000000000000000000000d001',
  18
);

const receipt = erc20Token('base', 'moo_base-weth-boost', 'rmooBaseWETH', BOOST, 18);

const vault = {
  id: 'base-weth',
  type: 'standard',
  chainId: 'base',
  depositTokenAddress: baseWeth.address,
  contractAddress: mooWeth.address,
  receiptTokenAddress: mooWeth.address,
  assetIds: ['WETH'],
} as unknown as VaultStandard;

const boost = {
  id: 'moo_base-weth-boost',
  type: 'boost',
  chainId: 'base',
  vaultId: vault.id,
  contractAddress: BOOST,
  version: 2,
} as unknown as BoostPromoEntity;

function makeBaseState(): BeefyState {
  const state = makeState({
    ui: { transact: { swapSlippage: 0.01 } },
    user: {
      wallet: { address: USER },
      balance: {
        byAddress: {
          [USER]: {
            tokenAmount: {
              byChainId: {
                base: {
                  byTokenAddress: { [mooWeth.address]: { balance: bn(String(walletShares)) } },
                },
              },
              byBoostId: { [boost.id]: { balance: bn('10') } },
            },
          },
        },
      },
    },
  });
  const chainTokens = state.entities.tokens.byChainId.base!;
  for (const token of [mooWeth, receipt]) {
    chainTokens.byId[token.id] = token.address;
    chainTokens.byAddress[token.address] = token;
  }
  Object.assign(state.entities.tokens, { prices: { byOracleId: {} } });
  Object.assign(state.entities, {
    fees: { byId: {} },
    vaults: {
      byId: { [vault.id]: vault },
      contractData: { byVaultId: { [vault.id]: { pricePerFullShare: bn('2') } } },
    },
  });
  return state;
}

function makeBoosted(quotedAllowances?: AllowanceTokenAmount[]) {
  const state = makeBaseState();
  const getState = () => state;
  Object.assign(state.entities, { promos: { byId: { [boost.id]: boost } } });
  const plainHelpers = {
    vault,
    vaultType: new StandardVaultType(vault, getState),
    zap: { manager: MANAGER, router: ROUTER },
    swapAggregator: new SwapAggregator([]),
    getState,
  } as unknown as ZapTransactHelpers;
  // what getStrategyForOption builds for a boosted route
  const helpers = withBoostShares(plainHelpers, boost.id, quotedAllowances);

  return new BoostStrategy(
    new VaultIdentityStrategy({ strategyId: 'vault-identity' }, helpers),
    helpers,
    boost
  );
}

const identityOption = {
  id: 'vault-identity-base-weth-boost',
  strategyId: 'vault-identity',
  vaultId: vault.id,
  chainId: 'base',
  inputs: [baseWeth],
  wantedOutputs: [baseWeth],
  boostId: boost.id,
} as unknown as VaultIdentityDepositOption;

const tenWeth = { token: baseWeth, amount: bn('10'), max: false };
const withdrawOption = {
  id: 'vault-identity-base-weth-boost',
  strategyId: 'vault-identity',
  vaultId: vault.id,
  chainId: 'base',
  inputs: [baseWeth],
  wantedOutputs: [baseWeth],
  boostId: boost.id,
} as unknown as VaultIdentityWithdrawOption;
const allWeth = { token: baseWeth, amount: bn('20'), max: true };

describe('BoostStrategy deposit', () => {
  it('appends an estimated stake of the shares to the quote', async () => {
    const quote = await makeBoosted().fetchDepositQuote([tenWeth], identityOption);

    expect(quote.steps.map(step => step.type)).toEqual(['deposit', 'stake']);
    expect(quote.steps[1]).toEqual({
      type: 'stake',
      boostId: boost.id,
      inputs: [{ token: mooWeth, amount: bn('5') }],
    });
    expect(quote.allowances.map(allowance => allowance.spenderAddress)).toEqual([MANAGER]);
  });

  it('stakes the share floor and expects the receipt instead of the shares', async () => {
    const boosted = makeBoosted();
    const quote = await boosted.fetchDepositQuote([tenWeth], identityOption);

    const { zapRequest, expectedTokens, minBalances } =
      await boosted.fetchDepositUserlessZapBreakdown(quote);

    // 10 WETH at ppfs 2 is 5 shares, less 1% slippage; the receipt takes the share token's floor
    expect(zapRequest.order.outputs).toEqual([
      { token: BOOST, minOutputAmount: '4950000000000000000' },
      { token: mooWeth.address, minOutputAmount: '0' },
      { token: baseWeth.address, minOutputAmount: '0' },
    ]);
    expect(zapRequest.steps).toHaveLength(2);
    expect(zapRequest.steps[1]).toMatchObject({
      target: BOOST,
      tokens: [{ token: mooWeth.address, index: expect.any(Number) }],
    });
    expect(expectedTokens.map(token => token.address)).toEqual([BOOST, mooWeth.address]);
    expect(minBalances.get(mooWeth)).toEqual(bn('0'));
    expect(minBalances.get(expectedTokens[0])).toEqual(bn('5'));
  });
});

describe('BoostStrategy withdraw', () => {
  it('quotes MAX from the staked balance and prepends the unstake, pulling the receipt', async () => {
    const quote = await makeBoosted().fetchWithdrawQuote([allWeth], withdrawOption);

    expect(quote.steps.map(step => step.type)).toEqual(['unstake', 'withdraw']);
    expect(quote.steps[0]).toEqual({
      type: 'unstake',
      boostId: boost.id,
      outputs: [{ token: mooWeth, amount: bn('10') }],
    });
    // 10 staked shares at ppfs 2
    expect(quote.outputs).toEqual([{ token: baseWeth, amount: bn('20') }]);
    expect(quote.allowances).toEqual([
      { token: receipt, amount: bn('10'), spenderAddress: MANAGER },
    ]);
  });

  it('unstakes the receipt the router pulls and returns any leftover', async () => {
    const boosted = makeBoosted();
    const quote = await boosted.fetchWithdrawQuote([allWeth], withdrawOption);

    const { zapRequest, expectedTokens } = await boosted.fetchWithdrawUserlessZapBreakdown(quote);

    expect(zapRequest.order.inputs).toEqual([{ token: BOOST, amount: '10000000000000000000' }]);
    expect(zapRequest.steps).toHaveLength(2);
    expect(zapRequest.steps[0]).toMatchObject({
      target: BOOST,
      tokens: [{ token: BOOST, index: expect.any(Number) }],
    });
    expect(zapRequest.order.outputs).toContainEqual({ token: BOOST, minOutputAmount: '0' });
    expect(expectedTokens.map(token => token.address)).toEqual([baseWeth.address]);
  });

  it('MAX withdraws the wallet shares along with the staked ones', async () => {
    walletShares = 4;
    const boosted = makeBoosted();
    const quote = await boosted.fetchWithdrawQuote(
      [{ ...allWeth, amount: bn('28') }],
      withdrawOption
    );

    expect(quote.outputs).toEqual([{ token: baseWeth, amount: bn('28') }]);
    expect(quote.steps[0]).toMatchObject({ outputs: [{ token: mooWeth, amount: bn('10') }] });
    expect(quote.allowances).toEqual([
      { token: receipt, amount: bn('10'), spenderAddress: MANAGER },
      { token: mooWeth, amount: bn('4'), spenderAddress: MANAGER },
    ]);

    const { zapRequest } = await boosted.fetchWithdrawUserlessZapBreakdown(quote);
    expect(zapRequest.order.inputs).toEqual([
      { token: BOOST, amount: '10000000000000000000' },
      { token: mooWeth.address, amount: '4000000000000000000' },
    ]);
    expect(zapRequest.steps.map(step => step.target)).toEqual([BOOST, mooWeth.address]);
  });

  it('takes a partial withdraw from the wallet first and unstakes only the rest', async () => {
    walletShares = 4;
    const boosted = makeBoosted();
    const partial = { token: baseWeth, amount: bn('24'), max: false };
    const quote = await boosted.fetchWithdrawQuote([partial], withdrawOption);

    const { zapRequest } = await boosted.fetchWithdrawUserlessZapBreakdown(quote);
    expect(zapRequest.order.inputs).toEqual([
      { token: BOOST, amount: '8000000000000000000' },
      { token: mooWeth.address, amount: '4000000000000000000' },
    ]);
  });

  // the app's balances are read when the route is built; `walletShares` set later is only on chain
  it('pulls no wallet shares the quote did not approve', async () => {
    const boosted = makeBoosted();
    const quote = await boosted.fetchWithdrawQuote([tenWeth], withdrawOption);
    expect(quote.allowances).toEqual([
      { token: receipt, amount: bn('5'), spenderAddress: MANAGER },
    ]);

    walletShares = 4;
    const { zapRequest } = await boosted.fetchWithdrawUserlessZapBreakdown(quote);
    expect(zapRequest.order.inputs).toEqual([{ token: BOOST, amount: '5000000000000000000' }]);
  });

  it('MAX unstakes only the boost when the quote saw no wallet shares', async () => {
    const boosted = makeBoosted();
    const quote = await boosted.fetchWithdrawQuote([allWeth], withdrawOption);

    walletShares = 4;
    const { zapRequest } = await boosted.fetchWithdrawUserlessZapBreakdown(quote);
    expect(zapRequest.order.inputs).toEqual([{ token: BOOST, amount: '10000000000000000000' }]);
  });

  // the step rebuilds the route from the app's balances, which may have changed since the quote
  it('MAX follows the quote when the app sees new wallet shares before the order is built', async () => {
    const quote = await makeBoosted().fetchWithdrawQuote([allWeth], withdrawOption);

    walletShares = 4;
    const { zapRequest } = await makeBoosted(quote.allowances).fetchWithdrawUserlessZapBreakdown(
      quote
    );
    expect(zapRequest.order.inputs).toEqual([{ token: BOOST, amount: '10000000000000000000' }]);
  });

  it('MAX follows the quote when the app loses sight of wallet shares before the order is built', async () => {
    walletShares = 4;
    const quote = await makeBoosted().fetchWithdrawQuote(
      [{ ...allWeth, amount: bn('28') }],
      withdrawOption
    );

    walletShares = 0;
    const rebuilt = makeBoosted(quote.allowances);
    walletShares = 4;
    const { zapRequest } = await rebuilt.fetchWithdrawUserlessZapBreakdown(quote);
    expect(zapRequest.order.inputs).toEqual([
      { token: BOOST, amount: '10000000000000000000' },
      { token: mooWeth.address, amount: '4000000000000000000' },
    ]);
  });

  it('quotes no unstake when the wallet covers the amount', async () => {
    walletShares = 4;
    const partial = { token: baseWeth, amount: bn('8'), max: false };
    const quote = await makeBoosted().fetchWithdrawQuote([partial], withdrawOption);

    expect(quote.steps.map(step => step.type)).toEqual(['withdraw']);
    expect(quote.allowances).toEqual([
      { token: mooWeth, amount: bn('4'), spenderAddress: MANAGER },
    ]);
  });

  it('names the step an unstake only when the quote unstakes', async () => {
    const t = ((key: string, options?: { type?: string }) =>
      options?.type ?? key) as unknown as TFunction<Namespace>;
    walletShares = 4;
    const boosted = makeBoosted();
    const covered = { token: baseWeth, amount: bn('8'), max: false };
    const short = { token: baseWeth, amount: bn('12'), max: false };

    const plain = await boosted.fetchWithdrawQuote([covered], withdrawOption);
    expect((await boosted.fetchWithdrawStep(plain, t)).message).toBe('Withdraw-noun');
    const unstaking = await boosted.fetchWithdrawQuote([short], withdrawOption);
    expect((await boosted.fetchWithdrawStep(unstaking, t)).message).toBe('Unstake-Withdraw-noun');
  });

  // the wallet came up short since the quote: the order then reverts rather than pull an unapproved receipt
  it('pulls no receipt the quote did not approve', async () => {
    walletShares = 4;
    const boosted = makeBoosted();
    const partial = { token: baseWeth, amount: bn('8'), max: false };
    const quote = await boosted.fetchWithdrawQuote([partial], withdrawOption);

    walletShares = 2;
    const { zapRequest } = await boosted.fetchWithdrawUserlessZapBreakdown(quote);
    expect(zapRequest.order.inputs).toEqual([
      { token: mooWeth.address, amount: '4000000000000000000' },
    ]);
    expect(zapRequest.steps.map(step => step.target)).not.toContain(BOOST);
  });

  it('keeps a partial to the quote split when the wallet grew before the order is built', async () => {
    walletShares = 4;
    const boosted = makeBoosted();
    const partial = { token: baseWeth, amount: bn('12'), max: false };
    const quote = await boosted.fetchWithdrawQuote([partial], withdrawOption);
    expect(quote.allowances).toEqual([
      { token: receipt, amount: bn('2'), spenderAddress: MANAGER },
      { token: mooWeth, amount: bn('4'), spenderAddress: MANAGER },
    ]);

    walletShares = 8;
    const { zapRequest } = await boosted.fetchWithdrawUserlessZapBreakdown(quote);
    expect(zapRequest.order.inputs).toEqual([
      { token: BOOST, amount: '2000000000000000000' },
      { token: mooWeth.address, amount: '4000000000000000000' },
    ]);
  });

  it('skips the unstake when the share price rose enough for the wallet to cover it', async () => {
    walletShares = 4;
    const boosted = makeBoosted();
    const partial = { token: baseWeth, amount: bn('12'), max: false };
    const quote = await boosted.fetchWithdrawQuote([partial], withdrawOption);

    // 60 WETH against 20 shares: 12 WETH is now 4 shares, all in the wallet
    vaultBalanceWei = 60_000000000000000000n;
    const { zapRequest } = await boosted.fetchWithdrawUserlessZapBreakdown(quote);
    expect(zapRequest.order.inputs).toEqual([
      { token: mooWeth.address, amount: '4000000000000000000' },
    ]);
    expect(zapRequest.steps.map(step => step.target)).not.toContain(BOOST);
    expect(zapRequest.order.outputs.map(output => output.token)).not.toContain(BOOST);
  });
});

describe('withBoost / withBoostShares', () => {
  it('refuse a boost of another vault', () => {
    const state = makeBaseState();
    Object.assign(state.entities, { promos: { byId: { [boost.id]: boost } } });
    const getState = () => state;
    const other = { ...vault, id: 'base-other' } as VaultStandard;
    const helpers = {
      vault: other,
      vaultType: new StandardVaultType(other, getState),
      getState,
    } as unknown as ZapTransactHelpers;
    const identity = new VaultIdentityStrategy({ strategyId: 'vault-identity' }, helpers);

    expect(() => withBoost(identity, helpers, boost.id)).toThrow(/is for vault base-weth/);
    expect(() => withBoostShares(helpers, boost.id)).toThrow(/is for vault base-weth/);
  });
});
