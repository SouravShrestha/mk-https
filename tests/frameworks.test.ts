import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('node:fs/promises', () => ({
  readFile: vi.fn(),
}));

vi.mock('node:fs', () => ({
  existsSync: vi.fn(),
}));

import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import {
  detectFramework,
  getNextjsVersion,
  getConfigSnippet,
  getNextjsSnippet,
} from '../src/lib/frameworks.js';

const mockReadFile = vi.mocked(readFile);
const mockExistsSync = vi.mocked(existsSync);

const CERT = '.mk-https/cert.pem';
const KEY = '.mk-https/key.pem';

beforeEach(() => {
  vi.clearAllMocks();
  // Default: no config files exist
  mockExistsSync.mockReturnValue(false);
});

// ── detectFramework ─────────────────────────────────────────────────────────

describe('detectFramework', () => {
  it('detects Next.js via next.config.ts', async () => {
    mockExistsSync.mockImplementation((p) => String(p).includes('next.config.ts'));
    expect(await detectFramework()).toBe('nextjs');
  });

  it('detects Next.js via next.config.js', async () => {
    mockExistsSync.mockImplementation((p) => String(p).includes('next.config.js'));
    expect(await detectFramework()).toBe('nextjs');
  });

  it('detects Vite via vite.config.ts', async () => {
    mockExistsSync.mockImplementation((p) => String(p).includes('vite.config.ts'));
    expect(await detectFramework()).toBe('vite');
  });

  it('detects Angular via angular.json', async () => {
    mockExistsSync.mockImplementation((p) => String(p).includes('angular.json'));
    expect(await detectFramework()).toBe('angular');
  });

  it('detects Next.js from package.json dependencies', async () => {
    mockExistsSync.mockReturnValue(false);
    mockReadFile.mockResolvedValue(
      JSON.stringify({ dependencies: { next: '^14.0.0' } }) as never,
    );
    expect(await detectFramework()).toBe('nextjs');
  });

  it('detects Vite from package.json devDependencies', async () => {
    mockExistsSync.mockReturnValue(false);
    mockReadFile.mockResolvedValue(
      JSON.stringify({ devDependencies: { vite: '^5.0.0' } }) as never,
    );
    expect(await detectFramework()).toBe('vite');
  });

  it('detects Express from package.json dependencies', async () => {
    mockExistsSync.mockReturnValue(false);
    mockReadFile.mockResolvedValue(
      JSON.stringify({ dependencies: { express: '^4.0.0' } }) as never,
    );
    expect(await detectFramework()).toBe('express');
  });

  it('detects Angular from package.json dependencies', async () => {
    mockExistsSync.mockReturnValue(false);
    mockReadFile.mockResolvedValue(
      JSON.stringify({ dependencies: { '@angular/core': '^17.0.0' } }) as never,
    );
    expect(await detectFramework()).toBe('angular');
  });

  it('returns null when no framework detected', async () => {
    mockExistsSync.mockReturnValue(false);
    mockReadFile.mockResolvedValue(JSON.stringify({ dependencies: {} }) as never);
    expect(await detectFramework()).toBeNull();
  });

  it('returns null when package.json is unreadable', async () => {
    mockExistsSync.mockReturnValue(false);
    mockReadFile.mockRejectedValue(new Error('ENOENT') as never);
    expect(await detectFramework()).toBeNull();
  });
});

// ── getNextjsVersion ────────────────────────────────────────────────────────

describe('getNextjsVersion', () => {
  it('extracts version from dependencies', async () => {
    mockReadFile.mockResolvedValue(
      JSON.stringify({ dependencies: { next: '14.2.0' } }) as never,
    );
    expect(await getNextjsVersion()).toBe('14.2.0');
  });

  it('coerces a range like ^13.1.0 to 13.1.0', async () => {
    mockReadFile.mockResolvedValue(
      JSON.stringify({ dependencies: { next: '^13.1.0' } }) as never,
    );
    expect(await getNextjsVersion()).toBe('13.1.0');
  });

  it('returns null when next is not a dependency', async () => {
    mockReadFile.mockResolvedValue(JSON.stringify({ dependencies: {} }) as never);
    expect(await getNextjsVersion()).toBeNull();
  });

  it('returns null when package.json is unreadable', async () => {
    mockReadFile.mockRejectedValue(new Error('ENOENT') as never);
    expect(await getNextjsVersion()).toBeNull();
  });
});

// ── getNextjsSnippet ────────────────────────────────────────────────────────

describe('getNextjsSnippet', () => {
  it('uses experimental.https for version >= 13.1.0', () => {
    const snippet = getNextjsSnippet(CERT, KEY, '13.1.0');
    expect(snippet).toContain('experimental');
    expect(snippet).toContain('https');
    expect(snippet).toContain(CERT);
    expect(snippet).toContain(KEY);
  });

  it('uses experimental.https for version >= 14.0.0', () => {
    const snippet = getNextjsSnippet(CERT, KEY, '14.0.0');
    expect(snippet).toContain('experimental');
    expect(snippet).toContain('https');
  });

  it('includes App Router caveat for version >= 14', () => {
    const snippet = getNextjsSnippet(CERT, KEY, '14.0.0');
    expect(snippet).toContain('App Router');
  });

  it('does not include App Router caveat for version 13', () => {
    const snippet = getNextjsSnippet(CERT, KEY, '13.1.0');
    expect(snippet).not.toContain('App Router');
  });

  it('shows custom server instructions for version < 13.1', () => {
    const snippet = getNextjsSnippet(CERT, KEY, '12.0.0');
    expect(snippet).toContain('custom');
    expect(snippet).not.toContain('experimental');
  });

  it('defaults to experimental.https when version is null (unknown)', () => {
    const snippet = getNextjsSnippet(CERT, KEY, null);
    expect(snippet).toContain('experimental');
  });
});

// ── getConfigSnippet ────────────────────────────────────────────────────────

describe('getConfigSnippet', () => {
  it('generates a Vite snippet with fs.readFileSync paths', () => {
    const snippet = getConfigSnippet('vite', CERT, KEY);
    expect(snippet).toContain('vite');
    expect(snippet).toContain('server');
    expect(snippet).toContain('https');
    expect(snippet).toContain(CERT);
    expect(snippet).toContain(KEY);
    expect(snippet).toContain('readFileSync');
  });

  it('generates an Express snippet with https.createServer', () => {
    const snippet = getConfigSnippet('express', CERT, KEY);
    expect(snippet).toContain('https');
    expect(snippet).toContain('createServer');
    expect(snippet).toContain(CERT);
    expect(snippet).toContain(KEY);
  });

  it('generates an Angular snippet with ssl options', () => {
    const snippet = getConfigSnippet('angular', CERT, KEY);
    expect(snippet).toContain('"ssl": true');
    expect(snippet).toContain(CERT);
    expect(snippet).toContain(KEY);
    expect(snippet).toContain('ng serve');
  });

  it('generates a Next.js snippet (defaulting to experimental.https)', () => {
    const snippet = getConfigSnippet('nextjs', CERT, KEY);
    expect(snippet).toContain('experimental');
    expect(snippet).toContain(CERT);
    expect(snippet).toContain(KEY);
  });

  it('generates a Next.js snippet with version-specific output', () => {
    const snippet = getConfigSnippet('nextjs', CERT, KEY, '14.0.0');
    expect(snippet).toContain('experimental');
    expect(snippet).toContain('App Router');
  });
});
