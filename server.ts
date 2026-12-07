import 'dotenv/config';
// Precisa ser o primeiro: aplica uma restauração de backup agendada antes de qualquer dado ser carregado.
import './src/server/restoreOnBoot.ts';
import { registerAdminBackups, startAutomaticBackups } from './src/server/adminBackups.ts';
import { registerCustomerCovers } from './src/server/customerCovers.ts';
import { registerDrivers } from './src/server/drivers.ts';
import { registerAgenda, hydrateAgendaFromPayload } from './src/server/agenda.ts';
import { flushAllJsonFileWritesSync } from './src/server/localJsonWriter.ts';
import { registerMural } from './src/server/mural.ts';
import { registerExternalRh, hydrateExternalRhFromPayload } from './src/server/externalRh.ts';
import { hydrateMuralPollsFromPayload } from './src/server/muralPolls.ts';
import {
  registerSocialProfileRoutes,
  hydrateSocialProfileFromPayload,
  mergeSocialProfilesFromNeon,
  mergeSocialPostsFromNeon,
  getSocialCoverUrlForUser,
} from './src/server/socialProfile.ts';
import { registerDirectMessages, restoreDirectMessagesFromDatabaseIfEmpty } from './src/server/directMessages.ts';
import { hasPagePermission, canOperateMonitoring, canAccessComercialFreights, canAccessExpedicaoFreights, canAccessMonitoramentoFreights, canAccessFinanceiroFreights, canConfirmFreightPayment, getDefaultPermissionsForDepartment, resolveAccessProfileFromSector, normalizePortalNotificationPreferences } from './src/lib/permissions.ts';
import { AUTHORIZED_ROSTER, PROFILE_MODULES } from './src/lib/accessPolicy.ts';
import { registerRequestQueue, hydrateRequestQueueFromPayload } from './src/server/requestQueue.ts';
import { registerAccountDeletionRoutes } from './src/server/accountLifecycle.ts';
import { INITIAL_REQUESTS, INITIAL_ANNOUNCEMENTS } from './src/data/initialData.ts';
import {
  isNeonConfigured,
  isIsolatedTestEnv,
  testNeonConnection,
  getNeonConnectionDiagnostics,
  initializeNeonSchema,
  ensureNeonReady,
  getNeonHealthStats,
  persistAuditLogToNeon,
  loadAuditLogsFromNeon,
  persistUserToNeon,
  loadAllUsersFromNeon,
  persistAccessPolicyToNeon,
  loadAccessPolicyFromNeon,
  persistLoginLockToNeon,
  loadLoginLocksFromNeon,
  persistPasswordResetTokenToNeon,
  markUserPasswordResetTokensUsedInNeon,
  loadPasswordResetTokensFromNeon,
  persistAccessDecisionToNeon,
  loadAccessDecisionsFromNeon,
  persistSessionRevocationToNeon,
  persistUserSessionsRevocationToNeon,
  loadSessionRevocationsFromNeon,
  persistStateSnapshotToNeon,
  loadStateSnapshotFromNeon,
  fetchNeonStateTimestamps,
  persistSystemAssetToNeon,
  getSystemAssetFromNeon,
  persistSystemConfigToNeon,
  loadSystemConfigFromNeon,
  persistEconomicModeToNeon,
  loadEconomicModeFromNeon,
  loadSocialProfilesFromNeon,
  loadSocialPostsFromNeon,
  hasPendingNeonWrites,
  flushPendingNeonWrites,
} from './neon.ts';
import { resolveDataRoot } from './src/server/dataRoot.ts';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import type { AuthenticatedRequest, LoginLockState, PasswordResetTokenRecord, ServerAuditEntry, ServerDatabase, ServerSessionRecord, ServerUserRecord } from './src/server/serverTypes.ts';
export type { ServerDatabase, ServerUserRecord } from './src/server/serverTypes.ts';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';

import { registerUnifiedFreightRoutes, hydrateUnifiedFreightsFromPayload, restoreFreightsFromDatabaseIfLocalEmpty, getFreightBackfillSources } from './src/server/unifiedFreightEngine.ts';
import { startDatabaseBackfill } from './src/server/databaseBackfill.ts';
import { registerPaymentReceiptRoutes, hydratePaymentReceiptsFromPayload, restorePaymentsFromDatabaseIfLocalEmpty, resyncAllPaymentProjections, getPaymentBackfillSources } from './src/server/paymentReceiptsEngine.ts';
import { registerWorkspaceHome } from './src/server/workspaceHome.ts';
import { registerAuthRoutes } from './src/server/routes/authRoutes.ts';
import { registerAccountRoutes } from './src/server/routes/accountRoutes.ts';
import { registerProfileRoutes } from './src/server/routes/profileRoutes.ts';
import { registerSystemConfigRoutes } from './src/server/routes/systemConfigRoutes.ts';
import { registerDocumentUploadRoutes } from './src/server/routes/documentRoutes.ts';
import { registerCorporateDocumentsRoutes } from './src/server/routes/corporateDocumentsRoutes.ts';
import { registerPaymentRequisitionRoutes } from './src/server/routes/paymentRequisitionRoutes.ts';
import { registerCompanyFinanceStatsRoutes } from './src/server/routes/companyFinanceStatsRoutes.ts';
import { registerSectorFlowRoutes } from './src/server/routes/sectorFlowRoutes.ts';
import { registerFreightDeletePassword } from './src/server/freightDeletePassword.ts';
import { registerCustomersRoutes } from './src/server/routes/customersRoutes.ts';
import { applyProfileDefaultsMigration } from './src/server/profileDefaultsMigration.ts';
import { registerManagerOffice } from './src/server/managerOffice.ts';
import { registerPublicTracking } from './src/server/publicTracking.ts';
import { setRodovinhoGps } from './src/server/rodovinho.ts';
import { registerDriverGps } from './src/server/driverGps.ts';
import { registerMeetingRooms } from './src/server/meetingRooms.ts';
import { registerPublicBaseUrl } from './src/server/publicBaseUrl.ts';
import { registerRhPeople } from './src/server/rhPeople.ts';
import { registerDriverPhotos } from './src/server/driverPhotos.ts';
import { registerUnitsRoutes } from './src/server/routes/unitsRoutes.ts';
import { registerUnitExpensesRoutes } from './src/server/routes/unitExpensesRoutes.ts';
import { registerCarrierGroupsRoutes } from './src/server/routes/carrierGroupsRoutes.ts';
import { registerNewsRobot } from './src/server/newsRobot.ts';
import { registerRouteWeather } from './src/server/routeWeather.ts';
import { registerRoadDistance } from './src/server/roadDistance.ts';
import { countPendingCollectionAuthorizations, setLogisticsHubNotifier } from './src/server/logisticsHubEngine.ts';
import { pushPortalNotification } from './src/server/unifiedFreightEngine.ts';
import { AuditTrail, auditMiddleware, registerAuditTrail } from './src/server/auditTrail.ts';
import { registerStorageUsage } from './src/server/storageUsage.ts';
import { countOpenRhRequests } from './src/server/requestQueue.ts';
import type {
  AccountApprovalStatus,
  AccessDecisionRecord,
  Department,
  PortalNotificationPreferences,
  SystemConfig,
  UserRole,
  WelcomeBannerItem,
} from './src/types/index.ts';

const rawPort =
  process.env.PORT && process.env.NGINX_PORT && process.env.PORT === process.env.NGINX_PORT
    ? process.env.DEFAULT_APP_PORT || '3000'
    : process.env.PORT || '3000';
const PORT = Number(rawPort) || 3000;
const ROOT_DIR = resolveDataRoot();
const DATA_DIR = path.join(ROOT_DIR, 'data');
const DB_FILE_PATH = path.join(DATA_DIR, 'rodovar-server-db.json');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const UPLOADS_DIR = path.join(PUBLIC_DIR, 'uploads');
const DEFAULT_AVATAR_FS_PATH = path.join(PUBLIC_DIR, 'assets', 'default-avatar.png');
const DEFAULT_AVATAR_URL = '/assets/default-avatar.png';

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB
const LOCKOUT_THRESHOLD = 5;
const LOCKOUT_DURATION_MS = 120 * 1000; // 120 seconds (2 minutes)
const SESSION_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const REMEMBER_SESSION_TTL_MS = 14 * 24 * 60 * 60 * 1000; // 14 days

// Known compromised / weak passwords blocked on new passwords
const COMPROMISED_PASSWORDS = new Set([
  '123456',
  '12345678',
  '123456789',
  '1234567890',
  'password',
  'password123',
  'qwerty',
  'qwerty123',
  'senha',
  'senha123',
  'admin',
  'admin123',
  '11111111',
  '00000000',
  'abc12345',
  'iloveyou',
  'welcome1',
  'monkey123',
  'letmein1',
  'dragon12',
  'mudar123',
  'brasil123',
]);

