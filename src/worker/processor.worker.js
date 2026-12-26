import { GIFEncoder, quantize, applyPalette } from 'gifenc';

const OUT = 240;
const MAX_BYTES = 500000;
const MAX_DURATION = 3000;
const MAX_FRAMES = 24;
const MAX_INPUT_BYTES = 64 * 1024 * 1024;
const MAX_DECODE_FRAMES = 600;
const MAX_WORK_PIXELS = 24 * 1000 * 1000;
const WORK_MAX_SIDE = 960;
const MAX_DECODED_PIXELS = 60 * 1000 * 1000;
const MIN_SIDE = 16;
const MAX_SIDE = 10000;
const PALETTE_STEPS = [256, 128, 64, 32, 16];
const CACHE_LIMIT = 3;

const sources = new Map();
const decodedCache = new Map();

class StickerError extends Error {
  constructor(code, title, message) {
    super(message);
    this.code = code;
    this.title = title;
    this.userMessage = message;
  }
}

function fail(code, title, message) {
  throw new StickerError(code, title, message);
}

function u16le(b, i) {
  return b[i] | (b[i + 1] << 8);
}

function u32be(b, i) {
  return ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
}

function i32le(b, i) {
  return b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24);
}

function u32le(b, i) {
  return (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0;
}

function ascii(b, i, n) {
  let s = '';
  for (let k = 0; k < n; k += 1) s += String.fromCharCode(b[i + k]);
  return s;
}

function sniffImage(bytes) {
  const len = bytes.length;
  if (len === 0) fail('EMPTY_FILE', '文件为空', '这个文件是 0 字节，里面没有图片内容。');

  if (len >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
      bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) {
    let width = 0;
    let height = 0;
    let animated = false;
    let pos = 8;
    while (pos + 12 <= len) {
      const chunkLen = u32be(bytes, pos);
      const type = ascii(bytes, pos + 4, 4);
      if (type === 'IHDR' && pos + 8 + 8 <= len) {
        width = u32be(bytes, pos + 8);
        height = u32be(bytes, pos + 12);
      } else if (type === 'acTL') {
        animated = true;
      } else if (type === 'IDAT' || type === 'IEND') {
        break;
      }
      if (chunkLen > len) break;
      pos += 12 + chunkLen;
    }
    if (!width || !height) fail('CORRUPT_IMAGE', '图片已损坏', 'PNG 文件头不完整，无法读出尺寸。');
    return { format: animated ? 'APNG' : 'PNG', mime: 'image/png', width, height, animatedHint: animated };
  }

  if (len >= 10 && (ascii(bytes, 0, 6) === 'GIF87a' || ascii(bytes, 0, 6) === 'GIF89a')) {
    return { format: 'GIF', mime: 'image/gif', width: u16le(bytes, 6), height: u16le(bytes, 8), animatedHint: true };
  }

  if (len >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let width = 0;
    let height = 0;
    let pos = 2;
    while (pos + 4 <= len) {
      if (bytes[pos] !== 0xff) { pos += 1; continue; }
      let marker = bytes[pos + 1];
      while (marker === 0xff && pos + 2 < len) { pos += 1; marker = bytes[pos + 1]; }
      pos += 2;
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
      if (marker === 0xd9 || marker === 0xda) break;
      if (pos + 2 > len) break;
      const segLen = (bytes[pos] << 8) | bytes[pos + 1];
      if (segLen < 2) break;
      const isSof = (marker >= 0xc0 && marker <= 0xc3) || (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) || (marker >= 0xcd && marker <= 0xcf);
      if (isSof && pos + 7 <= len) {
        height = (bytes[pos + 3] << 8) | bytes[pos + 4];
        width = (bytes[pos + 5] << 8) | bytes[pos + 6];
        break;
      }
      pos += segLen;
    }
    if (!width || !height) fail('CORRUPT_IMAGE', '图片已损坏', 'JPEG 文件里找不到有效的尺寸信息。');
    return { format: 'JPEG', mime: 'image/jpeg', width, height, animatedHint: false };
  }

  if (len >= 16 && ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP') {
    let width = 0;
    let height = 0;
    let animated = false;
    let pos = 12;
    while (pos + 8 <= len) {
      const type = ascii(bytes, pos, 4);
      const size = u32le(bytes, pos + 4);
      if (type === 'VP8X' && pos + 16 <= len) {
        const flags = bytes[pos + 8];
        animated = animated || (flags & 0x02) !== 0;
        width = 1 + (bytes[pos + 12] | (bytes[pos + 13] << 8) | (bytes[pos + 14] << 16));
        height = 1 + (bytes[pos + 15] | (bytes[pos + 16] << 8) | (bytes[pos + 17] << 16));
      } else if (type === 'ANIM') {
        animated = true;
      } else if (type === 'VP8 ' && pos + 16 <= len && !width) {
        if (bytes[pos + 11] === 0x9d && bytes[pos + 12] === 0x01 && bytes[pos + 13] === 0x2a) {
          width = u16le(bytes, pos + 14) & 0x3fff;
          height = u16le(bytes, pos + 16) & 0x3fff;
        }
      } else if (type === 'VP8L' && pos + 13 <= len && !width) {
        if (bytes[pos + 8] === 0x2f) {
          const bits = u32le(bytes, pos + 9);
          width = (bits & 0x3fff) + 1;
          height = ((bits >>> 14) & 0x3fff) + 1;
        }
      }
      if (size > len) break;
      pos += 8 + size + (size & 1);
    }
    if (!width || !height) fail('CORRUPT_IMAGE', '图片已损坏', 'WebP 文件头不完整，无法读出尺寸。');
    return { format: animated ? '动图 WebP' : 'WebP', baseFormat: 'WebP', mime: 'image/webp', width, height, animatedHint: animated };
  }

  if (len >= 26 && bytes[0] === 0x42 && bytes[1] === 0x4d) {
    const dibSize = u32le(bytes, 14);
    let width = 0;
    let height = 0;
    if (dibSize === 12) {
      width = u16le(bytes, 18);
      height = u16le(bytes, 20);
    } else {
      width = i32le(bytes, 18);
      height = Math.abs(i32le(bytes, 22));
    }
    if (!width || !height) fail('CORRUPT_IMAGE', '图片已损坏', 'BMP 文件头不完整，无法读出尺寸。');
    return { format: 'BMP', mime: 'image/bmp', width, height, animatedHint: false };
  }

  fail('UNSUPPORTED_FORMAT', '格式不支持', '仅支持 PNG、JPG、WebP、GIF、BMP 图片；SVG、AVIF 会尝试自动转成 PNG，视频或文档无法做成微信表情。');
}

function checkSourceBounds(meta, byteLength) {
  const { width, height, format } = meta;
  if (byteLength > MAX_INPUT_BYTES) {
    fail('FILE_TOO_LARGE', '文件过大', `文件大小 ${(byteLength / 1048576).toFixed(1)} MB，超过 64 MB 上限，请先压缩或裁剪后再导入。`);
  }
  if (width < MIN_SIDE || height < MIN_SIDE) {
    fail('TOO_SMALL', '尺寸异常', `原图仅 ${width}×${height} 像素，小于 ${MIN_SIDE}×${MIN_SIDE}，放大到表情尺寸会糊成一团。`);
  }
  if (width > MAX_SIDE || height > MAX_SIDE || width * height > MAX_DECODED_PIXELS) {
    fail('TOO_LARGE', '尺寸异常', `原图尺寸 ${width}×${height} 过大，超出可处理范围，请先缩小到 4000 像素以内。`);
  }
  if (format === 'BMP' && byteLength > 20 * 1024 * 1024) {
    fail('FILE_TOO_LARGE', '文件过大', 'BMP 位图文件超过 20 MB，请先转换为 PNG 或 JPG。');
  }
}

async function decodeSource(id, source, report) {
  const { bytes, meta } = source;
  report('decode', 0.08);
  const naturalWidth = meta.width;
  const naturalHeight = meta.height;
  const staticOnly = !meta.animatedHint;
  const maxSide = Math.max(naturalWidth, naturalHeight);

  if (staticOnly) {
    const scale = Math.min(1, WORK_MAX_SIDE / maxSide, Math.sqrt(MAX_WORK_PIXELS / (naturalWidth * naturalHeight)));
    const w = Math.max(1, Math.round(naturalWidth * scale));
    const h = Math.max(1, Math.round(naturalHeight * scale));
    let bmp;
    try {
      const blob = new Blob([bytes], { type: meta.mime });
      if (scale < 1) {
        bmp = await createImageBitmap(blob, { resizeWidth: w, resizeHeight: h, resizeQuality: 'high' });
      } else {
        bmp = await createImageBitmap(blob);
      }
    } catch {
      fail('DECODE_FAILED', '图片已损坏', '无法解析这张图片，文件可能已损坏或不是真正的图片。');
    }
    let bitmap;
    if (bmp.width === w && bmp.height === h) {
      bitmap = bmp;
    } else {
      const c = new OffscreenCanvas(w, h);
      const cx = c.getContext('2d');
      cx.imageSmoothingEnabled = true;
      cx.imageSmoothingQuality = 'high';
      cx.drawImage(bmp, 0, 0, w, h);
      bmp.close?.();
      bitmap = c.transferToImageBitmap();
    }
    report('decode', 1);
    return {
      frames: [{ bitmap, duration: 0 }],
      width: w,
      height: h,
      naturalWidth,
      naturalHeight,
      frameCount: 1,
      totalDurationMs: 0,
      animated: false,
    };
  }

  if (typeof ImageDecoder === 'undefined') {
    fail('DECODER_UNAVAILABLE', '无法解析动图', '当前运行环境不支持动图解码，请更新应用后重试。');
  }

  let decoder;
  try {
    decoder = new ImageDecoder({ data: bytes, type: meta.mime, preferAnimation: true });
    await decoder.tracks.ready;
  } catch {
    fail('DECODE_FAILED', '图片已损坏', '无法解析这张图片，文件可能已损坏或不是真正的图片。');
  }

  const track = decoder.tracks.selectedTrack;
  const frameCount = track && track.frameCount ? track.frameCount : 1;
  if (frameCount > MAX_DECODE_FRAMES) {
    decoder.close?.();
    fail('TOO_MANY_FRAMES', '动图过长', `这个动图有 ${frameCount} 帧，超过 ${MAX_DECODE_FRAMES} 帧处理上限，请先裁剪时长后再导入。`);
  }
  if (naturalWidth * naturalHeight * frameCount > MAX_DECODED_PIXELS * 2) {
    decoder.close?.();
    fail('TOO_LARGE', '动图过大', `动图 ${naturalWidth}×${naturalHeight}、共 ${frameCount} 帧，数据量过大，请先缩小尺寸或裁剪时长。`);
  }

  const workScale = Math.min(
    1,
    WORK_MAX_SIDE / maxSide,
    Math.sqrt(MAX_WORK_PIXELS / (naturalWidth * naturalHeight * frameCount)),
  );
  const w = Math.max(1, Math.round(naturalWidth * workScale));
  const h = Math.max(1, Math.round(naturalHeight * workScale));
  const canvas = new OffscreenCanvas(w, h);
  const cx = canvas.getContext('2d');
  cx.imageSmoothingEnabled = true;
  cx.imageSmoothingQuality = 'high';

  const frames = [];
  try {
    for (let i = 0; i < frameCount; i += 1) {
      const { image } = await decoder.decode({ frameIndex: i });
      cx.clearRect(0, 0, w, h);
      cx.drawImage(image, 0, 0, w, h);
      const rawMs = image.duration ? Math.round(image.duration / 1000) : 0;
      image.close();
      const duration = rawMs <= 0 ? 100 : Math.max(20, rawMs);
      frames.push({ bitmap: canvas.transferToImageBitmap(), duration });
      if (frameCount > 8 && (i % Math.max(1, Math.floor(frameCount / 24)) === 0 || i === frameCount - 1)) {
        report('decode', 0.1 + 0.75 * ((i + 1) / frameCount));
      }
    }
  } catch {
    frames.forEach((f) => f.bitmap.close?.());
    decoder.close?.();
    fail('DECODE_FAILED', '动图已损坏', '解析动图帧时出错，文件可能已损坏或编码不完整。');
  }
  decoder.close?.();

  const animated = frameCount > 1;
  const totalDurationMs = frames.reduce((sum, f) => sum + (animated ? f.duration : 0), 0);
  report('decode', 0.9);
  return {
    frames,
    width: w,
    height: h,
    naturalWidth,
    naturalHeight,
    frameCount,
    totalDurationMs,
    animated,
  };
}

async function getDecoded(id, report) {
  if (decodedCache.has(id)) {
    const hit = decodedCache.get(id);
    decodedCache.delete(id);
    decodedCache.set(id, hit);
    return hit;
  }
  const source = sources.get(id);
  if (!source) fail('NOT_FOUND', '处理失败', '找不到原图数据，请重新导入。');
  const decoded = await decodeSource(id, source, report);
  decodedCache.set(id, decoded);
  while (decodedCache.size > CACHE_LIMIT) {
    const oldestId = decodedCache.keys().next().value;
    const old = decodedCache.get(oldestId);
    old.frames.forEach((f) => f.bitmap.close?.());
    decodedCache.delete(oldestId);
  }
  return decoded;
}

function cropBounds(decoded, crop) {
  const zoom = Math.min(3, Math.max(1, Number(crop.zoom) || 1));
  const offsetX = Math.min(1, Math.max(-1, Number(crop.offsetX) || 0));
  const offsetY = Math.min(1, Math.max(-1, Number(crop.offsetY) || 0));
  const base = Math.max(OUT / decoded.width, OUT / decoded.height);
  const s = base * zoom;
  const dw = decoded.width * s;
  const dh = decoded.height * s;
  const dx = (OUT - dw) / 2 + offsetX * Math.max(0, (dw - OUT) / 2);
  const dy = (OUT - dh) / 2 + offsetY * Math.max(0, (dh - OUT) / 2);
  return { zoom, offsetX, offsetY, dx, dy, dw, dh };
}

function renderCroppedRgba(bitmap, bounds) {
  const canvas = new OffscreenCanvas(OUT, OUT);
  const cx = canvas.getContext('2d', { willReadFrequently: true });
  cx.imageSmoothingEnabled = true;
  cx.imageSmoothingQuality = 'high';
  cx.clearRect(0, 0, OUT, OUT);
  cx.drawImage(bitmap, bounds.dx, bounds.dy, bounds.dw, bounds.dh);
  return cx.getImageData(0, 0, OUT, OUT).data;
}

function timelineFor(decoded) {
  const starts = [];
  let acc = 0;
  for (const f of decoded.frames) {
    starts.push(acc);
    acc += f.duration;
  }
  return { starts, total: acc };
}

function pickFrameAt(starts, time) {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= time) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

function roundDelayBoundaries(count, effDuration) {
  const bounds = [];
  for (let k = 0; k <= count; k += 1) bounds.push(Math.round((k * effDuration) / count / 10) * 10);
  return bounds;
}

function sampleSequence(decoded, count, durationMode) {
  const total = decoded.totalDurationMs;
  const long = total > MAX_DURATION;
  const effDuration = long ? MAX_DURATION : total;
  const speedStride = long && durationMode !== 'trim' ? total / effDuration : 1;
  const { starts } = timelineFor(decoded);
  const bounds = roundDelayBoundaries(count, effDuration);
  const picked = [];
  for (let k = 0; k < count; k += 1) {
    const sourceTime = ((k + 0.5) / count) * effDuration * speedStride;
    const idx = pickFrameAt(starts, Math.min(total - 1, Math.max(0, sourceTime)));
    let delay = bounds[k + 1] - bounds[k];
    if (delay < 20) delay = 20;
    if (picked.length && picked[picked.length - 1].frameIdx === idx) {
      picked[picked.length - 1].delay += delay;
    } else {
      picked.push({ frameIdx: idx, delay });
    }
  }
  return picked;
}

function buildSequence(decoded, count, durationMode) {
  const total = decoded.totalDurationMs;
  const long = total > MAX_DURATION;
  const timingUntouched = !long && decoded.frameCount <= MAX_FRAMES;
  if (timingUntouched && count === decoded.frameCount) {
    return decoded.frames.map((f, i) => ({ frameIdx: i, delay: f.duration }));
  }
  if (long && decoded.frameCount <= MAX_FRAMES && count === decoded.frameCount && durationMode !== 'trim') {
    const bounds = roundDelayBoundaries(count, MAX_DURATION);
    return decoded.frames.map((f, i) => {
      const delay = Math.max(20, bounds[i + 1] - bounds[i]);
      return { frameIdx: i, delay };
    });
  }
  return sampleSequence(decoded, count, durationMode);
}

function reduceCounts(start) {
  const set = new Set([start]);
  let n = start;
  while (n > 6) {
    n = Math.max(6, Math.round(n * 0.8));
    if (n < start) set.add(n);
    if (n === 6) break;
  }
  [6, 4, 3, 2].forEach((v) => {
    if (v < start) set.add(v);
  });
  return [...set].filter((v) => v >= 2 && v <= start).sort((a, b) => b - a);
}

function frameHasTransparency(rgba) {
  for (let i = 3; i < rgba.length; i += 4) {
    if (rgba[i] < 128) return true;
  }
  return false;
}

function encodeGif(frameList, maxColors, globalTransparent) {
  const gif = GIFEncoder();
  for (const frame of frameList) {
    let palette;
    let index;
    let transparent = false;
    if (globalTransparent) {
      palette = quantize(frame.rgba, maxColors, { format: 'rgba4444', oneBitAlpha: true });
      let ti = palette.findIndex((c) => c[3] === 0);
      if (ti > 0) {
        const [t] = palette.splice(ti, 1);
        palette.unshift(t);
      } else if (ti < 0) {
        if (palette.length >= maxColors) palette.pop();
        palette.unshift([0, 0, 0, 0]);
      }
      index = applyPalette(frame.rgba, palette, 'rgba4444');
      transparent = true;
    } else {
      palette = quantize(frame.rgba, maxColors, { format: 'rgb565' });
      index = applyPalette(frame.rgba, palette, 'rgb565');
    }
    gif.writeFrame(index, OUT, OUT, {
      palette,
      delay: frame.delay,
      repeat: 0,
      dispose: 2,
      transparent,
      transparentIndex: transparent ? 0 : 0,
    });
  }
  gif.finish();
  return gif.bytes();
}

async function rgbaToPng(rgba) {
  const canvas = new OffscreenCanvas(OUT, OUT);
  const cx = canvas.getContext('2d');
  const img = new ImageData(new Uint8ClampedArray(rgba.buffer.slice(0)), OUT, OUT);
  cx.putImageData(img, 0, 0);
  const blob = await canvas.convertToBlob({ type: 'image/png' });
  return new Uint8Array(await blob.arrayBuffer());
}

async function encodeStaticRgba(rgba) {
  return rgbaToPng(rgba);
}

function encodeStaticClipGif(rgba) {
  const transparent = frameHasTransparency(rgba);
  const frame = { rgba, delay: 100 };
  return encodeGif([frame, { rgba, delay: 100 }], 256, transparent);
}

function buildWarnings(decoded, meta, originalBytes, outputInfo, crop, durationMode) {
  const warnings = [];
  const { naturalWidth: w, naturalHeight: h, frameCount } = decoded;
  const nonSquare = w !== h;
  const small = Math.min(w, h) < OUT;
  const large = Math.max(w, h) > 1200;

  if (small) {
    warnings.push({
      code: 'LOW_RES',
      level: 'warn',
      message: `原图只有 ${w}×${h}，放大到 240×240 后细节可能发糊。`,
    });
  }
  if (large) {
    warnings.push({
      code: 'DOWNSCALED',
      level: 'info',
      message: `原图 ${w}×${h} 偏大，已自动缩放至 240×240。`,
    });
  }
  if (nonSquare && !small) {
    warnings.push({
      code: 'AUTO_CROP',
      level: 'info',
      message: `原图 ${w}×${h} 不是正方形，已自动居中裁成 1:1，可在「裁剪 / 缩放」里微调。`,
    });
  }

  if (outputInfo.isAnimated) {
    const srcDuration = decoded.totalDurationMs;
    if (srcDuration > MAX_DURATION) {
      warnings.push({
        code: 'DURATION_LIMIT',
        level: 'warn',
        message: durationMode === 'trim'
          ? `原动图 ${(srcDuration / 1000).toFixed(1)} 秒，已截取前 3 秒以符合微信动图规范。`
          : `原动图 ${(srcDuration / 1000).toFixed(1)} 秒，已整体加速到 3 秒内以符合微信动图规范。`,
      });
    }
    if (frameCount > MAX_FRAMES) {
      warnings.push({
        code: 'FRAME_LIMIT',
        level: 'warn',
        message: `原动图共 ${frameCount} 帧，超过 24 帧上限，已自动抽帧。`,
      });
    }
    if (originalBytes > MAX_BYTES || outputInfo.reducedForSize) {
      const bits = [];
      if (outputInfo.framesDropped) bits.push('抽帧');
      if (outputInfo.paletteUsed && outputInfo.paletteUsed < 256) bits.push(`减色到 ${outputInfo.paletteUsed} 色`);
      const action = bits.length ? bits.join('、') : '重新编码';
      const lead = originalBytes > MAX_BYTES
        ? `原动图 ${(originalBytes / 1024).toFixed(0)} KB，超过 500 KB 上限；`
        : `原动图重新编码后超过 500 KB；`;
      warnings.push({
        code: 'GIF_COMPRESSED',
        level: 'warn',
        message: `${lead}已自动${action}，导出 ${(outputInfo.bytes / 1024).toFixed(0)} KB。`,
      });
    }
    const fps = outputInfo.durationMs > 0 ? (outputInfo.frames * 1000) / outputInfo.durationMs : 0;
    if (outputInfo.frames >= 2 && fps < 5) {
      warnings.push({
        code: 'LOW_FPS',
        level: 'warn',
        message: `压进 500 KB 后只剩 ${outputInfo.frames} 帧（约 ${fps.toFixed(1)} 帧/秒），动作可能偏卡；可换成更短的片段再导入。`,
      });
    }
  } else if (meta.format === 'GIF' && frameCount === 1) {
    warnings.push({ code: 'STATIC_GIF', level: 'info', message: '这是只有 1 帧的静态 GIF，已转为 PNG 静态表情。' });
  } else if (meta.format === '动图 WebP' || meta.format === 'APNG') {
    warnings.push({ code: 'CONVERTED_ANIM', level: 'info', message: `已把 ${meta.format} 动图转为微信支持的 GIF 动图。` });
  }

  return warnings;
}

async function produce(id, cropInput, decoded, report) {
  const crop = {
    zoom: cropInput && Number.isFinite(Number(cropInput.zoom)) ? Number(cropInput.zoom) : 1,
    offsetX: cropInput && Number.isFinite(Number(cropInput.offsetX)) ? Number(cropInput.offsetX) : 0,
    offsetY: cropInput && Number.isFinite(Number(cropInput.offsetY)) ? Number(cropInput.offsetY) : 0,
    durationMode: cropInput && cropInput.durationMode === 'trim' ? 'trim' : 'speed',
  };
  const bounds = cropBounds(decoded, crop);
  const source = sources.get(id);
  const meta = source.meta;
  const rgbaCache = new Map();
  const getRgba = (frameIdx) => {
    if (!rgbaCache.has(frameIdx)) rgbaCache.set(frameIdx, renderCroppedRgba(decoded.frames[frameIdx].bitmap, bounds));
    return rgbaCache.get(frameIdx);
  };

  if (!decoded.animated) {
    report('optimize', 0.55);
    const rgba = getRgba(0);
    const bytes = await encodeStaticRgba(rgba);
    if (bytes.length > MAX_BYTES) {
      fail('PNG_TOO_LARGE', '无法压到 500 KB', '这张静态图编码后仍超过 500 KB，请换一张色彩简单些的图片。');
    }
    const poster = await rgbaToPng(rgba);
    const clip = encodeStaticClipGif(rgba);
    const outputInfo = {
      isAnimated: false,
      format: 'PNG',
      width: OUT,
      height: OUT,
      frames: 1,
      durationMs: 0,
      bytes: bytes.length,
      paletteUsed: 0,
      reducedForSize: false,
      framesDropped: false,
    };
    report('optimize', 1);
    return {
      bytes,
      poster,
      clip,
      crop,
      output: outputInfo,
      warnings: buildWarnings(decoded, meta, source.bytes.length, outputInfo, crop, crop.durationMode),
    };
  }

  const initialCount = Math.min(MAX_FRAMES, decoded.frameCount);
  const counts = reduceCounts(initialCount);
  let chosen = null;
  let attempts = 0;
  const totalAttempts = counts.length * PALETTE_STEPS.length;

  for (const count of counts) {
    const seq = buildSequence(decoded, count, crop.durationMode);
    const frameList = seq.map((s) => ({ rgba: getRgba(s.frameIdx), delay: s.delay }));
    const anyTransparent = frameList.some((f) => frameHasTransparency(f.rgba));
    for (const colors of PALETTE_STEPS) {
      attempts += 1;
      report('optimize', 0.55 + 0.35 * Math.min(1, attempts / Math.max(8, totalAttempts * 0.45)));
      const encoded = encodeGif(frameList, colors, anyTransparent);
      if (encoded.length <= MAX_BYTES) {
        chosen = {
          bytes: encoded,
          frames: frameList.length,
          durationMs: frameList.reduce((sum, f) => sum + f.delay, 0),
          paletteUsed: colors,
          countRequested: count,
          totalCount: count,
        };
        break;
      }
    }
    if (chosen) break;
  }

  if (!chosen) {
    fail('GIF_TOO_LARGE', '动图过大，无法压缩', '尝试抽帧和减色后仍无法压进 500 KB。请把动图裁短到 3 秒以内、减少画面噪点后重试。');
  }

  const bytes = chosen.bytes;
  const posterRgba = (() => {
    const seq = buildSequence(decoded, chosen.countRequested, crop.durationMode);
    return getRgba(seq[0].frameIdx);
  })();
  const poster = await rgbaToPng(posterRgba);

  const framesDropped = chosen.countRequested < initialCount;
  const sizeOptimized = framesDropped || chosen.paletteUsed < 256;
  const timingTouched = decoded.totalDurationMs > MAX_DURATION || decoded.frameCount > MAX_FRAMES;
  const outputInfo = {
    isAnimated: true,
    format: 'GIF',
    width: OUT,
    height: OUT,
    frames: chosen.frames,
    durationMs: chosen.durationMs,
    bytes: bytes.length,
    paletteUsed: chosen.paletteUsed,
    reducedForSize: sizeOptimized || source.bytes.length > MAX_BYTES,
    framesDropped,
    sourceFrameCount: decoded.frameCount,
    sourceDurationMs: decoded.totalDurationMs,
    sourceLimited: timingTouched,
  };

  report('optimize', 1);
  return {
    bytes,
    poster,
    clip: null,
    crop,
    output: outputInfo,
    warnings: buildWarnings(decoded, meta, source.bytes.length, outputInfo, crop, crop.durationMode),
  };
}

function sourceSummary(meta, byteLength, decoded, originalName) {
  return {
    format: meta.format,
    width: decoded ? decoded.naturalWidth : meta.width,
    height: decoded ? decoded.naturalHeight : meta.height,
    bytes: byteLength,
    frames: decoded ? decoded.frameCount : 1,
    durationMs: decoded ? decoded.totalDurationMs : 0,
    isAnimated: decoded ? decoded.animated : Boolean(meta.animatedHint),
    fileName: originalName,
  };
}

function postProgress(id, phase, value) {
  self.postMessage({ type: 'progress', id, phase, value: Math.max(0, Math.min(1, value)) });
}

function serializeError(err) {
  if (err instanceof StickerError) return { code: err.code, title: err.title, message: err.userMessage };
  return { code: 'INTERNAL', title: '处理失败', message: '处理这张图片时出现意外错误，请换一张图片重试。' };
}

self.onmessage = async (event) => {
  const msg = event.data;
  const { id, cmd } = msg;
  try {
    if (cmd === 'process') {
      const raw = msg.bytes instanceof ArrayBuffer ? msg.bytes : new Uint8Array(msg.bytes).buffer;
      const bytes = new Uint8Array(raw);
      const report = (phase, value) => postProgress(id, phase, value);
      postProgress(id, 'sniff', 0.03);
      const meta = sniffImage(bytes);
      checkSourceBounds(meta, bytes.length);
      const source = { bytes, meta, name: msg.name || '' };
      sources.set(id, source);
      const decoded = await decodeSource(id, source, report);
      decodedCache.set(id, decoded);
      while (decodedCache.size > CACHE_LIMIT) {
        const oldestId = decodedCache.keys().next().value;
        const old = decodedCache.get(oldestId);
        old.frames.forEach((f) => f.bitmap.close?.());
        decodedCache.delete(oldestId);
      }
      const result = await produce(id, null, decoded, report);
      const transfer = [result.bytes.buffer, result.poster.buffer];
      if (result.clip) transfer.push(result.clip.buffer);
      self.postMessage({
        type: 'result',
        id,
        bytes: result.bytes.buffer,
        poster: result.poster.buffer,
        clip: result.clip ? result.clip.buffer : null,
        crop: result.crop,
        output: result.output,
        warnings: result.warnings,
        source: sourceSummary(meta, bytes.length, decoded, source.name),
      }, transfer);
      return;
    }

    if (cmd === 'reprocess') {
      const report = (phase, value) => postProgress(id, phase, value);
      const decoded = await getDecoded(id, report);
      const result = await produce(id, msg.crop, decoded, report);
      const transfer = [result.bytes.buffer, result.poster.buffer];
      if (result.clip) transfer.push(result.clip.buffer);
      self.postMessage({
        type: 'result',
        id,
        reprocessed: true,
        bytes: result.bytes.buffer,
        poster: result.poster.buffer,
        clip: result.clip ? result.clip.buffer : null,
        crop: result.crop,
        output: result.output,
        warnings: result.warnings,
        source: sourceSummary(sources.get(id).meta, sources.get(id).bytes.length, decoded, sources.get(id).name),
      }, transfer);
      return;
    }

    if (cmd === 'remove') {
      sources.delete(id);
      const cached = decodedCache.get(id);
      if (cached) {
        cached.frames.forEach((f) => f.bitmap.close?.());
        decodedCache.delete(id);
      }
      return;
    }

    if (cmd === 'clear') {
      decodedCache.forEach((v) => v.frames.forEach((f) => f.bitmap.close?.()));
      decodedCache.clear();
      sources.clear();
      return;
    }
  } catch (err) {
    if (cmd === 'process') {
      sources.delete(id);
    }
    self.postMessage({ type: 'error', id, error: serializeError(err) });
  }
};
