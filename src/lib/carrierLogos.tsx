import React from 'react';
import { ActiveCarrierBrand, CarrierBrand, OperationalUnit, UnifiedFreightRecord } from '../types';

import { optimizedAsset } from './optimizedAsset';
import { findCarrierGroup } from './carrierGroups';

export const CARRIER_BRANDS: ActiveCarrierBrand[] = ['RODOVAR', 'VL TRANSPORTES', 'RCK FLUX LOG LTDA'];

export const OPERATIONAL_UNITS: { value: OperationalUnit; tag: 'SSA-BA' | 'GRU-SP'; label: string }[] = [
  { value: 'BA - Salvador', tag: 'SSA-BA', label: 'BA - Salvador (SSA-BA)' },
  { value: 'SP - Guarulhos', tag: 'GRU-SP', label: 'SP - Guarulhos (GRU-SP)' },
];

export function getUnitShortTag(unit?: OperationalUnit | string): string {
  const u = String(unit || '').trim();
  if (!u || /salvador/i.test(u) || u === 'SSA-BA') return 'SSA-BA';
  if (/guarulhos/i.test(u) || u === 'GRU-SP') return 'GRU-SP';
  // Filiais cadastradas em Administração: "UF - Cidade" vira "CID-UF" (ex.: BA - Feira de Santana → FEI-BA)
  const m = /^([A-Z]{2})\s*-\s*(.+)$/i.exec(u);
  if (m) {
    const city = m[2].normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase();
    return `${city}-${m[1].toUpperCase()}`;
  }
  return u.slice(0, 8).toUpperCase();
}

export const CarrierBrandLogo: React.FC<{
  brand?: CarrierBrand;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}> = ({ brand = 'RODOVAR', size = 'md', className = '' }) => {
  const heightClass =
    size === 'sm' ? 'h-7' : size === 'lg' ? 'h-12' : 'h-9';
  if (brand === 'RCK FLUX LOG LTDA') {
    return (
      <div
        className={`inline-flex items-center justify-center bg-white px-2.5 py-1 rounded-lg border border-gray-200/80 shadow-2xs select-none ${heightClass} ${className}`}
        title="RCK FLUX LOG LTDA"
      >
        <img
          src={optimizedAsset("/assets/aistudio/Logotipo_RCK_Amarelo_e_Preto__1__b43a3c12.png", "thumb")}
          alt="RCK FLUX LOG LTDA"
          className="h-full w-auto object-contain"
        />
      </div>
    );
  }
  if (brand === 'VL TRANSPORTES') {
    return (
      <div
        className={`inline-flex items-center justify-center bg-white px-2.5 py-1 rounded-lg border border-gray-200/80 shadow-2xs select-none ${heightClass} ${className}`}
        title="VL Transportes"
      >
        <img
          src={optimizedAsset("/assets/aistudio/image_a37f0512.png", "thumb")}
          alt="VL Transportes"
          className="h-full w-auto object-contain"
        />
      </div>
    );
  }
  if (brand === 'AXD') {
    return (
      <div
        className={`inline-flex items-center justify-center bg-slate-100 px-2.5 py-1 rounded-lg border border-slate-300 text-slate-600 text-[10px] font-bold uppercase tracking-wider select-none ${heightClass} ${className}`}
        title="Registro Histórico — AXD (somente leitura)"
      >
        AXD (Histórico)
      </div>
    );
  }
  // Grupos cadastrados na Administração (logo enviada ou nome em destaque)
  if (brand && brand !== 'RODOVAR') {
    const g = findCarrierGroup(brand);
    return (
      <div className={`inline-flex items-center justify-center bg-white px-2.5 py-1 rounded-lg border border-gray-200/80 shadow-2xs select-none ${heightClass} ${className}`} title={g?.rotulo || brand}>
        {g?.logoDataUrl ? <img src={g.logoDataUrl} alt={g.rotulo || brand} className="h-full w-auto object-contain" /> : <span className="text-[10px] font-black uppercase tracking-wide text-slate-800 whitespace-nowrap">{g?.sigla || g?.rotulo || brand}</span>}
      </div>
    );
  }
  // Default: RODOVAR
  return (
    <div
      className={`inline-flex items-center justify-center bg-white px-2.5 py-1 rounded-lg border border-gray-200/80 shadow-2xs select-none ${heightClass} ${className}`}
      title="Transportadora RODOVAR"
    >
      <img
        src="/assets/aistudio/RODOVAR-LOGO-recortado.png"
        alt="RODOVAR"
        className="h-[70%] w-auto object-contain"
      />
    </div>
  );
};

