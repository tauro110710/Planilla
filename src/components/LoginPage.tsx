import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, Lock, User, ShieldCheck } from 'lucide-react';
import { PlanillaLogo } from './PlanillaLogo';

interface LoginPageProps {
  onLogin: (username: string, password: string) => Promise<void>;
  onSetupAdmin: (username: string, password: string) => Promise<void>;
}

export const LoginPage: React.FC<LoginPageProps> = ({ onLogin, onSetupAdmin }) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [setupRequired, setSetupRequired] = useState(false);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!window.planillaDesktop) {
      setError('No se pudo conectar con el servicio local.');
      setLoading(false);
      return;
    }
    window.planillaDesktop.authSetupStatus().then(data => setSetupRequired(Boolean(data.setupRequired))).catch(() => setError('No se pudo comprobar la configuración inicial.')).finally(() => setLoading(false));
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmed = username.trim();
    if (trimmed.length < 3) return setError('El usuario debe tener al menos 3 caracteres.');
    if (password.length < (setupRequired ? 10 : 1)) return setError(setupRequired ? 'La contraseña debe tener al menos 10 caracteres.' : 'Ingrese su contraseña.');
    if (setupRequired && password !== confirmPassword) return setError('Las contraseñas no coinciden.');
    setSubmitting(true);
    try {
      if (setupRequired) await onSetupAdmin(trimmed, password);
      else await onLogin(trimmed, password);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo completar la autenticación.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) return <div className="min-h-screen flex items-center justify-center text-sm text-slate-600">Comprobando instalación local...</div>;

  return (
    <div className="min-h-screen w-full overflow-x-hidden bg-slate-50 text-slate-900 flex flex-col justify-between px-4 py-6 sm:py-10">
      <div className="w-full max-w-md mx-auto my-auto space-y-6">
        <div className="flex flex-col items-center text-center space-y-3">
          <PlanillaLogo className="w-full max-w-[340px] h-auto" />
          <div className="pt-1">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-950">Planilla 177</h1>
            <p className="text-xs sm:text-sm text-slate-600 mt-0.5">Control de Entradas y Salidas de Inventarios · Art. 177 Reglamento ISLR</p>
          </div>
        </div>
        <form onSubmit={handleSubmit} className="bg-white border border-slate-200 p-5 sm:p-7 space-y-5">
          <div className="border-b border-slate-100 pb-3">
            <h2 className="text-base font-semibold text-slate-950 flex items-center gap-2">{setupRequired ? <ShieldCheck className="w-4 h-4"/> : <Lock className="w-4 h-4"/>}{setupRequired ? 'Configuración inicial — Crear administrador' : 'Iniciar Sesión'}</h2>
            <p className="text-xs text-slate-500 mt-1">{setupRequired ? 'Esta instalación no tiene administrador. Cree la cuenta que protegerá sus datos locales.' : 'Ingrese sus credenciales para acceder al sistema.'}</p>
          </div>
          <div className="space-y-4">
            <div>
              <label htmlFor="login-username" className="block text-xs font-semibold text-slate-800 mb-1.5">Usuario</label>
              <div className="relative"><User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"/><input id="login-username" type="text" autoComplete="username" autoFocus value={username} onChange={e=>setUsername(e.target.value)} placeholder="Nombre de usuario" className="w-full pl-9 pr-3 py-2.5 text-sm bg-slate-50 border border-slate-300 rounded-md"/></div>
            </div>
            <div>
              <label htmlFor="login-password" className="block text-xs font-semibold text-slate-800 mb-1.5">Contraseña {setupRequired && '(mínimo 10 caracteres)'}</label>
              <div className="relative"><Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"/><input id="login-password" type={showPassword?'text':'password'} autoComplete={setupRequired?'new-password':'current-password'} value={password} onChange={e=>setPassword(e.target.value)} placeholder="Contraseña" className="w-full pl-9 pr-11 py-2.5 text-sm bg-slate-50 border border-slate-300 rounded-md"/><button type="button" onClick={()=>setShowPassword(v=>!v)} aria-label={showPassword?'Ocultar contraseña':'Mostrar contraseña'} className="absolute right-2 top-1/2 -translate-y-1/2 p-2 text-slate-400">{showPassword?<EyeOff className="w-4 h-4"/>:<Eye className="w-4 h-4"/>}</button></div>
            </div>
            {setupRequired && <div><label htmlFor="confirm-password" className="block text-xs font-semibold text-slate-800 mb-1.5">Confirmar contraseña</label><input id="confirm-password" type={showPassword?'text':'password'} autoComplete="new-password" value={confirmPassword} onChange={e=>setConfirmPassword(e.target.value)} placeholder="Repita la contraseña" className="w-full px-3 py-2.5 text-sm bg-slate-50 border border-slate-300 rounded-md"/></div>}
          </div>
          {error && <div role="alert" className="px-3 py-2 border border-red-200 bg-red-50 text-xs font-medium text-red-800">{error}</div>}
          <button type="submit" disabled={submitting} className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-50">{submitting ? 'Procesando...' : setupRequired ? 'Crear administrador y comenzar prueba' : 'Entrar al Sistema'}</button>
        </form>
      </div>
    </div>
  );
};
