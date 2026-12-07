import { app, BrowserWindow } from 'electron';

interface LifecycleOptions {
  createMainWindow: () => BrowserWindow;
}

export function registerLifecycle({ createMainWindow }: LifecycleOptions): void {
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
}