/** Logo da transportadora para desenhos (ex.: baú dos caminhões do Painel TV). Sem logo: devolve só a sigla. */
/** crop: tamanho da imagem e a área útil (sem margens vazias), para a logo ocupar o espaço certo. */
export type ArtLogo = { url?: string; sigla: string; crop?: { w: number; h: number; x: number; y: number; cw: number; ch: number } };
export function carrierLogoForArt(brand?: string): ArtLogo {
  const b = String(brand || 'RODOVAR').trim() || 'RODOVAR';
  if (b === 'RODOVAR') return { url: '/assets/aistudio/RODOVAR-LOGO-recortado.png', sigla: 'RODOVAR', crop: { w: 677, h: 111, x: 9, y: 10, cw: 658, ch: 92 } };
  if (b === 'VL TRANSPORTES') return { url: '/assets/aistudio/image_a37f0512.png', sigla: 'VL', crop: { w: 612, h: 408, x: 51, y: 84, cw: 520, ch: 234 } };
  if (b === 'RCK FLUX LOG LTDA') return { url: '/assets/aistudio/Logotipo_RCK_Amarelo_e_Preto__1__b43a3c12.png', sigla: 'RCK', crop: { w: 2172, h: 724, x: 35, y: 21, cw: 2101, ch: 687 } };
  if (b === 'AXD') return { sigla: 'AXD' };
  const g = findCarrierGroup(b);
  return { url: g?.logoDataUrl || undefined, sigla: g?.sigla || g?.rotulo || b };
}

export async function getCarrierLogoPngDataUrl(brand: CarrierBrand = 'RODOVAR'): Promise<string> {
  const canvas = document.createElement('canvas');
  canvas.width = 560;
  canvas.height = 180;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  if (brand === 'RCK FLUX LOG LTDA') {
    try {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      const loaded = await new Promise<boolean>((resolve) => {
        img.onload = () => resolve(true);
        img.onerror = () => resolve(false);
        img.src = '/assets/aistudio/Logotipo_RCK_Amarelo_e_Preto__1__b43a3c12.png';
      });
      if (loaded) {
        const scale = Math.min((canvas.width - 40) / img.width, (canvas.height - 20) / img.height);
        const w = img.width * scale;
        const h = img.height * scale;
        const x = (canvas.width - w) / 2;
        const y = (canvas.height - h) / 2;
        ctx.drawImage(img, x, y, w, h);
        return canvas.toDataURL('image/png');
      }
    } catch {}
    ctx.font = 'italic 900 72px Arial Black, sans-serif';
    ctx.fillStyle = '#FFD400';
    ctx.fillText('RCK', 40, 110);
    ctx.fillStyle = '#080B0D';
    ctx.fillText('FLUX', 245, 110);
    return canvas.toDataURL('image/png');
  }
  if (brand === 'RODOVAR') {
    try {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      const loaded = await new Promise<boolean>((resolve) => {
        img.onload = () => resolve(true);
        img.onerror = () => resolve(false);
        img.src = '/assets/aistudio/RODOVAR-LOGO_310056c8.png';
      });
      if (loaded) {
        ctx.drawImage(img, 20, 15, 520, 150);
        return canvas.toDataURL('image/png');
      }
    } catch {}
    ctx.font = 'italic 900 84px Arial Black, sans-serif';
    ctx.fillStyle = '#F5B800';
    ctx.fillText('RODO', 30, 120);
    ctx.fillStyle = '#080B0D';
    ctx.fillText('VAR', 295, 120);
    return canvas.toDataURL('image/png');
  }
  if (brand === 'VL TRANSPORTES') {
    try {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      const loaded = await new Promise<boolean>((resolve) => {
        img.onload = () => resolve(true);
        img.onerror = () => resolve(false);
        img.src = '/assets/aistudio/image_a37f0512.png';
      });
      if (loaded) {
        const scale = Math.min((canvas.width - 40) / img.width, (canvas.height - 20) / img.height);
        const w = img.width * scale;
        const h = img.height * scale;
        const x = (canvas.width - w) / 2;
        const y = (canvas.height - h) / 2;
        ctx.drawImage(img, x, y, w, h);
        return canvas.toDataURL('image/png');
      }
    } catch {}
    ctx.font = 'italic 900 92px Arial Black, sans-serif';
    ctx.fillStyle = '#EAB308';
    ctx.fillText('V', 145, 102);
    ctx.fillStyle = '#111827';
    ctx.fillText('L', 235, 102);
    return canvas.toDataURL('image/png');
  }
  return canvas.toDataURL('image/png');
}