// ============================================================================
// 1. PROGRAMMATIC 1024x1024 NEUTRAL DEFAULT AVATAR PNG GENERATOR
// ============================================================================
function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(type: string, data: Buffer): Buffer {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function ensureDefaultAvatarPngExists(): void {
  const assetsDir = path.dirname(DEFAULT_AVATAR_FS_PATH);
  if (!fs.existsSync(assetsDir)) {
    fs.mkdirSync(assetsDir, { recursive: true });
  }
  if (fs.existsSync(DEFAULT_AVATAR_FS_PATH)) {
    const stat = fs.statSync(DEFAULT_AVATAR_FS_PATH);
    if (stat.size > 1024) return;
  }

  const width = 1024;
  const height = 1024;
  const rawScanlines = Buffer.alloc(height * (1 + width * 4));
  const cx = width / 2;
  const cy = height / 2;
  const headCy = height * 0.37;
  const headR = width * 0.165;
  const bodyCy = height * 0.88;
  const bodyRx = width * 0.34;
  const bodyRy = height * 0.34;

  for (let y = 0; y < height; y++) {
    const rowOffset = y * (1 + width * 4);
    rawScanlines[rowOffset] = 0; // Filter type 0 (None)
    for (let x = 0; x < width; x++) {
      const pxOffset = rowOffset + 1 + x * 4;
      const dx = x - cx;
      const dy = y - cy;
      const distCenter = Math.sqrt(dx * dx + dy * dy);

      // Background dark slate (#15191D)
      let r = 21;
      let g = 25;
      let b = 29;

      // Subtle inner circle (#1E242B)
      if (distCenter <= width * 0.46) {
        r = 30;
        g = 36;
        b = 43;
      }

      // Golden accent ring (#FFD400) near edge
      if (distCenter >= width * 0.465 && distCenter <= width * 0.49) {
        r = 255;
        g = 212;
        b = 0;
      }

      // Head silhouette (#CBD5E1 neutral light slate)
      const hdx = x - cx;
      const hdy = y - headCy;
      const inHead = hdx * hdx + hdy * hdy <= headR * headR;

      // Shoulders/body ellipse clipped to inner circle
      const bdx = (x - cx) / bodyRx;
      const bdy = (y - bodyCy) / bodyRy;
      const inBody =
        bdx * bdx + bdy * bdy <= 1.0 && y >= height * 0.56 && distCenter <= width * 0.46;

      if (inHead || inBody) {
        r = 203;
        g = 213;
        b = 225;
      }

      rawScanlines[pxOffset] = r;
      rawScanlines[pxOffset + 1] = g;
      rawScanlines[pxOffset + 2] = b;
      rawScanlines[pxOffset + 3] = 255;
    }
  }

  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth 8
  ihdr[9] = 6; // color type 6 (RGBA)
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const idatData = zlib.deflateSync(rawScanlines, { level: 3 });
  const pngBuffer = Buffer.concat([
    signature,
    makePngChunk('IHDR', ihdr),
    makePngChunk('IDAT', idatData),
    makePngChunk('IEND', Buffer.alloc(0)),
  ]);

  fs.writeFileSync(DEFAULT_AVATAR_FS_PATH, pngBuffer);
}

interface DecodedLogoImage {
  width: number;
  height: number;
  pixels: Buffer;
  cropX: number;
  cropY: number;
  cropW: number;
  cropH: number;
}

let cachedOfficialLogo: DecodedLogoImage | null = null;

function paethPredictor(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function loadOfficialRodovarLogo(): DecodedLogoImage | null {
  if (cachedOfficialLogo) return cachedOfficialLogo;
  const logoPath = path.join(PUBLIC_DIR, 'assets', 'aistudio', 'RODOVAR-LOGO_310056c8.png');
  if (!fs.existsSync(logoPath)) return null;
  try {
    const buf = fs.readFileSync(logoPath);
    let offset = 8;
    let width = 0;
    let height = 0;
    const idatChunks: Buffer[] = [];
    while (offset < buf.length) {
      const len = buf.readUInt32BE(offset);
      const type = buf.toString('ascii', offset + 4, offset + 8);
      const data = buf.subarray(offset + 8, offset + 8 + len);
      if (type === 'IHDR') {
        width = data.readUInt32BE(0);
        height = data.readUInt32BE(4);
      } else if (type === 'IDAT') {
        idatChunks.push(data);
      }
      offset += 12 + len;
    }
    if (!width || !height || idatChunks.length === 0) return null;

    const raw = zlib.inflateSync(Buffer.concat(idatChunks));
    const bpp = 4;
    const stride = width * bpp;
    const pixels = Buffer.alloc(width * height * 4);

    for (let y = 0; y < height; y++) {
      const filterType = raw[y * (stride + 1)];
      for (let i = 0; i < stride; i++) {
        const rawByte = raw[y * (stride + 1) + 1 + i];
        const a = i >= bpp ? pixels[y * stride + i - bpp] : 0;
        const b = y > 0 ? pixels[(y - 1) * stride + i] : 0;
        const c = y > 0 && i >= bpp ? pixels[(y - 1) * stride + i - bpp] : 0;
        let val = rawByte;
        if (filterType === 1) val = (rawByte + a) & 255;
        else if (filterType === 2) val = (rawByte + b) & 255;
        else if (filterType === 3) val = (rawByte + ((a + b) >> 1)) & 255;
        else if (filterType === 4) val = (rawByte + paethPredictor(a, b, c)) & 255;
        pixels[y * stride + i] = val;
      }
    }

    // Tight bounding box of the official RODOVAR wordmark (excluding stray dot at y > 215)
    let minX = width;
    let maxX = 0;
    let minY = height;
    let maxY = 0;
    const scanMaxY = Math.min(height, 215);
    for (let y = 0; y < scanMaxY; y++) {
      for (let x = 0; x < width; x++) {
        const idx = (y * width + x) * 4;
        const r = pixels[idx];
        const g = pixels[idx + 1];
        const b = pixels[idx + 2];
        const al = pixels[idx + 3];
        if (al > 20 && (r < 245 || g < 245 || b < 245)) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }

    cachedOfficialLogo = {
      width,
      height,
      pixels,
      cropX: minX,
      cropY: minY,
      cropW: maxX - minX + 1,
      cropH: maxY - minY + 1,
    };
    return cachedOfficialLogo;
  } catch {
    return null;
  }
}

function sampleLogoBilinear(
  logo: DecodedLogoImage,
  u: number,
  v: number
): [number, number, number] {
  const sx = logo.cropX + u * (logo.cropW - 1);
  const sy = logo.cropY + v * (logo.cropH - 1);
  const x0 = Math.max(logo.cropX, Math.min(logo.cropX + logo.cropW - 1, Math.floor(sx)));
  const y0 = Math.max(logo.cropY, Math.min(logo.cropY + logo.cropH - 1, Math.floor(sy)));
  const x1 = Math.max(logo.cropX, Math.min(logo.cropX + logo.cropW - 1, x0 + 1));
  const y1 = Math.max(logo.cropY, Math.min(logo.cropY + logo.cropH - 1, y0 + 1));
  const fx = sx - x0;
  const fy = sy - y0;

  const getPx = (px: number, py: number): [number, number, number] => {
    const idx = (py * logo.width + px) * 4;
    const al = logo.pixels[idx + 3] / 255;
    const r = Math.round(logo.pixels[idx] * al + 255 * (1 - al));
    const g = Math.round(logo.pixels[idx + 1] * al + 255 * (1 - al));
    const b = Math.round(logo.pixels[idx + 2] * al + 255 * (1 - al));
    return [r, g, b];
  };

  const p00 = getPx(x0, y0);
  const p10 = getPx(x1, y0);
  const p01 = getPx(x0, y1);
  const p11 = getPx(x1, y1);

  const r = Math.round(
    p00[0] * (1 - fx) * (1 - fy) +
      p10[0] * fx * (1 - fy) +
      p01[0] * (1 - fx) * fy +
      p11[0] * fx * fy
  );
  const g = Math.round(
    p00[1] * (1 - fx) * (1 - fy) +
      p10[1] * fx * (1 - fy) +
      p01[1] * (1 - fx) * fy +
      p11[1] * fx * fy
  );
  const b = Math.round(
    p00[2] * (1 - fx) * (1 - fy) +
      p10[2] * fx * (1 - fy) +
      p01[2] * (1 - fx) * fy +
      p11[2] * fx * fy
  );
  return [r, g, b];
}

function generateRodovarPwaIconPng(size: number, maskable: boolean): Buffer {
  const rawScanlines = Buffer.alloc(size * (1 + size * 4));
  const cx = size / 2;
  const cy = size / 2;
  const logo = loadOfficialRodovarLogo();

  // Preserve exact aspect ratio of the official RODOVAR logo without distortion or clipping
  // Maskable safe zone is 80% diameter (radius 0.40 * size); width 0.68 * size fits strictly inside safe circle
  const targetLogoW = maskable ? Math.round(size * 0.68) : Math.round(size * 0.82);
  const aspectRatio = logo ? logo.cropH / logo.cropW : 92 / 658;
  const targetLogoH = Math.max(1, Math.round(targetLogoW * aspectRatio));
  const logoLeft = Math.round(cx - targetLogoW / 2);
  const logoTop = Math.round(cy - targetLogoH / 2 - size * 0.02);

  // Brand accent bar beneath the wordmark (inside safe zone)
  const barW = Math.round(targetLogoW * 0.96);
  const barH = Math.max(3, Math.round(size * 0.024));
  const barLeft = Math.round(cx - barW / 2);
  const barTop = logoTop + targetLogoH + Math.max(4, Math.round(size * 0.035));

  // Plate dimensions (white background plate so black "VAR" and yellow "RODO" have 100% original contrast)
  const plateHalf = maskable ? size * 0.38 : size * 0.44;
  const plateCornerR = size * 0.08;

  for (let y = 0; y < size; y++) {
    const rowOffset = y * (1 + size * 4);
    rawScanlines[rowOffset] = 0;
    for (let x = 0; x < size; x++) {
      const pxOffset = rowOffset + 1 + x * 4;
      const dx = Math.abs(x - cx);
      const dy = Math.abs(y - cy);

      // Outer frame: Rodovar Black (#080B0D)
      let r = 8;
      let g = 11;
      let b = 13;

      // Rounded square distance check for inner white plate + yellow border
      const qx = Math.max(dx - (plateHalf - plateCornerR), 0);
      const qy = Math.max(dy - (plateHalf - plateCornerR), 0);
      const roundedDist = Math.sqrt(qx * qx + qy * qy);
      const borderThickness = Math.max(2, size * 0.022);

      if (roundedDist <= plateCornerR + borderThickness) {
        // Yellow border ring (#FFD400)
        r = 255;
        g = 212;
        b = 0;
      }

      if (roundedDist <= plateCornerR) {
        // Pure white plate (#FFFFFF) preserving exact original RODOVAR logo colors
        r = 255;
        g = 255;
        b = 255;

        // Sample official RODOVAR logo with 2x2 supersampling for crisp anti-aliased edges
        if (
          logo &&
          x >= logoLeft &&
          x < logoLeft + targetLogoW &&
          y >= logoTop &&
          y < logoTop + targetLogoH
        ) {
          let sr = 0;
          let sg = 0;
          let sb = 0;
          for (let sy = 0.25; sy <= 0.75; sy += 0.5) {
            for (let sx = 0.25; sx <= 0.75; sx += 0.5) {
              const u = (x - logoLeft + sx) / targetLogoW;
              const v = (y - logoTop + sy) / targetLogoH;
              const [pr, pg, pb] = sampleLogoBilinear(logo, u, v);
              sr += pr;
              sg += pg;
              sb += pb;
            }
          }
          r = Math.round(sr / 4);
          g = Math.round(sg / 4);
          b = Math.round(sb / 4);
        } else if (
          x >= barLeft &&
          x < barLeft + barW &&
          y >= barTop &&
          y < barTop + barH
        ) {
          // Two-tone brand underline bar: Yellow (#FFD400) under RODO, Black (#080B0D) under VAR
          const barProgress = (x - barLeft) / barW;
          if (barProgress < 0.57) {
            r = 255;
            g = 212;
            b = 0;
          } else {
            r = 8;
            g = 11;
            b = 13;
          }
        }
      }

      rawScanlines[pxOffset] = r;
      rawScanlines[pxOffset + 1] = g;
      rawScanlines[pxOffset + 2] = b;
      rawScanlines[pxOffset + 3] = 255;
    }
  }

  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idatData = zlib.deflateSync(rawScanlines, { level: 6 });
  return Buffer.concat([
    signature,
    makePngChunk('IHDR', ihdr),
    makePngChunk('IDAT', idatData),
    makePngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function ensurePwaIconsExist(): void {
  if (!fs.existsSync(PUBLIC_DIR)) {
    fs.mkdirSync(PUBLIC_DIR, { recursive: true });
  }
  const iconsDir = path.join(PUBLIC_DIR, 'icons');
  if (!fs.existsSync(iconsDir)) {
    fs.mkdirSync(iconsDir, { recursive: true });
  }
  const icons = [
    { relPath: 'pwa-192x192.png', size: 192, maskable: false },
    { relPath: 'pwa-512x512.png', size: 512, maskable: false },
    { relPath: 'pwa-maskable-512x512.png', size: 512, maskable: true },
    { relPath: 'apple-touch-icon.png', size: 180, maskable: false },
    { relPath: path.join('icons', 'icon-192x192.png'), size: 192, maskable: false },
    { relPath: path.join('icons', 'icon-512x512.png'), size: 512, maskable: false },
    { relPath: path.join('icons', 'icon-maskable-512x512.png'), size: 512, maskable: true },
  ];
  for (const icon of icons) {
    const filePath = path.join(PUBLIC_DIR, icon.relPath);
    fs.writeFileSync(filePath, generateRodovarPwaIconPng(icon.size, icon.maskable));
  }
}

// ============================================================================
// 2. CRYPTOGRAPHIC PASSWORD HASHING & TIMING-SAFE VERIFICATION
// ============================================================================
function hashPassword(password: string, existingSaltHex?: string): { hash: string; salt: string } {
  const salt = existingSaltHex || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, Buffer.from(salt, 'hex'), 64);
  return {
    hash: derived.toString('hex'),
    salt,
  };
}

const DUMMY_SALT_HEX = crypto.randomBytes(16).toString('hex');
const DUMMY_HASH_HEX = crypto
  .scryptSync('dummy-timing-safe-password-rodovar', Buffer.from(DUMMY_SALT_HEX, 'hex'), 64)
  .toString('hex');

// Versões assíncronas: o scrypt roda no pool de threads do Node e não trava o servidor
// enquanto calcula (a versão síncrona bloqueava todas as requisições por ~50-100 ms a cada login).
function scryptAsync(password: string, saltHex: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, Buffer.from(saltHex, 'hex'), 64, (err, derived) => {
      if (err) reject(err);
      else resolve(derived as Buffer);
    });
  });
}

async function hashPasswordAsync(password: string): Promise<{ hash: string; salt: string }> {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = await scryptAsync(password, salt);
  return { hash: derived.toString('hex'), salt };
}

async function verifyPasswordAsync(password: string, expectedHashHex: string, saltHex: string): Promise<boolean> {
  try {
    const derived = await scryptAsync(password, saltHex);
    const expectedBuf = Buffer.from(String(expectedHashHex || ''), 'hex');
    if (derived.length !== expectedBuf.length) return false;
    return crypto.timingSafeEqual(derived, expectedBuf);
  } catch {
    return false;
  }
}


function validateStrongPasswordPolicy(password: string): { valid: boolean; reason?: string } {
  if (typeof password !== 'string' || password.length < 8) {
    return {
      valid: false,
      reason: 'A senha deve ter no mínimo 8 caracteres.',
    };
  }
  if (password.length > 128) {
    return {
      valid: false,
      reason: 'A senha não pode exceder 128 caracteres.',
    };
  }
  const normalized = password.trim().toLowerCase();
  if (COMPROMISED_PASSWORDS.has(normalized)) {
    return {
      valid: false,
      reason: 'Esta senha consta na lista de senhas comuns ou comprometidas. Escolha uma senha mais forte.',
    };
  }
  if (/^(.)\1+$/.test(password)) {
    return {
      valid: false,
      reason: 'A senha não pode conter apenas caracteres repetidos.',
    };
  }
  return { valid: true };
}

// ============================================================================
// 3. IMAGE MAGIC-BYTE VALIDATION, DIMENSION EXTRACTION & METADATA STRIPPING
// ============================================================================
interface ValidatedImageResult {
  valid: boolean;
  error?: string;
  mimeType?: string;
  extension?: string;
  sanitizedBuffer?: Buffer;
  width?: number;
  height?: number;
}

function validateAndSanitizeImageBuffer(buf: Buffer): ValidatedImageResult {
  if (!buf || buf.length < 16) {
    return { valid: false, error: 'Arquivo vazio ou inválido.' };
  }
  if (buf.length > MAX_UPLOAD_BYTES) {
    return { valid: false, error: 'O arquivo excede o tamanho máximo permitido de 5 MB.' };
  }

  // Explicitly reject SVG, XML, HTML, scripts, and executables (MZ, ELF, Mach-O, Shebang)
  const headAscii = buf.subarray(0, Math.min(buf.length, 512)).toString('utf8').trim().toLowerCase();
  if (
    headAscii.startsWith('<svg') ||
    headAscii.includes('<svg') ||
    headAscii.startsWith('<?xml') ||
    headAscii.startsWith('<!doctype') ||
    headAscii.startsWith('<html') ||
    headAscii.startsWith('<script') ||
    (buf[0] === 0x4d && buf[1] === 0x5a) || // MZ (Windows EXE/DLL)
    (buf[0] === 0x7f && buf[1] === 0x45 && buf[2] === 0x4c && buf[3] === 0x46) || // ELF
    (buf[0] === 0x23 && buf[1] === 0x21) // #! script
  ) {
    return {
      valid: false,
      error: 'Formato não permitido. Arquivos SVG, scripts ou executáveis são bloqueados por segurança.',
    };
  }

  // 1. Check PNG magic bytes: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    try {
      const keptChunks: Buffer[] = [buf.subarray(0, 8)];
      let offset = 8;
      let width = 0;
      let height = 0;
      let seenIhdr = false;
      let seenIend = false;
      const allowedChunkTypes = new Set([
        'IHDR',
        'PLTE',
        'tRNS',
        'IDAT',
        'IEND',
        'gAMA',
        'cHRM',
        'sRGB',
        'pHYs',
      ]);

      while (offset + 8 <= buf.length) {
        const length = buf.readUInt32BE(offset);
        const type = buf.subarray(offset + 4, offset + 8).toString('ascii');
        const chunkEnd = offset + 12 + length;
        if (chunkEnd > buf.length) {
          return { valid: false, error: 'Arquivo PNG truncado ou corrompido.' };
        }
        const chunkData = buf.subarray(offset + 8, offset + 8 + length);
        if (type === 'IHDR') {
          if (length < 8) return { valid: false, error: 'Cabeçalho PNG inválido.' };
          width = chunkData.readUInt32BE(0);
          height = chunkData.readUInt32BE(4);
          seenIhdr = true;
        }
        // Strip metadata chunks (tEXt, zTXt, iTXt, eXIf, tIME, etc.)
        if (allowedChunkTypes.has(type)) {
          keptChunks.push(makePngChunk(type, chunkData));
        }
        if (type === 'IEND') {
          seenIend = true;
          break;
        }
        offset = chunkEnd;
      }

      if (!seenIhdr || !seenIend || width <= 0 || height <= 0) {
        return { valid: false, error: 'Estrutura de imagem PNG inválida.' };
      }

      return {
        valid: true,
        mimeType: 'image/png',
        extension: 'png',
        sanitizedBuffer: Buffer.concat(keptChunks),
        width,
        height,
      };
    } catch {
      return { valid: false, error: 'Falha ao validar e sanitizar imagem PNG.' };
    }
  }

  // 2. Check JPEG magic bytes: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    try {
      const keptSegments: Buffer[] = [Buffer.from([0xff, 0xd8])];
      let offset = 2;
      let width = 0;
      let height = 0;

      while (offset < buf.length) {
        if (buf[offset] !== 0xff) {
          return { valid: false, error: 'Marcador JPEG inválido.' };
        }
        while (offset < buf.length && buf[offset] === 0xff) {
          offset++;
        }
        if (offset >= buf.length) break;
        const marker = buf[offset];
        offset++;

        // EOI (End of Image)
        if (marker === 0xd9) {
          keptSegments.push(Buffer.from([0xff, 0xd9]));
          break;
        }
        // Standalone markers without length
        if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
          keptSegments.push(Buffer.from([0xff, marker]));
          continue;
        }

        if (offset + 2 > buf.length) {
          return { valid: false, error: 'Segmento JPEG truncado.' };
        }
        const segLen = buf.readUInt16BE(offset);
        if (segLen < 2 || offset + segLen > buf.length) {
          return { valid: false, error: 'Comprimento de segmento JPEG inválido.' };
        }

        // Extract dimensions from SOF0..SOF3, SOF5..SOF7, SOF9..SOF11, SOF13..SOF15
        if (
          (marker >= 0xc0 && marker <= 0xc3) ||
          (marker >= 0xc5 && marker <= 0xc7) ||
          (marker >= 0xc9 && marker <= 0xcb) ||
          (marker >= 0xcd && marker <= 0xcf)
        ) {
          if (segLen >= 7) {
            height = buf.readUInt16BE(offset + 3);
            width = buf.readUInt16BE(offset + 5);
          }
        }

        // Strip APP1..APP15 (0xE1..0xEF — EXIF, XMP, ICC, Photoshop) and COM (0xFE — comments)
        const isMetadataMarker = (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe;

        if (marker === 0xda) {
          // SOS (Start of Scan): copy SOS header + compressed entropy stream until EOI
          keptSegments.push(Buffer.from([0xff, marker]));
          keptSegments.push(buf.subarray(offset));
          break;
        } else if (!isMetadataMarker) {
          keptSegments.push(Buffer.from([0xff, marker]));
          keptSegments.push(buf.subarray(offset, offset + segLen));
        }

        offset += segLen;
      }

      if (width <= 0 || height <= 0) {
        return { valid: false, error: 'Não foi possível identificar as dimensões da imagem JPEG.' };
      }

      return {
        valid: true,
        mimeType: 'image/jpeg',
        extension: 'jpg',
        sanitizedBuffer: Buffer.concat(keptSegments),
        width,
        height,
      };
    } catch {
      return { valid: false, error: 'Falha ao validar e sanitizar imagem JPEG.' };
    }
  }

  // 3. Check WebP magic bytes: "RIFF" .... "WEBP"
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    try {
      let offset = 12;
      let width = 0;
      let height = 0;
      const keptChunks: Buffer[] = [];

      while (offset + 8 <= buf.length) {
        const chunkFourCC = buf.subarray(offset, offset + 4).toString('ascii');
        const chunkSize = buf.readUInt32LE(offset + 4);
        const paddedSize = chunkSize + (chunkSize % 2);
        if (offset + 8 + chunkSize > buf.length) break;

        const payload = buf.subarray(offset + 8, offset + 8 + chunkSize);

        if (chunkFourCC === 'VP8X' && payload.length >= 10) {
          width = 1 + payload.readUIntLE(4, 3);
          height = 1 + payload.readUIntLE(7, 3);
        } else if (chunkFourCC === 'VP8 ' && payload.length >= 10) {
          width = payload.readUInt16LE(6) & 0x3fff;
          height = payload.readUInt16LE(8) & 0x3fff;
        } else if (chunkFourCC === 'VP8L' && payload.length >= 5) {
          const b0 = payload[1];
          const b1 = payload[2];
          const b2 = payload[3];
          const b3 = payload[4];
          width = 1 + (((b1 & 0x3f) << 8) | b0);
          height = 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6));
        }

        // Strip EXIF and XMP metadata chunks
        if (chunkFourCC !== 'EXIF' && chunkFourCC !== 'XMP ') {
          const fullChunk = buf.subarray(offset, Math.min(buf.length, offset + 8 + paddedSize));
          keptChunks.push(fullChunk);
        }

        offset += 8 + paddedSize;
      }

      if (width <= 0 || height <= 0) {
        width = 800;
        height = 800;
      }

      const bodyBuf = Buffer.concat([Buffer.from('WEBP', 'ascii'), ...keptChunks]);
      const riffHeader = Buffer.alloc(8);
      riffHeader.write('RIFF', 0, 'ascii');
      riffHeader.writeUInt32LE(bodyBuf.length, 4);

      return {
        valid: true,
        mimeType: 'image/webp',
        extension: 'webp',
        sanitizedBuffer: Buffer.concat([riffHeader, bodyBuf]),
        width,
        height,
      };
    } catch {
      return { valid: false, error: 'Falha ao validar e sanitizar imagem WebP.' };
    }
  }

  // 4. Check GIF magic bytes: "GIF87a" or "GIF89a"
  if (
    buf.subarray(0, 6).toString('ascii') === 'GIF87a' ||
    buf.subarray(0, 6).toString('ascii') === 'GIF89a'
  ) {
    try {
      const width = buf.readUInt16LE(6);
      const height = buf.readUInt16LE(8);
      return {
        valid: true,
        mimeType: 'image/gif',
        extension: 'gif',
        sanitizedBuffer: buf,
        width: width || 800,
        height: height || 600,
      };
    } catch {
      return { valid: false, error: 'Falha ao validar imagem GIF.' };
    }
  }

  // 5. Check BMP magic bytes: "BM" (0x42 0x4D)
  if (buf[0] === 0x42 && buf[1] === 0x4d && buf.length >= 26) {
    try {
      const width = buf.readInt32LE(18);
      const height = Math.abs(buf.readInt32LE(22));
      return {
        valid: true,
        mimeType: 'image/bmp',
        extension: 'bmp',
        sanitizedBuffer: buf,
        width: width || 800,
        height: height || 600,
      };
    } catch {
      return { valid: false, error: 'Falha ao validar imagem BMP.' };
    }
  }

  // 6. Check AVIF / HEIF: ftyp box
  if (buf.length >= 12 && buf.subarray(4, 8).toString('ascii') === 'ftyp') {
    const brand = buf.subarray(8, 12).toString('ascii');
    if (brand.includes('avi') || brand.includes('mif') || brand.includes('heic') || brand.includes('msf')) {
      return {
        valid: true,
        mimeType: 'image/avif',
        extension: 'avif',
        sanitizedBuffer: buf,
        width: 1920,
        height: 1080,
      };
    }
  }

  // 7. Check ICO magic bytes: 00 00 01 00
  if (buf[0] === 0x00 && buf[1] === 0x00 && buf[2] === 0x01 && buf[3] === 0x00) {
    return {
      valid: true,
      mimeType: 'image/x-icon',
      extension: 'ico',
      sanitizedBuffer: buf,
      width: 256,
      height: 256,
    };
  }

  // 8. Reject unrecognized/arbitrary payloads instead of falling back to JPEG
  return {
    valid: false,
    error:
      'Formato de imagem não suportado ou assinatura binária inválida. Envie PNG, JPG, WebP, GIF, BMP, AVIF ou ICO.',
  };
}

