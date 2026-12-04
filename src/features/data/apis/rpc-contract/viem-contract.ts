import {
  type Abi,
  type Address,
  type ContractFunctionArgs,
  type ContractFunctionName,
  type ContractFunctionParameters,
  type GetMutabilityAwareValue,
  getContract,
} from 'viem';
import type { ChainId } from '../../entities/chain.ts';
import { rpcClientManager } from './rpc-manager.ts';

export const fetchContract = <TAbi extends Abi>(
  address: string,
  abi: TAbi,
  chainId: ChainId,
  withMulticall: boolean = true
) => {
  const chainClients = rpcClientManager.getClients(chainId);
  const publicClient = withMulticall ? chainClients.batchCallClient : chainClients.singleCallClient;
  return getContract({ address: address as Address, abi, client: publicClient });
};

type WriteMutability = 'nonpayable' | 'payable';

export type TxCall = {
  address: Address;
  abi: Abi;
  functionName: string;
  args?: readonly unknown[];
  value?: bigint;
};

export function contractCall<
  const TAbi extends Abi,
  TFunctionName extends ContractFunctionName<TAbi, WriteMutability>,
  const TArgs extends ContractFunctionArgs<TAbi, WriteMutability, TFunctionName>,
>(
  call: ContractFunctionParameters<TAbi, WriteMutability, TFunctionName, TArgs> &
    GetMutabilityAwareValue<TAbi, WriteMutability, TFunctionName, bigint, TArgs>
): TxCall {
  return call as TxCall;
}
