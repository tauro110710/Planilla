import React from 'react';
export const PlanillaLogo: React.FC<{dark?:boolean; className?:string}> = ({dark=false,className=''}) => <img className={className} src={dark ? '/planilla-logo-dark.svg' : '/planilla-logo-light.svg'} alt="Planilla Control Art.177 — Control de Inventarios" />;