export const SAMPLE_TRAFFIC_SCRIPT = `DATA CARREGAMENTO: 23/11/2026
EMPRESA: RCK FLUX LOG LTDA
UNIDADE: BA - Salvador
COMERCIAL: MARIVAL/CÉSAR
CLIENTE: JAIRO BAHIA
TEL CLIENTE: 71 99999-9999
MOTORISTA: MARCOS ANTÔNIO FERREIRA
TEL MOTORISTA: 71 98888-8888
PLACA VEÍCULO: ABC-1D23
ORIGEM: Salvador/BA
DESTINO: Simões Filho/BA
MATERIAL: DIVERSOS PALLETS
PESO/VOLUMES: 4500 kg / 4 vol.
VALOR FRETE EMPRESA: R$ 6.000,00
VALOR FRETE MOTORISTA: R$ 6.000,00
CONDIÇÕES DE PAGAMENTO: 70% Adiantamento / 30% Saldo na Entrega
OBSERVAÇÕES: Cuidado no carregamento.`;

export function generateOperationalTrafficScript(freight: {
  empresaMarca?: string;
  dataCarregamento?: string;
  unidadeOperacional?: string;
  comercialResponsavel?: string;
  expedicaoResponsavel?: string;
  cliente?: string;
  telefoneCliente?: string;
  motoristaNome?: string;
  telefoneMotorista?: string;
  veiculoPlaca?: string;
  origem?: string;
  destino?: string;
  material?: string;
  pesoKg?: number;
  volumes?: number;
  valorFreteEmpresa?: number;
  valorFreteMotorista?: number;
  condicoesPagamento?: string;
  observacoes?: string;
}): string {
  return `DATA CARREGAMENTO: ${freight.dataCarregamento || '23/11/2026'}
EMPRESA: ${freight.empresaMarca || 'RODOVAR'}
UNIDADE: ${freight.unidadeOperacional || 'BA - Salvador'}
COMERCIAL: ${freight.comercialResponsavel || 'MARIVAL/CÉSAR'}
EXPEDIÇÃO: ${freight.expedicaoResponsavel || 'MARCOS SILVA'}
CLIENTE: ${freight.cliente || 'CLIENTE EXEMPLO'}
TEL CLIENTE: ${freight.telefoneCliente || '71 99999-9999'}
MOTORISTA: ${freight.motoristaNome || 'MOTORISTA EXEMPLO'}
TEL MOTORISTA: ${freight.telefoneMotorista || '71 98888-8888'}
PLACA VEÍCULO: ${freight.veiculoPlaca || 'ABC-1D23'}
ORIGEM: ${freight.origem || 'Salvador/BA'}
DESTINO: ${freight.destino || 'Simões Filho/BA'}
MATERIAL: ${freight.material || 'DIVERSOS'}
PESO/VOLUMES: ${freight.pesoKg || 4500} kg / ${freight.volumes || 4} vol.
VALOR FRETE EMPRESA: R$ ${(freight.valorFreteEmpresa || 6000).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
VALOR FRETE MOTORISTA: R$ ${(freight.valorFreteMotorista || 6000).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
CONDIÇÕES DE PAGAMENTO: ${freight.condicoesPagamento || '70% Adiantamento / 30% Saldo na Entrega'}
OBSERVAÇÕES: ${freight.observacoes || 'Nenhuma'}`;
}

