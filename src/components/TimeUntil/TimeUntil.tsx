import { isAfter, isDate } from 'date-fns';
import { memo, type ReactNode, useEffect, useMemo, useState } from 'react';
import { type FormatTimeUntilOptions, formatTimeUntil } from '../../helpers/date.ts';

export type CountdownProps = {
  time: Date;
  renderFuture?: (formatted: string) => ReactNode;
  renderPast?: ReactNode | (() => ReactNode);
} & FormatTimeUntilOptions;

export const Countdown = memo(function Countdown({
  time,
  renderFuture,
  renderPast,
  maxParts,
  minParts,
  padLength,
  from,
  labels,
  separator,
}: CountdownProps) {
  const timeUntilOptions = useMemo<FormatTimeUntilOptions>(
    () => ({ maxParts, minParts, padLength, from, labels, separator }),
    [maxParts, minParts, padLength, from, labels, separator]
  );
  const [status, setStatus] = useState<'past' | 'future'>(() =>
    isAfter(timeUntilOptions.from || new Date(), time) ? 'past' : 'future'
  );
  const [formatted, setFormatted] = useState(() => formatTimeUntil(time, timeUntilOptions));

  useEffect(() => {
    if (status === 'past') {
      return;
    }

    const handle = setInterval(() => {
      const now = timeUntilOptions.from || new Date();
      setFormatted(formatTimeUntil(time, { ...timeUntilOptions, from: now }));

      if (isAfter(now, time)) {
        setStatus('past');
        clearInterval(handle);
      }
    }, 1000);

    return () => clearInterval(handle);
  }, [time, timeUntilOptions, status]);

  if (status === 'future' || !renderPast) {
    return <>{renderFuture ? renderFuture(formatted) : formatted}</>;
  }

  return typeof renderPast === 'function' ? renderPast() : renderPast;
});

export type TimeUntilProps = {
  time?: Date;
} & Omit<CountdownProps, 'time'>;

export const TimeUntil = memo(function TimeUntil({ time, ...rest }: TimeUntilProps) {
  if (time && isDate(time)) {
    return <Countdown time={time} {...rest} />;
  }

  return null;
});
