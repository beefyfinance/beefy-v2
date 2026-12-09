import { memo, type RefObject, useCallback, useEffect, useId, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { styled } from '#styles/jsx';
import { doDisconnectWallet } from '../../features/data/actions/wallet.ts';
import { WALLET_GROUPS } from '../../features/data/apis/wallet/definitions/groups.ts';
import type { PlatformKind } from '../../features/data/apis/wallet/platform.ts';
import type { WalletOption } from '../../features/data/apis/wallet/registry-types.ts';
import type { WalletRef } from '../../features/data/reducers/wallet/wallet-types.ts';
import {
  selectIsWalletConnected,
  selectWalletAddress,
  selectWalletListSections,
  selectWalletOptionsStatus,
  selectWalletPlatform,
} from '../../features/data/selectors/wallet.ts';
import { useAppDispatch, useAppSelector } from '../../features/data/store/hooks.ts';
import { formatAddressShort } from '../../helpers/format.ts';
import ExpandMore from '../../images/icons/mui/ExpandMore.svg?react';
import Refresh from '../../images/icons/mui/Refresh.svg?react';
import { IconLoader } from '../IconLoader/IconLoader.tsx';
import { Scrollable } from '../Scrollable/Scrollable.tsx';
import { TextLoader } from '../TextLoader/TextLoader.tsx';
import { WalletRow, type WalletRowKind } from './WalletRow.tsx';
import { TextButton } from './WalletStepLayout.tsx';
import { ActionButton, Actions, TapTarget } from './wallet-step-styles.ts';

const PLACEHOLDER_ROWS = 3;
const [MORE_GROUP] = WALLET_GROUPS;

export type WalletListProps = {
  rejected: WalletRef | undefined;
  moreOpen: boolean;
  onOpenMore: () => void;
};

export const WalletList = memo(function WalletList({
  rejected,
  moreOpen,
  onOpenMore,
}: WalletListProps) {
  const status = useAppSelector(selectWalletOptionsStatus);

  return (
    <>
      {status === 'loading' ? (
        <LoadingList />
      ) : status === 'failed' ? (
        <FailedList />
      ) : (
        <ReadyList rejected={rejected} moreOpen={moreOpen} onOpenMore={onOpenMore} />
      )}
      <ForgetFooter />
    </>
  );
});

const LoadingList = memo(function LoadingList() {
  const { t } = useTranslation();

  return (
    <ListBody aria-busy="true">
      <ListStatus role="status">{t('WalletModal-LoadingWallets')}</ListStatus>
      <Placeholders aria-hidden="true">
        {Array.from({ length: PLACEHOLDER_ROWS }, (_, index) => (
          <PlaceholderRow key={index}>
            <IconLoader size={36} />
            <TextLoader placeholder="Wallet name here" />
          </PlaceholderRow>
        ))}
      </Placeholders>
    </ListBody>
  );
});

const FailedList = memo(function FailedList() {
  const { t } = useTranslation();

  const handleReload = useCallback(() => {
    window.location.reload();
  }, []);

  return (
    <Failed>
      <FailedTitle>{t('WalletModal-LoadFailed-Title')}</FailedTitle>
      <FailedText>{t('WalletModal-LoadFailed')}</FailedText>
      <Actions>
        <ActionButton type="button" variant="cta" fullWidth={true} onClick={handleReload}>
          <Refresh aria-hidden={true} />
          {t('WalletModal-Reload')}
        </ActionButton>
      </Actions>
    </Failed>
  );
});

type Section = {
  kind: WalletRowKind;
  label: string;
  options: WalletOption[];
};

const ReadyList = memo(function ReadyList({ rejected, moreOpen, onOpenMore }: WalletListProps) {
  const { t } = useTranslation();
  const platform = useAppSelector(selectWalletPlatform);
  const { lastUsed, detected, other, more } = useAppSelector(selectWalletListSections);
  const firstMoreRef = useRef<HTMLButtonElement>(null);
  const focusFirstMore = useRef(false);

  const sections = (
    [
      { kind: 'last-used', label: t('WalletModal-LastUsed'), options: lastUsed ? [lastUsed] : [] },
      { kind: 'detected', label: t('WalletModal-Section-Detected'), options: detected },
      {
        kind: 'other',
        label: t('WalletModal-Section-Other'),
        options: moreOpen ? [...other, ...more] : other,
      },
    ] satisfies Section[]
  ).filter(({ options }) => options.length > 0);
  const labelled = sections.length > 1;
  const firstMoreId = moreOpen ? more[0]?.id : undefined;

  const handleOpenMore = useCallback(() => {
    focusFirstMore.current = true;
    onOpenMore();
  }, [onOpenMore]);

  useEffect(() => {
    if (moreOpen && focusFirstMore.current) {
      focusFirstMore.current = false;
      firstMoreRef.current?.focus();
    }
  }, [moreOpen]);

  return (
    <Scrollable sizing="content" background="content.dark">
      <ListBody>
        {rejected && (
          <Banner role="status">
            <BannerTitle>{t('WalletModal-Rejected', { wallet: rejected.name })}</BannerTitle>
            <BannerText>{t('WalletModal-Rejected-Body')}</BannerText>
          </Banner>
        )}
        {sections.map(section => (
          <ListSection
            key={section.kind}
            section={section}
            labelled={labelled}
            platform={platform}
            declinedId={rejected?.id}
            firstMoreId={firstMoreId}
            firstMoreRef={firstMoreRef}
          />
        ))}
        {more.length > 0 && !moreOpen && (
          <TextButton aria-expanded={false} onClick={handleOpenMore}>
            {t(MORE_GROUP.label)}
            <ExpandMore aria-hidden={true} />
          </TextButton>
        )}
      </ListBody>
    </Scrollable>
  );
});

type ListSectionProps = {
  section: Section;
  labelled: boolean;
  platform: PlatformKind;
  declinedId: string | undefined;
  firstMoreId: string | undefined;
  firstMoreRef: RefObject<HTMLButtonElement>;
};

const ListSection = memo(function ListSection({
  section: { kind, label, options },
  labelled,
  platform,
  declinedId,
  firstMoreId,
  firstMoreRef,
}: ListSectionProps) {
  const labelId = useId();

  return (
    <SectionGroup>
      {labelled && <SectionLabel id={labelId}>{label}</SectionLabel>}
      <Rows aria-labelledby={labelled ? labelId : undefined}>
        {options.map(option => (
          <WalletRow
            key={option.id}
            option={option}
            kind={kind}
            declined={option.id === declinedId}
            platform={platform}
            buttonRef={option.id === firstMoreId ? firstMoreRef : undefined}
          />
        ))}
      </Rows>
    </SectionGroup>
  );
});

const ForgetFooter = memo(function ForgetFooter() {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const address = useAppSelector(state =>
    selectIsWalletConnected(state) ? undefined : selectWalletAddress(state)
  );

  const handleForget = useCallback(() => {
    dispatch(doDisconnectWallet());
  }, [dispatch]);

  if (!address) {
    return null;
  }

  return (
    <Footer>
      <span>{t('WalletModal-PreviouslyConnected', { address: formatAddressShort(address) })}</span>
      <ForgetButton type="button" onClick={handleForget}>
        <TapTarget aria-hidden="true" />
        {t('WalletModal-Forget')}
      </ForgetButton>
    </Footer>
  );
});

const ListBody = styled('div', {
  base: {
    display: 'flex',
    flexDirection: 'column',
    gap: '12px',
    padding: '4px 16px 12px',
  },
});

const ListStatus = styled('p', {
  base: {
    paddingInline: '8px',
    textStyle: 'body.sm',
    color: 'text.dark',
  },
});

const Placeholders = styled('div', {
  base: {
    display: 'flex',
    flexDirection: 'column',
    gap: '6px',
  },
});

const PlaceholderRow = styled('div', {
  base: {
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
    minHeight: '60px',
    padding: '10px 12px',
    borderRadius: '8px',
    borderWidth: '1px',
    borderStyle: 'solid',
    borderColor: 'background.content.light',
    color: 'text.dark',
  },
});

const Failed = styled('div', {
  base: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: '8px',
    padding: '24px 24px 24px',
    textAlign: 'center',
    sm: {
      paddingInline: '28px',
    },
  },
});