export interface ParsedTrafficScript {
  motoristaTelefone?: string;
  motoristaCpf?: string;
  emergenciaNome?: string;
  emergenciaTelefone?: string;
  favorecido?: string;
  chavePix?: string;
  tipoChavePix?: string;
  banco?: string;
  enderecoColeta?: string;
  enderecoEntrega?: string;
  tipoCarga?: string;
  veiculoNecessario?: string;
  placaVeiculo?: string;

  empresaMarca: CarrierBrand;
  dataCarregamento: string;
  dataColetaIso: string;
  unidadeOperacional: OperationalUnit;
  comercialResponsavel: string;
  expedicaoResponsavel: string;
  cliente: string;
  telefoneCliente: string;
  clienteCnpj: string;
  motoristaNome: string;
  telefoneMotorista: string;
  veiculoPlaca: string;
  origem: string;
  destino: string;
  material: string;
  pesoKg: number;
  volumes: number;
  valorFreteEmpresa: number;
  valorFreteMotorista: number;
  condicoesPagamento: string;
  observacoes: string;
}

export function normalizeScriptKey(raw: string): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function parseBrOrIsoDateToIso(raw: string): string {
  const clean = String(raw || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) return clean;
  const match = clean.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (match) {
    return `${match[3]}-${match[2]}-${match[1]}`;
  }
  return new Date().toISOString().slice(0, 10);
}

/** Tipo da chave PIX pelo formato: e-mail, CNPJ, celular, CPF ou aleatória. */
export function inferPixKeyType(raw: string): string {
  const v = String(raw || '').trim();
  if (v.includes('@')) return 'E-mail';
  const digits = v.replace(/\D/g, '');
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)) return 'Aleatória';
  if (digits.length === 14) return 'CNPJ';
  if (v.startsWith('+') || ((digits.length === 11 || digits.length === 13) && digits.replace(/^55/, '').charAt(2) === '9')) return 'Celular';
  if (digits.length === 11) return 'CPF';
  return 'Aleatória';
}

