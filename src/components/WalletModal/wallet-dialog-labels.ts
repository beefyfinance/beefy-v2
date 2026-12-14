import { createContext, type RefObject, useContext } from 'react';

export type WalletDialogLabels = {
  titleId: string;
  bodyId: string;
  headingRef: RefObject<HTMLHeadingElement>;
};

export const WalletDialogLabelsContext = createContext<WalletDialogLabels | undefined>(undefined);

export function useWalletDialogLabels(): WalletDialogLabels {
  const labels = useContext(WalletDialogLabelsContext);
  if (!labels) {
    throw new Error('useWalletDialogLabels must be used inside WalletDialog');
  }
  return labels;
}
