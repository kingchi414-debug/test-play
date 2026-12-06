/**
 * Procedural Texture Generator for Ancient Temple 3D Maze
 * Creates detailed, seamless canvas textures for WebGL walls, floor, and ceiling.
 */

function createCanvas(size = 256) {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  return c;
}

// Deterministic pseudo-random helper for consistent grain
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function addStoneGrain(ctx, size, amount, seed) {
  const img = ctx.getImageData(0, 0, size, size);
  const data = img.data;
  const rand = mulberry32(seed);
  for (let i = 0; i < data.length; i += 4) {
    const n = (rand() - 0.5) * amount;
    data[i] = Math.max(0, Math.min(255, data[i] + n));
    data[i + 1] = Math.max(0, Math.min(255, data[i + 1] + n));
    data[i + 2] = Math.max(0, Math.min(255, data[i + 2] + n));
  }
  ctx.putImageData(img, 0, 0);
}

/**
 * Weathered limestone/sandstone ashlar masonry wall with subtle carved frieze trim
 */
export function createWallTextureCanvas(size = 256) {
  const canvas = createCanvas(size);
  const ctx = canvas.getContext('2d');
  const rand = mulberry32(104729);

  // Dark recessed mortar base
  ctx.fillStyle = '#382f27';
  ctx.fillRect(0, 0, size, size);

  const rows = 4;
  const rowH = size / rows;
  const mortar = 3;

  for (let r = 0; r < rows; r++) {
    const y = r * rowH;
    const cols = r % 2 === 0 ? 2 : 3;
    const colW = size / cols;
    const offset = r % 2 === 0 ? 0 : colW * 0.5;

    for (let c = -1; c <= cols; c++) {
      const x = c * colW + offset;
      const shade = 0.88 + rand() * 0.24;
      const warm = rand() * 14;
      const cr = Math.round((142 + warm) * shade);
      const cg = Math.round((122 + warm * 0.7) * shade);
      const cb = Math.round((96 + warm * 0.3) * shade);

      const bx = x + mortar;
      const by = y + mortar;
      const bw = colW - mortar * 2;
      const bh = rowH - mortar * 2;

      const grad = ctx.createLinearGradient(bx, by, bx, by + bh);
      grad.addColorStop(0, `rgb(${Math.min(255, cr + 14)}, ${Math.min(255, cg + 12)}, ${Math.min(255, cb + 8)})`);
      grad.addColorStop(0.55, `rgb(${cr}, ${cg}, ${cb})`);
      grad.addColorStop(1, `rgb(${Math.max(0, cr - 18)}, ${Math.max(0, cg - 16)}, ${Math.max(0, cb - 14)})`);

      ctx.fillStyle = grad;
      ctx.fillRect(bx, by, bw, bh);

      // Subtle top bevel highlight
      ctx.fillStyle = 'rgba(255, 240, 215, 0.14)';
      ctx.fillRect(bx, by, bw, 2);

      // Subtle bottom shadow
      ctx.fillStyle = 'rgba(20, 14, 10, 0.25)';
      ctx.fillRect(bx, by + bh - 2, bw, 2);
    }
  }

  // Carved horizontal temple frieze band near top & bottom
  ctx.fillStyle = 'rgba(42, 34, 26, 0.45)';
  ctx.fillRect(0, 14, size, 12);
  ctx.fillStyle = 'rgba(218, 178, 114, 0.28)';
  for (let x = 8; x < size; x += 24) {
    ctx.fillRect(x, 17, 14, 6);
  }

  // Subtle base plinth darkening (ambient occlusion near floor)
  const aoGrad = ctx.createLinearGradient(0, size * 0.76, 0, size);
  aoGrad.addColorStop(0, 'rgba(18, 14, 10, 0)');
  aoGrad.addColorStop(1, 'rgba(18, 14, 10, 0.48)');
  ctx.fillStyle = aoGrad;
  ctx.fillRect(0, size * 0.76, size, size * 0.24);

  // Subtle top darkening (near ceiling)
  const topGrad = ctx.createLinearGradient(0, 0, 0, size * 0.14);
  topGrad.addColorStop(0, 'rgba(18, 14, 10, 0.36)');
  topGrad.addColorStop(1, 'rgba(18, 14, 10, 0)');
  ctx.fillStyle = topGrad;
  ctx.fillRect(0, 0, size, size * 0.14);

  addStoneGrain(ctx, size, 24, 4242);
  return canvas;
}

/**
 * Patterned temple slate floor tiles
 */
export function createFloorTextureCanvas(size = 256) {
  const canvas = createCanvas(size);
  const ctx = canvas.getContext('2d');
  const rand = mulberry32(99173);

  ctx.fillStyle = '#25201b';
  ctx.fillRect(0, 0, size, size);

  const tiles = 2;
  const tileW = size / tiles;
  const gap = 4;

  for (let ty = 0; ty < tiles; ty++) {
    for (let tx = 0; tx < tiles; tx++) {
      const x = tx * tileW + gap;
      const y = ty * tileW + gap;
      const w = tileW - gap * 2;
      const shade = 0.9 + rand() * 0.18;
      const r = Math.round(78 * shade);
      const g = Math.round(70 * shade);
      const b = Math.round(62 * shade);

      ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
      ctx.fillRect(x, y, w, w);

      // Inner decorative border
      ctx.strokeStyle = 'rgba(216, 166, 87, 0.14)';
      ctx.lineWidth = 2;
      ctx.strokeRect(x + 8, y + 8, w - 16, w - 16);

      // Subtle bevel
      ctx.strokeStyle = 'rgba(255, 240, 220, 0.08)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x, y + w);
      ctx.lineTo(x, y);
      ctx.lineTo(x + w, y);
      ctx.stroke();
    }
  }

  addStoneGrain(ctx, size, 20, 7771);
  return canvas;
}

/**
 * Dark coffered stone ceiling texture
 */
export function createCeilingTextureCanvas(size = 256) {
  const canvas = createCanvas(size);
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#2a241e';
  ctx.fillRect(0, 0, size, size);

  // Coffered stone beam frame
  ctx.fillStyle = '#3c342c';
  ctx.fillRect(0, 0, size, 18);
  ctx.fillRect(0, size - 18, size, 18);
  ctx.fillRect(0, 0, 18, size);
  ctx.fillRect(size - 18, 0, 18, size);

  // Recessed center panel
  ctx.fillStyle = '#221d18';
  ctx.fillRect(24, 24, size - 48, size - 48);

  // Subtle gold inlay corners
  ctx.strokeStyle = 'rgba(216, 166, 87, 0.16)';
  ctx.lineWidth = 2;
  ctx.strokeRect(32, 32, size - 64, size - 64);

  addStoneGrain(ctx, size, 18, 31337);
  return canvas;
}
