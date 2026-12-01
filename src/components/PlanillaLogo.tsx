import React from 'react';

interface PlanillaLogoProps {
  dark?: boolean;
  className?: string;
}

export const PlanillaLogo: React.FC<PlanillaLogoProps> = ({ dark = false, className = '' }) => (
  <img
    src={dark ? './planilla-logo-dark.png' : './planilla-logo-light.png'}
    alt="Planilla Control Art.177 — Control de Inventarios"
    draggable={false}
    referrerPolicy="no-referrer"
    className={`object-contain select-none ${className}`}
  />
);

export const PlanillaIcon: React.FC<{ className?: string }> = ({ className = 'w-10 h-10' }) => (
  <img
    src="./planilla-icon.png"
    alt="Planilla Control Art.177"
    draggable={false}
    referrerPolicy="no-referrer"
    className={`object-contain select-none ${className}`}
  />
);
