import { memo } from 'react';
import { PageWithIntroAndContentLayout } from '../../components/PageWithIntroAndContentLayout/PageWithIntroAndContentLayout.tsx';
import { Introduction } from './components/Introduction/Introduction.tsx';
import { SignMessageCard } from './components/SignMessageCard/SignMessageCard.tsx';

const SignMessagePage = memo(function SignMessagePage() {
  return (
    <PageWithIntroAndContentLayout introduction={<Introduction />} content={<SignMessageCard />} />
  );
});

// biome-ignore lint/style/noDefaultExport: default export required for React.lazy()
export default SignMessagePage;
