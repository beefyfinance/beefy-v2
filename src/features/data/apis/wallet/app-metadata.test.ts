// @vitest-environment happy-dom

import type { Window as HappyDOMWindow } from 'happy-dom';
import { describe, expect, it } from 'vitest';
import { getAppMetadata } from './app-metadata.ts';

function setUrl(url: string) {
  (window as unknown as HappyDOMWindow).happyDOM.setURL(url);
}

describe('getAppMetadata', () => {
  it('describes Beefy', () => {
    const { name, description } = getAppMetadata();

    expect(name).toBe('Beefy');
    expect(description).toBe(
      'Beefy is a Decentralized, Multichain Yield Optimizer that allows its users to earn compound interest on their crypto holdings. Beefy earns you the highest APYs with safety and efficiency in mind.'
    );
  });

  it('uses the page origin, without the path, for the url and icon', () => {
    setUrl('https://app.example.com/vault/x');

    const { url, icon } = getAppMetadata();

    expect(url).toBe('https://app.example.com');
    expect(icon).toBe('https://app.example.com/beefy-icon.png');
  });

  it('reads the origin on each call', () => {
    setUrl('https://app.example.com/vault/x');
    getAppMetadata();
    setUrl('http://localhost:5173/dashboard');

    const { url, icon } = getAppMetadata();

    expect(url).toBe('http://localhost:5173');
    expect(icon).toBe('http://localhost:5173/beefy-icon.png');
  });
});
