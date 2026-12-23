#!/usr/bin/env node
/*
 * Certimens fork only — not for upstream.
 *
 * Packs the built React package under the fork's own name, so that an
 * `npm ci` can install it from a GitHub Release tarball with no registry and
 * no token:
 *
 *   node scripts/pack-certimens.mjs --version 1.4.2-certimens.2 --out ../../docx-editor-dist
 *
 * The rename happens here, on a staged copy, rather than in
 * `packages/react/package.json`: the workspace (examples, the root build
 * filter, bun.lock) keeps addressing the package by its upstream name, and the
 * branch rebases on upstream without a conflict in every manifest.
 *
 * Run `bun run build` first: this script packs `packages/react/dist` as it is.
 */

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const NAME = '@certimens/docx-editor';
const REPOSITORY = 'https://github.com/Certimens/docx-editor';

const workspace = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const pkgDir = join(workspace, 'packages/react');

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? undefined : process.argv[i + 1];
}

const version = arg('version');
const out = resolve(arg('out') ?? '.');
const manifest = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8'));

// A fork release is always "<the upstream version it is built on>-certimens.<n>",
// so the version alone says which upstream release the build descends from.
const expected = new RegExp(`^${manifest.version.replaceAll('.', '\\.')}-certimens\\.\\d+$`);
if (!version || !expected.test(version)) {
  console.error(
    `--version must be ${manifest.version}-certimens.<n> (packages/react is at ${manifest.version}), got: ${version}`
  );
  process.exit(1);
}
for (const required of ['dist/index.mjs', 'dist/react.mjs', 'dist/styles.css', 'i18n/en.json']) {
  if (!existsSync(join(pkgDir, required))) {
    console.error(`packages/react/${required} is missing — run \`bun run build\` first`);
    process.exit(1);
  }
}

const stage = mkdtempSync(join(tmpdir(), 'certimens-pack-'));
try {
  for (const entry of manifest.files)
    cpSync(join(pkgDir, entry), join(stage, entry), { recursive: true });
  // esbuild metafiles are a local size-analysis aid (`tsup --metafile`), not part of the package.
  for (const meta of ['dist/metafile-esm.json', 'dist/metafile-cjs.json']) {
    rmSync(join(stage, meta), { force: true });
  }

  // The licence travels with every copy. `docx-editor/` is MIT (EigenPal); the
  // repository's NOTICE says so and names the bundled third parties.
  cpSync(join(workspace, 'LICENSE'), join(stage, 'LICENSE'));
  cpSync(join(workspace, '..', 'NOTICE'), join(stage, 'NOTICE'));
  writeFileSync(
    join(stage, 'README.md'),
    [
      `# ${NAME}`,
      '',
      `Certimens build of \`${manifest.name}\` ${manifest.version}`,
      `(source: ${REPOSITORY}, branch \`certimens\`).`,
      '',
      'Same API and entry points as upstream. MIT — see LICENSE and NOTICE.',
      '',
    ].join('\n')
  );

  // Only what a consumer needs: no build scripts, no dev dependencies.
  const {
    scripts: _scripts,
    devDependencies: _devDependencies,
    publishConfig: _publishConfig,
    ...kept
  } = manifest;
  const staged = {
    ...kept,
    name: NAME,
    version,
    // npm packs LICENSE on its own, but NOTICE only if it is listed.
    files: [...manifest.files, 'NOTICE'],
    description: `${manifest.description} (Certimens build)`,
    homepage: `${REPOSITORY}#readme`,
    repository: { type: 'git', url: `${REPOSITORY}.git`, directory: 'docx-editor/packages/react' },
    bugs: { url: `${REPOSITORY}/issues` },
  };
  writeFileSync(join(stage, 'package.json'), JSON.stringify(staged, null, 2) + '\n');

  mkdirSync(out, { recursive: true });
  const packed = JSON.parse(
    execFileSync('npm', ['pack', '--json', '--pack-destination', out], {
      cwd: stage,
      encoding: 'utf8',
    })
  )[0];
  const tarball = join(out, packed.filename);
  const integrity = 'sha512-' + createHash('sha512').update(readFileSync(tarball)).digest('base64');
  console.log(`${tarball}\n${packed.files.length} files, ${packed.size} bytes\n${integrity}`);
} finally {
  rmSync(stage, { recursive: true, force: true });
}
