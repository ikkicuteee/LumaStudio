"use strict";
const clamp = (v, l, h) => Math.min(h, Math.max(l, v));
function surface(w, h) {
  return new OffscreenCanvas(w, h);
}
function mixHue(d, i, bands, amount) {
  const r = d[i] / 255,
    g = d[i + 1] / 255,
    b = d[i + 2] / 255;
  const hi = Math.max(r, g, b),
    lo = Math.min(r, g, b),
    delta = hi - lo;
  if (delta < 0.001) return;
  const hue =
    ((hi === r
      ? (g - b) / delta
      : hi === g
        ? (b - r) / delta + 2
        : (r - g) / delta + 4) *
      60 +
      360) %
    360;
  let h = hue,
    l = (hi + lo) / 2,
    s = delta / (1 - Math.abs(2 * l - 1));
  for (const [center, setting] of bands) {
    const diff = Math.abs(hue - center),
      weight = Math.max(0, 1 - Math.min(diff, 360 - diff) / 45) * amount;
    h += weight * setting.h;
    s += (weight * setting.s) / 100;
    l += (weight * setting.l) / 100;
  }
  l = clamp(l, 0, 1);
  s = clamp(s, 0, 1);
  for (let j = 0; j < 3; j++) {
    const k = ([0, 8, 4][j] + (h + 720) / 30) % 12;
    d[i + j] =
      255 * (l - s * Math.min(l, 1 - l) * clamp(Math.min(k - 3, 9 - k), -1, 1));
  }
}
// Fit local alpha against luminance on the inference grid. Interpolating
// the coefficients at output resolution keeps real edges without block steps.
function guidedMask(o, w, h) {
  const { crop, dw, dh, guide } = o.maskGeometry;
  const bytes = atob(o.mask),
    n = 256,
    count = n * n;
  const alpha = new Float32Array(count),
    gray = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    alpha[i] = bytes.charCodeAt(i);
    gray[i] = (guide[4 * i] + 2 * guide[4 * i + 1] + guide[4 * i + 2]) / 4;
  }
  const slope = new Float32Array(count),
    bias = new Float32Array(count);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      let l = 0,
        a = 0,
        ll = 0,
        la = 0,
        k = 0;
      for (let v = Math.max(0, y - 1); v <= Math.min(255, y + 1); v++)
        for (let u = Math.max(0, x - 1); u <= Math.min(255, x + 1); u++) {
          const p = v * n + u;
          l += gray[p];
          a += alpha[p];
          ll += gray[p] * gray[p];
          la += gray[p] * alpha[p];
          k++;
        }
      const i = y * n + x;
      slope[i] = clamp(
        (la - (l * a) / k) / (ll - (l * l) / k + 225 * k),
        -2,
        2,
      );
      bias[i] = a / k - (slope[i] * l) / k;
    }
  if (o.feather) {
    const src = surface(n, n).getContext("2d"),
      dst = surface(n, n).getContext("2d");
    const data = src.createImageData(n, n);
    for (let i = 0; i < count; i++) data.data[4 * i + 3] = alpha[i];
    src.putImageData(data, 0, 0);
    dst.filter = "blur(" + o.feather + "px)";
    dst.drawImage(src.canvas, 0, 0);
    const blurred = dst.getImageData(0, 0, n, n).data;
    for (let i = 0; i < count; i++) alpha[i] = blurred[i * 4 + 3];
  }
  const sx = (o.skewX || 0) / 100,
    sy = (o.skewY || 0) / 100,
    det = 1 - sx * sy;
  function sample(buf, i, x, y) {
    return (
      (1 - y) * ((1 - x) * buf[i] + x * buf[i + 1]) +
      y * ((1 - x) * buf[i + n] + x * buf[i + n + 1])
    );
  }
  return (x, y, lum) => {
    const dx = x + 0.5 - w / 2,
      dy = y + 0.5 - h / 2;
    const u = clamp(
      256 * (crop[0] + (0.5 + (dx - sx * dy) / det / dw) * crop[2]) - 0.5,
      0,
      254.99999,
    );
    const v = clamp(
      256 * (crop[1] + (0.5 + (dy - sy * dx) / det / dh) * crop[3]) - 0.5,
      0,
      254.99999,
    );
    const i = (v | 0) * n + (u | 0),
      fx = u % 1,
      fy = v % 1;
    const base = sample(alpha, i, fx, fy);
    if (o.feather || base === 0 || base === 255) return base;
    const edge = sample(slope, i, fx, fy) * lum + sample(bias, i, fx, fy);
    return 0.35 * base + 0.65 * clamp(edge, 0, 255);
  };
}
function adjust(data, o, w, h) {
  const d = data.data;
  const bands = Object.entries(o.hsl || {});
  const lift = (o.brightness || 0) * 1.6,
    exposure = 2 ** (o.exposure || 0),
    contrast = 1 + (o.contrast || 0) / 100;
  const temp = o.temperature || 0,
    tint = o.tint || 0,
    grain = o.grain || 0;
  const mask = o.mask ? guidedMask(o, w, h) : null;
  const raw =
    o.sharp ||
    o.noise ||
    o.clarity ||
    o.texture ||
    o.lens ||
    o.fringe ||
    o.perspectiveX ||
    o.perspectiveY
      ? d.slice()
      : null;
  let strokes;
  if (o.region === "Brush" && o.selection) {
    const m = surface(w, h).getContext("2d");
    m.lineCap = "round";
    m.lineJoin = "round";
    for (const path of o.selection) {
      m.lineWidth = path.width * Math.min(w, h);
      m.beginPath();
      for (const [u, v] of path.points) m.lineTo(u * w, v * h);
      m.stroke();
    }
    strokes = m.getImageData(0, 0, w, h).data;
  }
  const lut = [0, 1, 2].map((j) => {
    const values = [0, ...(o.rgb?.[j] || [64, 128, 192]), 255];
    return Array.from({ length: 256 }, (_, x) => {
      const i = Math.floor(x / 64);
      return (
        values[i] +
        ((values[i + 1] - values[i]) * (x - i * 64)) / (i === 3 ? 63 : 64)
      );
    });
  });
  let softened;
  if (o.blur || o.bloom) {
    const smooth = surface(w, h).getContext("2d");
    smooth.filter = "blur(" + ((o.blur || 8) * Math.min(w, h)) / 1000 + "px)";
    const source = surface(w, h);
    source.getContext("2d").putImageData(data, 0, 0);
    smooth.drawImage(source, 0, 0);
    softened = smooth.getImageData(0, 0, w, h).data;
  }
  for (let i = 0; i < d.length; i += 4) {
    const x = ((i / 4) % w) / w,
      y = Math.floor(i / 4 / w) / h;
    const lum = (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) / 255;
    const light =
      (o.shadows || 0) * (1 - lum) ** 2 +
      (o.highlights || 0) * lum ** 2 +
      (o.blacks || 0) * (1 - lum) ** 5 +
      (o.whites || 0) * lum ** 5;
    const dist = Math.hypot(x - 0.5, y - 0.5) * 1.414;
    let mix = 1;
    if (o.region === "Brush") mix = strokes ? strokes[i + 3] / 255 : 0;
    if (o.region === "Color") {
      const color = parseInt((o.range || "#ff0000").slice(1), 16);
      mix = clamp(
        1 -
          Math.hypot(
            d[i] - (color >> 16),
            d[i + 1] - ((color >> 8) & 255),
            d[i + 2] - (color & 255),
          ) /
            (o.tolerance || 120),
        0,
        1,
      );
    }
    if (o.region === "Radial") mix = clamp(1.4 - 2 * dist, 0, 1);
    if (o.region === "Linear") mix = y;
    if (o.region === "Shadows") mix = 1 - lum;
    if (o.region === "Highlights") mix = lum;
    if (o.region === "Skin tones") mix = clamp((d[i] - d[i + 2]) / 60, 0, 1);
    const sat =
      1 +
      (o.saturation || 0) / 100 +
      ((o.vibrance || 0) / 100) * (1 - Math.abs(lum - 0.5) * 2);
    const noise = grain * ((Math.sin(i * 78.23) * 4321) % 1) * 0.5;
    const sharpen = ((o.sharp || 0) - (o.noise || 0)) / 100;
    const edge =
      raw && i >= 4 * w && i + 4 * w < d.length && x > 0 && x < 1 - 1 / w;
    const reds = o.red || 0,
      greens = o.green || 0,
      blues = o.blue || 0;
    for (let j = 0; j < 3; j++) {
      let k = i + j,
        v = o.blur ? softened[k] : d[k];
      if (o.bloom) v += (Math.max(0, softened[k] - 135) * o.bloom) / 100;
      if (o.lens || o.fringe || o.perspectiveX || o.perspectiveY) {
        const factor =
          (1 +
            dist *
              dist *
              ((o.lens || 0) / 100 + ((j - 1) * (o.fringe || 0)) / 1000)) /
          (1 +
            ((x - 0.5) * (o.perspectiveX || 0)) / 100 +
            ((y - 0.5) * (o.perspectiveY || 0)) / 100);
        const u = clamp(Math.round(((x - 0.5) * factor + 0.5) * w), 0, w - 1);
        const t = clamp(Math.round(((y - 0.5) * factor + 0.5) * h), 0, h - 1);
        v = raw[(t * w + u) * 4 + j];
      }
      if (o.clarity || o.texture) {
        const step = o.clarity ? Math.max(1, Math.round(w / 80)) : 2;
        const local =
          raw[clamp(i - 4 * step, 0, d.length - 4) + j] +
          raw[clamp(i + 4 * step, 0, d.length - 4) + j];
        v += ((v - local / 2) * ((o.clarity || 0) + (o.texture || 0))) / 120;
      }
      if (edge)
        v +=
          sharpen *
          (v - (raw[k - 4] + raw[k + 4] + raw[k - w * 4] + raw[k + w * 4]) / 4);
      v = (lum * 255 + (v - lum * 255) * sat) * exposure;
      v = (v - 128) * contrast + 128 + lift + light + noise;
      v += j === 0 ? temp + reds : j === 1 ? greens - tint : blues - temp;
      v += (o.curve || 0) * Math.sin((v / 255) * Math.PI);
      v += ((o.dehaze || 0) * (v - 155)) / 160;
      if (o.rgb) v = lut[j][clamp(Math.round(v), 0, 255)];
      if (j === 1 && mask)
        v -= Math.max(0, v - Math.max(d[i], d[i + 2])) * (o.spill || 0);
      d[k] += mix * (v * (1 - ((o.vignette || 0) / 100) * dist * dist) - d[k]);
    }
    if (o.hsl) mixHue(d, i, bands, mix);
    if (mask) {
      let alpha = mask((i / 4) % w, Math.floor(i / 4 / w), lum * 255);
      alpha = clamp((alpha - 128) * 1.2 + 128 + (o.edge || 0) * 13, 0, 255);
      d[i + 3] *= (o.invert ? 255 - alpha : alpha) / 255;
    }
  }
  return data;
}

self.onmessage = (event) => {
  const { data, settings, id } = event.data;
  try {
    const result = adjust(data, settings, data.width, data.height);
    postMessage({ result, id }, [result.data.buffer]);
  } catch (e) {
    postMessage({ error: e.message, id });
  }
};
