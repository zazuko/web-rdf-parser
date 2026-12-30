#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const LOCK_PATH = path.join(ROOT_DIR, 'external-tests', 'w3c-tests.lock.json');
const TARGET_DIR = path.join(ROOT_DIR, 'external-tests', 'w3c-tests');
const MARKER_PATH = path.join(TARGET_DIR, '.w3c-commit');

const REPO_URL = 'https://github.com/w3c/rdf-tests.git';
const COMMIT_SHA_RE = /^[0-9a-f]{40}$/i;
const BRANCH_NAME_RE = /^[A-Za-z0-9._/-]+$/;
const SPARSE_PATHS = [
    'rdf/rdf11/rdf-turtle',
    'rdf/rdf12/rdf-turtle',
    'rdf/rdf11/rdf-n-triples',
    'rdf/rdf12/rdf-n-triples',
    'rdf/rdf11/rdf-n-quads',
    'rdf/rdf12/rdf-n-quads',
];

const args = new Set(process.argv.slice(2));
const isUpdate = args.has('--update');
const isForce = args.has('--force');

function git(gitArgs, cwd = ROOT_DIR) {
    return execFileSync('git', ['-c', 'core.symlinks=false', '-c', 'protocol.file.allow=never', ...gitArgs], {
        cwd,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
}

function readLock() {
    if (!fs.existsSync(LOCK_PATH)) {
        return { repo: REPO_URL, branch: 'main', commit: '', paths: SPARSE_PATHS };
    }
    return JSON.parse(fs.readFileSync(LOCK_PATH, 'utf8'));
}

function writeLock(lock) {
    fs.writeFileSync(LOCK_PATH, JSON.stringify(lock, null, 2) + '\n', 'utf8');
}

function resolveLatestCommit(repo, branch = 'main') {
    const out = git(['ls-remote', '--', repo, `refs/heads/${branch}`]);
    const sha = out.split(/\s+/)[0];
    if (!sha || !COMMIT_SHA_RE.test(sha)) {
        throw new Error(`Failed to resolve latest commit from ${repo} (${branch})`);
    }
    return sha;
}

export function validateLockConfig(repo, branch, commit, paths) {
    if (repo !== REPO_URL) {
        throw new Error(`Untrusted repository URL in lockfile (expected ${REPO_URL}): ${repo}`);
    }
    if (
        typeof branch !== 'string' ||
        !branch ||
        branch.startsWith('-') ||
        branch.includes('..') ||
        !BRANCH_NAME_RE.test(branch)
    ) {
        throw new Error(`Invalid branch name in lockfile: ${branch}`);
    }
    if (commit !== undefined && commit !== '') {
        if (typeof commit !== 'string' || !COMMIT_SHA_RE.test(commit)) {
            throw new Error(`Invalid commit SHA in lockfile: ${commit}`);
        }
    }
    if (!Array.isArray(paths) || paths.length === 0) {
        throw new Error('Lockfile paths must be a non-empty array');
    }
    for (const relPath of paths) {
        if (typeof relPath !== 'string' || !relPath || relPath.startsWith('-') || path.isAbsolute(relPath)) {
            throw new Error(`Invalid sparse path in lockfile: ${relPath}`);
        }
        const normalized = path.posix.normalize(relPath);
        if (normalized.startsWith('..') || normalized.includes('/../') || relPath.includes('\\')) {
            throw new Error(`Path traversal detected in lockfile path: ${relPath}`);
        }
    }
}

function assertSubpath(baseDir, targetPath) {
    const resolvedBase = path.resolve(baseDir);
    const resolvedTarget = path.resolve(targetPath);
    if (resolvedTarget !== resolvedBase && !resolvedTarget.startsWith(resolvedBase + path.sep)) {
        throw new Error(`Resolved path escapes base directory: ${resolvedTarget}`);
    }
}

function copyDirRejectingSymlinks(srcDir, destDir, rootSrc, rootDest) {
    assertSubpath(rootSrc, srcDir);
    assertSubpath(rootDest, destDir);

    const srcStat = fs.lstatSync(srcDir);
    if (srcStat.isSymbolicLink()) {
        throw new Error(`Refusing to copy symlink from test repository: ${srcDir}`);
    }
    if (!srcStat.isDirectory()) {
        throw new Error(`Expected directory in test repository: ${srcDir}`);
    }

    fs.mkdirSync(destDir, { recursive: true });
    for (const entry of fs.readdirSync(srcDir)) {
        const srcChild = path.join(srcDir, entry);
        const destChild = path.join(destDir, entry);
        assertSubpath(rootSrc, srcChild);
        assertSubpath(rootDest, destChild);

        const stat = fs.lstatSync(srcChild);
        if (stat.isSymbolicLink()) {
            throw new Error(`Refusing to copy symlink from test repository: ${srcChild}`);
        }
        if (stat.isDirectory()) {
            copyDirRejectingSymlinks(srcChild, destChild, rootSrc, rootDest);
        } else if (stat.isFile()) {
            fs.copyFileSync(srcChild, destChild);
        }
    }
}

function syncTests() {
    const lock = readLock();
    const repo = lock.repo || REPO_URL;
    const branch = lock.branch || 'main';
    const paths = lock.paths?.length ? lock.paths : SPARSE_PATHS;
    validateLockConfig(repo, branch, lock.commit, paths);

    let targetCommit = lock.commit;
    if (isUpdate || !targetCommit) {
        console.log(`Resolving latest commit from ${repo} (${branch})...`);
        targetCommit = resolveLatestCommit(repo, branch);
        if (targetCommit !== lock.commit) {
            console.log(`Updating lockfile: ${lock.commit || '(none)'} -> ${targetCommit}`);
            writeLock({ repo, branch, commit: targetCommit, paths });
        } else {
            console.log(`Already at latest commit (${targetCommit}).`);
        }
    }

    if (!COMMIT_SHA_RE.test(targetCommit)) {
        throw new Error(`Invalid target commit SHA: ${targetCommit}`);
    }

    if (!isForce && fs.existsSync(MARKER_PATH)) {
        const current = fs.readFileSync(MARKER_PATH, 'utf8').trim();
        const allPathsPresent = paths.every((relPath) =>
            fs.existsSync(path.join(TARGET_DIR, relPath.replace(/^rdf\//, '')))
        );
        if (current === targetCommit && allPathsPresent) {
            console.log(`W3C tests already synced at ${targetCommit.slice(0, 12)}.`);
            return;
        }
    }

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'w3c-rdf-tests-'));
    try {
        console.log(`Fetching W3C Turtle test suites at ${targetCommit.slice(0, 12)}...`);
        git(['init', '-q'], tmpDir);
        git(['remote', 'add', 'origin', '--', repo], tmpDir);
        git(['config', 'core.sparseCheckout', 'true'], tmpDir);
        git(['config', 'core.symlinks', 'false'], tmpDir);
        git(['sparse-checkout', 'set', '--cone', '--', ...paths], tmpDir);
        git(['fetch', '--depth', '1', '--filter=blob:none', '--', 'origin', targetCommit], tmpDir);
        git(['checkout', '-q', 'FETCH_HEAD'], tmpDir);

        fs.rmSync(TARGET_DIR, { recursive: true, force: true });
        fs.mkdirSync(TARGET_DIR, { recursive: true });

        for (const relPath of paths) {
            // Map rdf/rdf11/rdf-turtle -> external-tests/w3c-tests/rdf11/rdf-turtle
            const srcDir = path.join(tmpDir, relPath);
            const destRel = relPath.replace(/^rdf\//, '');
            const destDir = path.join(TARGET_DIR, destRel);
            copyDirRejectingSymlinks(srcDir, destDir, tmpDir, TARGET_DIR);
        }

        fs.writeFileSync(MARKER_PATH, `${targetCommit}\n`, 'utf8');
        console.log(`Synced W3C tests to ${TARGET_DIR} (${targetCommit.slice(0, 12)}).`);
    } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
    syncTests();
}
