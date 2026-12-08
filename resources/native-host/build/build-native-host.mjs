import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

/**
 * Builds the native-host executables with deterministic, installer-compatible
 * names.
 *
 * `pkg` only appends `-<platform>-<arch>` when more than one target is built,
 * so a single host build would otherwise emit `dist/native-host`, which
 * `resolvePackagedNativeHostPath()` (and the packaging gate) cannot find.
 *
 *   node build/build-native-host.mjs --host   # host platform/arch, named
 *   node build/build-native-host.mjs --release
 *
 * `@yao-pkg/pkg` bakes V8 bytecode by executing the target binary, so a release
 * build can only produce targets runnable on the build host. The release mode
 * therefore fails up front with a per-OS runner message instead of emitting a
 * truncated `dist/` that electron-builder would silently ship.
 */
const projectDir = resolve(import.meta.dirname, '..');
const configPath = join(projectDir, 'pkg.config.json');
const distDir = join(projectDir, 'dist');
const config = JSON.parse(readFileSync(configPath, 'utf8'));

const PLATFORM_TAG = { darwin: 'macos', win32: 'win', linux: 'linux' };

function platformTag(platform) {
  const tag = PLATFORM_TAG[platform];
  if (tag === undefined) {
    throw new Error(`Unsupported platform for native host: ${platform}`);
  }
  return tag;
}

function parseTarget(spec) {
  const [nodeRange, platform, arch] = spec.split('-');
  if (nodeRange === undefined || platform === undefined || arch === undefined) {
    throw new Error(`Unsupported pkg target "${spec}" in pkg.config.json`);
  }
  return { spec, nodeRange, platform, arch };
}

function outputFor(target) {
  const extension = target.platform === 'win' ? '.exe' : '';
  return join(distDir, `native-host-${target.platform}-${target.arch}${extension}`);
}

const pkgBin = join(
  projectDir,
  'node_modules',
  '.bin',
  process.platform === 'win32' ? 'pkg.cmd' : 'pkg',
);

function runPkg(target) {
  const executable = existsSync(pkgBin) ? pkgBin : 'pkg';
  mkdirSync(distDir, { recursive: true });
  console.log(`Building native host for ${target.spec} -> ${outputFor(target)}`);
  execFileSync(executable, [configPath, '--targets', target.spec, '--output', outputFor(target)], {
    cwd: projectDir,
    stdio: 'inherit',
  });
}

const configuredTargets = (Array.isArray(config.pkg?.targets) ? config.pkg.targets : []).map(
  parseTarget,
);

const hostTag = platformTag(process.platform);
const hostTarget =
  configuredTargets.find((target) => target.platform === hostTag && target.arch === process.arch) ??
  parseTarget(`node${process.versions.node.split('.')[0]}-${hostTag}-${process.arch}`);

const mode = process.argv.includes('--release') ? 'release' : 'host';

function isRunnableOnHost(target) {
  return target.platform === hostTag && target.arch === process.arch;
}

function runnerMessage(target) {
  return `${target.spec} requires a ${target.platform}-${target.arch} runner (per-OS CI)`;
}

/** `--target <spec>` / `--target=<spec>` / PI_NATIVE_HOST_TARGET. */
function requestedTarget() {
  const inline = process.argv.find((argument) => argument.startsWith('--target='));
  if (inline !== undefined) {
    return inline.slice('--target='.length);
  }
  const index = process.argv.indexOf('--target');
  if (index !== -1) {
    return process.argv[index + 1];
  }
  return process.env.PI_NATIVE_HOST_TARGET;
}

const explicitTarget = requestedTarget();
const strictAll = process.argv.includes('--all');

if (explicitTarget !== undefined && explicitTarget !== '') {
  const target =
    configuredTargets.find((candidate) => candidate.spec === explicitTarget) ??
    parseTarget(explicitTarget);
  if (!isRunnableOnHost(target)) {
    console.error(
      `Cannot build ${target.spec} on ${hostTag}-${process.arch}: ` +
        '@yao-pkg/pkg executes each target binary to bake V8 bytecode.',
    );
    console.error(`  - ${runnerMessage(target)}`);
    process.exit(1);
  }
  runPkg(target);
  process.exit(0);
}

if (mode === 'host') {
  runPkg(hostTarget);
  process.exit(0);
}

const delegated = configuredTargets.filter((target) => !isRunnableOnHost(target));
if (delegated.length > 0 && strictAll) {
  console.error(
    `Cannot build every release target on ${hostTag}-${process.arch}: ` +
      '@yao-pkg/pkg executes each target binary to bake V8 bytecode.',
  );
  for (const target of delegated) {
    console.error(`  - ${runnerMessage(target)}`);
  }
  console.error('Run `build:release` on each release runner to build its native target.');
  process.exit(1);
}

runPkg(hostTarget);
for (const target of delegated) {
  console.log(`Skipping ${runnerMessage(target)}; this runner builds ${hostTarget.spec}.`);
}
