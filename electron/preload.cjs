'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('planillaDesktop', {
  licenseStatus: () => ipcRenderer.invoke('license:status'),
  licenseRefresh: () => ipcRenderer.invoke('license:refresh'),
  licenseActivate: (key) => ipcRenderer.invoke('license:activate', key),
  licenseOpenPlans: () => ipcRenderer.invoke('license:open-plans'),
  authSetupStatus: () => ipcRenderer.invoke('auth:setup-status'),
  authSession: () => ipcRenderer.invoke('auth:session'),
  authLogin: (credentials) => ipcRenderer.invoke('auth:login', credentials),
  authSetupAdmin: (credentials) => ipcRenderer.invoke('auth:setup-admin', credentials),
  authLogout: () => ipcRenderer.invoke('auth:logout'),
  dataLoad: () => ipcRenderer.invoke('data:load'),
  dataSave: (key, value) => ipcRenderer.invoke('data:save', { key, value }),
  dataIntegrity: () => ipcRenderer.invoke('data:integrity'),
  dataBackup: () => ipcRenderer.invoke('data:backup'),
  inventoryApplyPlanillaMovement: (payload) => ipcRenderer.invoke('inventory:apply-planilla-movement', payload),
  ledgerList: () => ipcRenderer.invoke('ledger:list'),
  ledgerSetBaseline: (payload) => ipcRenderer.invoke('ledger:set-baseline', payload),
  ledgerAddMovement: (payload) => ipcRenderer.invoke('ledger:add-movement', payload)
});
