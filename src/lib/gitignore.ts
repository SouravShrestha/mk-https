import { readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';

const MARKER_START = '# mk-https:start';
const MARKER_END = '# mk-https:end';
const GITIGNORE_ENTRY = '.mk-https/';

function resolveGitignorePath(): string {
  return path.resolve(process.cwd(), '.gitignore');
}

function isCoveredByPattern(line: string): boolean {
  const trimmed = line.trim();
  // Exact match
  if (trimmed === GITIGNORE_ENTRY || trimmed === '.mk-https') return true;
  // Wildcard patterns that cover all dot-directories/files
  if (trimmed === '.*' || trimmed === '.*/' || trimmed === '.*/**') return true;
  return false;
}

export async function isAlreadyIgnored(): Promise<boolean> {
  const gitignorePath = resolveGitignorePath();
  if (!existsSync(gitignorePath)) return false;

  let content: string;
  try {
    content = await readFile(gitignorePath, 'utf-8');
  } catch {
    return false;
  }

  return content.split('\n').some(isCoveredByPattern);
}

export async function addToGitignore(): Promise<void> {
  if (await isAlreadyIgnored()) return;

  const gitignorePath = resolveGitignorePath();
  let existing = '';
  if (existsSync(gitignorePath)) {
    try {
      existing = await readFile(gitignorePath, 'utf-8');
    } catch {
      existing = '';
    }
  }

  const separator = existing && !existing.endsWith('\n') ? '\n' : '';
  const block = `${MARKER_START}\n${GITIGNORE_ENTRY}\n${MARKER_END}\n`;
  await writeFile(gitignorePath, `${existing}${separator}${block}`, 'utf-8');
}

export async function removeFromGitignore(): Promise<void> {
  const gitignorePath = resolveGitignorePath();
  if (!existsSync(gitignorePath)) return;

  let content: string;
  try {
    content = await readFile(gitignorePath, 'utf-8');
  } catch {
    return;
  }

  const startIdx = content.indexOf(MARKER_START);
  const endIdx = content.indexOf(MARKER_END);
  if (startIdx === -1 || endIdx === -1) return;

  const before = content.slice(0, startIdx);
  const afterMarker = content.slice(endIdx + MARKER_END.length);
  const after = afterMarker.startsWith('\n') ? afterMarker.slice(1) : afterMarker;
  await writeFile(gitignorePath, `${before}${after}`, 'utf-8');
}
