'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('planillaDesktop', {
  licenseStatus: () => ipcRenderer.invoke('license:status'),
  licenseRefresh: () => ipcRenderer.invoke('license:refresh'),
  licenseActivate: (key) => ipcRenderer.invoke('license:activate', key),
  licenseOpenPlans: () => ipcRenderer.invoke('license:open-plans')
});