const FailedTitle = styled('h3', {
  base: {
    textStyle: 'h3',
    color: 'text.light',
  },
});

const FailedText = styled('p', {
  base: {
    textStyle: 'body',
    color: 'text.dark',
    maxWidth: '34ch',
  },
});

const Banner = styled('div', {
  base: {
    display: 'flex',
    flexDirection: 'column',
    gap: '2px',
    padding: '12px 14px',
    borderRadius: '8px',
    borderWidth: '1px',
    borderStyle: 'solid',
    borderColor: 'indicators.warning',
    backgroundColor: 'alert.warning.background',
  },
});

const BannerTitle = styled('p', {
  base: {
    textStyle: 'body.md.medium',
    color: 'text.warning',
  },
});

const BannerText = styled('p', {
  base: {
    textStyle: 'body.md',
    color: 'text.middle',
  },
});

const SectionGroup = styled('div', {
  base: {
    display: 'flex',
    flexDirection: 'column',
    gap: '6px',
  },
});

const SectionLabel = styled('p', {
  base: {
    paddingInline: '8px',
    textStyle: 'body.sm',
    color: 'text.dark',
  },
});

const Rows = styled('ul', {
  base: {
    display: 'flex',
    flexDirection: 'column',
    gap: '6px',
    margin: 0,
    padding: 0,
    listStyle: 'none',
  },
});

const Footer = styled('div', {
  base: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '4px 12px',
    flexShrink: 0,
    padding: '16px 24px',
    borderTopWidth: '1px',
    borderTopStyle: 'solid',
    borderTopColor: 'background.content.light',
    textStyle: 'body.md',
    color: 'text.dark',
    backgroundColor: 'background.content.darkest',
  },
});

const ForgetButton = styled('button', {
  base: {
    _focusVisible: {
      outline: 'solid 2px',
      outlineColor: 'green.40',
      outlineOffset: '2px',
    },
    position: 'relative',
    textStyle: 'body.md.medium',
    color: 'text.middle',
    cursor: 'pointer',
    _hover: {
      color: 'text.light',
    },
  },
});
