import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { GoogleGenAI, Type } from '@google/genai';
import JSZip from 'jszip';
import type { WorkspaceProjectSummary } from '../core/types.ts';

const execFileAsync = promisify(execFile);
const WORKSPACES_ROOT = path.resolve(process.cwd(), 'workspaces');
fs.mkdirSync(WORKSPACES_ROOT, { recursive: true });
const CANONICAL_WORKSPACES_ROOT = fs.realpathSync(WORKSPACES_ROOT);

const MAX_WORKSPACE_FILE_BYTES = 512 * 1024; // 512 KB per file
const MAX_WORKSPACE_EXPORT_BYTES = 8 * 1024 * 1024; // 8 MB zip source cap

function assertNoSymlinkEscape(baseRealDir: string, targetPath: string): void {
  let cursor = path.dirname(targetPath);
  const rootParsed = path.parse(baseRealDir).root;
  while (cursor.length >= baseRealDir.length && cursor !== rootParsed) {
    if (fs.existsSync(cursor)) {
      const realCursor = fs.realpathSync(cursor);
      if (realCursor !== baseRealDir && !realCursor.startsWith(baseRealDir + path.sep)) {
        throw new Error('Symlink traversal outside isolated workspace root is blocked.');
      }
      break;
    }
    const parent = path.dirname(cursor);
    if (parent === cursor) break;
    cursor = parent;
  }
  if (fs.existsSync(targetPath)) {
    const lstat = fs.lstatSync(targetPath);
    if (lstat.isSymbolicLink()) {
      const realTarget = fs.realpathSync(targetPath);
      if (!realTarget.startsWith(baseRealDir + path.sep)) {
        throw new Error('Symbolic link target escapes isolated workspace boundary.');
      }
    }
  }
}

function sanitizeProjectId(raw: string): string {
  if (!raw || raw.includes('\0') || raw.includes('..') || raw.includes('/') || raw.includes('\\')) {
    throw new Error('Invalid project identifier.');
  }
  const clean = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  if (!clean) {
    throw new Error('Project identifier cannot be empty.');
  }
  return clean.slice(0, 64);
}

export function resolveSafeProjectDir(projectId: string): string {
  const safeId = sanitizeProjectId(projectId);
  const resolved = path.resolve(CANONICAL_WORKSPACES_ROOT, safeId);
  if (!resolved.startsWith(CANONICAL_WORKSPACES_ROOT + path.sep)) {
    throw new Error('Invalid project path boundary.');
  }
  if (fs.existsSync(resolved)) {
    const lstat = fs.lstatSync(resolved);
    if (lstat.isSymbolicLink()) {
      throw new Error('Symbolic link project directories are blocked.');
    }
    const real = fs.realpathSync(resolved);
    if (!real.startsWith(CANONICAL_WORKSPACES_ROOT + path.sep)) {
      throw new Error('Canonical project path escaped workspace root.');
    }
  }
  return resolved;
}

export function resolveSafeWorkspaceFile(projectId: string, relPath: string): string {
  if (!relPath || relPath.includes('\0')) {
    throw new Error('Invalid relative file path.');
  }
  const normalizedInput = relPath.replace(/\\/g, '/').trim();
  if (normalizedInput.startsWith('/') || /^[a-zA-Z]:/.test(normalizedInput)) {
    throw new Error('Absolute file paths are blocked inside isolated project workspaces.');
  }
  const segments = normalizedInput.split('/').filter((s) => s.length > 0 && s !== '.');
  if (segments.length === 0 || segments.some((s) => s === '..')) {
    throw new Error('Path traversal outside isolated project workspace is blocked.');
  }
  if (segments[0] === '.irnix-project.json' || segments[0] === '.git' || segments[0] === 'node_modules') {
    throw new Error(`Protected workspace entry "${segments[0]}" cannot be overwritten directly.`);
  }

  const projDir = resolveSafeProjectDir(projectId);
  const resolved = path.resolve(projDir, ...segments);
  if (!resolved.startsWith(projDir + path.sep)) {
    throw new Error('Path traversal outside isolated project workspace is blocked.');
  }
  assertNoSymlinkEscape(projDir, resolved);
  return resolved;
}

function walkFiles(dir: string, baseDir: string, acc: string[] = []): string[] {
  if (!fs.existsSync(dir)) return acc;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === 'dist') continue;
    if (entry.isSymbolicLink()) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, baseDir, acc);
    } else {
      acc.push(path.relative(baseDir, full).replace(/\\/g, '/'));
    }
  }
  return acc;
}

function atomicWriteFileSync(filePath: string, data: string | Buffer): void {
  const dir = path.dirname(filePath);
  const tmpPath = path.join(dir, `.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`);
  fs.writeFileSync(tmpPath, data, typeof data === 'string' ? 'utf8' : undefined);
  fs.renameSync(tmpPath, filePath);
}

