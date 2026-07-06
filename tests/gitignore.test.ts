import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('node:fs/promises', () => ({
  readFile: vi.fn(),
  writeFile: vi.fn(),
}));

vi.mock('node:fs', () => ({
  existsSync: vi.fn(),
}));

import { readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { isAlreadyIgnored, addToGitignore, removeFromGitignore } from '../src/lib/gitignore.js';

const mockReadFile = vi.mocked(readFile);
const mockWriteFile = vi.mocked(writeFile);
const mockExistsSync = vi.mocked(existsSync);

beforeEach(() => {
  vi.clearAllMocks();
});

// ── isAlreadyIgnored ────────────────────────────────────────────────────────

describe('isAlreadyIgnored', () => {
  it('returns false when .gitignore does not exist', async () => {
    mockExistsSync.mockReturnValue(false);
    expect(await isAlreadyIgnored()).toBe(false);
  });

  it('returns true for exact match ".mk-https/"', async () => {
    mockExistsSync.mockReturnValue(true);
    mockReadFile.mockResolvedValue('node_modules/\n.mk-https/\ndist/\n' as never);
    expect(await isAlreadyIgnored()).toBe(true);
  });

  it('returns true for ".mk-https" without trailing slash', async () => {
    mockExistsSync.mockReturnValue(true);
    mockReadFile.mockResolvedValue('.mk-https\n' as never);
    expect(await isAlreadyIgnored()).toBe(true);
  });

  it('returns true for wildcard ".*"', async () => {
    mockExistsSync.mockReturnValue(true);
    mockReadFile.mockResolvedValue('node_modules/\n.*\n' as never);
    expect(await isAlreadyIgnored()).toBe(true);
  });

  it('returns true for wildcard ".*/"', async () => {
    mockExistsSync.mockReturnValue(true);
    mockReadFile.mockResolvedValue('.*/' as never);
    expect(await isAlreadyIgnored()).toBe(true);
  });

  it('returns false when only unrelated patterns exist', async () => {
    mockExistsSync.mockReturnValue(true);
    mockReadFile.mockResolvedValue('node_modules/\ndist/\n*.log\n' as never);
    expect(await isAlreadyIgnored()).toBe(false);
  });
});

// ── addToGitignore ──────────────────────────────────────────────────────────

describe('addToGitignore', () => {
  it('appends marker block with .mk-https/ when not already ignored', async () => {
    mockExistsSync.mockReturnValue(true);
    mockReadFile.mockResolvedValue('node_modules/\n' as never);
    mockWriteFile.mockResolvedValue(undefined as never);

    await addToGitignore();

    const [, written] = mockWriteFile.mock.calls[0] as [string, string, string];
    expect(written).toContain('# mk-https:start');
    expect(written).toContain('.mk-https/');
    expect(written).toContain('# mk-https:end');
    expect(written).toContain('node_modules/');
  });

  it('does not append when already ignored', async () => {
    mockExistsSync.mockReturnValue(true);
    mockReadFile.mockResolvedValue('node_modules/\n.mk-https/\n' as never);

    await addToGitignore();

    expect(mockWriteFile).not.toHaveBeenCalled();
  });

  it('creates .gitignore when it does not exist', async () => {
    // existsSync returns false for .gitignore check in isAlreadyIgnored, then for the file read
    mockExistsSync.mockReturnValueOnce(false) // isAlreadyIgnored → no file
                  .mockReturnValueOnce(false); // addToGitignore → no file exists
    mockWriteFile.mockResolvedValue(undefined as never);

    await addToGitignore();

    expect(mockWriteFile).toHaveBeenCalledOnce();
    const [, written] = mockWriteFile.mock.calls[0] as [string, string, string];
    expect(written).toContain('.mk-https/');
  });

  it('adds separator newline when existing file does not end with newline', async () => {
    mockExistsSync.mockReturnValue(true);
    mockReadFile.mockResolvedValue('node_modules/' as never); // no trailing newline
    mockWriteFile.mockResolvedValue(undefined as never);

    await addToGitignore();

    const [, written] = mockWriteFile.mock.calls[0] as [string, string, string];
    expect(written).toMatch(/node_modules\/\n# mk-https:start/);
  });
});

// ── removeFromGitignore ─────────────────────────────────────────────────────

describe('removeFromGitignore', () => {
  it('strips the mk-https marker block', async () => {
    const content = 'node_modules/\n# mk-https:start\n.mk-https/\n# mk-https:end\ndist/\n';
    mockExistsSync.mockReturnValue(true);
    mockReadFile.mockResolvedValue(content as never);
    mockWriteFile.mockResolvedValue(undefined as never);

    await removeFromGitignore();

    const [, written] = mockWriteFile.mock.calls[0] as [string, string, string];
    expect(written).toContain('node_modules/');
    expect(written).toContain('dist/');
    expect(written).not.toContain('mk-https');
    expect(written).not.toContain('.mk-https/');
  });

  it('does nothing if .gitignore does not exist', async () => {
    mockExistsSync.mockReturnValue(false);
    await removeFromGitignore();
    expect(mockWriteFile).not.toHaveBeenCalled();
  });

  it('does nothing if no markers found', async () => {
    mockExistsSync.mockReturnValue(true);
    mockReadFile.mockResolvedValue('node_modules/\ndist/\n' as never);
    mockWriteFile.mockResolvedValue(undefined as never);

    await removeFromGitignore();

    // No markers → nothing to remove → should still call writeFile? No:
    // the function returns early when no markers are found.
    expect(mockWriteFile).not.toHaveBeenCalled();
  });
});
