import { miniSerializeError } from '@reduxjs/toolkit';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { timeout } from '../helpers/promises.ts';
import { useIsMounted } from './useIsMounted.ts';

export type UseCopyToClipboardOptions = {
  /** set result back to idle after this many ms */
  clearResultAfter?: number | null;
  /** mark copy as failed after this many ms */
  timeoutAfter?: number;
};

export type UseCopyToClipboardReturn = {
  status: 'idle' | 'pending' | 'success' | 'error';
  error: string | undefined;
  copy: (text: string) => void;
  reset: () => void;
};

async function writeToClipboard(text: string) {
  if (!navigator.clipboard) {
    throw new Error('Clipboard API not available');
  }
  await navigator.clipboard.writeText(text);
}

export function useCopyToClipboard({
  clearResultAfter = 3000,
  timeoutAfter = 3000,
}: UseCopyToClipboardOptions = {}): UseCopyToClipboardReturn {
  const isMounted = useIsMounted();
  const [status, setStatus] = useState<UseCopyToClipboardReturn['status']>('idle');
  const [error, setError] = useState<UseCopyToClipboardReturn['error']>(undefined);
  const reset = useCallback(() => {
    setStatus('idle');
    setError(undefined);
  }, []);

  const copy = useCallback(
    (text: string) => {
      setStatus('pending');
      Promise.race([writeToClipboard(text), timeout(timeoutAfter, 'Copy to clipboard timed out')])
        .then(() => {
          if (isMounted()) {
            setStatus(oldStatus => (oldStatus === 'pending' ? 'success' : oldStatus));
          } else {
            console.debug('Component unmounted before clipboard write succeeded');
          }
        })
        .catch(e => {
          if (isMounted()) {
            setError(miniSerializeError(e).message);
            setStatus(oldStatus => (oldStatus === 'pending' ? 'error' : oldStatus));
          } else {
            console.debug('Component unmounted before clipboard write failed', e);
          }
        });
    },
    [isMounted, timeoutAfter]
  );

  useEffect(() => {
    if (clearResultAfter !== null && (status === 'success' || status === 'error')) {
      const timer = setTimeout(() => {
        reset();
      }, clearResultAfter);
      return () => clearTimeout(timer);
    }
  }, [status, reset, clearResultAfter]);

  return useMemo(() => ({ status, error, copy, reset }), [status, error, copy, reset]);
}
