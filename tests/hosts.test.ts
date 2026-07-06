import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('node:fs/promises', () => ({
  readFile: vi.fn(),
  writeFile: vi.fn(),
}));

import { readFile, writeFile } from 'node:fs/promises';
import {
  validateDomain,
  hasMarkers,
  insertMarkersBlock,
  replaceMarkersBlock,
  stripMarkersBlock,
  syncHostsEntries,
  removeHostsEntries,
  getHostedDomains,
} from '../src/lib/hosts.js';

const mockReadFile = vi.mocked(readFile);
const mockWriteFile = vi.mocked(writeFile);

beforeEach(() => {
  vi.clearAllMocks();
});

// ── validateDomain ──────────────────────────────────────────────────────────

describe('validateDomain', () => {
  it('accepts a simple .local domain', () => {
    expect(validateDomain('myapp.local')).toBe(true);
  });

  it('accepts multi-label .local domains', () => {
    expect(validateDomain('api.myapp.local')).toBe(true);
    expect(validateDomain('sub.api.myapp.local')).toBe(true);
  });

  it('accepts hyphenated labels', () => {
    expect(validateDomain('my-app.local')).toBe(true);
    expect(validateDomain('my-app-v2.local')).toBe(true);
  });

  it('rejects domains not ending in an allowed TLD', () => {
    expect(validateDomain('myapp.com')).toBe(false);
    expect(validateDomain('myapp')).toBe(false);
  });

  it('accepts .test domains', () => {
    expect(validateDomain('myapp.test')).toBe(true);
    expect(validateDomain('api.myapp.test')).toBe(true);
  });

  it('accepts .localhost domains', () => {
    expect(validateDomain('myapp.localhost')).toBe(true);
  });

  it('accepts .internal domains', () => {
    expect(validateDomain('myapp.internal')).toBe(true);
  });

  it('rejects labels starting with a hyphen', () => {
    expect(validateDomain('-app.local')).toBe(false);
  });

  it('rejects labels ending with a hyphen', () => {
    expect(validateDomain('app-.local')).toBe(false);
  });

  it('rejects empty label (leading dot)', () => {
    expect(validateDomain('.local')).toBe(false);
  });

  it('rejects bare "local" (no subdomain)', () => {
    // 'local' does not end in '.local'
    expect(validateDomain('local')).toBe(false);
  });
});

// ── hasMarkers ──────────────────────────────────────────────────────────────

describe('hasMarkers', () => {
  it('returns true when both markers are present', () => {
    const content = '127.0.0.1 localhost\n# mk-https:start\n127.0.0.1 myapp.local\n# mk-https:end\n';
    expect(hasMarkers(content)).toBe(true);
  });

  it('returns false when no markers', () => {
    expect(hasMarkers('127.0.0.1 localhost\n')).toBe(false);
  });

  it('returns false when only start marker', () => {
    expect(hasMarkers('# mk-https:start\n')).toBe(false);
  });

  it('returns false when only end marker', () => {
    expect(hasMarkers('# mk-https:end\n')).toBe(false);
  });
});

// ── insertMarkersBlock ──────────────────────────────────────────────────────

