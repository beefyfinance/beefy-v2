import { createConfig, mock, SwitchChainNotSupportedError } from '@wagmi/core';
import { BaseError, http, ResourceUnavailableRpcError, UserRejectedRequestError } from 'viem';
import { mainnet } from 'viem/chains';
import { describe, expect, it } from 'vitest';
import { isUserRejection, toWalletError } from './wallet-errors.ts';

const config = createConfig({
  chains: [mainnet],
  connectors: [mock({ accounts: ['0x1111111111111111111111111111111111111111'] })],
  transports: { [mainnet.id]: http() },
});
const [connector] = config.connectors;

function withCode(message: string, code: number): Error {
  return Object.assign(new Error(message), { code });
}

describe('isUserRejection', () => {
  it.each([
    {
      description: 'a viem UserRejectedRequestError',
      error: new UserRejectedRequestError(new Error('User denied account authorization.')),
    },
    { description: 'a plain object with code 4001', error: { code: 4001 } },
    { description: 'an Error with code 4001', error: withCode('User denied.', 4001) },
    {
      description: 'a viem BaseError caused by a UserRejectedRequestError',
      error: new BaseError('Connection failed.', {
        cause: new UserRejectedRequestError(new Error('User denied.')),
      }),
    },
    {
      description: 'a viem BaseError with a 4001 error deeper in its causes',
      error: new BaseError('Outer.', {
        cause: new BaseError('Inner.', { cause: withCode('User denied.', 4001) }),
      }),
    },
  ])('is true for $description', ({ error }) => {
    expect(isUserRejection(error)).toBe(true);
  });

  it.each([
    {
      description: 'a viem ResourceUnavailableRpcError',
      error: new ResourceUnavailableRpcError(new Error('Already processing.')),
    },
    { description: 'a plain object with code -32002', error: { code: -32002 } },
    { description: 'a plain Error', error: new Error('User rejected the request.') },
    { description: 'a plain object with code "4001"', error: { code: '4001' } },
    {
      description: 'a viem BaseError without a rejection in its causes',
      error: new BaseError('Outer.', { cause: new Error('Inner.') }),
    },
    { description: 'undefined', error: undefined },
    { description: 'null', error: null },
    { description: 'a string', error: 'User rejected the request.' },
  ])('is false for $description', ({ error }) => {
    expect(isUserRejection(error)).toBe(false);
  });
});

describe('toWalletError', () => {
  describe('pending-request', () => {
    it('maps a viem ResourceUnavailableRpcError', () => {
      const error = new ResourceUnavailableRpcError(new Error('Already processing.'));

      expect(toWalletError(error)).toStrictEqual({
        error: 'pending-request',
        detail: error.shortMessage,
      });
    });

    it('maps a plain object with code -32002', () => {
      expect(toWalletError({ code: -32002 })).toStrictEqual({ error: 'pending-request' });
    });

    it('maps a plain object with code -32002 and a message', () => {
      expect(
        toWalletError({ code: -32002, message: 'Already processing eth_requestAccounts.' })
      ).toStrictEqual({
        error: 'pending-request',
        detail: 'Already processing eth_requestAccounts.',
      });
    });

    it('maps an Error with code -32002', () => {
      expect(toWalletError(withCode('Already processing.', -32002))).toStrictEqual({
        error: 'pending-request',
        detail: 'Already processing.',
      });
    });

    it('maps a viem BaseError with -32002 in its causes', () => {
      const error = new BaseError('Connection failed.', {
        cause: new BaseError('Inner.', { cause: withCode('Already processing.', -32002) }),
      });

      expect(toWalletError(error)).toStrictEqual({
        error: 'pending-request',
        detail: 'Connection failed.',
      });
    });

    it.each([
      {
        description: 'a plain object with code -32001 and an already processing connect message',
        error: { code: -32001, message: 'Already processing connect. Please wait.' },
      },
      {
        description: 'a plain object with code -32001 and an already processing unlock message',
        error: { code: -32001, message: 'Already processing unlock. Please wait.' },
      },
      {
        description: 'an Error with an already processing message and no code',
        error: new Error('Already processing connect. Please wait.'),
      },
      {
        description: 'an Error with an already processing message in another casing',
        error: withCode('ALREADY PROCESSING connect. Please wait.', -32001),
      },
    ])('maps $description', ({ error }) => {
      expect(toWalletError(error)).toStrictEqual({
        error: 'pending-request',
        detail: error.message,
      });
    });

    it('maps a viem BaseError with an already processing message in its causes', () => {
      const error = new BaseError('Connection failed.', {
        cause: new BaseError('Inner.', {
          cause: withCode('Already processing connect. Please wait.', -32001),
        }),
      });

      expect(toWalletError(error)).toStrictEqual({
        error: 'pending-request',
        detail: 'Connection failed.',
      });
    });
  });

  describe('expired', () => {
    it('maps the Error the WalletConnect provider throws when the proposal expires', () => {
      expect(toWalletError(new Error('Proposal expired'))).toStrictEqual({
        error: 'expired',
        detail: 'Proposal expired',
      });
    });

    it('maps the WalletConnect proposal expiry object', () => {
      expect(toWalletError({ message: 'Proposal expired', code: 0 })).toStrictEqual({
        error: 'expired',
        detail: 'Proposal expired',
      });
    });

    it('maps a viem BaseError caused by a proposal expiry', () => {
      const error = new BaseError('Connection failed.', { cause: new Error('Proposal expired') });

      expect(toWalletError(error)).toStrictEqual({
        error: 'expired',
        detail: 'Connection failed.',
      });
    });
  });

  describe('unsupported', () => {
    it('maps a SwitchChainNotSupportedError with its short message', () => {
      const error = new SwitchChainNotSupportedError({ connector });

      expect(error.message).not.toBe(error.shortMessage);
      expect(toWalletError(error)).toStrictEqual({
        error: 'unsupported',
        detail: error.shortMessage,
      });
    });
  });

  describe('unknown', () => {
    it.each([
      { description: 'a plain Error', error: new Error('Something broke.') },
      { description: 'a plain object with a message', error: { message: 'Something broke.' } },
      { description: 'an Error with another code', error: withCode('Something broke.', -32603) },
      {
        description: 'an Error with code -32001 and another message',
        error: withCode('Resource not found.', -32001),
      },
      { description: 'an Error with another expiry message', error: new Error('Request expired') },
    ])('maps $description', ({ error }) => {
      expect(toWalletError(error)).toStrictEqual({ error: 'unknown', detail: error.message });
    });
  });

  describe('detail', () => {
    it('is the short message of a viem BaseError', () => {
      const error = new BaseError('Short message.', { details: 'Long details.' });

      expect(error.message).not.toBe('Short message.');
      expect(toWalletError(error)).toStrictEqual({ error: 'unknown', detail: 'Short message.' });
    });

    it.each([
      { description: 'a string', error: 'Something broke.' },
      { description: 'undefined', error: undefined },
      { description: 'null', error: null },
      { description: 'an object with a non-string message', error: { message: 42 } },
      { description: 'an Error with an empty message', error: new Error('') },
    ])('is absent for $description', ({ error }) => {
      expect(toWalletError(error)).toStrictEqual({ error: 'unknown' });
    });
  });
});
