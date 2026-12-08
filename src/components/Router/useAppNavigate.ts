// biome-ignore lint/style/noRestrictedImports: this is the wrapper
import { type NavigateOptions, type To, useNavigate } from 'react-router';

type AppNavigateFunction = {
  (to: To, options?: NavigateOptions): void;
  (delta: number): void;
};

export const useAppNavigate: () => AppNavigateFunction = useNavigate;
