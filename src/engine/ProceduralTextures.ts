import * as THREE from 'three';

const cache = new Map<string, THREE.CanvasTexture>();

function makeTex(key: string, size: number, draw: (ctx: CanvasRenderingContext2D, s: number) => void, repeatX = 1, repeatY = 1): THREE.CanvasTexture {
  const existing = cache.get(key);
  if (existing) return existing;

  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  draw(ctx, size);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  if (repeatX !== 1 || repeatY !== 1) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
  }
  cache.set(key, tex);
  return tex;
}

export function getAsphaltTexture(repeatX = 1, repeatY = 1): THREE.CanvasTexture {
  const tex = makeTex('asphalt_base', 256, (ctx, s) => {
    ctx.fillStyle = '#343c47';
    ctx.fillRect(0, 0, s, s);
    // Grano de asfalto costeño
    for (let i = 0; i < 1600; i++) {
      const x = (i * 73) % s;
      const y = (i * 137) % s;
      const v = 42 + ((i * 29) % 28);
      ctx.fillStyle = `rgb(${v},${v + 4},${v + 9})`;
      ctx.fillRect(x, y, 2, 2);
    }
    // Grietas sutiles
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.45)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(20, 40);
    ctx.lineTo(75, 85);
    ctx.lineTo(130, 70);
    ctx.moveTo(170, 180);
    ctx.lineTo(225, 230);
    ctx.stroke();
  });
  const clone = tex.clone();
  clone.needsUpdate = true;
  clone.wrapS = THREE.RepeatWrapping;
  clone.wrapT = THREE.RepeatWrapping;
  clone.repeat.set(repeatX, repeatY);
  return clone;
}

export function getSidewalkTexture(repeatX = 24, repeatY = 24): THREE.CanvasTexture {
  return makeTex(
    `sidewalk_${repeatX}_${repeatY}`,
    128,
    (ctx, s) => {
      ctx.fillStyle = '#a3aab3';
      ctx.fillRect(0, 0, s, s);
      ctx.strokeStyle = '#7e8792';
      ctx.lineWidth = 2;
      ctx.strokeRect(1, 1, s - 2, s - 2);
      ctx.beginPath();
      ctx.moveTo(s / 2, 0);
      ctx.lineTo(s / 2, s);
      ctx.moveTo(0, s / 2);
      ctx.lineTo(s, s / 2);
      ctx.stroke();
      for (let i = 0; i < 180; i++) {
        ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.08)';
        ctx.fillRect((i * 47) % s, (i * 83) % s, 3, 3);
      }
    },
    repeatX,
    repeatY,
  );
}

export function getHouseWallTexture(hexColor: string, isBlock = false): THREE.CanvasTexture {
  return makeTex(`wall_${hexColor}_${isBlock ? 'blk' : 'stucco'}`, 256, (ctx, s) => {
    ctx.fillStyle = hexColor;
    ctx.fillRect(0, 0, s, s);

    if (isBlock) {
      // Bloques de cemento vistos clásicos del Suburbio
      ctx.strokeStyle = 'rgba(51, 65, 85, 0.38)';
      ctx.lineWidth = 2;
      for (let y = 0; y < s; y += 24) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(s, y);
        ctx.stroke();
        const offset = (y / 24) % 2 === 0 ? 0 : 28;
        for (let x = offset; x < s; x += 56) {
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x, y + 24);
          ctx.stroke();
        }
      }
    } else {
      // Estuco costeño con zócalo inferior más oscuro y leve humedad tropical
      ctx.fillStyle = 'rgba(15, 23, 42, 0.14)';
      ctx.fillRect(0, s - 46, s, 46);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
      ctx.fillRect(0, s - 49, s, 4);
      for (let i = 0; i < 650; i++) {
        ctx.fillStyle = i % 2 === 0 ? 'rgba(0,0,0,0.04)' : 'rgba(255,255,255,0.05)';
        ctx.fillRect((i * 61) % s, (i * 97) % s, 3, 3);
      }
    }
  });
}

export function getZincRoofTexture(): THREE.CanvasTexture {
  return makeTex('zinc_roof', 128, (ctx, s) => {
    ctx.fillStyle = '#9aa5b1';
    ctx.fillRect(0, 0, s, s);
    for (let x = 0; x < s; x += 8) {
      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(x, 0, 3, s);
      ctx.fillStyle = '#64748b';
      ctx.fillRect(x + 4, 0, 2, s);
    }
    // Parches sutiles de óxido tropical costeño
    ctx.fillStyle = 'rgba(146, 64, 14, 0.28)';
    ctx.fillRect(14, 10, 34, 48);
    ctx.fillRect(72, 62, 42, 52);
  }, 2, 2);
}

export function getWindowGrilleTexture(): THREE.CanvasTexture {
  return makeTex('window_grille', 128, (ctx, s) => {
    // Vidrio con reflejo cielo
    const grad = ctx.createLinearGradient(0, 0, s, s);
    grad.addColorStop(0, '#1e3a5f');
    grad.addColorStop(0.5, '#0f172a');
    grad.addColorStop(1, '#334155');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, s, s);

    // Marco + rejas metálicas de seguridad típicas de Guayaquil
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, s - 6, s - 6);
    ctx.lineWidth = 3;
    for (let x = 22; x < s; x += 22) {
      ctx.beginPath();
      ctx.moveTo(x, 4);
      ctx.lineTo(x, s - 4);
      ctx.stroke();
    }
    for (let y = 32; y < s; y += 32) {
      ctx.beginPath();
      ctx.moveTo(4, y);
      ctx.lineTo(s - 4, y);
      ctx.stroke();
    }
  });
}

