import React from 'react';

interface SeniatLogoProps {
  className?: string;
}

export const SeniatLogo: React.FC<SeniatLogoProps> = ({ className = '' }) => {
  return (
    <div className={`flex flex-col items-center text-center select-none ${className}`}>
      <div className="flex items-center justify-center gap-3">
        {/* Stylized tricolor flowing "S" emblem of SENIAT */}
        <svg
          width="52"
          height="56"
          viewBox="0 0 64 68"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-label="Emblema oficial del SENIAT"
          className="shrink-0"
        >
          {/* Upper Yellow Ribbon */}
          <path
            d="M49.5 11.5C43.2 5.4 33.4 4.2 24.5 7.4C15.8 10.5 11.2 17.8 13.6 24.6C15.5 30.1 22.1 32.8 30.8 34.4C23.4 30.7 19.6 26.8 19.2 21.8C18.8 16.2 24.6 11.4 33.2 10.6C40.1 10 45.7 11.4 49.5 11.5Z"
            fill="#F4B400"
          />
          {/* Middle Navy Blue Ribbon */}
          <path
            d="M49.8 17.2C43.4 13.7 34.6 13.6 27.6 16.9C21.2 19.9 19.3 25.1 23.4 29.1C27.2 32.8 35.4 33.8 41.2 37.5C46.5 40.9 47.6 46.5 42.8 50.8C37.9 55.2 29.2 56.2 21.8 53.5C28.8 58.9 39.8 59.3 47.2 54.1C54.6 48.9 55.6 39.9 48.4 34.5C42.9 30.4 33.8 29.7 29.4 26.1C26.4 23.7 27.9 20.1 33.2 18.6C38.8 17 44.8 17.1 49.8 17.2Z"
            fill="#003893"
          />
          {/* Lower Crimson Red Ribbon */}
          <path
            d="M14.5 56.5C20.8 62.6 30.6 63.8 39.5 60.6C48.2 57.5 52.8 50.2 50.4 43.4C48.5 37.9 41.9 35.2 33.2 33.6C40.6 37.3 44.4 41.2 44.8 46.2C45.2 51.8 39.4 56.6 30.8 57.4C23.9 58 18.3 56.6 14.5 56.5Z"
            fill="#CF142B"
          />
        </svg>

        <div className="text-left leading-none">
          <span className="block text-[32px] sm:text-[36px] font-bold tracking-tight lowercase text-[#003893] font-display">
            seniat
          </span>
          <span className="block text-[9px] sm:text-[10px] font-semibold tracking-wide uppercase text-slate-600 mt-1 max-w-[205px] leading-tight">
            Servicio Nacional Integrado de Administración Aduanera y Tributaria
          </span>
        </div>
      </div>
    </div>
  );
};
