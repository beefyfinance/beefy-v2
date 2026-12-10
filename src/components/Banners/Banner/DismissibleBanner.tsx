import { memo, useCallback } from 'react';
import { useLocalStorageBoolean } from '../../../helpers/useLocalStorageBoolean.ts';
import { Banner } from './Banner.tsx';
import type { DismissibleBannerProps } from './types.ts';

export const DismissibleBanner = memo<DismissibleBannerProps>(function DismissibleBanner({
  id,
  ...rest
}) {
  const [hideBanner, setHideBanner] = useLocalStorageBoolean(`banner.${id}`, false);

  const closeBanner = useCallback(() => {
    setHideBanner(true);
  }, [setHideBanner]);

  if (hideBanner) {
    return null;
  }

  return <Banner {...rest} onClose={closeBanner} />;
});