export function getShopShutterTexture(): THREE.CanvasTexture {
  return makeTex('shop_shutter', 128, (ctx, s) => {
    ctx.fillStyle = '#475569';
    ctx.fillRect(0, 0, s, s);
    for (let y = 0; y < s; y += 10) {
      ctx.fillStyle = '#64748b';
      ctx.fillRect(0, y, s, 4);
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(0, y + 7, s, 2);
    }
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, s - 6, s - 6);
  });
}

export function getEsteroWaterTexture(): THREE.CanvasTexture {
  return makeTex(
    'estero_water',
    256,
    (ctx, s) => {
      const grad = ctx.createLinearGradient(0, 0, s, s);
      grad.addColorStop(0, '#0f5c6e');
      grad.addColorStop(0.5, '#137a84');
      grad.addColorStop(1, '#0b4a59');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, s, s);
      ctx.strokeStyle = 'rgba(186, 230, 253, 0.25)';
      ctx.lineWidth = 2;
      for (let y = 12; y < s; y += 22) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.quadraticCurveTo(s * 0.25, y - 6, s * 0.5, y);
        ctx.quadraticCurveTo(s * 0.75, y + 6, s, y);
        ctx.stroke();
      }
    },
    3,
    12,
  );
}

export function getCourtTexture(): THREE.CanvasTexture {
  return makeTex('barrio_court', 256, (ctx, s) => {
    ctx.fillStyle = '#0369a1';
    ctx.fillRect(0, 0, s, s);
    ctx.fillStyle = '#0284c7';
    ctx.fillRect(14, 14, s - 28, s - 28);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 5;
    ctx.strokeRect(14, 14, s - 28, s - 28);
    // Línea media y círculo central
    ctx.beginPath();
    ctx.moveTo(s / 2, 14);
    ctx.lineTo(s / 2, s - 14);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(s / 2, s / 2, 34, 0, Math.PI * 2);
    ctx.stroke();
    // Áreas de arco
    ctx.strokeRect(14, s / 2 - 42, 34, 84);
    ctx.strokeRect(s - 48, s / 2 - 42, 34, 84);
  });
}

export function makeSignTexture(
  text: string,
  bg = '#1d4ed8',
  fg = '#ffffff',
  border = '#ffffff',
): THREE.CanvasTexture {
  const key = `sign_wide_${text}_${bg}_${fg}`;
  const existing = cache.get(key);
  if (existing) return existing;

  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = border;
  ctx.lineWidth = 10;
  ctx.strokeRect(8, 8, 496, 112);
  ctx.fillStyle = fg;
  ctx.font = 'bold 54px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 256, 66);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  cache.set(key, tex);
  return tex;
}

export function getAwningTexture(colorA = '#dc2626', colorB = '#f8fafc'): THREE.CanvasTexture {
  return makeTex(`awning_${colorA}_${colorB}`, 128, (ctx, s) => {
    const stripes = 8;
    const w = s / stripes;
    for (let i = 0; i < stripes; i++) {
      ctx.fillStyle = i % 2 === 0 ? colorA : colorB;
      ctx.fillRect(i * w, 0, w + 1, s);
    }
    ctx.fillStyle = 'rgba(0,0,0,0.16)';
    ctx.fillRect(0, s - 14, s, 14);
  });
}

export function getAlleyConcreteTexture(repeatX = 2, repeatY = 10): THREE.CanvasTexture {
  const tex = makeTex('alley_concrete_base', 128, (ctx, s) => {
    ctx.fillStyle = '#9aa3ae';
    ctx.fillRect(0, 0, s, s);
    // Losas angostas de callejón peatonal + canaleta central de lluvia
    ctx.strokeStyle = '#6f7985';
    ctx.lineWidth = 2;
    for (let y = 0; y < s; y += 32) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(s, y);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(30, 41, 59, 0.22)';
    ctx.fillRect(s * 0.45, 0, s * 0.1, s);
    for (let i = 0; i < 240; i++) {
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.07)' : 'rgba(15,23,42,0.09)';
      ctx.fillRect((i * 53) % s, (i * 79) % s, 2, 2);
    }
  });
  const clone = tex.clone();
  clone.needsUpdate = true;
  clone.wrapS = THREE.RepeatWrapping;
  clone.wrapT = THREE.RepeatWrapping;
  clone.repeat.set(repeatX, repeatY);
  return clone;
}

export function getSkyGradientTexture(): THREE.CanvasTexture {
  const key = 'guayaquil_sky_grad_v2';
  const existing = cache.get(key);
  if (existing) return existing;

  const c = document.createElement('canvas');
  c.width = 32;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0.0, '#1d5e9c');   // cenit azul tropical nítido
  grad.addColorStop(0.28, '#4a96cf');  // cielo costero limpio
  grad.addColorStop(0.45, '#8ec1e0');  // bruma marina suave
  grad.addColorStop(0.50, '#a8cee6');  // horizonte exacto integrado con la niebla (0x9bc4df)
  grad.addColorStop(0.55, '#d8c9b5');  // calidez urbana sutil bajo el horizonte
  grad.addColorStop(1.0, '#64748b');   // nadir
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 32, 256);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  cache.set(key, tex);
  return tex;
}
