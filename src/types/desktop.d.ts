export {};
declare global {
  interface Window {
    planillaDesktop?: {
      licenseStatus: () => Promise<Record<string, unknown>>;
      licenseRefresh: () => Promise<Record<string, unknown>>;
      licenseActivate: (key: string) => Promise<Record<string, unknown>>;
      licenseOpenPlans: () => Promise<{ ok: boolean }>;
      authSetupStatus: () => Promise<{ setupRequired: boolean }>;
      authSession: () => Promise<{ authenticated: boolean; user: { id: number; username: string } | null }>;
      authLogin: (credentials: { username: string; password: string }) => Promise<{ success: boolean; username: string }>;
      authSetupAdmin: (credentials: { username: string; password: string }) => Promise<{ success: boolean; username: string }>;
      authLogout: () => Promise<{ success: boolean }>;
      dataLoad: () => Promise<{ state: Record<string, string> }>;
      dataSave: (key: string, value: unknown) => Promise<{ saved: boolean }>;
      dataIntegrity: () => Promise<{ ok: boolean; checkedAt: string; message: string }>;
      dataBackup: () => Promise<{ saved?: boolean; canceled?: boolean; filePath?: string }>;
    };
  }
}
