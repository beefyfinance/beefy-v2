import { memo, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../components/Button/Button.tsx';
import { Container } from '../../components/Container/Container.tsx';
import { PageLayout } from '../../components/PageLayout/PageLayout.tsx';
import { useAppNavigate } from '../../components/Router/useAppNavigate.ts';
import { legacyMakeStyles } from '../../helpers/mui.ts';
import image from '../../images/404image.svg';
import { styles } from './styles.ts';

const useStyles = legacyMakeStyles(styles);

const NotFoundPage = memo(() => {
  const classes = useStyles();
  const { t } = useTranslation();
  const navigate = useAppNavigate();

  const handleOpen = useCallback(() => {
    navigate(`/`);
  }, [navigate]);

  return (
    <PageLayout
      content={
        <Container maxWidth="lg">
          <div className={classes.inner}>
            <img src={image} alt="404" className={classes.image} />
            <div className={classes.textContainer}>
              <div className={classes.text}>{t('Page-Not-Found')}</div>
              <Button variant="cta" css={styles.button} onClick={handleOpen}>
                {t('View-All')}
              </Button>
            </div>
          </div>
        </Container>
      }
    />
  );
});

// biome-ignore lint/style/noDefaultExport: default export required for React.lazy()
export default NotFoundPage;
