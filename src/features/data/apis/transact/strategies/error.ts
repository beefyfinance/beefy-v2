import { miniSerializeError } from '@reduxjs/toolkit';
import { BIG_ZERO } from '../../../../../helpers/big-number.ts';
import type { ClmActionable } from '../../beefy/beefy-clm-pool.ts';
import type { TokenAmount } from '../transact-types.ts';
import type {
  SerializedError,
  SerializedQuoteCowcentratedNoSingleSideError,
  SerializedQuoteCowcentratedNotActionableError,
  SerializedQuoteCowcentratedNotCalmError,
  SerializedQuoteYieldBasisDepositError,
} from './error-types.ts';

export class QuoteChangedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'QuoteChangedError';
  }
}

abstract class SerializableError extends Error {
  serialize(): SerializedError {
    return miniSerializeError(this);
  }
}

export class QuoteCowcentratedNoSingleSideError extends SerializableError {
  public static readonly name = 'QuoteCowcentratedNoSingleSideError';
  public readonly name = QuoteCowcentratedNoSingleSideError.name;
  public readonly inputToken: string;
  public readonly neededToken: string;

  constructor(inputs: TokenAmount[]) {
    super("This position can't accept single-sided deposits right now.");

    if (inputs[0].amount.gt(BIG_ZERO)) {
      this.inputToken = inputs[0].token.symbol;
      this.neededToken = inputs[1].token.symbol;
    } else {
      this.inputToken = inputs[1].token.symbol;
      this.neededToken = inputs[0].token.symbol;
    }
  }

  serialize(): SerializedQuoteCowcentratedNoSingleSideError {
    return {
      ...miniSerializeError(this),
      name: this.name,
      inputToken: this.inputToken,
      neededToken: this.neededToken,
    };
  }

  static match(error: SerializedError): error is SerializedQuoteCowcentratedNoSingleSideError {
    return error.name === QuoteCowcentratedNoSingleSideError.name;
  }
}

export class QuoteCowcentratedNotCalmError extends SerializableError {
  public static readonly name = 'QuoteCowcentratedNotCalmError';
  public readonly name = QuoteCowcentratedNotCalmError.name;

  constructor(public readonly action: 'deposit' | 'withdraw') {
    super(
      `${
        action === 'withdraw' ? 'Withdraws' : 'New deposits'
      } are temporarily unavailable as the current price is outside the calm zone. Please wait a few minutes and try again.`
    );
  }

  serialize(): SerializedQuoteCowcentratedNotCalmError {
    return {
      ...miniSerializeError(this),
      name: this.name,
      action: this.action,
    };
  }

  static match(error: SerializedError): error is SerializedQuoteCowcentratedNotCalmError {
    return error.name === QuoteCowcentratedNotCalmError.name;
  }
}

export class QuoteCowcentratedNotActionableError extends SerializableError {
  public static readonly name = 'QuoteCowcentratedNotActionableError';
  public readonly name = QuoteCowcentratedNotActionableError.name;

  constructor(
    public readonly action: 'deposit' | 'withdraw',
    public readonly actionableAt: number
  ) {
    super(
      `${
        action === 'withdraw' ? 'Withdrawals' : 'New deposits'
      } are temporarily unavailable as the vault is processing a recent transaction. Please wait and try again.`
    );
  }

  serialize(): SerializedQuoteCowcentratedNotActionableError {
    return {
      ...miniSerializeError(this),
      name: this.name,
      action: this.action,
      actionableAt: this.actionableAt,
    };
  }

  static match(error: SerializedError): error is SerializedQuoteCowcentratedNotActionableError {
    return error.name === QuoteCowcentratedNotActionableError.name;
  }
}

/** Throws if the CLM would revert the action now: not calm, or still in its post-action lock. */
export function assertCowcentratedActionable(
  action: 'deposit' | 'withdraw',
  isCalm: boolean,
  actionable: ClmActionable
) {
  // not-calm takes precedence: it re-quotes on a short timer, so it's the more actionable of the two
  if (!isCalm) {
    throw new QuoteCowcentratedNotCalmError(action);
  }
  if (!actionable.actionable) {
    throw new QuoteCowcentratedNotActionableError(action, actionable.actionableAt);
  }
}

export class QuoteYieldBasisDepositError extends SerializableError {
  public static readonly name = 'QuoteYieldBasisDepositError';
  public readonly name = QuoteYieldBasisDepositError.name;

  constructor(public readonly reason: SerializedQuoteYieldBasisDepositError['reason']) {
    super(
      reason === 'closed'
        ? "New deposits are temporarily unavailable as YieldBasis isn't accepting them. Please try again later."
        : 'Selected amount is above the current YieldBasis deposit limit. Reduce the amount or try again later.'
    );
  }

  serialize(): SerializedQuoteYieldBasisDepositError {
    return {
      ...miniSerializeError(this),
      name: this.name,
      reason: this.reason,
    };
  }

  static match(error: SerializedError): error is SerializedQuoteYieldBasisDepositError {
    return error.name === QuoteYieldBasisDepositError.name;
  }
}

export class CrossChainBridgeBelowFeeError extends SerializableError {
  public static readonly name = 'CrossChainBridgeBelowFeeError';
  public readonly name = CrossChainBridgeBelowFeeError.name;

  static match(error: SerializedError): boolean {
    return error.name === CrossChainBridgeBelowFeeError.name;
  }
}

export function isSerializableError(error: unknown): error is SerializableError {
  return !!error && error instanceof SerializableError;
}

export function serializeError(error: unknown): SerializedError {
  if (isSerializableError(error)) {
    return error.serialize();
  }

  return miniSerializeError(error);
}
