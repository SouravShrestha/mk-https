import { describe, it, expect, vi, beforeEach } from 'vitest';
import path from 'node:path';

vi.mock('node:fs/promises', () => ({
  readFile: vi.fn(),
  writeFile: vi.fn(),
  mkdir: vi.fn(),
}));

vi.mock('node:fs', () => ({
  existsSync: vi.fn(),
}));

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { readConfig, writeConfig, configExists, CONFIG_VERSION } from '../src/lib/config.js';
import type { MkHttpsConfig } from '../src/types.js';

const mockReadFile = vi.mocked(readFile);
const mockWriteFile = vi.mocked(writeFile);
const mockMkdir = vi.mocked(mkdir);
const mockExistsSync = vi.mocked(existsSync);

const VALID_CONFIG: MkHttpsConfig = {
  version: '1.0.0',
  domains: ['myapp.local'],
  certPath: '.mk-https/cert.pem',
  keyPath: '.mk-https/key.pem',
  framework: 'nextjs',
  createdAt: '2024-01-01T00:00:00.000Z',
  updatedAt: '2024-01-01T00:00:00.000Z',
};

beforeEach(() => {
  vi.clearAllMocks();
});

// ── readConfig ──────────────────────────────────────────────────────────────

describe('readConfig', () => {
  it('reads and parses a valid config', async () => {
    mockReadFile.mockResolvedValue(JSON.stringify(VALID_CONFIG) as never);

    const config = await readConfig();
    expect(config.domains).toEqual(['myapp.local']);
    expect(config.framework).toBe('nextjs');
    expect(config.version).toBe('1.0.0');
  });

  it('throws when file does not exist', async () => {
    mockReadFile.mockRejectedValue(Object.assign(new Error('ENOENT'), { code: 'ENOENT' }) as never);

    await expect(readConfig()).rejects.toThrow('mk-https init');
  });

  it('throws when JSON is malformed', async () => {
    mockReadFile.mockResolvedValue('not-json' as never);

    await expect(readConfig()).rejects.toThrow('invalid JSON');
  });

  it('throws when schema is invalid (missing required field)', async () => {
    const broken = { ...VALID_CONFIG };
    // @ts-expect-error intentionally removing required field
    delete broken.certPath;
    mockReadFile.mockResolvedValue(JSON.stringify(broken) as never);

    await expect(readConfig()).rejects.toThrow('unrecognized schema');
  });

  it('warns to stderr on version mismatch but returns the config', async () => {
    const oldConfig = { ...VALID_CONFIG, version: '0.9.0' };
    mockReadFile.mockResolvedValue(JSON.stringify(oldConfig) as never);
    const stderrSpy = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);

    const config = await readConfig();
    expect(config.version).toBe('0.9.0');
    expect(stderrSpy).toHaveBeenCalledWith(expect.stringContaining('differs from expected'));

    stderrSpy.mockRestore();
  });

  it('accepts null framework', async () => {
    const config = { ...VALID_CONFIG, framework: null };
    mockReadFile.mockResolvedValue(JSON.stringify(config) as never);

    const result = await readConfig();
    expect(result.framework).toBeNull();
  });
});

// ── writeConfig ─────────────────────────────────────────────────────────────

describe('writeConfig', () => {
  it('writes config with updated updatedAt', async () => {
    mockMkdir.mockResolvedValue(undefined as never);
    mockWriteFile.mockResolvedValue(undefined as never);

    const before = new Date().toISOString();
    await writeConfig(VALID_CONFIG);
    const after = new Date().toISOString();

    expect(mockWriteFile).toHaveBeenCalledOnce();
    const [, raw] = mockWriteFile.mock.calls[0] as [string, string, string];
    const written = JSON.parse(raw) as MkHttpsConfig;

    expect(written.updatedAt >= before).toBe(true);
    expect(written.updatedAt <= after).toBe(true);
  });

  it('creates the config directory', async () => {
    mockMkdir.mockResolvedValue(undefined as never);
    mockWriteFile.mockResolvedValue(undefined as never);

    await writeConfig(VALID_CONFIG);

    expect(mockMkdir).toHaveBeenCalledWith(expect.stringContaining('.mk-https'), { recursive: true });
  });

  it('writes valid JSON with a trailing newline', async () => {
    mockMkdir.mockResolvedValue(undefined as never);
    mockWriteFile.mockResolvedValue(undefined as never);

    await writeConfig(VALID_CONFIG);

    const [, raw] = mockWriteFile.mock.calls[0] as [string, string, string];
    expect(raw.endsWith('\n')).toBe(true);
    expect(() => JSON.parse(raw)).not.toThrow();
  });

  it('preserves all config fields', async () => {
    mockMkdir.mockResolvedValue(undefined as never);
    mockWriteFile.mockResolvedValue(undefined as never);

    await writeConfig(VALID_CONFIG);

    const [, raw] = mockWriteFile.mock.calls[0] as [string, string, string];
    const written = JSON.parse(raw) as MkHttpsConfig;

    expect(written.version).toBe(VALID_CONFIG.version);
    expect(written.domains).toEqual(VALID_CONFIG.domains);
    expect(written.certPath).toBe(VALID_CONFIG.certPath);
    expect(written.keyPath).toBe(VALID_CONFIG.keyPath);
    expect(written.framework).toBe(VALID_CONFIG.framework);
    expect(written.createdAt).toBe(VALID_CONFIG.createdAt);
  });
});

// ── configExists ─────────────────────────────────────────────────────────────

describe('configExists', () => {
  it('returns true when file exists', () => {
    mockExistsSync.mockReturnValue(true);
    expect(configExists()).toBe(true);
  });

  it('returns false when file does not exist', () => {
    mockExistsSync.mockReturnValue(false);
    expect(configExists()).toBe(false);
  });
});

// ── CONFIG_VERSION ───────────────────────────────────────────────────────────

describe('CONFIG_VERSION', () => {
  it('is a semver string', () => {
    expect(CONFIG_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
  });
});
