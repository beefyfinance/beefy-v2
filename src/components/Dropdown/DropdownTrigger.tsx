import { useMergeRefs } from '@floating-ui/react';
import { styled } from '@repo/styles/jsx';
import { type ComponentProps, createElement, memo, type ReactHTML, type Ref } from 'react';
import { buttonRecipe } from '../Button/styles.ts';
import { useDropdownContext } from './useDropdownContext.ts';

type HtmlTag = keyof ReactHTML;

function createDropdownTrigger<T extends HtmlTag>(tag: T) {
  // biome-ignore lint/correctness/noComponentHookFactories: created once per tag and cached by the factory proxy
  const Component = function DropdownTrigger({ ref, ...props }: ComponentProps<T>) {
    const { getReferenceProps, refs, manualReference } = useDropdownContext();
    const mergedRef = useMergeRefs([
      manualReference ? undefined : refs.setReference,
      ref as Ref<HTMLElement>,
    ]);
    return createElement(tag, { ...getReferenceProps(props), ref: mergedRef });
  };

  Component.displayName = `DropdownTrigger.${tag}`;

  return memo(Component);
}

type DropdownTriggerFactory = {
  [K in HtmlTag]: ReturnType<typeof createDropdownTrigger<K>>;
};

function createDropdownTriggerFactory() {
  const cache = new Map<HtmlTag, ReturnType<typeof createDropdownTrigger<HtmlTag>>>();

  return new Proxy(createDropdownTrigger, {
    get(_, el: HtmlTag) {
      if (!cache.has(el)) {
        cache.set(el, createDropdownTrigger(el));
      }
      return cache.get(el);
    },
  }) as unknown as DropdownTriggerFactory;
}

export const DropdownTrigger = /* @__PURE__ */ createDropdownTriggerFactory();

export const DropdownButtonTrigger = /* @__PURE__ */ styled(DropdownTrigger.button, buttonRecipe);