// ============================================================================
// 4. PERSISTENT SERVER DATABASE SCHEMA & INITIALIZATION
// ============================================================================

function getDefaultSystemConfig(): SystemConfig {
  return {
    revision: 1,
    updatedAtIso: new Date().toISOString(),
    updatedBy: 'Sistema Inicial RODOVAR',
    sidebarPoster: {
      imageUrl: '/assets/aistudio/DSC00515_18c5e319.JPG',
      focusX: 50,
      focusY: 50,
      width: 600,
      height: 700,
    },
    topHeader: {
      imageUrl: '/assets/header-sunset.jpg',
      focusX: 50,
      focusY: 50,
      width: 1920,
      height: 240,
    },
    welcomeBanner: {
      carouselEnabled: false,
      intervalSeconds: 5,
      items: [
        {
          id: 'banner-default-1',
          imageUrl: '/assets/banner-rodovar-conecta-highway.png',
          altText: 'Frota Oficial RODOVAR — Sua carga em primeiro lugar!',
          isDecorative: false,
          focusX: 50,
          focusY: 50,
          width: 2172,
          height: 724,
        },
      ],
    },
    defaultAvatar: {
      imageUrl: DEFAULT_AVATAR_URL,
      width: 1024,
      height: 1024,
    },
    profileCover: {
      imageUrl: '/assets/banner-rodovar-conecta-highway.png',
      focusX: 50,
      focusY: 50,
      width: 1920,
      height: 480,
    },
  };
}

function normalizeIdentifier(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase();
}

// Senhas de contas iniciais NUNCA ficam no código-fonte.
// - RODOVAR_BOOTSTRAP_ADMIN_PASSWORD (mín. 12 caracteres) define a senha do admin inicial.
// - Sem a variável, é gerada uma senha aleatória, com troca obrigatória no primeiro acesso,
//   exibida apenas no console local (nunca na Vercel). Na Vercel a conta fica inacessível,
//   pois os usuários reais vêm do Neon.
// - A conta "teste" só é criada se RODOVAR_BOOTSTRAP_TEST_PASSWORD estiver definida.
function resolveBootstrapPassword(envName: string): { password: string; generated: boolean } | null {
  const fromEnv = String(process.env[envName] || '').trim();
  if (fromEnv.length >= 12) return { password: fromEnv, generated: false };
  if (fromEnv) {
    console.warn(`${envName} ignorada: a senha precisa ter no mínimo 12 caracteres.`);
  }
  return null;
}

function createDefaultOfflineDatabase(): ServerDatabase {
  const isServerless = Boolean(process.env.VERCEL || process.env.VERCEL_ENV);
  const adminBootstrap = resolveBootstrapPassword('RODOVAR_BOOTSTRAP_ADMIN_PASSWORD') || {
    password: crypto.randomBytes(18).toString('base64url'),
    generated: true,
  };
  if (adminBootstrap.generated && !isServerless) {
    console.warn(
      `[RODOVAR] Admin inicial criado (administrador@rodovar.com.br) com senha temporária: ${adminBootstrap.password} — a troca será exigida no primeiro acesso.`
    );
  }
  const testBootstrap = resolveBootstrapPassword('RODOVAR_BOOTSTRAP_TEST_PASSWORD');
  const adminPass = hashPassword(adminBootstrap.password);
  const testPass = testBootstrap ? hashPassword(testBootstrap.password) : null;
  const nowIso = new Date().toISOString();
  const defaultUser: ServerUserRecord = {
    id: 'emp-admin-master',
    name: 'Administrador Geral RODOVAR',
    email: 'administrador@rodovar.com.br',
    login: 'administrador@rodovar.com.br',
    passwordHash: adminPass.hash,
    passwordSalt: adminPass.salt,
    mustChangePassword: adminBootstrap.generated,
    roleTitle: 'Administrador Geral do Portal',
    department: 'Administrativo',
    accessLevel: 'ADMINISTRADOR',
    accessProfile: 'DIRETORIA',
    avatar: '',
    hasCustomAvatar: false,
    approvalStatus: 'APROVADO',
    requestedAt: nowIso,
    approvedBy: 'emp-admin-master',
    approvedAt: nowIso,
    phoneExt: '71 9 9920-2476',
    phone: '71 9 9920-2476',
    location: 'BA - Salvador',
    joinedAt: '01/01/2025',
    active: true,
    permissoesPaginas: [
      'inicio',
      'comunicados',
      'fretes_comercial',
      'fretes_expedicao',
      'fretes_equipe',
      'fretes_transferir',
      'fretes_cancelar',
      'fretes_ativos',
      'solicitacoes',
      'financeiro',
      'financeiro_confirmar',
      'agenda',
      'documentos',
      'mensagens',
      'grupos',
      'diretorio',
    ],
  };

  const testUser: ServerUserRecord | null = testPass ? {
    id: 'emp-teste-logistica',
    name: 'teste',
    email: 'teste@rodovar.com.br',
    login: 'teste',
    passwordHash: testPass.hash,
    passwordSalt: testPass.salt,
    mustChangePassword: false,
    roleTitle: 'Operador de Expedição e Logística',
    department: 'Logística',
    accessLevel: 'FUNCIONARIO',
    accessProfile: 'EXPEDICAO',
    avatar: '',
    hasCustomAvatar: false,
    approvalStatus: 'APROVADO',
    requestedAt: nowIso,
    approvedBy: 'emp-admin-master',
    approvedAt: nowIso,
    phoneExt: '71 9 9920-2476',
    phone: '71 9 9920-2476',
    location: 'BA - Salvador',
    joinedAt: '28/10/2026',
    active: true,
    permissoesPaginas: [
      'inicio',
      'comunicados',
      'fretes_expedicao',
      'fretes_ativos',
      'solicitacoes',
      'agenda',
      'documentos',
      'mensagens',
      'grupos',
      'diretorio',
    ],
  } : null;

  return {
    users: testUser ? [defaultUser, testUser] : [defaultUser],
    loginLocks: {},
    sessions: {},
    passwordResetTokens: [],
    accessDecisions: [],
    auditLogs: [
      {
        id: `aud-init-${Date.now()}`,
        timestampIso: nowIso,
        timestampFormatted: new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }),
        actorId: 'emp-admin-master',
        actorName: 'Administrador Geral RODOVAR',
        actorRole: 'ADMINISTRADOR',
        action: 'SISTEMA_INICIALIZADO_OFFLINE',
        details: 'Banco local inicializado em modo offline/sem banco de dados.',
      },
    ],
    systemConfig: getDefaultSystemConfig(),
    accessPolicy: {
      protectedAdminUid: 'emp-admin-master',
      authorizedUids: testUser ? ['emp-admin-master', 'emp-teste-logistica'] : ['emp-admin-master'],
      version: 1,
    },
  };
}

function loadOrInitDatabase(): ServerDatabase {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  }

  if (fs.existsSync(DB_FILE_PATH)) {
    try {
      const raw = fs.readFileSync(DB_FILE_PATH, 'utf8');
      const parsed = JSON.parse(raw) as ServerDatabase;
      if (parsed && Array.isArray(parsed.users) && parsed.users.length > 0) {
        if (!parsed.systemConfig) {
          parsed.systemConfig = getDefaultSystemConfig();
        }
        if (!parsed.loginLocks) parsed.loginLocks = {};
        if (!parsed.sessions) parsed.sessions = {};
        if (!parsed.passwordResetTokens) parsed.passwordResetTokens = [];
        if (!parsed.accessDecisions) parsed.accessDecisions = [];
        if (!parsed.auditLogs) parsed.auditLogs = [];

        if (!parsed.accessPolicy) {
          parsed.accessPolicy = {
            protectedAdminUid: 'emp-admin-master',
            authorizedUids: parsed.users.map((u: any) => u.id),
            version: 1,
          };
        } else {
          if (!parsed.accessPolicy.protectedAdminUid) {
            parsed.accessPolicy.protectedAdminUid = 'emp-admin-master';
          }
          if (!Array.isArray(parsed.accessPolicy.authorizedUids)) {
            parsed.accessPolicy.authorizedUids = parsed.users.map((u: any) => u.id);
          }
        }

        return parsed;
      }
    } catch (err) {
      console.error('Error reading server DB, re-initializing safely:', err);
      // Preserva o arquivo corrompido em vez de sobrescrevê-lo com a base padrão.
      try {
        fs.copyFileSync(DB_FILE_PATH, `${DB_FILE_PATH}.corrompido-${Date.now()}`);
      } catch {}
    }
  }

  console.warn(
    'Local DB seed absent; auto-generating robust standalone offline database in rodovar-server-db.json.'
  );
  const fallbackDb = createDefaultOfflineDatabase();
  // Gravação imediata: a semeadura inicial do banco lê este arquivo logo em seguida.
  writeLocalDbFileSync(fallbackDb);
  return fallbackDb;
}

