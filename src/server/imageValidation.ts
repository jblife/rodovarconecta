// Validação de imagens enviadas: confere a assinatura do arquivo, mede o tamanho e remove metadados (EXIF/GPS).
// Extraído do server.ts (divisão em módulos, dez/2026). Mesma lógica.
import { makePngChunk } from './brandImages.ts';

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB
// ============================================================================
// 3. IMAGE MAGIC-BYTE VALIDATION, DIMENSION EXTRACTION & METADATA STRIPPING
// ============================================================================
export interface ValidatedImageResult {
  valid: boolean;
  error?: string;
  mimeType?: string;
  extension?: string;
  sanitizedBuffer?: Buffer;
  width?: number;
  height?: number;
}

export function validateAndSanitizeImageBuffer(buf: Buffer): ValidatedImageResult {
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

