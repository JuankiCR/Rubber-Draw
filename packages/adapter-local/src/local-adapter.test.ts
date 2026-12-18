import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runBackendAdapterContractTests } from '@rubber-draw/adapter-contracts';
import { createLocalAdapter } from './index.js';

runBackendAdapterContractTests('LocalBackendAdapter', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'rubber-draw-local-'));
  return {
    adapter: createLocalAdapter(dir),
    cleanup: async () => {
      await rm(dir, { recursive: true, force: true });
    },
  };
});