function pruneExpiredSessions(db: ServerDatabase): void {
  if (!db.sessions || typeof db.sessions !== 'object') return;
  const now = Date.now();
  for (const [sid, sess] of Object.entries(db.sessions)) {
    if (!sess || typeof sess.expiresAt !== 'number' || now >= sess.expiresAt) {
      delete db.sessions[sid];
    }
  }
}

// ---------------------------------------------------------------------------
// Gravação do arquivo local da base (data/rodovar-server-db.json)
// Antes: JSON formatado inteiro regravado de forma síncrona a CADA chamada (inclusive em
// leituras), travando o servidor. Agora: as gravações são agrupadas (debounce), feitas de
// forma assíncrona e em série, com escrita atômica (arquivo temporário + rename).
// Ao encerrar o processo (SIGTERM/SIGINT) o que estiver pendente é gravado.
// ---------------------------------------------------------------------------
const DB_WRITE_DEBOUNCE_MS = 250;
let pendingDbRef: ServerDatabase | null = null;
let dbWriteDirty = false;
let dbWriteTimer: ReturnType<typeof setTimeout> | null = null;
let dbWriteChain: Promise<void> = Promise.resolve();

async function performLocalDbWrite(): Promise<void> {
  if (!dbWriteDirty || !pendingDbRef) return;
  dbWriteDirty = false;
  const db = pendingDbRef;
  try {
    pruneExpiredSessions(db);
    await fs.promises.mkdir(DATA_DIR, { recursive: true });
    const payload = JSON.stringify(db);
    const tmpFile = `${DB_FILE_PATH}.tmp-${process.pid}`;
    await fs.promises.writeFile(tmpFile, payload, 'utf8');
    await fs.promises.rename(tmpFile, DB_FILE_PATH);
  } catch (err) {
    dbWriteDirty = true; // tenta de novo na próxima gravação
    console.warn('saveLocalDbFile notice:', (err as Error).message);
  }
}

function queueLocalDbWrite(): Promise<void> {
  dbWriteChain = dbWriteChain.then(performLocalDbWrite, performLocalDbWrite);
  return dbWriteChain;
}

function saveLocalDbFile(db: ServerDatabase): void {
  pendingDbRef = db;
  dbWriteDirty = true;
  if (dbWriteTimer) return;
  dbWriteTimer = setTimeout(() => {
    dbWriteTimer = null;
    void queueLocalDbWrite();
  }, DB_WRITE_DEBOUNCE_MS);
  dbWriteTimer.unref?.();
}

async function flushLocalDbFile(db: ServerDatabase): Promise<void> {
  pendingDbRef = db;
  dbWriteDirty = true;
  if (dbWriteTimer) {
    clearTimeout(dbWriteTimer);
    dbWriteTimer = null;
  }
  await queueLocalDbWrite();
}

function writeLocalDbFileSync(db: ServerDatabase): void {
  try {
    pruneExpiredSessions(db);
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmpFile = `${DB_FILE_PATH}.tmp-sync-${process.pid}`;
    fs.writeFileSync(tmpFile, JSON.stringify(db), 'utf8');
    fs.renameSync(tmpFile, DB_FILE_PATH);
    if (pendingDbRef === db) dbWriteDirty = false;
  } catch (err) {
    console.warn('saveLocalDbFile (sync) notice:', (err as Error).message);
  }
}

/** Grava imediatamente o que estiver pendente (usado no encerramento do processo). */
export function flushPendingLocalDbWritesSync(): void {
  if (dbWriteTimer) {
    clearTimeout(dbWriteTimer);
    dbWriteTimer = null;
  }
  if (dbWriteDirty && pendingDbRef) writeLocalDbFileSync(pendingDbRef);
}

function saveDatabase(db: ServerDatabase): void {
  saveLocalDbFile(db);

  if ((!db.users || db.users.length === 0) && isNeonConfigured && !initialNeonBootDone) {
    return;
  }

  // Asynchronous replication of lean core operational state to Neon PostgreSQL
  // (Heavy modules like mural, drivers and customerCovers are replicated in dedicated snapshots)
  void persistStateSnapshotToNeon('rodovar-core-state', {
    // Usuários ficam um por linha em rodovar_users (persistUserToNeon); aqui só a contagem.
    userCount: db.users?.length ?? 0,
    accessPolicy: db.accessPolicy,
    archivedUsers: db.archivedUsers,
    accessDecisions: db.accessDecisions,
    systemConfig: db.systemConfig,
    updatedAtIso: new Date().toISOString(),
  });
  void persistStateSnapshotToNeon('rodovar-server-db', {
    systemConfig: db.systemConfig,
    accessPolicy: db.accessPolicy,
    userCount: db.users?.length,
    updatedAt: new Date().toISOString(),
  });
}

async function saveDatabaseAsync(db: ServerDatabase): Promise<void> {
  if (isNeonConfigured && !isIsolatedTestEnv()) {
    // Com banco configurado, ele é a fonte da verdade: o arquivo local é só cache (agrupado).
    saveLocalDbFile(db);
  } else {
    // Sem banco, o arquivo é a fonte da verdade: espera a gravação terminar.
    await flushLocalDbFile(db);
  }
  if ((!db.users || db.users.length === 0) && isNeonConfigured && !initialNeonBootDone) {
    return;
  }
  await Promise.allSettled([
    persistStateSnapshotToNeon('rodovar-core-state', {
      // Usuários ficam um por linha em rodovar_users (persistUserToNeon); aqui só a contagem.
    userCount: db.users?.length ?? 0,
      accessPolicy: db.accessPolicy,
      archivedUsers: db.archivedUsers,
      accessDecisions: db.accessDecisions,
      systemConfig: db.systemConfig,
      updatedAtIso: new Date().toISOString(),
    }),
    persistStateSnapshotToNeon('rodovar-server-db', {
      systemConfig: db.systemConfig,
      accessPolicy: db.accessPolicy,
      userCount: db.users?.length,
      updatedAt: new Date().toISOString(),
    }),
  ]);
}

function saveMuralState(db: ServerDatabase): void {
  saveLocalDbFile(db);
  const rawDb = db as any;
  void persistStateSnapshotToNeon('rodovar-mural-state', rawDb.mural);
}

async function saveMuralStateAsync(db: ServerDatabase): Promise<void> {
  saveLocalDbFile(db);
  const rawDb = db as any;
  await persistStateSnapshotToNeon('rodovar-mural-state', rawDb.mural).catch(() => {});
}

function saveDriversState(db: ServerDatabase): void {
  saveLocalDbFile(db);
  const rawDb = db as any;
  void persistStateSnapshotToNeon('rodovar-drivers-state', {
    drivers: rawDb.drivers,
    driverAudit: rawDb.driverAudit,
    updatedAtIso: new Date().toISOString(),
  });
}

function saveCustomerCoversState(db: ServerDatabase): void {
  saveLocalDbFile(db);
  const rawDb = db as any;
  void persistStateSnapshotToNeon('rodovar-covers-state', {
    customerCovers: rawDb.customerCovers,
    updatedAtIso: new Date().toISOString(),
  });
}

async function saveCustomerCoversStateAsync(db: ServerDatabase): Promise<void> {
  saveLocalDbFile(db);
  const rawDb = db as any;
  await persistStateSnapshotToNeon('rodovar-covers-state', {
    customerCovers: rawDb.customerCovers,
    updatedAtIso: new Date().toISOString(),
  }).catch(() => {});
}

let dbState: ServerDatabase = loadOrInitDatabase();

const localNeonTimestamps: Record<string, number> = {};

// Instância única (padrão fora da Vercel): o banco é lido por completo na inicialização e,
// depois disso, este processo é a fonte da verdade em memória e só GRAVA no banco.
// Antes, a cada poucos segundos o servidor relia do banco o estado que ele mesmo acabara de
// gravar; se outra alteração acontecesse nesse meio-tempo, a versão antiga do banco
// sobrescrevia a nova na memória (alteração perdida). Para várias instâncias: RODOVAR_MULTI_INSTANCE=1.
const SINGLE_INSTANCE_MODE =
  !process.env.VERCEL && !process.env.VERCEL_ENV && process.env.RODOVAR_MULTI_INSTANCE !== '1';
let lastNeonSyncCheckMs = 0;
let lastFreightNeonSyncCheckMs = 0;
let activeNeonSyncPromise: Promise<boolean> | null = null;
let activeFreightNeonSyncPromise: Promise<boolean> | null = null;
let initialNeonBootDone = false;
let initialNeonBootPromise: Promise<void> | null = null;
let neonBootLastFailMs = 0;
let lastNeonBootstrapSyncMs = 0;
const NEON_BOOT_FAIL_COOLDOWN_MS = 20_000;
let cachedEconomicMode: { value: boolean; fetchedAtMs: number } | null = null;

async function ensureNeonBootstrapped(): Promise<void> {
  if (!isNeonConfigured || isIsolatedTestEnv() || (initialNeonBootDone && dbState.users.length > 0)) return;
  if (neonBootLastFailMs > 0 && Date.now() - neonBootLastFailMs < NEON_BOOT_FAIL_COOLDOWN_MS) return;
  if (initialNeonBootPromise) return initialNeonBootPromise;
  initialNeonBootPromise = (async () => {
    try {
      await ensureNeonReady();
      const syncOk = await syncAllModulesFromNeonIfNeeded(true);
      lastNeonBootstrapSyncMs = Date.now();
      if (syncOk && dbState.users.length > 0) {
        initialNeonBootDone = true;
        neonBootLastFailMs = 0;
        // Recuperação (disco local vazio) e envio em segundo plano do que ainda não está no banco
        void (async () => {
          try {
            const restoredFreights = await restoreFreightsFromDatabaseIfLocalEmpty();
            const restoredPayments = await restorePaymentsFromDatabaseIfLocalEmpty();
            await restoreDirectMessagesFromDatabaseIfEmpty();
            if (restoredFreights > 0 || restoredPayments > 0) resyncAllPaymentProjections();
            startDatabaseBackfill([...getFreightBackfillSources(), ...getPaymentBackfillSources()]);
          } catch (err) {
            console.warn('Banco: recuperação/envio em segundo plano não concluído:', (err as Error).message);
          }
        })();
      } else {
        neonBootLastFailMs = Date.now();
      }
    } catch (err) {
      neonBootLastFailMs = Date.now();
      console.warn('Neon bootstrap notice:', (err as Error).message);
    } finally {
      initialNeonBootPromise = null;
    }
  })();
  return initialNeonBootPromise;
}

