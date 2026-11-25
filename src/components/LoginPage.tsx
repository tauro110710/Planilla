import React, { useState } from 'react';
import { Eye, EyeOff, Lock, User } from 'lucide-react';
import { SeniatLogo } from './SeniatLogo';

interface LoginPageProps {
  onLogin: (username: string) => void;
}

export const LoginPage: React.FC<LoginPageProps> = ({ onLogin }) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedUser = username.trim();
    if (!trimmedUser) {
      setError('Ingrese un usuario para continuar.');
      return;
    }
    if (!password) {
      setError('Ingrese una contraseña para continuar.');
      return;
    }

    onLogin(trimmedUser);
  };

  return (
    <div className="min-h-screen w-full overflow-x-hidden bg-slate-50 text-slate-900 flex flex-col justify-between px-4 py-6 sm:py-10">
      <div className="w-full max-w-md mx-auto my-auto space-y-6">
        <div className="flex flex-col items-center text-center space-y-3">
          <SeniatLogo />
          <div className="pt-1">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-950">
              Planilla 177
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
              Control de Entradas y Salidas de Inventarios · Art. 177 Reglamento ISLR
            </p>
          </div>
        </div>

        <form
          onSubmit={handleSubmit}
          className="bg-white border border-slate-200 p-5 sm:p-7 space-y-5"
        >
          <div className="border-b border-slate-100 pb-3">
            <h2 className="text-base font-semibold text-slate-950">
              Iniciar Sesión
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Ingrese su usuario y contraseña para acceder al sistema.
            </p>
          </div>

          <div className="space-y-4">
            <div>
              <label
                htmlFor="login-username"
                className="block text-xs font-semibold text-slate-800 mb-1.5"
              >
                Usuario
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="login-username"
                  type="text"
                  autoComplete="username"
                  autoFocus
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Nombre de usuario o correo"
                  className="w-full pl-9 pr-3 py-2.5 text-sm bg-slate-50 border border-slate-300 rounded-md text-slate-950 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-slate-900"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="block text-xs font-semibold text-slate-800 mb-1.5"
              >
                Contraseña
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Ingrese su contraseña"
                  className="w-full pl-9 pr-11 py-2.5 text-sm bg-slate-50 border border-slate-300 rounded-md text-slate-950 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-slate-900"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-2 text-slate-400 hover:text-slate-700"
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="px-3 py-2 border border-red-200 bg-red-50 text-xs font-medium text-red-800"
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
          >
            Entrar al Sistema
          </button>
        </form>
      </div>

      <footer className="text-center text-xs text-slate-400 pt-6">
        Sistema de Registro y Exportación Art. 177 Reglamento de la Ley de ISLR
      </footer>
    </div>
  );
};
