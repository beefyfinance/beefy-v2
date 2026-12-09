/// <reference types="vite/client" />
/// <reference types="vite-plugin-svgr/client" />

declare module '*.riv' {
  const src: string;
  // biome-ignore lint/style/noDefaultExport: asset module default export
  export default src;
}

// biome-ignore lint/suspicious/noVar: required to augment `globalThis`
declare var scheduler: { yield?: () => Promise<void> } | undefined;