async function syncAllModulesFromNeonIfNeeded(force = false): Promise<boolean> {
  if (!isNeonConfigured || isIsolatedTestEnv()) return true;
  if (SINGLE_INSTANCE_MODE && initialNeonBootDone && dbState.users.length > 0) return true;
  const now = Date.now();
  const isVercelEnv = Boolean(process.env.VERCEL || process.env.VERCEL_ENV);
  const minCooldownMs = force
    ? 0
    : isVercelEnv
      ? cachedEconomicMode?.value
        ? 2500
        : 1000
      : cachedEconomicMode?.value
        ? 10000
        : 5000;
  if (!force && now - lastNeonSyncCheckMs < minCooldownMs) return true;
  if (activeNeonSyncPromise) return activeNeonSyncPromise;

  activeNeonSyncPromise = (async () => {
    try {
      lastNeonSyncCheckMs = Date.now();
      const remoteTs = await fetchNeonStateTimestamps();

      const shouldPull = (key: string) =>
        Boolean(remoteTs[key] && (force || localNeonTimestamps[key] !== remoteTs[key]));

      const tasks: Promise<void>[] = [];

      if (force || shouldPull('rodovar-core-state')) {
        tasks.push(
          (async () => {
            const [
              neonUsers,
              neonPolicy,
              neonLocks,
              neonTokens,
              neonDecisions,
              neonAuditLogs,
              neonRevocations,
              coreSnap,
            ] = await Promise.all([
              loadAllUsersFromNeon(),
              loadAccessPolicyFromNeon(),
              loadLoginLocksFromNeon(),
              loadPasswordResetTokensFromNeon(),
              loadAccessDecisionsFromNeon(100),
              loadAuditLogsFromNeon(150),
              loadSessionRevocationsFromNeon(),
              loadStateSnapshotFromNeon<any>('rodovar-core-state'),
            ]);

            if (Array.isArray(neonUsers) && neonUsers.length > 0) {
              dbState.users = neonUsers;
            }
            if (neonPolicy) {
              dbState.accessPolicy = neonPolicy;
            }
            if (neonLocks && Object.keys(neonLocks).length > 0) {
              dbState.loginLocks = { ...dbState.loginLocks, ...neonLocks };
            }
            if (Array.isArray(neonTokens) && neonTokens.length > 0) {
              dbState.passwordResetTokens = neonTokens;
            }
            if (Array.isArray(neonDecisions) && neonDecisions.length > 0) {
              dbState.accessDecisions = neonDecisions;
            }
            if (Array.isArray(neonAuditLogs) && neonAuditLogs.length > 0) {
              dbState.auditLogs = neonAuditLogs;
            }
            if (neonRevocations) {
              for (const sid of neonRevocations.revokedSessions) {
                revokedSessionIds.add(sid);
              }
              for (const [uid, ts] of Object.entries(neonRevocations.userRevocations)) {
                revokedUserAfterMap.set(uid, ts);
              }
            }

            const core = coreSnap?.payload;
            if (core && typeof core === 'object') {
              if (
                (!Array.isArray(neonUsers) || neonUsers.length === 0) &&
                Array.isArray(core.users) &&
                core.users.length > 0
              ) {
                dbState.users = core.users;
              }
              if (!neonPolicy && core.accessPolicy) dbState.accessPolicy = core.accessPolicy;
              if (Array.isArray(core.archivedUsers)) dbState.archivedUsers = core.archivedUsers;
              if (
                (!Array.isArray(neonDecisions) || neonDecisions.length === 0) &&
                Array.isArray(core.accessDecisions)
              ) {
                dbState.accessDecisions = core.accessDecisions;
              }
              // Backward compatibility if dedicated keys do not exist yet
              if (!remoteTs['rodovar-mural-state'] && core.mural) {
                (dbState as any).mural = core.mural;
              }
              if (!remoteTs['rodovar-drivers-state'] && Array.isArray(core.drivers)) {
                (dbState as any).drivers = core.drivers;
              }
              if (!remoteTs['rodovar-drivers-state'] && Array.isArray(core.driverAudit)) {
                (dbState as any).driverAudit = core.driverAudit;
              }
              if (!remoteTs['rodovar-covers-state'] && core.customerCovers && typeof core.customerCovers === 'object') {
                (dbState as any).customerCovers = core.customerCovers;
              }
              if (
                core.systemConfig &&
                typeof core.systemConfig.revision === 'number' &&
                core.systemConfig.revision >= (dbState.systemConfig?.revision || 0)
              ) {
                if (core.systemConfig.topHeader?.imageUrl === '/assets/banner-rodovar-conecta-highway.png') {
                  core.systemConfig.topHeader.imageUrl = '/assets/header-sunset.jpg';
                }
                dbState.systemConfig = core.systemConfig;
              }
            }
            if (remoteTs['rodovar-core-state']) {
              localNeonTimestamps['rodovar-core-state'] = remoteTs['rodovar-core-state'];
            }
          })()
        );
      }

      if (shouldPull('rodovar-mural-state')) {
        tasks.push(
          loadStateSnapshotFromNeon<any>('rodovar-mural-state').then((snap) => {
            if (snap?.payload) (dbState as any).mural = snap.payload;
            localNeonTimestamps['rodovar-mural-state'] = remoteTs['rodovar-mural-state'];
          })
        );
      }

      if (shouldPull('rodovar-drivers-state')) {
        tasks.push(
          loadStateSnapshotFromNeon<any>('rodovar-drivers-state').then((snap) => {
            if (snap?.payload && typeof snap.payload === 'object') {
              if (Array.isArray(snap.payload.drivers)) (dbState as any).drivers = snap.payload.drivers;
              if (Array.isArray(snap.payload.driverAudit)) (dbState as any).driverAudit = snap.payload.driverAudit;
            }
            localNeonTimestamps['rodovar-drivers-state'] = remoteTs['rodovar-drivers-state'];
          })
        );
      }

      if (shouldPull('rodovar-covers-state')) {
        tasks.push(
          loadStateSnapshotFromNeon<any>('rodovar-covers-state').then((snap) => {
            if (snap?.payload?.customerCovers && typeof snap.payload.customerCovers === 'object') {
              (dbState as any).customerCovers = snap.payload.customerCovers;
            }
            localNeonTimestamps['rodovar-covers-state'] = remoteTs['rodovar-covers-state'];
          })
        );
      }

      if (shouldPull('rodovar-mural-polls')) {
        tasks.push(
          loadStateSnapshotFromNeon<any>('rodovar-mural-polls').then((snap) => {
            if (snap?.payload) hydrateMuralPollsFromPayload(snap.payload);
            localNeonTimestamps['rodovar-mural-polls'] = remoteTs['rodovar-mural-polls'];
          })
        );
      }

      if (shouldPull('rodovar-external-rh')) {
        tasks.push(
          loadStateSnapshotFromNeon<any>('rodovar-external-rh').then((snap) => {
            if (snap?.payload) hydrateExternalRhFromPayload(snap.payload);
            localNeonTimestamps['rodovar-external-rh'] = remoteTs['rodovar-external-rh'];
          })
        );
      }

      if (shouldPull('rodovar-system-config')) {
        tasks.push(
          loadSystemConfigFromNeon().then((neonCfg) => {
            if (neonCfg && typeof neonCfg.revision === 'number' && neonCfg.revision >= (dbState.systemConfig?.revision || 0)) {
              if (neonCfg.topHeader?.imageUrl === '/assets/banner-rodovar-conecta-highway.png') {
                neonCfg.topHeader.imageUrl = '/assets/header-sunset.jpg';
              }
              dbState.systemConfig = neonCfg;
            }
            localNeonTimestamps['rodovar-system-config'] = remoteTs['rodovar-system-config'];
          })
        );
      }

      if (shouldPull('rodovar-freights-state')) {
        tasks.push(
          loadStateSnapshotFromNeon<any>('rodovar-freights-state').then((freightsSnap) => {
            if (freightsSnap?.payload) hydrateUnifiedFreightsFromPayload(freightsSnap.payload);
            localNeonTimestamps['rodovar-freights-state'] = remoteTs['rodovar-freights-state'];
          })
        );
      }

      if (shouldPull('rodovar-payments-state')) {
        tasks.push(
          loadStateSnapshotFromNeon<any>('rodovar-payments-state').then((paymentsSnap) => {
            if (paymentsSnap?.payload) hydratePaymentReceiptsFromPayload(paymentsSnap.payload);
            localNeonTimestamps['rodovar-payments-state'] = remoteTs['rodovar-payments-state'];
          })
        );
      }

      if (shouldPull('rodovar-requests-state')) {
        tasks.push(
          loadStateSnapshotFromNeon<any>('rodovar-requests-state').then((requestsSnap) => {
            if (requestsSnap?.payload) hydrateRequestQueueFromPayload(requestsSnap.payload);
            localNeonTimestamps['rodovar-requests-state'] = remoteTs['rodovar-requests-state'];
          })
        );
      }

      if (shouldPull('rodovar-agenda')) {
        tasks.push(
          loadStateSnapshotFromNeon<any>('rodovar-agenda').then((agendaSnap) => {
            if (agendaSnap?.payload) hydrateAgendaFromPayload(agendaSnap.payload);
            localNeonTimestamps['rodovar-agenda'] = remoteTs['rodovar-agenda'];
          })
        );
      }

      if (shouldPull('rodovar-social') || force) {
        tasks.push(
          (async () => {
            if (shouldPull('rodovar-social')) {
              const socialSnap = await loadStateSnapshotFromNeon<any>('rodovar-social');
              if (socialSnap?.payload) hydrateSocialProfileFromPayload(socialSnap.payload);
              localNeonTimestamps['rodovar-social'] = remoteTs['rodovar-social'];
            }
            const [profileRows, neonPosts] = await Promise.all([
              loadSocialProfilesFromNeon(),
              loadSocialPostsFromNeon(),
            ]);
            if (profileRows.length > 0) mergeSocialProfilesFromNeon(profileRows);
            if (neonPosts.length > 0) mergeSocialPostsFromNeon(neonPosts);
          })()
        );
      }

      if (shouldPull('rodovar-chats')) {
        tasks.push(
          loadStateSnapshotFromNeon<any>('rodovar-chats').then((chatsSnap) => {
            void chatsSnap; // chat antigo desativado (substituído por mensagens diretas)
            localNeonTimestamps['rodovar-chats'] = remoteTs['rodovar-chats'];
          })
        );
      }

      if (tasks.length > 0) {
        await Promise.all(tasks);
      }
      if (dbState.users.length > 0 && (tasks.length > 0 || !fs.existsSync(DB_FILE_PATH))) {
        saveLocalDbFile(dbState);
      }
      return true;
    } catch (err) {
      console.warn('Neon syncAll notice:', (err as Error).message);
      return false;
    } finally {
      activeNeonSyncPromise = null;
    }
  })();

  return activeNeonSyncPromise;
}

async function syncFreightsOnlyFromNeonIfNeeded(force = false): Promise<boolean> {
  if (!isNeonConfigured || isIsolatedTestEnv()) return true;
  if (SINGLE_INSTANCE_MODE && initialNeonBootDone && dbState.users.length > 0) return true;
  const now = Date.now();
  const isVercelEnv = Boolean(process.env.VERCEL || process.env.VERCEL_ENV);
  const minCooldownMs = force
    ? 0
    : isVercelEnv
      ? cachedEconomicMode?.value
        ? 2500
        : 1000
      : cachedEconomicMode?.value
        ? 15000
        : 8000;
  if (!force && now - lastFreightNeonSyncCheckMs < minCooldownMs) return true;
  if (activeFreightNeonSyncPromise) return activeFreightNeonSyncPromise;

  activeFreightNeonSyncPromise = (async () => {
    try {
      lastFreightNeonSyncCheckMs = Date.now();
      const remoteTs = await fetchNeonStateTimestamps();
      const freightTs = remoteTs['rodovar-freights-state'];
      if (freightTs && (force || localNeonTimestamps['rodovar-freights-state'] !== freightTs)) {
        const freightsSnap = await loadStateSnapshotFromNeon<any>('rodovar-freights-state');
        if (freightsSnap?.payload) hydrateUnifiedFreightsFromPayload(freightsSnap.payload);
        localNeonTimestamps['rodovar-freights-state'] = freightTs;
      }
      return true;
    } catch (err) {
      console.warn('Neon syncFreights notice:', (err as Error).message);
      return false;
    } finally {
      activeFreightNeonSyncPromise = null;
    }
  })();

  return activeFreightNeonSyncPromise;
}

function resolveUserAvatarUrl(user: ServerUserRecord, config: SystemConfig): string {
  const rev = config.revision || 1;
  if (user.hasCustomAvatar && user.avatar && user.avatar.trim() !== '') {
    return user.avatar;
  }
  const defaultBase = config.defaultAvatar?.imageUrl || DEFAULT_AVATAR_URL;
  return defaultBase.includes('?') ? `${defaultBase}&rev=${rev}` : `${defaultBase}?rev=${rev}`;
}

function sanitizeUserForClient(user: ServerUserRecord, config: SystemConfig) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    login: user.login,
    accessProfile: user.accessProfile,
    mustChangePassword: user.mustChangePassword,
    roleTitle: user.roleTitle,
    role: user.roleTitle,
    department: user.department,
    accessLevel: user.accessLevel,
    avatar: resolveUserAvatarUrl(user, config),
    hasCustomAvatar: user.hasCustomAvatar,
    approvalStatus: user.approvalStatus,
    requestedAt: user.requestedAt,
    approvedBy: user.approvedBy,
    approvedAt: user.approvedAt,
    statusReason: user.statusReason,
    migratedFromGoogle: user.migratedFromGoogle,
    phoneExt: user.phoneExt,
    phone: user.phone,
    location: user.location,
    joinedAt: user.joinedAt,
    active: user.active,
    permissoesPaginas: user.permissoesPaginas,
    notificationPreferences: normalizePortalNotificationPreferences(user.notificationPreferences),
    coverUrl:
      dbState.systemConfig?.profileCover?.imageUrl ||
      getSocialCoverUrlForUser(user.id) ||
      '/assets/banner-rodovar-conecta-highway.png',
  };
}