describe('insertMarkersBlock', () => {
  it('appends a new marker block at end of file', () => {
    const content = '127.0.0.1 localhost\n';
    const result = insertMarkersBlock(content, ['myapp.local']);
    expect(result).toContain('# mk-https:start');
    expect(result).toContain('127.0.0.1 myapp.local');
    expect(result).toContain('# mk-https:end');
    expect(result.indexOf('# mk-https:start')).toBeGreaterThan(
      result.indexOf('127.0.0.1 localhost'),
    );
  });

  it('handles multiple domains with IPv4 and IPv6', () => {
    const result = insertMarkersBlock('', ['myapp.local', 'api.myapp.local']);
    expect(result).toContain('127.0.0.1 myapp.local');
    expect(result).toContain('::1 myapp.local');
    expect(result).toContain('127.0.0.1 api.myapp.local');
    expect(result).toContain('::1 api.myapp.local');
  });

  it('adds a separator newline when content does not end with newline', () => {
    const content = '127.0.0.1 localhost';
    const result = insertMarkersBlock(content, ['myapp.local']);
    expect(result).toMatch(/localhost\n# mk-https:start/);
  });

  it('does not double-newline when content already ends with newline', () => {
    const content = '127.0.0.1 localhost\n';
    const result = insertMarkersBlock(content, ['myapp.local']);
    expect(result).toMatch(/localhost\n# mk-https:start/);
    expect(result).not.toMatch(/localhost\n\n# mk-https:start/);
  });
});

// ── replaceMarkersBlock ─────────────────────────────────────────────────────

describe('replaceMarkersBlock', () => {
  const existing =
    '127.0.0.1 localhost\n# mk-https:start\n127.0.0.1 old.local\n# mk-https:end\n';

  it('replaces domains between existing markers', () => {
    const result = replaceMarkersBlock(existing, ['new.local']);
    expect(result).toContain('127.0.0.1 new.local');
    expect(result).not.toContain('old.local');
    expect(result).toContain('# mk-https:start');
    expect(result).toContain('# mk-https:end');
  });

  it('replaces with multiple domains including IPv6', () => {
    const result = replaceMarkersBlock(existing, ['a.local', 'b.local']);
    expect(result).toContain('127.0.0.1 a.local');
    expect(result).toContain('::1 a.local');
    expect(result).toContain('127.0.0.1 b.local');
    expect(result).toContain('::1 b.local');
  });

  it('preserves content outside markers', () => {
    const result = replaceMarkersBlock(existing, ['new.local']);
    expect(result).toContain('127.0.0.1 localhost');
  });

  it('falls back to insert when markers are missing', () => {
    const result = replaceMarkersBlock('127.0.0.1 localhost\n', ['myapp.local']);
    expect(result).toContain('# mk-https:start');
    expect(result).toContain('127.0.0.1 myapp.local');
  });
});

// ── stripMarkersBlock ───────────────────────────────────────────────────────

describe('stripMarkersBlock', () => {
  it('removes the entire marker block', () => {
    const content =
      '127.0.0.1 localhost\n# mk-https:start\n127.0.0.1 myapp.local\n# mk-https:end\n';
    const result = stripMarkersBlock(content);
    expect(result).toContain('127.0.0.1 localhost');
    expect(result).not.toContain('# mk-https:start');
    expect(result).not.toContain('myapp.local');
    expect(result).not.toContain('# mk-https:end');
  });

  it('returns content unchanged when no markers', () => {
    const content = '127.0.0.1 localhost\n';
    expect(stripMarkersBlock(content)).toBe(content);
  });

  it('handles block at start of file', () => {
    const content = '# mk-https:start\n127.0.0.1 myapp.local\n# mk-https:end\n';
    const result = stripMarkersBlock(content);
    expect(result.trim()).toBe('');
  });
});

// ── syncHostsEntries ────────────────────────────────────────────────────────

describe('syncHostsEntries', () => {
  it('appends marker block when hosts file has no markers', async () => {
    mockReadFile.mockResolvedValue('127.0.0.1 localhost\n' as never);
    mockWriteFile.mockResolvedValue(undefined as never);

    await syncHostsEntries(['myapp.local']);

    expect(mockWriteFile).toHaveBeenCalledOnce();
    const written = mockWriteFile.mock.calls[0]?.[1] as string;
    expect(written).toContain('# mk-https:start');
    expect(written).toContain('127.0.0.1 myapp.local');
  });

  it('replaces existing marker block', async () => {
    const existing =
      '127.0.0.1 localhost\n# mk-https:start\n127.0.0.1 old.local\n# mk-https:end\n';
    mockReadFile.mockResolvedValue(existing as never);
    mockWriteFile.mockResolvedValue(undefined as never);

    await syncHostsEntries(['new.local']);

    const written = mockWriteFile.mock.calls[0]?.[1] as string;
    expect(written).toContain('127.0.0.1 new.local');
    expect(written).not.toContain('old.local');
  });

  it('handles missing hosts file gracefully', async () => {
    mockReadFile.mockRejectedValue(new Error('ENOENT') as never);
    mockWriteFile.mockResolvedValue(undefined as never);

    await syncHostsEntries(['myapp.local']);

    const written = mockWriteFile.mock.calls[0]?.[1] as string;
    expect(written).toContain('127.0.0.1 myapp.local');
  });
});

// ── removeHostsEntries ──────────────────────────────────────────────────────

describe('removeHostsEntries', () => {
  it('strips the marker block', async () => {
    const content =
      '127.0.0.1 localhost\n# mk-https:start\n127.0.0.1 myapp.local\n# mk-https:end\n';
    mockReadFile.mockResolvedValue(content as never);
    mockWriteFile.mockResolvedValue(undefined as never);

    await removeHostsEntries();

    const written = mockWriteFile.mock.calls[0]?.[1] as string;
    expect(written).toContain('127.0.0.1 localhost');
    expect(written).not.toContain('mk-https');
    expect(written).not.toContain('myapp.local');
  });

  it('does nothing if hosts file does not exist', async () => {
    mockReadFile.mockRejectedValue(new Error('ENOENT') as never);

    await removeHostsEntries();

    expect(mockWriteFile).not.toHaveBeenCalled();
  });
});

// ── getHostedDomains ────────────────────────────────────────────────────────

describe('getHostedDomains', () => {
  it('returns domains from the marker block (deduped across IPv4 and IPv6)', async () => {
    const content =
      '# mk-https:start\n127.0.0.1 myapp.local\n::1 myapp.local\n127.0.0.1 api.myapp.local\n::1 api.myapp.local\n# mk-https:end\n';
    mockReadFile.mockResolvedValue(content as never);

    const domains = await getHostedDomains();
    expect(domains).toEqual(['myapp.local', 'api.myapp.local']);
  });

  it('returns empty array when no markers', async () => {
    mockReadFile.mockResolvedValue('127.0.0.1 localhost\n' as never);
    expect(await getHostedDomains()).toEqual([]);
  });

  it('returns empty array when hosts file missing', async () => {
    mockReadFile.mockRejectedValue(new Error('ENOENT') as never);
    expect(await getHostedDomains()).toEqual([]);
  });
});
