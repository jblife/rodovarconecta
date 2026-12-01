import React from 'react';
import { Truck } from 'lucide-react';
import type { RodovarFleetVehicle } from '../types';

/** Miniatura do veículo: foto enviada ou ícone de caminhão. */
export function FleetVehicleThumb({ vehicle, size = 56, className = '' }: { vehicle: Pick<RodovarFleetVehicle, 'fotoUrl' | 'placa' | 'modelo'>; size?: number; className?: string }) {
  const [failed, setFailed] = React.useState(false);
  if (vehicle.fotoUrl && !failed) {
    return (
      <img
        src={vehicle.fotoUrl}
        alt={`Foto do veículo ${vehicle.placa}`}
        width={size}
        height={size}
        loading="lazy"
        decoding="async"
        onError={() => setFailed(true)}
        className={`rounded-xl object-cover border border-gray-200 bg-slate-100 shrink-0 ${className}`}
        style={{ width: size, height: size }}
      />
    );
  }
  return (
    <div
      className={`rounded-xl bg-[#080B0D] text-[#FFD400] flex items-center justify-center shrink-0 ${className}`}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <Truck style={{ width: size * 0.45, height: size * 0.45 }} />
    </div>
  );
}

