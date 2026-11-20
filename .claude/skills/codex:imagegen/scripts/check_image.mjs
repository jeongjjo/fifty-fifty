#!/usr/bin/env node
// 생성된 이미지 검증: 존재/크기/알파 채널/실제 투명도/내용 bbox를 JSON으로 출력.
// 외부 의존성 없음(PNG는 zlib로 직접 디코드, 그 외 포맷은 macOS sips로 크기만).
// 사용: node check_image.mjs <file> [--expect-transparent]
import fs from 'node:fs';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';

const file = process.argv[2];
const expectTransparent = process.argv.includes('--expect-transparent');
const out = { file, exists: false };
const done = (code = 0) => { console.log(JSON.stringify(out, null, 2)); process.exit(code); };

if (!file) { out.error = 'usage: check_image.mjs <file> [--expect-transparent]'; done(2); }
if (!fs.existsSync(file)) { out.error = 'file not found'; done(1); }
out.exists = true;
const buf = fs.readFileSync(file);
out.bytes = buf.length;

if (buf.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') {
  out.format = 'non-png';
  try {
    const s = execFileSync('sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', '-g', 'hasAlpha', '-g', 'format', file], { encoding: 'utf8' });
    const g = k => (s.match(new RegExp(k + ':\\s*(\\S+)')) || [])[1];
    out.format = g('format') || out.format;
    out.width = +g('pixelWidth'); out.height = +g('pixelHeight');
    out.hasAlphaChannel = g('hasAlpha') === 'yes';
  } catch (e) { out.error = 'sips failed: ' + e.message; }
  out.pixelStats = 'skipped (PNG만 픽셀 분석)';
  out.warnings = [];
  // 알파 채널 "유무"만으로는 실제 투명한지 알 수 없음(전부 불투명한 알파도 있음) → 투명 요구 시 PNG만 통과
  if (expectTransparent) out.warnings.push(`PNG 아님(${out.format}): 투명도를 픽셀 단위로 검증할 수 없어 실패 처리`);
  if (/\.png$/i.test(file)) out.warnings.push('확장자는 .png인데 실제 형식이 PNG가 아님');
  out.transparentOk = expectTransparent ? false : undefined;
  out.usable = !!out.width && out.warnings.length === 0;
  done(out.usable ? 0 : 1);
}

out.format = 'png';
let pos = 8, ihdr = null, trns = null, sawIEND = false, truncated = false;
const idat = [];
while (pos + 8 <= buf.length) {
  const len = buf.readUInt32BE(pos);
  const type = buf.toString('ascii', pos + 4, pos + 8);
  if (pos + 12 + len > buf.length) { truncated = true; break; } // 청크가 파일 끝을 넘음 = 잘린 파일
  const data = buf.subarray(pos + 8, pos + 8 + len);
  pos += 12 + len;
  if (type === 'IHDR') ihdr = { w: data.readUInt32BE(0), h: data.readUInt32BE(4), depth: data[8], ct: data[9], interlace: data[12] };
  else if (type === 'IDAT') idat.push(data);
  else if (type === 'tRNS') trns = data;
  else if (type === 'IEND') { sawIEND = true; break; }
}
if (!ihdr) { out.error = 'IHDR missing (broken PNG)'; done(1); }
const CH = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[ihdr.ct];
out.width = ihdr.w; out.height = ihdr.h;
out.colorType = { 0: 'gray', 2: 'rgb', 3: 'palette', 4: 'gray+alpha', 6: 'rgba' }[ihdr.ct];
out.bitDepth = ihdr.depth;
out.hasAlphaChannel = ihdr.ct === 4 || ihdr.ct === 6 || !!trns;