function appendAuditLog(
  actorId: string,
  actorName: string,
  actorRole: UserRole | 'ANONIMO',
  action: string,
  details: string,
  ip?: string
) {
  const now = new Date();
  const logId = `aud-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const timestampIso = now.toISOString();
  const timestampFormatted = now.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
  dbState.auditLogs.unshift({
    id: logId,
    timestampIso,
    timestampFormatted,
    actorId,
    actorName,
    actorRole,
    action,
    details,
    ip,
  });
  if (dbState.auditLogs.length > 500) {
    dbState.auditLogs = dbState.auditLogs.slice(0, 500);
  }

  // Asynchronous audit persistence to Neon PostgreSQL
  void persistAuditLogToNeon({
    id: logId,
    actorId,
    actorName,
    actorRole,
    action,
    details,
    ip,
    timestampIso,
    timestampFormatted,
  });
}

// ============================================================================
// 5. COOKIE, SESSION & RATE LIMIT HELPERS
// ============================================================================
// Arquivos em /uploads que podem ser vistos sem login (imagens da configuração visual).
const PUBLIC_UPLOAD_PREFIXES = ['sysconfig-', 'cover-global-'];
function isPublicSystemUploadName(relPath: string): boolean {
  return !relPath.includes('/') && PUBLIC_UPLOAD_PREFIXES.some((prefix) => relPath.startsWith(prefix));
}
// Slots do Neon que podem ser entregues pela rota genérica de arquivos.
// Comprovantes, anexos de fretes/solicitações/mural e RH têm rotas próprias com autorização.
const PUBLIC_ASSET_SLOTS = new Set(['sidebarPoster', 'topHeader', 'welcomeBanner', 'defaultAvatar', 'profileCover']);
const SESSION_ASSET_SLOTS = new Set(['userAvatar', 'social-post', 'documentAttachment']);

function parseCookies(cookieHeader?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const idx = pair.indexOf('=');
    if (idx > 0) {
      const k = pair.slice(0, idx).trim();
      const v = pair.slice(idx + 1).trim();
      out[k] = decodeURIComponent(v);
    }
  }
  return out;
}

function isRequestSecure(req: Request): boolean {
  if (req.secure) return true;
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  return forwardedProto === 'https';
}

function setSessionCookie(res: Response, sessionId: string, maxAgeMs: number, isSecure: boolean) {
  const maxAgeSec = Math.floor(maxAgeMs / 1000);
  const parts = [
    `rodovar_sid=${encodeURIComponent(sessionId)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSec}`,
  ];
  if (isSecure) {
    parts.push('Secure');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(res: Response, isSecure = false) {
  const securePart = isSecure ? '; Secure' : '';
  res.setHeader(
    'Set-Cookie',
    `rodovar_sid=; Path=/; HttpOnly; SameSite=Lax${securePart}; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT`
  );
}

function findUserByIdentifier(identifier: string): ServerUserRecord | undefined {
  const norm = normalizeIdentifier(identifier);
  if (!norm) return undefined;
  const candidates = [norm];
  if (!norm.includes('@')) {
    candidates.push(`${norm}@rodovar.com.br`);
    candidates.push(`${norm}@rodovar.com`);
  } else if (norm.endsWith('@rodovar.com')) {
    candidates.push(`${norm}.br`);
    candidates.push(norm.replace('@rodovar.com', ''));
  } else if (norm.endsWith('@rodovar.com.br')) {
    candidates.push(norm.replace('@rodovar.com.br', ''));
  }

  return dbState.users.find((u) => {
    const uLogin = normalizeIdentifier(u.login);
    const uEmail = normalizeIdentifier(u.email);
    const uId = normalizeIdentifier(u.id);
    return candidates.includes(uLogin) || candidates.includes(uEmail) || candidates.includes(uId);
  });
}

// Bloqueio de login por USUÁRIO + IP: quem tenta de outro endereço não consegue travar a conta
// de um colega (antes, 5 senhas erradas de qualquer lugar bloqueavam a vítima).
// Contra ataque distribuído (vários IPs), há um limite global por usuário mais alto.
// Identificadores inexistentes ficam só em memória (não enchem a base nem o banco).
function getCanonicalLockKey(identifier: string, ip?: string): string {
  const matchedUser = findUserByIdentifier(identifier);
  const ipPart = ip ? `|ip:${ip}` : '';
  if (matchedUser) {
    return `user:${matchedUser.id}${ipPart}`;
  }
  const norm = normalizeIdentifier(identifier).replace(/@rodovar\.com(\.br)?$/, '');
  return `ident:${norm}${ipPart}`;
}

const transientLoginLocks: Record<string, LoginLockState> = {};
function getLoginLockStore(identifier: string): Record<string, LoginLockState> {
  return findUserByIdentifier(identifier) ? dbState.loginLocks : transientLoginLocks;
}

const USER_GLOBAL_FAILURE_LIMIT = 50;
const USER_GLOBAL_WINDOW_MS = 15 * 60 * 1000;
const userGlobalFailures = new Map<string, { count: number; windowStart: number }>();
function isUserGloballyThrottled(userId: string, now: number): boolean {
  const entry = userGlobalFailures.get(userId);
  return Boolean(entry && now - entry.windowStart < USER_GLOBAL_WINDOW_MS && entry.count >= USER_GLOBAL_FAILURE_LIMIT);
}
function registerUserGlobalFailure(userId: string, now: number): void {
  const entry = userGlobalFailures.get(userId);
  if (!entry || now - entry.windowStart >= USER_GLOBAL_WINDOW_MS) {
    userGlobalFailures.set(userId, { count: 1, windowStart: now });
  } else {
    entry.count += 1;
  }
}

function clearAllLoginLocksForUser(userId: string): void {
  for (const key of Object.keys(dbState.loginLocks)) {
    if (key === `user:${userId}` || key.startsWith(`user:${userId}|`)) {
      dbState.loginLocks[key] = { identifier: key, consecutiveFailures: 0, blockedUntil: null, lastFailureAt: 0 };
      void persistLoginLockToNeon(dbState.loginLocks[key]);
    }
  }
  userGlobalFailures.delete(userId);
}

function countActiveAdmins(): number {
  return dbState.users.filter(
    (u) =>
      u.accessLevel === 'ADMINISTRADOR' &&
      u.approvalStatus === 'APROVADO' &&
      u.active === true
  ).length;
}

const rawSessionSecret = (process.env.SESSION_SECRET || '').trim();
let STATELESS_SESSION_SECRET = rawSessionSecret;
const isProductionRuntime =
  (process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL || process.env.VERCEL_ENV)) &&
  !process.env.NODE_TEST_CONTEXT &&
  !process.env.RODOVAR_SKIP_AUTOSTART;
if (!STATELESS_SESSION_SECRET || STATELESS_SESSION_SECRET.length < 32) {
  if (isProductionRuntime) {
    // Em produção o segredo é obrigatório: sem ele qualquer reinício derruba as sessões,
    // e derivá-lo de outra variável (ex.: DATABASE_URL) permitiria forjar sessões.
    throw new Error(
      'SESSION_SECRET ausente ou com menos de 32 caracteres. Gere um com: node -e "console.log(require(\'crypto\').randomBytes(48).toString(\'base64url\'))"'
    );
  }
  const secretFilePath = path.join(DATA_DIR, '.session-secret');
  let persistedSecret = '';
  try {
    if (fs.existsSync(secretFilePath)) {
      const content = fs.readFileSync(secretFilePath, 'utf8').trim();
      if (content.length >= 32) persistedSecret = content;
    }
    if (!persistedSecret) {
      persistedSecret = crypto.randomBytes(32).toString('hex');
      if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(secretFilePath, persistedSecret, { encoding: 'utf8', mode: 0o600 });
    }
  } catch {
    persistedSecret = '';
  }
  STATELESS_SESSION_SECRET = persistedSecret || crypto.randomBytes(32).toString('hex');
  console.warn('SESSION_SECRET ausente (desenvolvimento): usando segredo local em data/.session-secret.');
}
// O cabeçalho X-Rodovar-Session (alternativa ao cookie) só é aceito fora de produção,
// para scripts de teste. Em produção a sessão vem exclusivamente do cookie HttpOnly.
function readSessionHeader(req: Request): string | undefined {
  if (isProductionRuntime) return undefined;
  const value = req.headers['x-rodovar-session'];
  return typeof value === 'string' && value ? value : undefined;
}

function safeEqualStrings(a: string, b: string): boolean {
  const left = Buffer.from(String(a), 'utf8');
  const right = Buffer.from(String(b), 'utf8');
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

const revokedSessionIds = new Set<string>();
const revokedUserAfterMap = new Map<string, number>();

function createSignedStatelessSession(
  userId: string,
  createdAt: number,
  expiresAt: number,
  ip: string,
  userAgent: string
): ServerSessionRecord {
  const nonce = crypto.randomBytes(8).toString('hex');
  const payloadB64 = Buffer.from(
    JSON.stringify({ u: userId, c: createdAt, e: expiresAt, n: nonce }),
    'utf8'
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', STATELESS_SESSION_SECRET)
    .update(payloadB64)
    .digest('base64url');
  const sessionId = `s1.${payloadB64}.${sig}`;
  const csrfToken = crypto
    .createHmac('sha256', STATELESS_SESSION_SECRET)
    .update(`${sessionId}:csrf`)
    .digest('hex')
    .slice(0, 48);
  const record: ServerSessionRecord = {
    sessionId,
    csrfToken,
    userId,
    createdAt,
    expiresAt,
    ip,
    userAgent,
  };
  dbState.sessions[sessionId] = record;
  return record;
}

function resolveSessionRecord(sid?: string): ServerSessionRecord | undefined {
  if (!sid || revokedSessionIds.has(sid)) return undefined;
  const existing = dbState.sessions[sid];
  if (existing) {
    const revokedAt = revokedUserAfterMap.get(existing.userId);
    if (revokedAt && existing.createdAt <= revokedAt) {
      delete dbState.sessions[sid];
      return undefined;
    }
    return existing;
  }
  if (!sid.startsWith('s1.')) return undefined;
  const parts = sid.split('.');
  if (parts.length !== 3) return undefined;
  const [, payloadB64, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', STATELESS_SESSION_SECRET)
    .update(payloadB64)
    .digest('base64url');
  if (!safeEqualStrings(sig, expectedSig)) return undefined;
  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    if (!parsed || typeof parsed.u !== 'string' || typeof parsed.e !== 'number') return undefined;
    const createdAt = Number(parsed.c || 0);
    const revokedAt = revokedUserAfterMap.get(parsed.u);
    if (revokedAt && createdAt <= revokedAt) return undefined;
    const csrfToken = crypto
      .createHmac('sha256', STATELESS_SESSION_SECRET)
      .update(`${sid}:csrf`)
      .digest('hex')
      .slice(0, 48);
    const reconstructed: ServerSessionRecord = {
      sessionId: sid,
      csrfToken,
      userId: parsed.u,
      createdAt,
      expiresAt: parsed.e,
      ip: 'serverless',
      userAgent: 'serverless',
    };
    dbState.sessions[sid] = reconstructed;
    return reconstructed;
  } catch {
    return undefined;
  }
}

function revokeAllSessionsForUser(userId: string): number {
  const revokedAt = Date.now();
  revokedUserAfterMap.set(userId, revokedAt);
  void persistUserSessionsRevocationToNeon(userId, revokedAt);
  let count = 0;
  for (const [sid, sess] of Object.entries(dbState.sessions)) {
    if (sess.userId === userId) {
      revokedSessionIds.add(sid);
      void persistSessionRevocationToNeon(sid, userId);
      delete dbState.sessions[sid];
      count++;
    }
  }
  return count;
}

// Per-IP rate limiter for sensitive endpoints (request-access, password-reset, global login burst)
const ipRateWindows: Record<string, { count: number; windowStart: number }> = {};
// Limpeza periódica dos controles em memória (evita crescimento sem limite).
setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of Object.entries(ipRateWindows)) {
    if (now - entry.windowStart > 60_000) delete ipRateWindows[key];
  }
  for (const [key, lock] of Object.entries(transientLoginLocks)) {
    if (!lock.blockedUntil || now > lock.blockedUntil + LOCKOUT_DURATION_MS) delete transientLoginLocks[key];
  }
  for (const [userId, entry] of userGlobalFailures) {
    if (now - entry.windowStart >= USER_GLOBAL_WINDOW_MS) userGlobalFailures.delete(userId);
  }
  for (const [key, lock] of Object.entries(dbState.loginLocks)) {
    if (lock.consecutiveFailures === 0 && !lock.blockedUntil) delete dbState.loginLocks[key];
  }
}, 10 * 60 * 1000).unref?.();

function checkIpRateLimit(ip: string, bucket: string, maxPerMinute: number): boolean {
  const now = Date.now();
  const key = `${bucket}:${ip}`;
  const entry = ipRateWindows[key];
  if (!entry || now - entry.windowStart > 60_000) {
    ipRateWindows[key] = { count: 1, windowStart: now };
    return true;
  }
  entry.count += 1;
  return entry.count <= maxPerMinute;
}


// Índices para empresas grandes: antes, cada requisição montava uma lista com todas as contas
// autorizadas e percorria todos os usuários (com 100 mil contas, ~30% do processador).
// Refeitos quando a lista muda (referência/tamanho) e, por segurança, a cada 30 s.
let authorizedUidIndex: { ref: unknown; len: number; admin: string; at: number; set: Set<string> } | null = null;
function isUidAuthorized(id: string): boolean {
  const policy = (dbState as any).accessPolicy;
  if (!policy) return true;
  const arr: string[] = Array.isArray(policy.authorizedUids) ? policy.authorizedUids : [];
  const idx = authorizedUidIndex;
  if (!idx || idx.ref !== arr || idx.len !== arr.length || idx.admin !== policy.protectedAdminUid || Date.now() - idx.at > 30_000) {
    authorizedUidIndex = { ref: arr, len: arr.length, admin: policy.protectedAdminUid, at: Date.now(), set: new Set([policy.protectedAdminUid, ...arr]) };
  }
  return authorizedUidIndex!.set.has(id);
}
let userByIdIndex: { ref: unknown; len: number; at: number; map: Map<string, ServerUserRecord> } | null = null;
function findUserById(id: string): ServerUserRecord | undefined {
  const arr = dbState.users;
  const idx = userByIdIndex;
  if (!idx || idx.ref !== arr || idx.len !== arr.length || Date.now() - idx.at > 30_000) {
    userByIdIndex = { ref: arr, len: arr.length, at: Date.now(), map: new Map(arr.map((u) => [u.id, u])) };
  }
  const hit = userByIdIndex!.map.get(id);
  return hit && hit.id === id ? hit : arr.find((u) => u.id === id);
}

function requireApprovedSession(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  const cookies = parseCookies(req.headers.cookie);
  const headerSid = readSessionHeader(req);
  const sid = cookies.rodovar_sid || headerSid;
  const sess = resolveSessionRecord(sid);

  if (!sid || !sess) {
    clearSessionCookie(res, isRequestSecure(req));
    res.status(401).json({
      error: 'Sessão inválida ou expirada. Faça login novamente.',
      code: 'UNAUTHENTICATED',
    });
    return;
  }

  const now = Date.now();
  if (now >= sess.expiresAt) {
    revokedSessionIds.add(sid);
    delete dbState.sessions[sid];
    saveDatabase(dbState);
    clearSessionCookie(res, isRequestSecure(req));
    res.status(401).json({
      error: 'Sua sessão expirou. Faça login novamente.',
      code: 'SESSION_EXPIRED',
    });
    return;
  }

  const user = findUserById(sess.userId);
  if (!user || user.approvalStatus !== 'APROVADO' || !user.active || !isUidAuthorized(user.id)) {
    delete dbState.sessions[sid];
    saveDatabase(dbState);
    clearSessionCookie(res, isRequestSecure(req));
    res.status(403).json({
      error: 'Conta não aprovada, suspensa ou inativa. Acesso bloqueado pelo servidor.',
      code: 'ACCOUNT_NOT_APPROVED',
    });
    return;
  }

  // Validate CSRF token on state-changing methods
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    const csrfHeader = req.headers['x-csrf-token'] as string | undefined;
    if (!csrfHeader || !safeEqualStrings(csrfHeader, sess.csrfToken)) {
      res.status(403).json({
        error: 'Token de proteção CSRF ausente ou inválido.',
        code: 'CSRF_INVALID',
      });
      return;
    }
  }

  req.sessionRecord = sess;
  req.sessionUser = user;
  next();
}

function requireAdminSession(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  requireApprovedSession(req, res, () => {
    const user = req.sessionUser;
    if (!user || user.accessLevel !== 'ADMINISTRADOR') {
      res.status(403).json({
        error: 'Acesso negado. Esta operação exige permissão exclusiva de ADMINISTRADOR.',
        code: 'FORBIDDEN_ADMIN_ONLY',
      });
      return;
    }
    next();
  });
}

// ============================================================================
// 6. EXPRESS APPLICATION & API ROUTES
// ============================================================================
let cachedExpressApp: express.Express | null = null;

// ---------------------------------------------------------------------------
// Express 4 não captura erros de rotas async: uma promessa rejeitada deixava a requisição
// pendurada até o timeout. Este envoltório encaminha qualquer rejeição/exceção para next(err),
// onde os tratadores de erro respondem (JSON em /api).
// ---------------------------------------------------------------------------
function wrapAsyncHandler(fn: any): any {
  if (Array.isArray(fn)) return fn.map(wrapAsyncHandler);
  if (typeof fn !== 'function' || fn.__rodovarAsyncWrapped) return fn;
  // Sub-aplicações/roteadores (ex.: middlewares do Vite) têm seu próprio tratamento.
  if (typeof fn.handle === 'function' || typeof fn.set === 'function') return fn;
  const forward = (result: any, next: NextFunction) => {
    if (result && typeof result.then === 'function') {
      result.then(undefined, (err: unknown) => next(err ?? new Error('Erro interno.')));
    }
    return result;
  };
  const wrapped =
    fn.length === 4
      ? function (this: any, err: any, req: Request, res: Response, next: NextFunction) {
          try {
            return forward(fn.call(this, err, req, res, next), next);
          } catch (e) {
            next(e);
          }
        }
      : function (this: any, req: Request, res: Response, next: NextFunction) {
          try {
            return forward(fn.call(this, req, res, next), next);
          } catch (e) {
            next(e);
          }
        };
  (wrapped as any).__rodovarAsyncWrapped = true;
  return wrapped;
}

function installAsyncErrorForwarding(app: express.Express): void {
  for (const method of ['get', 'post', 'put', 'patch', 'delete', 'all', 'use'] as const) {
    const original = (app as any)[method].bind(app);
    (app as any)[method] = (...args: any[]) => {
      // app.get('nome-da-configuração') lê uma configuração, não registra rota.
      if (method === 'get' && args.length === 1 && typeof args[0] === 'string') return original(...args);
      return original(...args.map(wrapAsyncHandler));
    };
  }
}

// Contexto compartilhado com os módulos de rotas em src/server/routes/ (divisão do server.ts).
export function buildRouteContext() {
  return {
    DATA_DIR,
    DEFAULT_AVATAR_FS_PATH,
    DUMMY_HASH_HEX,
    DUMMY_SALT_HEX,
    LOCKOUT_DURATION_MS,
    LOCKOUT_THRESHOLD,
    PUBLIC_ASSET_SLOTS,
    PUBLIC_DIR,
    REMEMBER_SESSION_TTL_MS,
    SESSION_ASSET_SLOTS,
    SESSION_TTL_MS,
    UPLOADS_DIR,
    appendAuditLog,
    checkIpRateLimit,
    clearAllLoginLocksForUser,
    clearSessionCookie,
    countActiveAdmins,
    createSignedStatelessSession,
    dbState,
    ensureDefaultAvatarPngExists,
    findUserByIdentifier,
    getCanonicalLockKey,
    getDefaultSystemConfig,
    getLoginLockStore,
    hashPasswordAsync,
    isProductionRuntime,
    isPublicSystemUploadName,
    isRequestSecure,
    isUserGloballyThrottled,
    normalizeIdentifier,
    parseCookies,
    readSessionHeader,
    registerUserGlobalFailure,
    requireAdminSession,
    requireApprovedSession,
    resolveSessionRecord,
    revokeAllSessionsForUser,
    revokedSessionIds,
    sanitizeUserForClient,
    saveDatabase,
    saveDatabaseAsync,
    setSessionCookie,
    transientLoginLocks,
    userGlobalFailures,
    validateAndSanitizeImageBuffer,
    validateStrongPasswordPolicy,
    verifyPasswordAsync,
    getCachedEconomicMode: () => cachedEconomicMode,
    setCachedEconomicMode: (v: typeof cachedEconomicMode) => {
      cachedEconomicMode = v;
    },
  };
}

export function createExpressApp(): express.Express {
  if (cachedExpressApp) return cachedExpressApp;
  if (!process.env.VERCEL && !process.env.VERCEL_ENV) {
    ensureDefaultAvatarPngExists();
    ensurePwaIconsExist();
  }

  const app = express();
  installAsyncErrorForwarding(app);
  // Confiança no proxy reverso (X-Forwarded-For/Proto). Padrão: só proxy na própria máquina
  // (nginx em 127.0.0.1). Assim um cliente direto não consegue forjar o IP e driblar o limite
  // de tentativas. Ajuste com TRUST_PROXY (ex.: "1", "10.0.0.0/8", "false").
  const trustProxyRaw = String(process.env.TRUST_PROXY || '').trim();
  const trustProxySetting: boolean | number | string = !trustProxyRaw
    ? process.env.VERCEL || process.env.VERCEL_ENV
      ? 1
      : 'loopback'
    : trustProxyRaw === 'true'
      ? true
      : trustProxyRaw === 'false'
        ? false
        : /^\d+$/.test(trustProxyRaw)
          ? Number(trustProxyRaw)
          : trustProxyRaw;
  app.set('trust proxy', trustProxySetting);
  // Endereço https público (túnel) para os links do motorista e do cliente
  registerPublicBaseUrl(app);

  const installNeonWriteFlush = (req: Request, res: Response, next: NextFunction) => {
    if (
      !['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) ||
      !isNeonConfigured ||
      isIsolatedTestEnv()
    ) {
      return next();
    }
    const origEnd = res.end.bind(res);
    let flushing = false;
    let finished = false;
    (res as any).end = (...args: any[]) => {
      if (finished) return res;
      if (!flushing && hasPendingNeonWrites()) {
        flushing = true;
        void flushPendingNeonWrites()
          .catch((err) => console.warn('Neon flush on response end notice:', (err as Error).message))
          .finally(() => {
            finished = true;
            origEnd(...args);
          });
        return res;
      }
      finished = true;
      return origEnd(...args);
    };
    next();
  };

  app.use('/receber-comprovante', installNeonWriteFlush, async (req, _res, next) => {
    if (req.method === 'POST' && isNeonConfigured && !isIsolatedTestEnv()) {
      await ensureNeonBootstrapped();
      await syncAllModulesFromNeonIfNeeded(true);
    }
    next();
  });

  app.use('/api', installNeonWriteFlush, async (req, res, next) => {
    const isReadOnlyMethod = req.method === 'GET' || req.method === 'HEAD';
    const isLightPath =
      req.path === '/health' ||
      req.path === '/neon/health' ||
      req.path.startsWith('/system-config/assets/') ||
      req.path === '/system-config/version' ||
      (isReadOnlyMethod &&
        (req.path === '/system-config' || req.path === '/economic-mode'));
    const isFreightPath = req.path.startsWith('/meus-fretes');
    const isAuthOrHealthPath =
      req.path.startsWith('/auth') ||
      req.path === '/health' ||
      req.path === '/neon/health' ||
      req.path === '/admin/health';
    const isVercelEnv = Boolean(process.env.VERCEL || process.env.VERCEL_ENV);
    const isMutation = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method);
    const forceSync =
      isVercelEnv &&
      (isMutation ||
        req.path.startsWith('/auth') ||
        req.path.startsWith('/pagamentos/shared-staging/'));

    if (isFreightPath || isAuthOrHealthPath) {
      res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Vary', 'Authorization, Cookie');
    }
    if (!isLightPath) {
      const neonSyncTask = (async () => {
        await ensureNeonBootstrapped();
        const syncedJustNow = Date.now() - lastNeonBootstrapSyncMs < 1500;
        if (isFreightPath) {
          await syncFreightsOnlyFromNeonIfNeeded(forceSync && !syncedJustNow);
        } else if (!syncedJustNow) {
          await syncAllModulesFromNeonIfNeeded(forceSync);
        }
      })();
      if (!isVercelEnv && dbState.users.length > 0 && !isMutation) {
        await Promise.race([
          neonSyncTask.catch(() => {}),
          new Promise<void>((resolve) => setTimeout(resolve, 2000)),
        ]);
      } else {
        await neonSyncTask;
      }
      if (isNeonConfigured && !isIsolatedTestEnv() && dbState.users.length === 0) {
        const diag = await getNeonConnectionDiagnostics();
        if (diag.quotaExceeded) {
          res.status(503).json({
            ok: false,
            serverOnline: true,
            neonConnected: false,
            quotaExceeded: true,
            error:
              'Servidor ativo, mas o banco de dados atingiu o limite de uso. Fale com o suporte de TI.',
            code: 'NEON_QUOTA_EXCEEDED',
          });
          return;
        }
        if (!diag.connected) {
          res.status(503).json({
            ok: false,
            serverOnline: true,
            neonConnected: false,
            quotaExceeded: false,
            error:
              diag.reason ||
              'Banco de dados indisponível no momento. Tente de novo em instantes.',
            code: diag.errorCode || 'DATABASE_UNAVAILABLE',
          });
          return;
        }
        res.status(503).json({
          ok: false,
          serverOnline: true,
          neonConnected: true,
          quotaExceeded: false,
          error:
            'Banco de dados conectado, mas nenhum usuário cadastrado foi encontrado.',
          code: 'DATABASE_EMPTY_NO_USERS',
        });
        return;
      }
    }
    if (
      req.path.startsWith('/auth') ||
      (isReadOnlyMethod &&
        (req.path === '/system-config' ||
          req.path === '/system-config/version' ||
          req.path === '/economic-mode' ||
          req.path === '/neon/health' ||
          req.path === '/health')) ||
      req.path === '/rh-external/webhook' ||
      req.path === '/pagamentos/share-target' ||
      req.path.startsWith('/pagamentos/shared-staging/') ||
      // Fotos das notícias do Radar RODOVAR (conteúdo público de notícias, sem dado da empresa)
      (isReadOnlyMethod && /^\/noticias\/imagem\/[0-9a-f-]{36}\.(jpg|png|webp)$/.test(req.path)) ||
      // Rastreio público do frete (link enviado ao cliente; só campos seguros)
      (isReadOnlyMethod && req.path === '/publico/endereco-seguro') ||
      (isReadOnlyMethod && /^\/publico\/rastreio\/[A-Za-z0-9_-]{24,64}$/.test(req.path)) ||
      // Link do motorista: ele autoriza e envia a localização do GPS (sem login, só com o link)
      (isReadOnlyMethod && /^\/publico\/motorista\/[A-Za-z0-9_-]{24,64}$/.test(req.path)) ||
      (req.method === 'POST' && /^\/publico\/motorista\/[A-Za-z0-9_-]{24,64}\/(localizacao|parar)$/.test(req.path)) ||
      // App de rastreamento em segundo plano (Traccar Client / OsmAnd): o identificador é o código do link do motorista
      ((req.method === 'POST' || req.method === 'GET') && /^\/publico\/rastreador(\/[A-Za-z0-9_-]{24,64})?$/.test(req.path))
    ) {
      return next();
    }
    requireApprovedSession(req, res, () => {
      const user = (req as AuthenticatedRequest).sessionUser!;
      const isSelfOnboardingProfileRoute =
        req.path === '/profile' ||
        req.path === '/profile/avatar' ||
        req.path === '/profile/restore-default-avatar';
      if (user.mustChangePassword && !isSelfOnboardingProfileRoute) {
        res.status(403).json({
          error: 'Troque sua senha antes de continuar.',
          code: 'PASSWORD_CHANGE_REQUIRED',
        });
        return;
      }
      if (req.path.startsWith('/pagamentos') && !['GET','HEAD'].includes(req.method)) {
        const isConfirmAction = /\/confirmar$/.test(req.path);
        if (isConfirmAction) {
          if (!canConfirmFreightPayment(user) && user.accessLevel !== 'ADMINISTRADOR') {
            res.status(403).json({
              error: 'Ação exclusiva do Financeiro.',
              code: 'FORBIDDEN_CONFIRM_PAYMENT',
            });
            return;
          }
        } else if (!canAccessFinanceiroFreights(user)) {
          res.status(403).json({
            error: 'Ação exclusiva do Financeiro.',
            code: 'FORBIDDEN_FINANCEIRO',
          });
          return;
        }
      }
      if (req.path.startsWith('/meus-fretes') && !['GET','HEAD'].includes(req.method) && !req.path.includes('/notifications')) {
        const p = req.path, profile = user.accessProfile;
        const isManagerOrAdmin = user.accessLevel === 'ADMINISTRADOR' || user.accessLevel === 'DIRETORIA';
        const isSharedAction = /\/(comments|attachments(\/[^/]+)?(\/verify)?|occurrences(\/[^/]+\/resolve)?|transfer|cancel|reactivate|reopen)$/.test(p);
        // Exclusão do frete: Comercial, Monitoramento, Financeiro e gestores (a rota confere os detalhes).
        // A Expedição não exclui: devolve o frete ao Comercial, que decide se exclui.
        const isFreightDelete = req.method === 'DELETE' && /^\/meus-fretes\/[^/]+$/.test(p);
        const permitted =
          isManagerOrAdmin ||
          (isFreightDelete && profile !== 'EXPEDICAO') ||
          (isSharedAction &&
            (profile === 'COMERCIAL' ||
              profile === 'EXPEDICAO' ||
              profile === 'FINANCEIRO' ||
              canOperateMonitoring(user) ||
              canAccessMonitoramentoFreights(user) ||
              canAccessExpedicaoFreights(user) ||
              canAccessComercialFreights(user) ||
              hasPagePermission(user, 'fretes_transferir') ||
              hasPagePermission(user, 'fretes_cancelar'))) ||
          (canAccessComercialFreights(user) &&
            (p === '/meus-fretes' ||
              /\/(comercial|commercial|comercial-transition|commercial-transition)$/.test(p))) ||
          (canAccessExpedicaoFreights(user) &&
            /\/(claim|operational-data|operational|expedicao-action|occurrences(\/[^/]+\/resolve)?)$/.test(p)) ||
          ((canOperateMonitoring(user) || canAccessMonitoramentoFreights(user)) &&
            /\/(monitoramento-action|occurrences(\/[^/]+\/resolve)?|resolve|reopen)$/.test(p));
        if (!permitted) {
          res.status(403).json({error:'Etapa exclusiva de outro perfil.'});
          return;
        }
      }
      next();
    });
  });
  app.disable('x-powered-by');

  app.all(['/api/auth/request-access', '/api/auth/register', '/api/auth/signup'], (_req, res) => {
    res.status(403).json({error: 'Cadastro público desabilitado. Procure o administrador.', code:'PUBLIC_REGISTRATION_DISABLED'});
  });
  // /uploads: só imagens visuais do sistema (login/cabeçalho) são públicas; o resto exige sessão.
  app.use('/uploads', (req, res, next) => {
    let rel = '';
    try {
      rel = decodeURIComponent(req.path || '').replace(/^\/+/, '');
    } catch {
      res.status(400).end();
      return;
    }
    if (isPublicSystemUploadName(rel)) return next();
    requireApprovedSession(req as AuthenticatedRequest, res, next);
  });
  // Security headers
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    // Impede que o portal seja embutido por outros sites (clickjacking) e bloqueia plugins.
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Content-Security-Policy', "frame-ancestors 'self'; object-src 'none'; base-uri 'self'");
    if (isRequestSecure(req)) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  // Compressão gzip das respostas JSON/texto grandes da API (economiza dados no celular).
  // A compressão roda fora da linha principal (zlib assíncrono), sem travar outras requisições.
  app.use('/api', (req, res, next) => {
    if (!/\bgzip\b/.test(String(req.headers['accept-encoding'] || ''))) return next();
    const origSend = res.send.bind(res);
    (res as any).send = (body: any) => {
      if (res.headersSent || res.getHeader('Content-Encoding') || req.method === 'HEAD') return origSend(body);
      const contentType = String(res.getHeader('Content-Type') || '');
      const isString = typeof body === 'string';
      const isBuffer = Buffer.isBuffer(body);
      if (!isString && !isBuffer) return origSend(body);
      if (contentType && !/json|text/i.test(contentType)) return origSend(body);
      if (isBuffer && !contentType) return origSend(body);
      const raw = isString ? Buffer.from(body) : (body as Buffer);
      if (raw.length < 16 * 1024) return origSend(body);
      zlib.gzip(raw, { level: 5 }, (err, gz) => {
        if (err || res.headersSent) return origSend(body);
        res.setHeader('Content-Encoding', 'gzip');
        res.setHeader('Vary', 'Accept-Encoding');
        res.removeHeader('Content-Length');
        if (!contentType) res.setHeader('Content-Type', 'application/json; charset=utf-8');
        origSend(gz);
      });
      return res;
    };
    next();
  });

  // Rotas públicas do GPS (sem login): só pontos pequenos (64 KB). O corpo já lido aqui não é lido de novo abaixo.
  app.use('/api/publico', express.json({ limit: '64kb' }), express.urlencoded({ extended: false, limit: '64kb' }));
  app.use(
    express.json({
      limit: '25mb',
      verify: (req: any, _res, bytes) => {
        const cleanPath = String(req.originalUrl || req.url || '').split('?')[0];
        if (cleanPath === '/api/rh-external/webhook') {
          req.rawBody = Buffer.from(bytes);
        }
      },
    })
  );
  app.use(express.urlencoded({ extended: true, limit: '25mb' }));

  // Auditoria inteligente: registra toda ação (acerto ou erro) e avisa o administrador quando um erro se repete.
  const auditTrail = new AuditTrail(!isIsolatedTestEnv(), (alert) => {
    for (const u of (Array.isArray(dbState.users) ? dbState.users : []).filter((x: any) => x.accessLevel === 'ADMINISTRADOR' && x.active !== false)) {
      pushPortalNotification({ recipientId: u.id, title: `Auditoria: ${alert.titulo}`, subtitle: alert.dica || alert.detalhe, targetSection: 'administracao' as any, dedupeKey: `auditoria:${alert.id}`, dotColor: 'red', type: 'alerta_sla' });
    }
  });
  app.use('/api', auditMiddleware(auditTrail));

  // Neon Postgres background warm-up (idempotent)
  void ensureNeonBootstrapped();
  app.get('/api/health', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      serverOnline: true,
      environment: process.env.VERCEL || process.env.VERCEL_ENV ? 'vercel' : 'node',
      region: process.env.VERCEL_REGION || null,
      neonConfigured: isNeonConfigured,
      // Em produção não informa quantas contas existem (endpoint público)
      ...(isProductionRuntime ? {} : { usersLoaded: dbState.users.length }),
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/neon/health', async (req, res) => {
    const forceCheck = req.query.refresh === '1' || req.query.refresh === 'true';
    const diag = await getNeonConnectionDiagnostics({ forceCheck });
    res.setHeader('Cache-Control', 'no-store');
    if (isProductionRuntime) {
      // Endpoint público: em produção não expõe host do banco, contagens nem motivos de erro.
      res.json({ ok: diag.connected, serverOnline: true, connected: diag.connected, quotaExceeded: diag.quotaExceeded });
      return;
    }
    res.json({
      ok: diag.connected,
      serverOnline: true,
      ...diag,
      environment: process.env.VERCEL || process.env.VERCEL_ENV ? 'vercel' : 'node',
      region: process.env.VERCEL_REGION || null,
      usersLoaded: dbState.users.length,
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/admin/health', requireAdminSession, async (_req, res) => {
    const stats = await getNeonHealthStats();
    res.json({
      ok: true,
      ...stats,
    });
  });

  // --------------------------------------------------------------------------
  // REQUIREMENT 4: DISABLE GOOGLE AUTH PROVIDER ON THE BACKEND
  // --------------------------------------------------------------------------
  app.all('/api/auth/google*', (req, res) => {
    // Rota pública: limita por IP para que robôs não encham a auditoria nem forcem gravações no disco
    if (!checkIpRateLimit(req.ip || 'unknown', 'google_blocked', 5)) {
      res.status(410).json({ error: 'O login com Google está desativado.', code: 'GOOGLE_AUTH_DISABLED' });
      return;
    }
    appendAuditLog(
      'anon',
      'Tentativa Externa',
      'ANONIMO',
      'TENTATIVA_LOGIN_GOOGLE_BLOQUEADA',
      'Requisição ao provedor Google bloqueada no servidor (Somente Usuário e Senha habilitado).',
      req.ip
    );
    res.status(410).json({
      error:
        'O login social com Google foi desativado permanentemente. Utilize exclusivamente seu usuário corporativo e senha.',
      code: 'GOOGLE_AUTH_DISABLED',
    });
  });
  const routeCtx = buildRouteContext();
  registerAuthRoutes(app, routeCtx);
  registerAccountRoutes(app, routeCtx);
  registerProfileRoutes(app, routeCtx);
  registerSystemConfigRoutes(app, routeCtx);
  // --------------------------------------------------------------------------
  // UNIFIED FREIGHTS ENGINE (MEUS FRETES — COMERCIAL & EXPEDIÇÃO)
  // --------------------------------------------------------------------------
  registerAccountDeletionRoutes(app, requireAdminSession, dbState, saveDatabase);
  registerAgenda(app, requireApprovedSession, () => dbState.users);
  registerMeetingRooms(app, requireApprovedSession, () => dbState.users);
  registerMural(app, requireApprovedSession, dbState, () => saveMuralStateAsync(dbState), INITIAL_ANNOUNCEMENTS);
  // Radar RODOVAR: notícias de transporte, combustível, estrada e clima no Mural (sem API)
  if (!isIsolatedTestEnv()) registerNewsRobot(app, { db: dbState, save: () => { void saveMuralStateAsync(dbState); saveDatabase(dbState); }, requireAdminSession });
  registerSocialProfileRoutes(app, requireApprovedSession, dbState);
  registerDirectMessages(app, requireApprovedSession, () => dbState.users);
  registerAdminBackups(app, requireAdminSession, (u: any, action: string, details: string, ip?: string) =>
    appendAuditLog(u?.id || 'sistema', u?.name || 'Sistema', u?.accessLevel || 'ADMINISTRADOR', action, details, ip)
  );
  if (!isIsolatedTestEnv()) startAutomaticBackups();
  registerAuditTrail(app, auditTrail, requireApprovedSession, requireAdminSession);
  registerStorageUsage(app, requireAdminSession);
  registerExternalRh(app, requireApprovedSession);
  registerRequestQueue(app, requireApprovedSession, () => dbState.users, INITIAL_REQUESTS);
  app.locals.verifyUserPassword = async (userId: string, plainPassword: string): Promise<boolean> => {
    const raw = String(plainPassword || '');
    if (!raw || !userId) return false;
    const targetUser = dbState.users.find((u) => u.id === userId);
    if (!targetUser || !targetUser.passwordHash || !targetUser.passwordSalt) {
      await verifyPasswordAsync(raw, DUMMY_HASH_HEX, DUMMY_SALT_HEX);
      return false;
    }
    const trimmed = raw.trim();
    return (
      (await verifyPasswordAsync(raw, targetUser.passwordHash, targetUser.passwordSalt)) ||
      (trimmed !== raw &&
        (await verifyPasswordAsync(trimmed, targetUser.passwordHash, targetUser.passwordSalt)))
    );
  };
  registerCustomerCovers(app, requireApprovedSession, dbState, () => saveCustomerCoversStateAsync(dbState));
  registerDrivers(app, requireApprovedSession, requireAdminSession, dbState, () => saveDriversState(dbState));
  registerUnifiedFreightRoutes(
    app,
    requireApprovedSession as any,
    () => dbState.users as any,
    appendAuditLog as any
  );

  // --------------------------------------------------------------------------
  // PAYMENT INTENTS, WEB SHARE TARGET & RECEIPTS ENGINE (FINANCEIRO MOBILE)
  // --------------------------------------------------------------------------
  registerPaymentReceiptRoutes(
    app,
    requireApprovedSession as any,
    appendAuditLog as any
  );

  registerWorkspaceHome(app, requireApprovedSession as any, dbState as any);
  registerDocumentUploadRoutes(app, routeCtx);
  registerCorporateDocumentsRoutes(app, routeCtx);
  registerPaymentRequisitionRoutes(app, routeCtx);
  registerCompanyFinanceStatsRoutes(app, routeCtx);
  registerSectorFlowRoutes(app, routeCtx, { countPendingAuthorizations: countPendingCollectionAuthorizations, countOpenRhRequests });
  registerCustomersRoutes(app, routeCtx);
  registerUnitsRoutes(app, routeCtx);
  registerUnitExpensesRoutes(app, routeCtx);
  registerCarrierGroupsRoutes(app, routeCtx);
  registerManagerOffice(app, { db: dbState, save: () => saveDatabase(dbState), requireApprovedSession, countPendingAuthorizations: countPendingCollectionAuthorizations });
  const driverGps = registerDriverGps(app, { db: dbState, save: () => saveDatabase(dbState), requireApprovedSession });
  registerPublicTracking(app, { db: dbState, save: () => saveDatabase(dbState), requireApprovedSession, gps: driverGps });
  setRodovinhoGps((freightId) => driverGps.linkForFreight(freightId) as any);
  registerRhPeople(app, { requireApprovedSession, dataDir: DATA_DIR, getUsers: () => dbState.users });
  registerDriverPhotos(app, { requireApprovedSession, dataDir: DATA_DIR });
  // Páginas padrão por setor (29/11/2026): só adiciona, nunca remove liberações manuais
  setTimeout(() => {
    const n = applyProfileDefaultsMigration(dbState, (u) => void persistUserToNeon(u));
    if (n >= 0 && (dbState as any).migrations?.profileDefaults_2026_11_29) { saveDatabase(dbState); if (n) console.log(`Páginas padrão aplicadas a ${n} usuário(s).`); }
  }, 15_000).unref?.();
  registerRouteWeather(app, requireApprovedSession);
  registerRoadDistance(app, requireApprovedSession, DATA_DIR);
  registerFreightDeletePassword(app, { dbState, requireApprovedSession, requireAdminSession, saveDatabaseAsync, appendAuditLog });
  setLogisticsHubNotifier(pushPortalNotification, () => (Array.isArray(dbState.users) ? dbState.users : []));
  // Serve static files from /public (including /uploads, /assets, /icons, /manifest.json, /sw.js)
  app.use(
    express.static(PUBLIC_DIR, {
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('sw.js')) {
          res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
          res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          res.setHeader('Service-Worker-Allowed', '/');
        } else if (filePath.endsWith('manifest.json')) {
          res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
          res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
        } else if (filePath.endsWith('.png')) {
          res.setHeader('Content-Type', 'image/png');
          if (
            filePath.includes('/icons/') ||
            filePath.endsWith('pwa-192x192.png') ||
            filePath.endsWith('pwa-512x512.png') ||
            filePath.endsWith('pwa-maskable-512x512.png') ||
            filePath.endsWith('apple-touch-icon.png')
          ) {
            res.setHeader('Cache-Control', 'public, max-age=86400, must-revalidate');
          }
        } else if (filePath.includes('/uploads/') || filePath.includes('\\uploads\\')) {
          res.setHeader(
            'Cache-Control',
            isPublicSystemUploadName(path.basename(filePath))
              ? 'public, max-age=3600, must-revalidate'
              : 'private, no-store'
          );
        }
      },
    })
  );

  const bundledPublicDir = path.join(process.cwd(), 'public');
  if (bundledPublicDir !== PUBLIC_DIR && fs.existsSync(bundledPublicDir)) {
    app.use(express.static(bundledPublicDir));
  }

  // Catch-all for unknown /api/* routes (deny by default)
  app.all('/api/*', (_req, res) => {
    res.status(404).json({
      error: 'Endpoint da API não encontrado ou acesso negado por padrão.',
      code: 'API_NOT_FOUND',
    });
  });

  // Global JSON error handler for /api routes so HTML error pages are never returned
  app.use('/api', (err: any, _req: Request, res: Response, next: NextFunction) => {
    console.error('[API Unhandled Error]', err);
    if (res.headersSent) return next(err);
    const status = typeof err?.status === 'number' ? err.status : 500;
    const exposeMessage = status < 500 || !isProductionRuntime;
    res.status(status).json({
      ok: false,
      error: (exposeMessage && err?.message) || 'Erro interno no servidor.',
    });
  });

  // Tratador final para rotas fora de /api (ex.: /uploads, /receber-comprovante).
  app.use((err: any, _req: Request, res: Response, next: NextFunction) => {
    console.error('[Unhandled Error]', err);
    if (res.headersSent) return next(err);
    const status = typeof err?.status === 'number' ? err.status : 500;
    res
      .status(status)
      .type('text/plain')
      .send(status < 500 || !isProductionRuntime ? String(err?.message || 'Erro interno no servidor.') : 'Erro interno no servidor.');
  });

  cachedExpressApp = app;
  return app;
}

export async function startServer() {
  const app = createExpressApp();

  // Mount Vite middleware in development or static dist in production
  const candidateDist = fs.existsSync(path.join(ROOT_DIR, 'dist'))
    ? path.join(ROOT_DIR, 'dist')
    : path.join(process.cwd(), 'dist');
  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(candidateDist);
  if (isProd) {
    app.use(
      express.static(candidateDist, {
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('index.html')) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          }
        },
      })
    );
    app.get('*', (req, res) => {
      const p = req.path || '';
      if (
        /^\/(assets|icons|uploads|src|@vite|@id|node_modules)\//i.test(p) ||
        /\.(?:js|mjs|css|map|png|jpe?g|webp|gif|svg|ico|woff2?|ttf|json|pdf)$/i.test(p)
      ) {
        res.status(404).end();
        return;
      }
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.sendFile(path.join(candidateDist, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, allowedHosts: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const host = process.env.HOST || '0.0.0.0';
  return app.listen(PORT, host, () => {
    console.log(`RODOVAR CONECTA Server running on http://${host}:${PORT}`);
  });
}

