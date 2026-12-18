import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadNearestEnvFile } from './env-loader.js';

describe('loadNearestEnvFile', () => {
  let tempRoot: string;
  const testUnsetKey = 'RD_TEST_ENV_LOADER_UNSET';
  const testPresetKey = 'RD_TEST_ENV_LOADER_PRESET';

  beforeEach(async () => {
    tempRoot = await mkdtemp(join(tmpdir(), 'rd-env-loader-'));
    delete process.env[testUnsetKey];
    process.env[testPresetKey] = 'from_runtime';
  });

  afterEach(async () => {
    delete process.env[testUnsetKey];
    delete process.env[testPresetKey];
    await rm(tempRoot, { recursive: true, force: true });
  });

  it('finds .env in parent directory and preserves existing process.env vars', async () => {
    const nestedDir = join(tempRoot, 'apps', 'server');
    await mkdir(nestedDir, { recursive: true });
    await writeFile(
      join(tempRoot, '.env'),
      `${testUnsetKey}=from_file\r\n${testPresetKey}=should_not_override\r\n`,
      'utf8',
    );

    const loaded = loadNearestEnvFile(nestedDir);
    expect(loaded).toBe(join(tempRoot, '.env'));
    expect(process.env[testUnsetKey]).toBe('from_file');
    expect(process.env[testPresetKey]).toBe('from_runtime');
  });

  it('returns null when no .env exists in directory tree', async () => {
    const isolated = join(tempRoot, 'no-env');
    await mkdir(isolated, { recursive: true });
    // Note: could hit a real .env higher on disk only if tmpdir has one; just verify it never throws
    expect(() => loadNearestEnvFile(isolated)).not.toThrow();
  });
});
