import { describe, expect, it } from 'vitest';

import {
  NATIVE_HOST_NAME,
  buildNativeHostManifest,
  nativeMessagingRegistryKey,
  resolveNativeHostManifestPath,
} from './manifest.ts';

const EXTENSION_ID = 'abcdefghijklmnopabcdefghijklmnop';

describe('native messaging manifest', () => {
  it('builds the manifest with chrome extension origins', () => {
    const manifest = buildNativeHostManifest({
      hostPath: '/Applications/Product Intelligence.app/native-host',
      extensionIds: [EXTENSION_ID],
    });

    expect(manifest).toEqual({
      name: NATIVE_HOST_NAME,
      description: 'Product Intelligence native messaging host',
      path: '/Applications/Product Intelligence.app/native-host',
      type: 'stdio',
      allowed_origins: [`chrome-extension://${EXTENSION_ID}/`],
    });
  });

  it('rejects manifests without extension ids', () => {
    expect(() => buildNativeHostManifest({ hostPath: '/tmp/host', extensionIds: [] })).toThrow(
      'extension',
    );
  });

  it('rejects malformed extension ids and relative host paths', () => {
    expect(() =>
      buildNativeHostManifest({ hostPath: '/tmp/host', extensionIds: ['not-an-extension-id'] }),
    ).toThrow('32 characters');
    expect(() =>
      buildNativeHostManifest({ hostPath: 'relative/native-host', extensionIds: [EXTENSION_ID] }),
    ).toThrow('absolute');
  });

  it('resolves macOS browser manifest paths', () => {
    const home = '/Users/tester';
    expect(resolveNativeHostManifestPath({ browser: 'chrome', platform: 'darwin', home })).toBe(
      `/Users/tester/Library/Application Support/Google/Chrome/NativeMessagingHosts/${NATIVE_HOST_NAME}.json`,
    );
    expect(resolveNativeHostManifestPath({ browser: 'chromium', platform: 'darwin', home })).toBe(
      `/Users/tester/Library/Application Support/Chromium/NativeMessagingHosts/${NATIVE_HOST_NAME}.json`,
    );
    expect(resolveNativeHostManifestPath({ browser: 'edge', platform: 'darwin', home })).toBe(
      `/Users/tester/Library/Application Support/Microsoft Edge/NativeMessagingHosts/${NATIVE_HOST_NAME}.json`,
    );
    expect(resolveNativeHostManifestPath({ browser: 'brave', platform: 'darwin', home })).toBe(
      `/Users/tester/Library/Application Support/BraveSoftware/Brave-Browser/NativeMessagingHosts/${NATIVE_HOST_NAME}.json`,
    );
  });

  it('resolves linux browser manifest paths', () => {
    const home = '/home/tester';
    expect(resolveNativeHostManifestPath({ browser: 'chrome', platform: 'linux', home })).toBe(
      `/home/tester/.config/google-chrome/NativeMessagingHosts/${NATIVE_HOST_NAME}.json`,
    );
    expect(resolveNativeHostManifestPath({ browser: 'chromium', platform: 'linux', home })).toBe(
      `/home/tester/.config/chromium/NativeMessagingHosts/${NATIVE_HOST_NAME}.json`,
    );
    expect(resolveNativeHostManifestPath({ browser: 'edge', platform: 'linux', home })).toBe(
      `/home/tester/.config/microsoft-edge/NativeMessagingHosts/${NATIVE_HOST_NAME}.json`,
    );
    expect(resolveNativeHostManifestPath({ browser: 'brave', platform: 'linux', home })).toBe(
      `/home/tester/.config/BraveSoftware/Brave-Browser/NativeMessagingHosts/${NATIVE_HOST_NAME}.json`,
    );
  });

  it('resolves a per-user windows manifest path', () => {
    const path = resolveNativeHostManifestPath({
      browser: 'chrome',
      platform: 'win32',
      home: 'C:\\Users\\tester',
      env: { LOCALAPPDATA: 'C:\\Users\\tester\\AppData\\Local' },
    });
    expect(path).toContain('Product Intelligence');
    expect(path).toContain(`${NATIVE_HOST_NAME}.json`);
    expect(path).toContain('AppData');
  });

  it('uses the per-browser windows registry keys', () => {
    expect(nativeMessagingRegistryKey('chrome')).toBe(
      `HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\${NATIVE_HOST_NAME}`,
    );
    expect(nativeMessagingRegistryKey('chromium')).toBe(
      `HKCU\\Software\\Chromium\\NativeMessagingHosts\\${NATIVE_HOST_NAME}`,
    );
    expect(nativeMessagingRegistryKey('edge')).toBe(
      `HKCU\\Software\\Microsoft\\Edge\\NativeMessagingHosts\\${NATIVE_HOST_NAME}`,
    );
    expect(nativeMessagingRegistryKey('brave')).toBe(
      `HKCU\\Software\\BraveSoftware\\Brave-Browser\\NativeMessagingHosts\\${NATIVE_HOST_NAME}`,
    );
  });
});
