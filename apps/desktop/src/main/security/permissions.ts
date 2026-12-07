import type { Session } from 'electron';

/**
 * M1 needs no privileged browser capabilities. Deny every permission request
 * until a feature explicitly requires and audits one.
 */
export function installPermissionHandlers(session: Session): void {
  session.setPermissionRequestHandler((_webContents, _permission, callback) => {
    callback(false);
  });

  session.setPermissionCheckHandler(() => false);
}
