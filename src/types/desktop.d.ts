export {};
declare global {
  interface Window {
    planillaDesktop?: {
      licenseStatus: () => Promise<Record<string, unknown>>;
      licenseRefresh: () => Promise<Record<string, unknown>>;
      licenseActivate: (key: string) => Promise<Record<string, unknown>>;
      licenseOpenPlans: () => Promise<{ ok: boolean }>;
    };
  }
}
