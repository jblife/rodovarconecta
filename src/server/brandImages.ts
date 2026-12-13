// Imagens da marca geradas pelo servidor: avatar padrão, leitura do logotipo oficial e ícones do app (PWA).
// Extraído do server.ts (divisão em módulos, dez/2026). Mesma lógica.
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';

let PUBLIC_DIR = '';
let DEFAULT_AVATAR_FS_PATH = '';
/** O server.ts informa as pastas na partida (mesmos caminhos de antes). */
export function configureBrandImagePaths(publicDir: string, defaultAvatarPath: string): void {
  PUBLIC_DIR = publicDir;
  DEFAULT_AVATAR_FS_PATH = defaultAvatarPath;
}
// ============================================================================
// 1. PROGRAMMATIC 1024x1024 NEUTRAL DEFAULT AVATAR PNG GENERATOR
// ============================================================================
export function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

export function makePngChunk(type: string, data: Buffer): Buffer {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

export function ensureDefaultAvatarPngExists(): void {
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

export function ensurePwaIconsExist(): void {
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

