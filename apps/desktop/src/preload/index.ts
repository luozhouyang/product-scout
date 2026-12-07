import { contextBridge, ipcRenderer } from 'electron';

import { createApi } from './api';

contextBridge.exposeInMainWorld('productIntelligence', createApi(ipcRenderer));
