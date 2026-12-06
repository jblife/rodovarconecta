// Seletor de unidade (filial) alimentado pelo cadastro de Unidades da Administração.
import React from 'react';
import { isUnitUnavailable, useOperationalUnits } from '../lib/operationalUnits';

interface Props {
  value: string;
  onChange: (value: string) => void;
  className?: string;
  id?: string;
  disabled?: boolean;
  /** Mostra a sigla junto do nome, ex.: "BA - Salvador (SSA-BA)" */
  showSigla?: boolean;
}

export function UnitSelect({ value, onChange, className, id, disabled, showSigla = true }: Props) {
  const { units } = useOperationalUnits();
  const known = units.some((u) => u.nome === value);
  return (
    <select id={id} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} className={className}>
      {!known && value && <option value={value}>{value}{isUnitUnavailable(value) ? ' — filial indisponível' : ''}</option>}
      {units.map((u) => (
        <option key={u.id} value={u.nome}>
          {u.nome}
          {showSigla && u.sigla ? ` (${u.sigla})` : ''}
        </option>
      ))}
    </select>
  );
}