export function listWorkspaceProjects(): WorkspaceProjectSummary[] {
  if (!fs.existsSync(CANONICAL_WORKSPACES_ROOT)) return [];
  const dirs = fs
    .readdirSync(CANONICAL_WORKSPACES_ROOT, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.isSymbolicLink());
  return dirs.map((d) => {
    const dirPath = path.join(CANONICAL_WORKSPACES_ROOT, d.name);
    const metaPath = path.join(dirPath, '.irnix-project.json');
    let meta = { name: d.name, template: 'custom', updatedAt: new Date().toISOString() };
    if (fs.existsSync(metaPath)) {
      try {
        meta = { ...meta, ...JSON.parse(fs.readFileSync(metaPath, 'utf8')) };
      } catch {
        // Ignore invalid metadata
      }
    }
    const files = walkFiles(dirPath, dirPath).filter((f) => f !== '.irnix-project.json');
    return {
      id: d.name,
      name: meta.name,
      template: meta.template,
      fileCount: files.length,
      updatedAt: meta.updatedAt,
    };
  });
}

export function readWorkspaceProject(projectId: string): {
  id: string;
  files: Array<{ path: string; content: string; size: number }>;
} {
  const dirPath = resolveSafeProjectDir(projectId);
  if (!fs.existsSync(dirPath)) {
    throw new Error(`Project "${projectId}" does not exist.`);
  }
  const relFiles = walkFiles(dirPath, dirPath).filter((f) => f !== '.irnix-project.json');
  const files = relFiles.map((rel) => {
    const full = resolveSafeWorkspaceFile(projectId, rel);
    const content = fs.readFileSync(full, 'utf8');
    return { path: rel, content, size: Buffer.byteLength(content, 'utf8') };
  });
  return { id: path.basename(dirPath), files };
}

export function writeWorkspaceFile(projectId: string, relPath: string, content: string): void {
  if (typeof content !== 'string') {
    throw new Error('File content must be a string.');
  }
  if (Buffer.byteLength(content, 'utf8') > MAX_WORKSPACE_FILE_BYTES) {
    throw new Error(`File exceeds maximum workspace file size of ${MAX_WORKSPACE_FILE_BYTES / 1024} KB.`);
  }
  const dirPath = resolveSafeProjectDir(projectId);
  fs.mkdirSync(dirPath, { recursive: true });
  const target = resolveSafeWorkspaceFile(projectId, relPath);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  assertNoSymlinkEscape(dirPath, target);
  atomicWriteFileSync(target, content);

  const metaPath = path.join(dirPath, '.irnix-project.json');
  let existing: Record<string, unknown> = { name: projectId, template: 'custom' };
  if (fs.existsSync(metaPath)) {
    try {
      existing = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as Record<string, unknown>;
    } catch {
      // keep fallback metadata
    }
  }
  atomicWriteFileSync(metaPath, JSON.stringify({ ...existing, updatedAt: new Date().toISOString() }, null, 2));
}

export async function generateWorkspaceProject(params: {
  name: string;
  template: 'react-web' | 'node-api' | 'windows-cli' | 'static-landing';
  prompt: string;
}): Promise<{ id: string; files: Array<{ path: string; content: string; size: number }> }> {
  const safeSlug = params.name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 64) || `project-${Date.now()}`;
  const id = sanitizeProjectId(safeSlug);
  const dirPath = resolveSafeProjectDir(id);
  fs.mkdirSync(dirPath, { recursive: true });

  let generatedFiles: Array<{ path: string; content: string }> = [];
  const apiKey = process.env.GEMINI_API_KEY;

  if (apiKey) {
    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });
      const res = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Generate a complete, clean, runnable ${params.template} starter project named "${params.name}" for this specification:\n${params.prompt}\n\nKeep it compact (3 to 6 files including package.json, README.md, source files, and a node:test unit test file).`,
        config: {
          systemInstruction:
            'You are IRNIX CODER & BUILDER. Output clean, bug-free TypeScript/HTML/JSON project files with valid syntax and zero placeholder secrets.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              files: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    path: { type: Type.STRING },
                    content: { type: Type.STRING },
                  },
                  required: ['path', 'content'],
                },
              },
            },
            required: ['files'],
          },
        },
      });
      const parsed = JSON.parse(res.text || '{}') as { files?: Array<{ path: string; content: string }> };
      if (Array.isArray(parsed.files) && parsed.files.length > 0) {
        generatedFiles = parsed.files;
      }
    } catch {
      // Fallback starter scaffold below
    }
  }

  if (generatedFiles.length === 0) {
    generatedFiles = [
      {
        path: 'package.json',
        content: JSON.stringify(
          {
            name: id,
            version: '1.0.0',
            type: 'module',
            scripts: { test: 'node --test src/index.test.mjs' },
          },
          null,
          2
        ),
      },
      {
        path: 'src/index.mjs',
        content: `export function greet(target = 'World') {\n  return \`${params.name} ready for \${target}\`;\n}\n\nconsole.log(greet('Production'));\n`,
      },
      {
        path: 'src/index.test.mjs',
        content: `import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { greet } from './index.mjs';\n\ntest('greet returns formatted string', () => {\n  assert.match(greet('IRNIX'), /IRNIX/);\n});\n`,
      },
      {
        path: 'README.md',
        content: `# ${params.name}\n\nGenerated by IRNIX BUILDER (${params.template}).\n\nGoal: ${params.prompt}\n`,
      },
    ];
  }

  for (const f of generatedFiles) {
    try {
      writeWorkspaceFile(id, f.path, f.content);
    } catch {
      // Skip malformed generated file path while preserving safe files
    }
  }

  atomicWriteFileSync(
    path.join(dirPath, '.irnix-project.json'),
    JSON.stringify({ name: params.name, template: params.template, updatedAt: new Date().toISOString() }, null, 2)
  );

  return readWorkspaceProject(id);
}