export function parseOperationalTrafficScript(rawText: string): Partial<ParsedTrafficScript> {
  const result: Partial<ParsedTrafficScript> = {};
  const lines = String(rawText || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const parseMoney = (val: string): number => {
    const cleaned = val
      .replace(/[R$\s]/gi, '')
      .replace(/\./g, '')
      .replace(',', '.');
    const num = parseFloat(cleaned);
    return Number.isFinite(num) ? num : 0;
  };
  for (const line of lines) {
    const colonIdx = line.indexOf(':');
    if (colonIdx < 0) continue;
    const rawKey = line.slice(0, colonIdx);
    const key = normalizeScriptKey(rawKey).toUpperCase(); // as regras abaixo comparam em maiúsculas
    const val = line.slice(colonIdx + 1).replace(/\s+/g, ' ').trim();
    if (!key) continue;
    if (key.includes('FRETE EMP') || key.includes('VALOR EMP')) {
      // vem antes de EMPRESA: "FRETE EMPRESA"/"FRETE EMP" é valor, não a marca
      result.valorFreteEmpresa = parseMoney(val);
    } else if (key.includes('FRETE MOT') || key.includes('VALOR MOT') || key.includes('VALOR FRETE')) {
      result.valorFreteMotorista = parseMoney(val);
    } else if (key.includes('EMPRESA') || key.includes('MARCA')) {
      if (!val) continue;
      const upper = val.toUpperCase();
      if (upper.includes('RCK') || upper.includes('29.235.047') || upper.includes('29235047')) result.empresaMarca = 'RCK FLUX LOG LTDA';
      else if (upper.includes('VL')) result.empresaMarca = 'VL TRANSPORTES';
      else result.empresaMarca = 'RODOVAR';
    } else if (key.includes('EMERG')) {
      if (key.includes('TEL') || key.includes('FONE')) result.emergenciaTelefone = val;
      else result.emergenciaNome = val ? val.toUpperCase() : '';
    } else if (key.includes('DATA')) {
      result.dataCarregamento = val;
      result.dataColetaIso = parseBrOrIsoDateToIso(val);
    } else if (key.includes('UNIDADE') || key.includes('FILIAL')) {
      if (!val) continue;
      const upper = val.toUpperCase();
      if (upper.includes('SP') || upper.includes('GUARULHOS') || upper.includes('GRU')) {
        result.unidadeOperacional = 'SP - Guarulhos';
      } else {
        result.unidadeOperacional = 'BA - Salvador';
      }
    } else if (key.includes('COMERCIAL')) {
      result.comercialResponsavel = val;
    } else if (key.includes('EXPEDI')) {
      result.expedicaoResponsavel = val;
    } else if (key.includes('TELEFONE CLIENTE') || key.includes('TEL CLIENTE')) {
      result.telefoneCliente = val;
    } else if (key.includes('CNPJ')) {
      result.clienteCnpj = val;
    } else if (key.includes('CLIENTE')) {
      result.cliente = val ? val.toUpperCase() : '';
    } else if (key.includes('FAVORECIDO') || key.includes('TITULAR')) {
      result.favorecido = val ? val.toUpperCase() : '';
    } else if (key.includes('PIX')) {
      result.chavePix = val;
      if (val) result.tipoChavePix = inferPixKeyType(val);
    } else if (key.includes('BANCO')) {
      result.banco = val;
    } else if (
      key.includes('TELEFONE MOTORISTA') ||
      key.includes('TEL MOTORISTA') ||
      key.includes('CONTATO MOTORISTA')
    ) {
      result.telefoneMotorista = val;
      result.motoristaTelefone = val; // nome usado pela tela de importação
    } else if (key.includes('CPF')) {
      result.motoristaCpf = val;
    } else if (key.includes('MOTORISTA')) {
      result.motoristaNome = val ? val.toUpperCase() : '';
    } else if (key.includes('PLACA')) {
      result.veiculoPlaca = val ? val.toUpperCase() : '';
      result.placaVeiculo = result.veiculoPlaca;
    } else if (key.includes('VEICULO')) {
      // "TIPO DE VEÍCULO"/"VEÍCULO": tipo necessário; se parecer placa, guarda como placa
      if (/^[A-Z]{3}-?\d[A-Z0-9]\d{2}$/i.test(val.replace(/\s/g, ''))) {
        result.veiculoPlaca = val.toUpperCase();
        result.placaVeiculo = result.veiculoPlaca;
      } else {
        result.veiculoNecessario = val;
      }
    } else if (key.includes('ENDERECO') && key.includes('COLETA')) {
      result.enderecoColeta = val;
    } else if (key.includes('ENDERECO') && key.includes('ENTREGA')) {
      result.enderecoEntrega = val;
    } else if (key.includes('ORIGEM')) {
      result.origem = val;
    } else if (key.includes('DESTINO')) {
      result.destino = val;
    } else if (key.includes('MATERIAL') || key.includes('CARGA')) {
      result.material = val;
      result.tipoCarga = val;
    } else if (key.includes('PESO')) {
      const matchNum = val.match(/([\d.,]+)/);
      if (matchNum) {
        result.pesoKg = parseMoney(matchNum[1]);
      }
      const vol = val.match(/(\d+)\s*vol/i); // "PESO/VOLUMES: 4500 kg / 4 vol."
      if (vol) result.volumes = parseInt(vol[1], 10);
    } else if (key.includes('VOLUME')) {
      const matchNum = val.match(/(\d+)/);
      if (matchNum) {
        result.volumes = parseInt(matchNum[1], 10);
      }
    } else if (key.includes('PAGAMENTO') || key.includes('CONDICAO')) {
      result.condicoesPagamento = val;
    } else if (key.includes('OBS')) {
      result.observacoes = val;
    }
  }
  // Sem condição explícita: deduz pela observação ("PAGAMENTO INTEGRAL", "70/30"...)
  if (!result.condicoesPagamento && result.observacoes) {
    const obs = result.observacoes.toUpperCase();
    const split = obs.match(/(\d{2})\s*%?\s*[\/X]\s*(\d{2})\s*%?/);
    if (/INTEGRAL|100\s*%/.test(obs)) result.condicoesPagamento = 'Integral (100%)';
    else if (split && Number(split[1]) + Number(split[2]) === 100) result.condicoesPagamento = `${split[1]}% / ${split[2]}%`;
  }
  return result;
}
