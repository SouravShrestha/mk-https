import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const MARKER_START = '# mk-https:start';
const MARKER_END = '# mk-https:end';
const ALLOWED_TLDS = ['.local', '.test', '.localhost', '.internal'];

export function hostsPath(): string {
  if (process.platform === 'win32') {
    return path.join(
      process.env['SystemRoot'] ?? 'C:\\Windows',
      'System32',
      'drivers',
      'etc',
      'hosts',
    );
  }
  return '/etc/hosts';
}

export function validateDomain(domain: string): boolean {
  if (!ALLOWED_TLDS.some((tld) => domain.endsWith(tld))) return false;
  const LABEL_REGEX = /^[a-zA-Z0-9](?:[a-zA-Z0-9-]*[a-zA-Z0-9])?$/;
  const labels = domain.split('.');
  if (labels.length < 2) return false;
  return labels.every((label) => LABEL_REGEX.test(label));
}

export async function readHostsContent(): Promise<string> {
  return readFile(hostsPath(), 'utf-8');
}

export async function writeHostsContent(content: string): Promise<void> {
  await writeFile(hostsPath(), content, 'utf-8');
}

export function hasMarkers(content: string): boolean {
  return content.includes(MARKER_START) && content.includes(MARKER_END);
}

function buildDomainLines(domains: string[]): string {
  return domains.flatMap((d) => [`127.0.0.1 ${d}`, `::1 ${d}`]).join('\n');
}

export function insertMarkersBlock(content: string, domains: string[]): string {
  const separator = content.endsWith('\n') ? '' : '\n';
  const block = `${MARKER_START}\n${buildDomainLines(domains)}\n${MARKER_END}\n`;
  return `${content}${separator}${block}`;
}

export function replaceMarkersBlock(content: string, domains: string[]): string {
  const startIdx = content.indexOf(MARKER_START);
  const endIdx = content.indexOf(MARKER_END);
  if (startIdx === -1 || endIdx === -1) {
    return insertMarkersBlock(content, domains);
  }
  const before = content.slice(0, startIdx);
  const after = content.slice(endIdx + MARKER_END.length);
  const block = `${MARKER_START}\n${buildDomainLines(domains)}\n${MARKER_END}`;
  return `${before}${block}${after}`;
}

export function stripMarkersBlock(content: string): string {
  const startIdx = content.indexOf(MARKER_START);
  const endIdx = content.indexOf(MARKER_END);
  if (startIdx === -1 || endIdx === -1) return content;
  const before = content.slice(0, startIdx);
  // Skip trailing newline after the end marker if present
  const afterMarker = content.slice(endIdx + MARKER_END.length);
  const after = afterMarker.startsWith('\n') ? afterMarker.slice(1) : afterMarker;
  return `${before}${after}`;
}

export async function syncHostsEntries(domains: string[]): Promise<void> {
  let content: string;
  try {
    content = await readHostsContent();
  } catch {
    content = '';
  }

  const updated = hasMarkers(content)
    ? replaceMarkersBlock(content, domains)
    : insertMarkersBlock(content, domains);

  await writeHostsContent(updated);
}

export async function removeHostsEntries(): Promise<void> {
  let content: string;
  try {
    content = await readHostsContent();
  } catch {
    return;
  }
  await writeHostsContent(stripMarkersBlock(content));
}

export async function getHostedDomains(): Promise<string[]> {
  let content: string;
  try {
    content = await readHostsContent();
  } catch {
    return [];
  }
  if (!hasMarkers(content)) return [];

  const startIdx = content.indexOf(MARKER_START);
  const endIdx = content.indexOf(MARKER_END);
  const block = content.slice(startIdx + MARKER_START.length, endIdx);

  return block
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.startsWith('127.0.0.1 ') || line.startsWith('::1 '))
    .map((line) => {
      if (line.startsWith('127.0.0.1 ')) return line.slice('127.0.0.1 '.length).trim();
      return line.slice('::1 '.length).trim();
    })
    .filter((domain, index, arr) => arr.indexOf(domain) === index);
}
