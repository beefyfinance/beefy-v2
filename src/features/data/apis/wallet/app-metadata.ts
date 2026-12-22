const NAME = 'Beefy';
const DESCRIPTION =
  'Beefy is a Decentralized, Multichain Yield Optimizer that allows its users to earn compound interest on their crypto holdings. Beefy earns you the highest APYs with safety and efficiency in mind.';

export function getAppMetadata(): {
  name: string;
  description: string;
  url: string;
  icon: string;
} {
  const { origin } = window.location;
  return { name: NAME, description: DESCRIPTION, url: origin, icon: `${origin}/beefy-icon.png` };
}