export async function validateWorkspaceProject(
  projectId: string,
  userConfirmed: boolean
): Promise<{ ok: boolean; checks: Array<{ file: string; ok: boolean; output: string }> }> {
  if (!userConfirmed) {
    throw new Error('Explicit user confirmation is required before running workspace syntax/test verification.');
  }

  const dirPath = resolveSafeProjectDir(projectId);
  const files = walkFiles(dirPath, dirPath);
  const checks: Array<{ file: string; ok: boolean; output: string }> = [];
  const localTsxCli = path.resolve(process.cwd(), 'node_modules', 'tsx', 'dist', 'cli.mjs');

  for (const rel of files) {
    const full = resolveSafeWorkspaceFile(projectId, rel);
    if (/\.(js|mjs|cjs)$/.test(rel) && !/\.test\.(js|mjs|cjs)$/.test(rel)) {
      try {
        const { stdout, stderr } = await execFileAsync(process.execPath, ['--check', full], {
          cwd: dirPath,
          timeout: 8000,
        });
        checks.push({ file: rel, ok: true, output: (stdout || stderr || 'Syntax OK').trim() });
      } catch (err) {
        const e = err as { stderr?: string; message?: string };
        checks.push({ file: rel, ok: false, output: e.stderr || e.message || 'Syntax check failed' });
      }
    } else if (/\.test\.(mjs|js|ts)$/.test(rel)) {
      try {
        const useTsx = rel.endsWith('.ts');
        if (useTsx && !fs.existsSync(localTsxCli)) {
          checks.push({ file: rel, ok: false, output: 'Local tsx runner unavailable for TypeScript tests.' });
          continue;
        }
        const args = useTsx ? [localTsxCli, '--test', full] : ['--test', full];
        const { stdout, stderr } = await execFileAsync(process.execPath, args, {
          cwd: dirPath,
          timeout: 15000,
        });
        checks.push({ file: rel, ok: true, output: (stdout || stderr || 'Tests passed').trim() });
      } catch (err) {
        const e = err as { stdout?: string; stderr?: string; message?: string };
        checks.push({ file: rel, ok: false, output: e.stderr || e.stdout || e.message || 'Test failed' });
      }
    } else if (rel.endsWith('.json')) {
      try {
        JSON.parse(fs.readFileSync(full, 'utf8'));
        checks.push({ file: rel, ok: true, output: 'Valid JSON' });
      } catch (err) {
        checks.push({ file: rel, ok: false, output: err instanceof Error ? err.message : 'Invalid JSON' });
      }
    }
  }

  if (checks.length === 0) {
    checks.push({ file: 'workspace', ok: true, output: `${files.length} file(s) inspected cleanly.` });
  }

  return { ok: checks.every((c) => c.ok), checks };
}

export async function exportWorkspaceZip(projectId: string): Promise<Buffer> {
  const { id, files } = readWorkspaceProject(projectId);
  const totalBytes = files.reduce((acc, f) => acc + f.size, 0);
  if (totalBytes > MAX_WORKSPACE_EXPORT_BYTES) {
    throw new Error('Workspace export exceeds maximum allowed bundle size.');
  }
  const zip = new JSZip();
  const folder = zip.folder(id);
  if (!folder) throw new Error('Unable to package project archive.');
  for (const f of files) {
    const clean = f.path.replace(/\\/g, '/');
    if (clean.startsWith('/') || clean.split('/').some((seg) => seg === '..')) {
      throw new Error(`Unsafe ZIP archive path rejected: ${f.path}`);
    }
    folder.file(clean, f.content);
  }
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
