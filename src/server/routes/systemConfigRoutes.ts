// Rotas extraídas do server.ts (divisão em módulos, nov/2026). Mesma lógica, sem mudança de comportamento.
import type { Express } from 'express';
import type { RouteContext } from './routeContext.ts';
import { ensureNeonReady, flushPendingNeonWrites, getSystemAssetFromNeon, isIsolatedTestEnv, isNeonConfigured, loadEconomicModeFromNeon, loadSystemConfigFromNeon, persistEconomicModeToNeon, persistSystemAssetToNeon, persistSystemConfigToNeon } from '../../../neon.ts';
import type { SystemConfig, WelcomeBannerItem } from '../../types/index.ts';
import type { AuthenticatedRequest } from '../serverTypes.ts';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export function registerSystemConfigRoutes(app: Express, ctx: RouteContext): void {
  const {
    DEFAULT_AVATAR_FS_PATH,
    PUBLIC_ASSET_SLOTS,
    PUBLIC_DIR,
    SESSION_ASSET_SLOTS,
    UPLOADS_DIR,
    appendAuditLog,
    dbState,
    ensureDefaultAvatarPngExists,
    getDefaultSystemConfig,
    isPublicSystemUploadName,
    requireAdminSession,
    saveDatabase,
    saveDatabaseAsync,
    validateAndSanitizeImageBuffer,
  } = ctx;

  app.get('/api/system-config', async (_req, res) => {
    try {
      const neonConfig = await loadSystemConfigFromNeon();
      if (neonConfig && typeof neonConfig.revision === 'number') {
        if (neonConfig.topHeader?.imageUrl === '/assets/banner-rodovar-conecta-highway.png') {
          neonConfig.topHeader.imageUrl = '/assets/header-sunset.jpg';
        }
        if (neonConfig.revision >= dbState.systemConfig.revision) {
          dbState.systemConfig = neonConfig;
        }
      }
    } catch {}
    if (dbState.systemConfig?.topHeader?.imageUrl === '/assets/banner-rodovar-conecta-highway.png') {
      dbState.systemConfig.topHeader.imageUrl = '/assets/header-sunset.jpg';
    }
    if (dbState.systemConfig && !dbState.systemConfig.profileCover) {
      dbState.systemConfig.profileCover = getDefaultSystemConfig().profileCover;
    }
    res.json({
      systemConfig: dbState.systemConfig,
      defaults: getDefaultSystemConfig(),
    });
  });

  app.get('/api/system-config/version', async (_req, res) => {
    if (isNeonConfigured && !isIsolatedTestEnv()) {
      await ensureNeonReady().catch(() => {});
      const neonCfg = await loadSystemConfigFromNeon().catch(() => null);
      if (neonCfg && typeof neonCfg.revision === 'number' && neonCfg.revision >= (dbState.systemConfig?.revision || 0)) {
        dbState.systemConfig = neonCfg;
      }
    }
    if (dbState.systemConfig && !dbState.systemConfig.profileCover) {
      dbState.systemConfig.profileCover = getDefaultSystemConfig().profileCover;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      revision: dbState.systemConfig.revision,
      updatedAtIso: dbState.systemConfig.updatedAtIso,
      systemConfig: dbState.systemConfig,
    });
  });

  // --------------------------------------------------------------------------
  // ECONOMIC MODE API (Low-consumption configuration for Neon Free + Vercel)
  // --------------------------------------------------------------------------
  app.get('/api/economic-mode', async (_req, res) => {
    const now = Date.now();
    if (!ctx.getCachedEconomicMode() || now - ctx.getCachedEconomicMode().fetchedAtMs > 30000) {
      const enabled = await loadEconomicModeFromNeon();
      ctx.setCachedEconomicMode({ value: enabled, fetchedAtMs: now });
    }
    const enabled = ctx.getCachedEconomicMode().value;
    res.json({
      ok: true,
      economicMode: enabled,
      features: {
        chatDisabled: enabled,
        groupsDisabled: enabled,
        continuousPollingDisabled: enabled,
        automaticSectorFlow: true,
      },
    });
  });

  app.post('/api/economic-mode', requireAdminSession, async (req: AuthenticatedRequest, res) => {
    const { enabled } = req.body || {};
    const targetState = Boolean(enabled);
    ctx.setCachedEconomicMode({ value: targetState, fetchedAtMs: Date.now() });
    await persistEconomicModeToNeon(targetState);
    appendAuditLog(
      req.sessionUser!.id,
      req.sessionUser!.name,
      req.sessionUser!.accessLevel,
      'ALTERACAO_MODO_ECONOMICO',
      `Modo Econômico ${targetState ? 'ATIVADO' : 'DESATIVADO'} pelo Administrador.`,
      req.ip
    );
    await saveDatabaseAsync(dbState);
    await flushPendingNeonWrites();
    res.json({
      ok: true,
      economicMode: targetState,
    });
  });

  // Dedicated asset serving route with Neon fallback and permanent caching
  app.get(
    ['/api/system-config/assets/:assetId', '/uploads/:fileName', '/uploads/:subDir/:fileName'],
    async (req, res, next) => {
      const rawId = req.params.assetId || req.params.fileName;
      if (!rawId) return next();

      const subDir = req.params.subDir ? path.basename(req.params.subDir) : '';
      const fileName = path.basename(rawId);
      const diskPath = subDir
        ? path.join(UPLOADS_DIR, subDir, fileName)
        : path.join(UPLOADS_DIR, fileName);

      const isPublicName = !subDir && isPublicSystemUploadName(fileName);

      // 1. Serve directly from disk if available
      if (fs.existsSync(diskPath)) {
        res.setHeader(
          'Cache-Control',
          isPublicName ? 'public, max-age=86400, must-revalidate' : 'private, no-store'
        );
        return res.sendFile(diskPath);
      }

      // 2. Ensure Neon pool/schema initialized on cold serverless invocation before querying asset
      if (isNeonConfigured && !isIsolatedTestEnv()) {
        await ensureNeonReady().catch(() => {});
      }
      const assetId = fileName.replace(/^sysconfig-([a-zA-Z0-9_-]+)-/, '').replace(/\.[^.]+$/, '');
      const asset =
        (await getSystemAssetFromNeon(fileName)) || (await getSystemAssetFromNeon(assetId));
      const assetSlot = String(asset?.slot || '');
      const slotIsPublic = PUBLIC_ASSET_SLOTS.has(assetSlot);
      if (asset && asset.buffer && (slotIsPublic || SESSION_ASSET_SLOTS.has(assetSlot))) {
        try {
          fs.mkdirSync(path.dirname(diskPath), { recursive: true });
          fs.writeFileSync(diskPath, asset.buffer);
        } catch {}
        res.setHeader(
          'Cache-Control',
          slotIsPublic ? 'public, max-age=31536000, immutable' : 'private, no-store'
        );
        return res.type(asset.mimeType || 'image/jpeg').send(asset.buffer);
      }

      // 3. Graceful fallback for system images so they never show broken image icons
      if (fileName.includes('topHeader')) {
        const fallback = path.join(PUBLIC_DIR, 'assets/header-sunset.jpg');
        if (fs.existsSync(fallback)) return res.sendFile(fallback);
      } else if (fileName.includes('welcomeBanner')) {
        const fallback = path.join(PUBLIC_DIR, 'assets/rodovar-frota-pesada-institucional.jpg');
        if (fs.existsSync(fallback)) return res.sendFile(fallback);
      } else if (fileName.includes('sidebarPoster')) {
        const fallback = path.join(PUBLIC_DIR, 'assets/rodovar-truck-yellow.png');
        if (fs.existsSync(fallback)) return res.sendFile(fallback);
      } else if (fileName.includes('profileCover')) {
        const fallback = path.join(PUBLIC_DIR, 'assets/banner-rodovar-conecta-highway.png');
        if (fs.existsSync(fallback)) return res.sendFile(fallback);
      } else if (fileName.includes('defaultAvatar') || fileName.includes('avatar')) {
        ensureDefaultAvatarPngExists();
        if (fs.existsSync(DEFAULT_AVATAR_FS_PATH)) return res.sendFile(DEFAULT_AVATAR_FS_PATH);
      }

      next();
    }
  );

  // Upload & validate a candidate image for System Config preview
  app.post(
    '/api/system-config/upload',
    requireAdminSession,
    async (req: AuthenticatedRequest, res) => {
      const admin = req.sessionUser!;
      const { slot, dataUrl } = req.body || {};

      const validSlots = ['sidebarPoster', 'topHeader', 'welcomeBanner', 'defaultAvatar', 'profileCover'];
      if (!validSlots.includes(slot)) {
        res.status(400).json({ error: 'Seção de configuração inválida.' });
        return;
      }

      if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:')) {
        res.status(400).json({ error: 'Envie uma imagem válida em formato de imagem.' });
        return;
      }

      const commaIdx = dataUrl.indexOf(',');
      if (commaIdx < 0) {
        res.status(400).json({ error: 'Imagem malformada.' });
        return;
      }

      let rawBuffer: Buffer;
      try {
        rawBuffer = Buffer.from(dataUrl.slice(commaIdx + 1), 'base64');
      } catch {
        res.status(400).json({ error: 'Falha ao decodificar arquivo de imagem.' });
        return;
      }

      const validation = validateAndSanitizeImageBuffer(rawBuffer);
      if (!validation.valid || !validation.sanitizedBuffer || !validation.extension) {
        res.status(400).json({
          error: validation.error || 'Arquivo inválido.',
          code: 'INVALID_SYSTEM_IMAGE',
        });
        return;
      }

      // Check recommended dimensions per slot
      const recMap: Record<string, { w: number; h: number }> = {
        sidebarPoster: { w: 600, h: 700 },
        topHeader: { w: 1920, h: 240 },
        welcomeBanner: { w: 1920, h: 360 },
        defaultAvatar: { w: 1024, h: 1024 },
        profileCover: { w: 1920, h: 480 },
      };
      const rec = recMap[slot];
      const width = validation.width || rec.w;
      const height = validation.height || rec.h;
      const lowResolutionWarning = width < rec.w * 0.75 || height < rec.h * 0.75;

      const assetId = crypto.randomUUID();
      const fileName = `sysconfig-${slot}-${assetId}.${validation.extension}`;
      const filePath = path.join(UPLOADS_DIR, fileName);
      try {
        fs.mkdirSync(UPLOADS_DIR, { recursive: true });
        fs.writeFileSync(filePath, validation.sanitizedBuffer);
      } catch {}

      // Persist asset to Neon PostgreSQL for Vercel/permanent persistence
      const dataBase64 = validation.sanitizedBuffer.toString('base64');
      await persistSystemAssetToNeon({
        id: assetId,
        slot,
        mimeType: validation.mimeType || 'image/jpeg',
        dataBase64,
        width,
        height,
      }).catch((err) => console.warn('Neon persistSystemAssetToNeon warn:', err));

      await persistSystemAssetToNeon({
        id: fileName,
        slot,
        mimeType: validation.mimeType || 'image/jpeg',
        dataBase64,
        width,
        height,
      }).catch(() => {});

      appendAuditLog(
        admin.id,
        admin.name,
        admin.accessLevel,
        'UPLOAD_PREVIA_CONFIG_SISTEMA',
        `Imagem validada para pré-visualização em ${slot} (${width}x${height}px, ${validation.mimeType}).`,
        req.ip
      );
      saveDatabase(dbState);

      res.json({
        ok: true,
        imageUrl: `/uploads/${fileName}`,
        width,
        height,
        mimeType: validation.mimeType,
        sizeBytes: validation.sanitizedBuffer.length,
        recommendedWidth: rec.w,
        recommendedHeight: rec.h,
        lowResolutionWarning,
      });
    }
  );

  // Atomic publish of System Configuration ("Salvar e atualizar")
  app.post(
    '/api/system-config/publish',
    requireAdminSession,
    async (req: AuthenticatedRequest, res) => {
      const admin = req.sessionUser!;
      const { baseRevision, sidebarPoster, topHeader, welcomeBanner, defaultAvatar, profileCover } =
        req.body || {};

      // Optimistic concurrency check: prevent silent overwrite if another admin published a newer revision
      if (
        typeof baseRevision === 'number' &&
        baseRevision !== dbState.systemConfig.revision
      ) {
        res.status(409).json({
          error:
            'Conflito de revisão detectado: outro administrador salvou uma configuração mais recente. Recarregue a configuração antes de publicar.',
          code: 'REVISION_CONFLICT',
          currentRevision: dbState.systemConfig.revision,
          systemConfig: dbState.systemConfig,
        });
        return;
      }

      // Validate welcomeBanner carousel (1 to 5 images)
      if (!welcomeBanner || !Array.isArray(welcomeBanner.items)) {
        res.status(400).json({
          error: 'O Banner de boas-vindas deve conter entre 1 e 5 imagens.',
        });
        return;
      }
      if (welcomeBanner.items.length < 1) {
        res.status(400).json({
          error: 'Não é permitido deixar o Banner de boas-vindas com zero imagens (mínimo: 1).',
          code: 'BANNER_MIN_1',
        });
        return;
      }
      if (welcomeBanner.items.length > 5) {
        res.status(400).json({
          error: 'O carrossel do Banner de boas-vindas suporta no máximo 5 imagens.',
          code: 'BANNER_MAX_5',
        });
        return;
      }

      const rawInterval = Number(welcomeBanner.intervalSeconds) || 5;
      const safeInterval = Math.min(15, Math.max(3, Math.round(rawInterval)));

      const isAllowedUrl = (u: string) =>
        u.startsWith('/assets/') ||
        u.startsWith('/uploads/') ||
        u.startsWith('/api/system-config/assets/') ||
        u.startsWith('data:image/');

      const sanitizedBannerItems: WelcomeBannerItem[] = welcomeBanner.items.map(
        (item: WelcomeBannerItem, idx: number) => {
          const cleanUrl = String(item.imageUrl || '').trim();
          if (!isAllowedUrl(cleanUrl)) {
            throw Object.assign(new Error(`URL de imagem inválida na posição ${idx + 1} do banner.`), { status: 400 });
          }
          return {
            id: String(item.id || `banner-${Date.now()}-${idx}`),
            imageUrl: cleanUrl.split('?')[0],
            altText: String(item.altText || '').trim().slice(0, 200),
            isDecorative: Boolean(item.isDecorative),
            focusX: Math.min(100, Math.max(0, Number(item.focusX ?? 50))),
            focusY: Math.min(100, Math.max(0, Number(item.focusY ?? 50))),
            width: item.width,
            height: item.height,
          };
        }
      );

      const cleanSidebarUrl = String(
        sidebarPoster?.imageUrl || dbState.systemConfig.sidebarPoster.imageUrl
      )
        .trim()
        .split('?')[0];
      const cleanTopUrl = String(
        topHeader?.imageUrl || dbState.systemConfig.topHeader.imageUrl
      )
        .trim()
        .split('?')[0];
      const cleanAvatarUrl = String(
        defaultAvatar?.imageUrl || dbState.systemConfig.defaultAvatar.imageUrl
      )
        .trim()
        .split('?')[0];
      const defaultProfileCover = getDefaultSystemConfig().profileCover!;
      const cleanProfileCoverUrl = String(
        profileCover?.imageUrl ||
          dbState.systemConfig.profileCover?.imageUrl ||
          defaultProfileCover.imageUrl
      )
        .trim()
        .split('?')[0];

      for (const u of [cleanSidebarUrl, cleanTopUrl, cleanAvatarUrl, cleanProfileCoverUrl]) {
        if (!isAllowedUrl(u)) {
          res.status(400).json({ error: 'Caminho de imagem inválido na configuração.' });
          return;
        }
      }

      const nextRevision = dbState.systemConfig.revision + 1;
      const nowIso = new Date().toISOString();

      const nextConfig: SystemConfig = {
        revision: nextRevision,
        updatedAtIso: nowIso,
        updatedBy: `${admin.name} (${admin.login})`,
        sidebarPoster: {
          imageUrl: cleanSidebarUrl,
          focusX: Math.min(100, Math.max(0, Number(sidebarPoster?.focusX ?? 50))),
          focusY: Math.min(100, Math.max(0, Number(sidebarPoster?.focusY ?? 50))),
          width: sidebarPoster?.width || 600,
          height: sidebarPoster?.height || 700,
        },
        topHeader: {
          imageUrl: cleanTopUrl,
          focusX: Math.min(100, Math.max(0, Number(topHeader?.focusX ?? 50))),
          focusY: Math.min(100, Math.max(0, Number(topHeader?.focusY ?? 50))),
          width: topHeader?.width || 1920,
          height: topHeader?.height || 240,
        },
        welcomeBanner: {
          carouselEnabled:
            sanitizedBannerItems.length > 1 ? Boolean(welcomeBanner.carouselEnabled) : false,
          intervalSeconds: safeInterval,
          items: sanitizedBannerItems,
        },
        defaultAvatar: {
          imageUrl: cleanAvatarUrl,
          width: defaultAvatar?.width || 1024,
          height: defaultAvatar?.height || 1024,
        },
        profileCover: {
          imageUrl: cleanProfileCoverUrl,
          focusX: Math.min(100, Math.max(0, Number(profileCover?.focusX ?? dbState.systemConfig.profileCover?.focusX ?? 50))),
          focusY: Math.min(100, Math.max(0, Number(profileCover?.focusY ?? dbState.systemConfig.profileCover?.focusY ?? 50))),
          width: profileCover?.width || 1920,
          height: profileCover?.height || 480,
        },
      };

      // Preserve existing images - do NOT delete previous uploads
      dbState.systemConfig = nextConfig;
      appendAuditLog(
        admin.id,
        admin.name,
        admin.accessLevel,
        'PUBLICACAO_CONFIGURACAO_SISTEMA',
        `Configuração visual do sistema publicada (Revisão #${nextRevision}) por ${admin.login}. Banners no carrossel: ${sanitizedBannerItems.length}.`,
        req.ip
      );
      // Persist state to Neon PostgreSQL synchronously before responding
      await Promise.all([
        saveDatabaseAsync(dbState),
        persistSystemConfigToNeon(nextConfig),
      ]).catch((err) => console.warn('Neon persistSystemConfigToNeon warn:', err));

      res.json({
        ok: true,
        message: 'Configurações salvas. Atualizando o sistema…',
        systemConfig: nextConfig,
      });
    }
  );


}