export default createExpressApp;

const isAutomatedTestProcess =
  Boolean(process.env.NODE_TEST_CONTEXT) ||
  Boolean(process.env.RODOVAR_SKIP_AUTOSTART) ||
  process.execArgv.includes('--test') ||
  process.argv.includes('--test');

if (process.env.VERCEL !== '1' && !isAutomatedTestProcess) {
  // Encerramento limpo: grava o arquivo local e espera (até 10 s) as gravações pendentes no banco.
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.once(signal, () => {
      flushPendingLocalDbWritesSync();
      flushAllJsonFileWritesSync();
      void flushPendingNeonWrites(10_000)
        .catch(() => {})
        .finally(() => process.exit(0));
    });
  }
  process.on('beforeExit', () => {
    flushPendingLocalDbWritesSync();
    flushAllJsonFileWritesSync();
  });
  process.on('unhandledRejection', (reason) => {
    console.warn('RODOVAR unhandledRejection:', (reason as any)?.message || reason);
  });
  process.on('uncaughtException', (err: any) => {
    const msg = String(err?.message || err || '').toLowerCase();
    const isTransientDbOrWs =
      msg.includes('connection terminated') ||
      msg.includes('websocket') ||
      msg.includes('quota') ||
      msg.includes('402') ||
      msg.includes('econnreset') ||
      msg.includes('etimedout');
    if (isTransientDbOrWs) {
      console.warn('RODOVAR transient socket/DB exception caught:', err?.message || err);
      return;
    }
    console.error('RODOVAR fatal uncaughtException:', err);
    flushPendingLocalDbWritesSync();
    flushAllJsonFileWritesSync();
    process.exit(1);
  });
  startServer().catch((err) => {
    console.error('Failed to start RODOVAR server:', err);
    process.exit(1);
  });
}
