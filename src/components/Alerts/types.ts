import type { AriaRole, ComponentProps, FC, ReactNode } from 'react';
import type { CssStyles } from '#styles/css';
import type {
  RecipeVariantFn,
  RecipeVariantProps,
  RecipeVariantRecord,
  SlotRecipeVariantFn,
  SlotRecipeVariantRecord,
} from '#styles/types';
import type { AlertRecipe } from './styles.ts';

type RecipeVariantProp<
  T extends
    | RecipeVariantFn<RecipeVariantRecord>
    | SlotRecipeVariantFn<string, SlotRecipeVariantRecord<string>>,
  S extends keyof Exclude<RecipeVariantProps<T>, undefined>,
> = Exclude<RecipeVariantProps<T>, undefined>[S];

type RequiredRecipeVariantProp<
  T extends
    | RecipeVariantFn<RecipeVariantRecord>
    | SlotRecipeVariantFn<string, SlotRecipeVariantRecord<string>>,
  S extends keyof Exclude<RecipeVariantProps<T>, undefined>,
> = Exclude<RecipeVariantProp<T, S>, undefined>;

export type AlertProps = {
  IconComponent: FC<ComponentProps<'svg'>>;
  children: ReactNode;
  variant: RequiredRecipeVariantProp<AlertRecipe, 'variant'>;
  css?: CssStyles;
  role?: AriaRole;
};

export type AlertVariantProps = Omit<AlertProps, 'IconComponent' | 'variant'>;
