import type { MessageEnvelope } from '@product-intelligence/contracts';

export {
  EXTENSION_TO_HOST_MAX_BYTES,
  FrameDecoder,
  HOST_TO_EXTENSION_MAX_BYTES,
  encodeFrame,
} from '../../../../../resources/native-host/src/frames.ts';

export {
  NATIVE_HOST_NAME,
  nativeMessagingRegistryKey,
  resolveNativeHostManifestPath,
  type NativeHostBrowser,
} from '../../../../../resources/native-host/src/manifest.ts';

export {
  installNativeHost,
  type ExecFn,
  type InstallNativeHostOptions,
  type InstallNativeHostResult,
  type InstalledNativeHostManifest,
} from '../../../../../resources/native-host/src/install.ts';

export {
  createNativeHostConfig,
  readNativeHostConfig,
  resolveConfigPath,
  resolveSocketPath,
  resolveUserDataDir,
  writeNativeHostConfig,
} from '../../../../../resources/native-host/src/config.ts';

export type { NativeHostConfig } from '@product-intelligence/contracts';

export type { MessageEnvelope };
