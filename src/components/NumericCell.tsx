import React, { useState, useEffect, useRef } from 'react';
import { formatNumberVE, formatUnitsVE, parseFlexibleNumber } from '../utils/calculations';

interface NumericCellProps {
  value: number | null;
  onChange: (value: number | null) => void;
  isUnit?: boolean;
  hasMismatch?: boolean;
  mismatchTitle?: string;
  ariaLabel: string;
  readOnly?: boolean;
}

export const NumericCell: React.FC<NumericCellProps> = ({
  value,
  onChange,
  isUnit = false,
  hasMismatch = false,
  mismatchTitle,
  ariaLabel,
  readOnly = false,
}) => {
  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);
  const skipNextBlur = useRef(false);

  const formatted = isUnit ? formatUnitsVE(value) : formatNumberVE(value);

  useEffect(() => {
    if (!focused) {
      setDraft(formatted);
    }
  }, [formatted, focused]);

  const handleFocus = () => {
    setValidationError(null);
    setFocused(true);
    setDraft(value !== null && value !== undefined ? String(value).replace('.', ',') : '');
  };

  const commit = () => {
    if (skipNextBlur.current) {
      skipNextBlur.current = false;
      setFocused(false);
      setDraft(formatted);
      return;
    }
    const parsed = parseFlexibleNumber(draft);
    if (draft.trim() !== '' && parsed === null) {
      setValidationError('Formato numérico inválido.');
      setDraft(formatted);
      setFocused(false);
      return;
    }
    if (parsed !== null && parsed < 0) {
      setValidationError('No se permiten valores negativos.');
      setDraft(formatted);
      setFocused(false);
      return;
    }
    setValidationError(null);
    setFocused(false);
    onChange(parsed);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.currentTarget.blur();
    } else if (e.key === 'Escape') {
      skipNextBlur.current = true;
      setFocused(false);
      setDraft(formatted);
      e.currentTarget.blur();
    }
  };

  const activeText = focused ? draft : formatted;

  return (
    <div
      className={`inline-grid items-center w-full h-full ${
        isUnit ? 'min-w-[52px]' : 'min-w-[78px]'
      }`}
    >
      {/* Hidden sizer forces the table column to expand to the widest amount */}
      <span
        aria-hidden="true"
        className="invisible col-start-1 row-start-1 px-1.5 py-1 font-mono tabular-nums text-[11px] leading-tight whitespace-pre pointer-events-none select-none"
      >
        {activeText || (isUnit ? '000' : '0.000,00')}
      </span>
      <input
        type="text"
        inputMode="decimal"
        aria-label={ariaLabel}
        aria-invalid={validationError ? true : undefined}
        title={validationError ?? (hasMismatch ? mismatchTitle : undefined)}
        value={activeText}
        readOnly={readOnly}
        onChange={readOnly ? undefined : (e) => setDraft(e.target.value)}
        onFocus={readOnly ? undefined : handleFocus}
        onBlur={readOnly ? undefined : commit}
        onKeyDown={readOnly ? undefined : handleKeyDown}
        className={`col-start-1 row-start-1 w-full h-full min-w-0 px-1.5 py-1 text-right font-mono tabular-nums text-[11px] leading-tight bg-transparent outline-none transition-colors focus:bg-sky-50 focus:ring-1 focus:ring-inset focus:ring-slate-900 ${
          hasMismatch ? 'bg-amber-50/80 text-amber-900' : 'text-slate-950'
        }`}
      />
      {validationError && <span role="alert" className="col-start-1 row-start-2 px-1 text-[9px] text-red-700 text-right">{validationError}</span>}
    </div>
  );
};
