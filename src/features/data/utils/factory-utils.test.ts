import { describe, expect, it, vi } from 'vitest';
import { createDependencyInitializerFactory } from './factory-utils.ts';

type Init = { name: string };

function setup() {
  const dependencies = vi.fn<() => Promise<{ prefix: string }>>();
  const factory = vi.fn(
    async (init: Init, { prefix }: { prefix: string }) => `${prefix}:${init.name}`
  );
  const get = createDependencyInitializerFactory(factory, dependencies);
  return { get, factory, dependencies };
}

describe('createDependencyInitializerFactory', () => {
  it('requires an initializer on the first call', async () => {
    const { get } = setup();
    await expect(get()).rejects.toThrow('Initializer is required for the first call');
  });

  it('keeps the first initialization for later calls', async () => {
    const { get, factory, dependencies } = setup();
    dependencies.mockResolvedValue({ prefix: 'api' });
    await expect(get({ name: 'first' })).resolves.toBe('api:first');
    await expect(get({ name: 'second' })).resolves.toBe('api:first');
    await expect(get()).resolves.toBe('api:first');
    expect(factory).toHaveBeenCalledTimes(1);
  });

  it('keeps a rejected initialization for later calls', async () => {
    const { get, dependencies } = setup();
    dependencies
      .mockRejectedValueOnce(new Error('chunk failed'))
      .mockResolvedValue({ prefix: 'api' });
    await expect(get({ name: 'first' })).rejects.toThrow('chunk failed');
    await expect(get()).rejects.toThrow('chunk failed');
    await expect(get({ name: 'second' })).rejects.toThrow('chunk failed');
    expect(dependencies).toHaveBeenCalledTimes(1);
  });

  it('shares one initialization between concurrent calls', async () => {
    const { get, dependencies } = setup();
    dependencies.mockResolvedValue({ prefix: 'api' });
    const [a, b] = await Promise.all([get({ name: 'first' }), get()]);
    expect(a).toBe('api:first');
    expect(b).toBe('api:first');
    expect(dependencies).toHaveBeenCalledTimes(1);
  });
});
