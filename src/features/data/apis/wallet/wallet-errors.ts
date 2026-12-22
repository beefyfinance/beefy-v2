import { SwitchChainNotSupportedError, BaseError as WagmiBaseError } from '@wagmi/core';
import { BaseError, ResourceUnavailableRpcError, UserRejectedRequestError } from 'viem';
import { isRecord } from '../../../../helpers/object.ts';
import type { WalletErrorKind } from './connection-types.ts';

const PROPOSAL_EXPIRED_MESSAGE = 'Proposal expired';
const ALREADY_PROCESSING_MESSAGE = /already processing/i;

export function isUserRejection(error: unknown): boolean {
  return inChain(error, value => hasCode(value, UserRejectedRequestError.code));
}

export function toWalletError(error: unknown): { error: WalletErrorKind; detail?: string } {
  const kind = kindOf(error);
  const detail = detailOf(error);
  return detail ? { error: kind, detail } : { error: kind };
}

function kindOf(error: unknown): WalletErrorKind {
  if (inChain(error, isPendingRequest)) {
    return 'pending-request';
  }
  if (inChain(error, value => messageOf(value) === PROPOSAL_EXPIRED_MESSAGE)) {
    return 'expired';
  }
  if (inChain(error, value => value instanceof SwitchChainNotSupportedError)) {
    return 'unsupported';
  }
  return 'unknown';
}

function isPendingRequest(value: unknown): boolean {
  const message = messageOf(value);
  return (
    hasCode(value, ResourceUnavailableRpcError.code) ||
    (message !== undefined && ALREADY_PROCESSING_MESSAGE.test(message))
  );
}

function inChain(error: unknown, matches: (value: unknown) => boolean): boolean {
  return error instanceof BaseError ? error.walk(matches) !== null : matches(error);
}

function hasCode(value: unknown, code: number): boolean {
  return isRecord(value) && value.code === code;
}

function detailOf(error: unknown): string | undefined {
  return error instanceof BaseError || error instanceof WagmiBaseError
    ? error.shortMessage
    : messageOf(error);
}

function messageOf(value: unknown): string | undefined {
  return isRecord(value) && typeof value.message === 'string' ? value.message : undefined;
}
