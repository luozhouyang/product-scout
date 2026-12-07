import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { resolvePackagedNativeHostPath } from './host-installer.ts';

describe('resolvePackagedNativeHostPath', () => {
  it('matches the names emitted by pkg for every platform', () => {
    const resourcesPath = '/Applications/Product Intelligence.app/Contents/Resources';

    expect(resolvePackagedNativeHostPath({ resourcesPath, platform: 'darwin', arch: 'x64' })).toBe(
      path.join(resourcesPath, 'native-host', 'native-host-macos-x64'),
    );
    expect(
      resolvePackagedNativeHostPath({ resourcesPath, platform: 'darwin', arch: 'arm64' }),
    ).toBe(path.join(resourcesPath, 'native-host', 'native-host-macos-arm64'));
    expect(resolvePackagedNativeHostPath({ resourcesPath, platform: 'linux', arch: 'x64' })).toBe(
      path.join(resourcesPath, 'native-host', 'native-host-linux-x64'),
    );
    expect(resolvePackagedNativeHostPath({ resourcesPath, platform: 'win32', arch: 'x64' })).toBe(
      path.join(resourcesPath, 'native-host', 'native-host-win-x64.exe'),
    );
  });

  it('rejects unsupported platforms', () => {
    expect(() =>
      resolvePackagedNativeHostPath({ resourcesPath: '/tmp', platform: 'aix', arch: 'x64' }),
    ).toThrow('Unsupported platform');
  });
});
