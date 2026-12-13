import React, { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
} from 'lucide-react';
import { SystemConfig, UserRole, WelcomeBannerItem } from '../types';
import { withRevisionParam } from '../lib/serverApi';
import './WelcomeBannerCarousel.css';

interface WelcomeBannerCarouselProps {
  systemConfig?: SystemConfig | null;
  userAccessLevel: UserRole;
  onViewAnnouncements: () => void;
  onOpenAdminPanel?: () => void;
  compactMobile?: boolean;
  compactWorkspace?: boolean;
  sectorLabel?: string;
  adminLabel?: string;
  /** Primeiro nome para a saudação da capa (página Início). */
  greetingName?: string;
}

const FALLBACK_BANNER_URL = '/assets/banner-rodovar-conecta-highway.png';

/**
 * Vitrine da página Início: fotos reais de caminhões e veículos na estrada que trocam sozinhas.
 * Fotos novas entram pela Administração (Banner de boas-vindas) ou na pasta public/assets/vitrine.
 * Banners antigos com texto já impresso na arte ficam de fora (o título é sempre HTML, legível).
 */
const VITRINE_DEFAULT: WelcomeBannerItem[] = [
  { id: 'vitrine-carreta', imageUrl: '/assets/vitrine/rodovar-carreta-estrada.jpg', altText: 'Carreta RODOVAR na estrada ao pôr do sol', isDecorative: true, focusX: 45, focusY: 62 },
  { id: 'vitrine-scania', imageUrl: '/assets/vitrine/rodovar-scania-por-do-sol.jpg', altText: 'Caminhão RODOVAR rodando na rodovia', isDecorative: true, focusX: 70, focusY: 60 },
];
const BAKED_TEXT_BANNERS = /banner-rodovar-conecta-highway|Banner_Rodovar_Conecta_na_Rodovia|010203_|banner-rodovar-truck/i;
const VITRINE_INTERVAL_SEC = 7;

function greetingLabel(): string {
  const hour = Number(
    new Date().toLocaleString('en-US', { timeZone: 'America/Bahia', hour: 'numeric', hour12: false })
  );
  if (hour < 12) return 'Bom dia';
  if (hour < 18) return 'Boa tarde';
  return 'Boa noite';
}