const verdict = () => {
  const p = out.pixelStats;
  if (typeof p !== 'object') { out.transparentOk = expectTransparent ? null : undefined; }
  else {
    // 투명 배경 판정: 테두리 대부분이 투명 + 내용이 실제로 존재
    out.transparentOk = out.hasAlphaChannel && p.borderTransparentRatio >= 0.9 && p.opaqueRatio > 0.02;
  }
  const warn = [];
  if (expectTransparent && !out.hasAlphaChannel) warn.push('알파 채널 없음: 배경이 불투명(체커보드를 그려넣었거나 단색 배경일 수 있음)');
  if (expectTransparent && out.hasAlphaChannel && out.transparentOk === false) warn.push('알파는 있지만 테두리가 투명하지 않음: 배경 제거 실패 가능');
  if (typeof p === 'object' && p.contentBBox && (p.contentBBox.x === 0 || p.contentBBox.y === 0 || p.contentBBox.x + p.contentBBox.w === out.width || p.contentBBox.y + p.contentBBox.h === out.height)) warn.push('내용이 가장자리에 닿음: 잘림 가능');
  if (typeof p === 'object' && p.partialRatio > 0.15) warn.push('반투명 픽셀 비율 높음: 후광/그림자 섞였을 수 있음');
  out.warnings = warn;
  out.usable = out.width > 0 && (!expectTransparent || out.transparentOk === true);
  done(out.usable ? 0 : 1);
};

// 디코드 가능 여부는 알파 분석과 무관하게 항상 확인 (잘린 PNG가 IHDR만으로 통과하던 문제)
let raw;
const broken = m => { out.error = m; out.usable = false; done(1); };
if (truncated || !sawIEND) broken('PNG가 잘림 (청크가 파일 끝을 넘거나 IEND 없음)');
if (!idat.length) broken('IDAT 없음 (픽셀 데이터 없음)');
try { raw = zlib.inflateSync(Buffer.concat(idat)); } catch (e) { broken('IDAT inflate failed: ' + e.message); }
if (!ihdr.interlace) {
  const need = ihdr.h * (Math.ceil(ihdr.w * CH * ihdr.depth / 8) + 1);
  if (raw.length < need) broken(`픽셀 데이터 부족 (${raw.length} < ${need} bytes)`);
}

const alphaAware = ihdr.ct === 4 || ihdr.ct === 6;
if (ihdr.interlace || !(ihdr.depth === 8 || ihdr.depth === 16) || !alphaAware) {
  out.pixelStats = alphaAware ? 'skipped (interlace/비표준 bit depth)' : 'n/a (알파 채널 없음)';
  verdict();
}

const bpp = CH * (ihdr.depth / 8), stride = ihdr.w * bpp;
const px = Buffer.alloc(stride * ihdr.h);
for (let y = 0; y < ihdr.h; y++) {
  const ft = raw[y * (stride + 1)];
  const src = y * (stride + 1) + 1, dst = y * stride;
  for (let x = 0; x < stride; x++) {
    const a = x >= bpp ? px[dst + x - bpp] : 0;
    const b = y > 0 ? px[dst - stride + x] : 0;
    const c = x >= bpp && y > 0 ? px[dst - stride + x - bpp] : 0;
    let v = raw[src + x];
    if (ft === 1) v += a;
    else if (ft === 2) v += b;
    else if (ft === 3) v += (a + b) >> 1;
    else if (ft === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
    px[dst + x] = v & 255;
  }
}
const aOff = (CH - 1) * (ihdr.depth / 8); // 16bit는 상위 바이트
const alpha = (x, y) => px[y * stride + x * bpp + aOff];
let t = 0, o = 0, part = 0, bt = 0, bn = 0, minX = 1e9, minY = 1e9, maxX = -1, maxY = -1;
for (let y = 0; y < ihdr.h; y++) for (let x = 0; x < ihdr.w; x++) {
  const a = alpha(x, y);
  if (a <= 8) t++; else { if (a >= 247) o++; else part++; if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
  if (x === 0 || y === 0 || x === ihdr.w - 1 || y === ihdr.h - 1) { bn++; if (a <= 8) bt++; }
}
const N = ihdr.w * ihdr.h, r = v => +v.toFixed(4);
out.pixelStats = {
  transparentRatio: r(t / N), opaqueRatio: r(o / N), partialRatio: r(part / N),
  borderTransparentRatio: r(bt / bn),
  cornerAlpha: [alpha(0, 0), alpha(ihdr.w - 1, 0), alpha(0, ihdr.h - 1), alpha(ihdr.w - 1, ihdr.h - 1)],
  // 실제 그려진 영역. 게임 판정 다각형과 맞출 때 기준으로 사용
  contentBBox: maxX < 0 ? null : { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 },
};
verdict();
