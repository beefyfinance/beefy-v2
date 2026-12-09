import {
  type ChangeEventHandler,
  type CSSProperties,
  type MouseEventHandler,
  memo,
  type ReactNode,
  useCallback,
  useMemo,
} from 'react';
import { css } from '#styles/css';
import { BIG_ZERO } from '../../../../../../helpers/big-number.ts';
import { legacyMakeStyles } from '../../../../../../helpers/mui.ts';
import { StepContent } from '../../../../../data/reducers/wallet/stepper-types.ts';
import { selectStepperStepContent } from '../../../../../data/selectors/stepper.ts';
import { selectTransactForceSelection } from '../../../../../data/selectors/transact.ts';
import { useAppSelector } from '../../../../../data/store/hooks.ts';
import { AmountInput, type AmountInputProps } from '../AmountInput/AmountInput.tsx';
import { styles } from './styles.ts';

type AmountInputWithSliderProps = AmountInputProps & {
  endAdornment?: ReactNode;
  warning?: boolean;
};

const useStyles = legacyMakeStyles(styles);

export const AmountInputWithSlider = memo(function AmountInputWithSlider({
  value,
  maxValue,
  onChange,
  tokenDecimals,
  css: cssProp,
  price,
  endAdornment,
  warning,
}: AmountInputWithSliderProps) {
  const forceSelection = useAppSelector(selectTransactForceSelection);
  const stepContent = useAppSelector(selectStepperStepContent);
  const isBridging =
    stepContent === StepContent.BridgingTx || stepContent === StepContent.SuccessTx;
  const classes = useStyles();
  const sliderValue = useMemo(() => {
    return value
      .times(100)
      .dividedBy(maxValue.gt(BIG_ZERO) ? maxValue : 1)
      .toNumber();
  }, [maxValue, value]);

  const error = useMemo(() => {
    if (isBridging) return false;
    return value.gt(maxValue);
  }, [maxValue, value, isBridging]);

  const handlePercentChange = useCallback<(v: number) => void>(
    value => {
      if (onChange) {
        const isMax = value === 100;
        onChange(isMax ? maxValue : maxValue.multipliedBy(value / 100), isMax);
      }
    },
    [maxValue, onChange]
  );

  const handleSliderChange = useCallback<ChangeEventHandler<HTMLInputElement>>(
    e => {
      handlePercentChange(parseInt(e.target.value, 10) || 0);
    },
    [handlePercentChange]
  );

  const handleButtonClick = useCallback<MouseEventHandler<HTMLButtonElement>>(
    e => {
      handlePercentChange(parseInt(e.currentTarget.value, 10) || 0);
    },
    [handlePercentChange]
  );

  return (
    <div className={css(styles.inputContainer)}>
      <AmountInput
        css={css.raw(styles.input, cssProp)}
        errorCss={styles.errorInput}
        warningCss={styles.warningInput}
        value={value}
        maxValue={maxValue}
        tokenDecimals={tokenDecimals}
        onChange={onChange}
        error={error}
        allowInputAboveBalance={true}
        fullWidth={true}
        price={price}
        endAdornment={endAdornment}
        disabled={forceSelection}
        warning={warning}
      />
      <input
        disabled={forceSelection}
        className={css(
          styles.slider,
          (!error || !warning) && !forceSelection && styles.sliderBackground,
          error && !forceSelection && styles.errorRange,
          warning && !error && !forceSelection && styles.warningRange,
          forceSelection && styles.sliderDisabled
        )}
        style={{ '--value': `${sliderValue}%` } as CSSProperties}
        onChange={handleSliderChange}
        value={sliderValue}
        type="range"
        min="0"
        max="100"
      />
      <div className={classes.dataList}>
        {[0, 25, 50, 75, 100].map(item => (
          <button
            type="button"
            className={css(
              styles.itemList,
              item === sliderValue && !error && styles.active,
              forceSelection && styles.itemDisabled
            )}
            value={item}
            onClick={handleButtonClick}
            key={`index-${item}`}
            disabled={forceSelection}
          >{`${item}%`}</button>
        ))}
      </div>
    </div>
  );
});