export const WelcomeBannerCarousel: React.FC<WelcomeBannerCarouselProps> = ({
  systemConfig,
  userAccessLevel,
  onViewAnnouncements,
  onOpenAdminPanel,
  compactMobile = false,
  compactWorkspace = false,
  sectorLabel,
  adminLabel = "Painel Admin & Liberação",
  greetingName,
}) => {
  const bannerCfg = systemConfig?.welcomeBanner;
  const rawItems: WelcomeBannerItem[] =
    bannerCfg?.items && bannerCfg.items.length > 0
      ? bannerCfg.items.slice(0, 5)
      : [
          {
            id: 'fallback-1',
            imageUrl: FALLBACK_BANNER_URL,
            altText: 'Frota Oficial RODOVAR — Sua carga em primeiro lugar!',
            isDecorative: false,
            focusX: 50,
            focusY: 50,
          },
        ];

  // Página Início: sempre vitrine (fotos sem texto impresso + as padrão), trocando sozinha
  const vitrineSlides: WelcomeBannerItem[] = compactWorkspace
    ? [
        ...VITRINE_DEFAULT,
        ...(bannerCfg?.items || []).filter((it) => it.imageUrl && !BAKED_TEXT_BANNERS.test(it.imageUrl)),
      ].slice(0, 8)
    : [];
  const isVitrine = vitrineSlides.length > 0;
  const isMultiSlideCarousel = isVitrine
    ? vitrineSlides.length > 1
    : rawItems.length > 1 && Boolean(bannerCfg?.carouselEnabled);
  const visibleSlides = isVitrine ? vitrineSlides : isMultiSlideCarousel ? rawItems : [rawItems[0]];

  const [activeIndex, setActiveIndex] = useState<number>(0);
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const [isHovered, setIsHovered] = useState<boolean>(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean>(false);
  const [failedUrls, setFailedUrls] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mql = window.matchMedia('(prefers-reduced-motion: reduce)');
    setPrefersReducedMotion(mql.matches);
    const listener = (e: MediaQueryListEvent) => setPrefersReducedMotion(e.matches);
    mql.addEventListener?.('change', listener);
    return () => mql.removeEventListener?.('change', listener);
  }, []);

  useEffect(() => {
    if (activeIndex >= visibleSlides.length) {
      setActiveIndex(0);
    }
  }, [visibleSlides.length, activeIndex]);

  const intervalSec = isVitrine
    ? Math.min(15, Math.max(5, Number(bannerCfg?.intervalSeconds) || VITRINE_INTERVAL_SEC))
    : Math.min(15, Math.max(3, Number(bannerCfg?.intervalSeconds) || 5));

  useEffect(() => {
    if (!isMultiSlideCarousel || isPaused || isHovered || prefersReducedMotion) {
      return;
    }
    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % visibleSlides.length);
    }, intervalSec * 1000);
    return () => window.clearInterval(timer);
  }, [
    isMultiSlideCarousel,
    isPaused,
    isHovered,
    prefersReducedMotion,
    intervalSec,
    visibleSlides.length,
  ]);

  const currentSlide = visibleSlides[activeIndex] || visibleSlides[0];
  const rawSrc = failedUrls[currentSlide.id]
    ? FALLBACK_BANNER_URL
    : withRevisionParam(currentSlide.imageUrl, systemConfig?.revision);

  if (compactMobile) {
    return (
      <div
        className="relative rounded-xl overflow-hidden bg-[#0B0E11] h-[136px] shadow-sm select-none"
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
      >
        <img
          src={rawSrc}
          alt={currentSlide.isDecorative ? '' : currentSlide.altText}
          aria-hidden={currentSlide.isDecorative ? 'true' : undefined}
          referrerPolicy="no-referrer"
          onError={() =>
            setFailedUrls((prev) => ({ ...prev, [currentSlide.id]: true }))
          }
          style={{
            objectPosition: `${currentSlide.focusX ?? 50}% ${currentSlide.focusY ?? 50}%`,
          }}
          className="absolute inset-0 w-full h-full object-cover transition-opacity duration-500"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-[#080B0D] via-[#080B0D]/80 to-transparent w-[78%]" />
        <div className="relative z-10 p-3 flex flex-col justify-between h-full max-w-[72%]">
          <div>
            <h2 className="text-[13px] font-extrabold text-white leading-tight uppercase">
              BEM-VINDO AO
            </h2>
            <h3 className="text-[14px] font-extrabold text-[#FFD400] leading-tight uppercase">
              RODOVAR CONECTA!
            </h3>
            <p className="text-[10px] text-gray-200 mt-1 leading-snug line-clamp-2">
              Sua carga em primeiro lugar! Informações oficiais da nossa empresa.
            </p>
          </div>
          <button
            type="button"
            onClick={onViewAnnouncements}
            className="self-start bg-[#FFD400] hover:bg-[#ffdf33] text-[#080B0D] text-[10px] font-bold px-2.5 py-1 rounded-md inline-flex items-center gap-1 shadow cursor-pointer"
          >
            <span>Ver comunicados</span>
            <ChevronRight className="w-3 h-3 stroke-[2.5]" />
          </button>
        </div>

        {isMultiSlideCarousel && (
          <div className="absolute bottom-2 right-2.5 z-20 flex items-center gap-1 bg-black/65 px-2 py-1 rounded-full">
            {visibleSlides.map((s, idx) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setActiveIndex(idx)}
                aria-label={`Ir para slide ${idx + 1}`}
                className={`h-1.5 rounded-full transition-all cursor-pointer ${
                  idx === activeIndex ? 'w-4 bg-[#FFD400]' : 'w-1.5 bg-white/50'
                }`}
              />
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      className={`relative rounded-2xl overflow-hidden bg-[#080B0D] select-none group ${
        compactWorkspace
          ? 'min-h-[320px] sm:min-h-0 sm:h-[350px] lg:h-[400px] shadow-[0_18px_40px_-18px_rgba(8,11,13,0.55)]'
          : 'h-[225px] lg:h-[238px] shadow-md'
      }`}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      {/* Vitrine: fotos empilhadas que trocam com fade e um movimento lento de câmera */}
      {isVitrine && (
        <div className="wbc-vitrine" aria-hidden="true">
          {visibleSlides.map((slide, idx) => (
            <img
              key={idx === activeIndex ? `${slide.id}-on-${activeIndex}` : slide.id}
              src={withRevisionParam(slide.imageUrl, systemConfig?.revision)}
              alt=""
              referrerPolicy="no-referrer"
              loading={idx === 0 ? 'eager' : 'lazy'}
              onError={() => setFailedUrls((prev) => ({ ...prev, [slide.id]: true }))}
              style={{ objectPosition: `${slide.focusX ?? 50}% ${slide.focusY ?? 50}%` }}
              className={`wbc-slide ${idx === activeIndex ? 'is-active' : ''} ${idx % 2 ? 'wbc-pan-left' : 'wbc-pan-right'} ${failedUrls[slide.id] ? 'is-failed' : ''}`}
            />
          ))}
          <div className="wbc-speed" />
        </div>
      )}

      {/* Imagem do banner (ponto focal configurável e reserva) */}
      {!isVitrine && <img
        src={rawSrc}
        alt={currentSlide.isDecorative ? '' : currentSlide.altText}
        aria-hidden={currentSlide.isDecorative ? 'true' : undefined}
        referrerPolicy="no-referrer"
        onError={() =>
          setFailedUrls((prev) => ({ ...prev, [currentSlide.id]: true }))
        }
        style={{
          objectPosition: `${currentSlide.focusX ?? 50}% ${currentSlide.focusY ?? 50}%`,
        }}
        className={`absolute right-0 top-0 h-full object-cover transition-all duration-700 ${
          compactWorkspace ? 'w-full lg:w-[78%] group-hover:scale-[1.02]' : 'w-[74%]'
        }`}
      />}
      <div
        className="absolute inset-0"
        style={{
          background: isVitrine
            ? 'linear-gradient(90deg, rgba(8,11,13,0.94) 0%, rgba(8,11,13,0.82) 32%, rgba(8,11,13,0.4) 50%, rgba(8,11,13,0) 68%), linear-gradient(0deg, rgba(8,11,13,0.7) 0%, transparent 42%), linear-gradient(180deg, rgba(8,11,13,0.45) 0%, transparent 28%)'
            : compactWorkspace
            ? 'linear-gradient(90deg, rgba(8,11,13,0.99) 0%, rgba(8,11,13,0.97) 36%, rgba(8,11,13,0.72) 56%, rgba(8,11,13,0.15) 82%), linear-gradient(0deg, rgba(8,11,13,0.5) 0%, transparent 45%)'
            : 'linear-gradient(90deg, #080B0D 0%, #080B0D 34%, rgba(8,11,13,0.92) 50%, rgba(8,11,13,0.36) 72%, rgba(8,11,13,0.06) 88%)',
        }}
      />
      {compactWorkspace && (
        <div className="absolute left-0 top-0 h-full w-1.5 bg-[#FFD400]" aria-hidden="true" />
      )}

      {/* Texto e botões em HTML real (lado esquerdo) */}
      <div
        className={`relative z-10 h-full flex flex-col ${isVitrine ? 'wbc-text' : ''} ${
          compactWorkspace
            ? 'justify-center px-5 sm:px-10 lg:px-14 py-6 sm:py-8 max-w-[680px]'
            : 'justify-between p-6 lg:p-7 max-w-[560px]'
        }`}
      >
        <div>
          {compactWorkspace ? (
            <>
              <div className="inline-flex items-center gap-2 text-[12px] sm:text-[13px] font-bold tracking-wide text-[#FFD400] bg-white/10 border border-white/15 rounded-full px-3 py-1 backdrop-blur-xs">
                <span>{greetingLabel()}{greetingName ? `, ${greetingName}` : ''}</span>
                {sectorLabel && <span className="text-white/70 font-semibold">· {sectorLabel}</span>}
              </div>
              <h1 className="mt-4 text-[34px] sm:text-[46px] lg:text-[56px] font-black text-white leading-[0.95] tracking-tight uppercase">
                RODOVAR <span className="text-[#FFD400]">CONECTA</span>
              </h1>
              <p className="mt-3 text-[16px] sm:text-[19px] font-extrabold text-white/95 tracking-tight">
                Sua carga em primeiro lugar!
              </p>
              <p className="mt-2 text-[13.5px] sm:text-[15px] text-neutral-300 leading-relaxed max-w-[520px]">
                Comunicados, fretes, agenda e a sua central de ações em um só lugar.
              </p>
            </>
          ) : (
            <div>
              <h1 className="text-[24px] lg:text-[27px] font-black text-white leading-[1.12] tracking-tight uppercase">
                BEM-VINDO AO
              </h1>
              <h2 className="text-[27px] lg:text-[31px] font-black text-[#FFD400] leading-[1.12] tracking-tight uppercase">
                RODOVAR CONECTA!
              </h2>
              <p className="text-[14.5px] lg:text-[15.5px] text-white/95 mt-2.5 leading-snug font-normal max-w-[430px]">
                Sua carga em primeiro lugar! Acesse os comunicados, solicitações e informações da nossa empresa.
              </p>
            </div>
          )}
        </div>

        <div className={`flex flex-wrap items-center gap-3 ${compactWorkspace ? 'mt-7' : 'mt-2 sm:mt-0'}`}>
          <button
            type="button"
            onClick={onViewAnnouncements}
            className={`bg-[#FFD400] hover:bg-[#ffdf33] text-[#080B0D] font-extrabold rounded-xl inline-flex items-center gap-2 shadow-lg transition-transform active:scale-95 cursor-pointer ${
              compactWorkspace ? 'text-[14px] px-6 py-3 min-h-[48px]' : 'text-[14px] px-6 py-2.5'
            }`}
          >
            <span>Ver comunicados</span>
            <ChevronRight className="w-4 h-4 stroke-[2.8]" />
          </button>
          {(userAccessLevel === 'ADMINISTRADOR' || userAccessLevel === 'DIRETORIA') &&
            onOpenAdminPanel && (
              <button
                type="button"
                onClick={onOpenAdminPanel}
                className={`bg-white/10 hover:bg-white/20 text-white border border-white/25 font-bold rounded-xl inline-flex items-center gap-1.5 backdrop-blur-xs transition cursor-pointer ${
                  compactWorkspace ? 'text-[14px] px-5 py-3 min-h-[48px]' : 'text-xs px-4 py-2.5'
                }`}
              >
                <span>{adminLabel}</span>
              </button>
            )}
        </div>
      </div>


      {/* Carousel Controls (Only shown when 2..5 images and carouselEnabled is true) */}
      {isMultiSlideCarousel && (
        <div className="absolute bottom-3.5 right-4 z-20 flex items-center gap-2 bg-[#080B0D]/80 backdrop-blur-xs border border-white/15 px-3 py-1.5 rounded-full">
          <button
            type="button"
            onClick={() =>
              setActiveIndex(
                (prev) => (prev - 1 + visibleSlides.length) % visibleSlides.length
              )
            }
            aria-label="Imagem anterior do banner"
            className="text-white hover:text-[#FFD400] transition cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <div className="flex items-center gap-1.5 px-1">
            {visibleSlides.map((slide, idx) => (
              <button
                key={slide.id}
                type="button"
                onClick={() => setActiveIndex(idx)}
                aria-label={`Ir para imagem ${idx + 1} de ${visibleSlides.length}`}
                className={`h-2 rounded-full transition-all cursor-pointer ${
                  idx === activeIndex
                    ? 'w-5 bg-[#FFD400]'
                    : 'w-2 bg-white/40 hover:bg-white/70'
                }`}
              />
            ))}
          </div>

          <button
            type="button"
            onClick={() =>
              setActiveIndex((prev) => (prev + 1) % visibleSlides.length)
            }
            aria-label="Próxima imagem do banner"
            className="text-white hover:text-[#FFD400] transition cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>

          <div className="w-[1px] h-3.5 bg-white/20 mx-0.5" />

          <button
            type="button"
            onClick={() => setIsPaused((p) => !p)}
            aria-label={
              isPaused ? 'Retomar rotação automática' : 'Pausar rotação automática'
            }
            title={
              isPaused ? 'Retomar rotação automática' : 'Pausar rotação automática'
            }
            className="text-[#FFD400] hover:text-white transition cursor-pointer"
          >
            {isPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
          </button>
        </div>
      )}
    </div>
  );
};
