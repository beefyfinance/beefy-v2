import { useCallback, useState } from 'react';
import { safeStorage } from './storage.ts';

export function useLocalStorageBoolean(
  key: string,
  defaultValue: boolean
): [boolean, (value: boolean) => void] {
  const [value, setValue] = useState(() => {
    const storageValue = safeStorage.getItem(key);
    return storageValue === null ? defaultValue : storageValue === 'true';
  });

  const wrappedSetValue = useCallback(
    (value: boolean) => {
      setValue(value);
      safeStorage.setItem(key, value.toString());
    },
    [key]
  );

  return [value, wrappedSetValue];
}
