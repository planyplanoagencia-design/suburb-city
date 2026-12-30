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
  const tex = makeTex('asphalt_gye_v2', 256, (ctx, s) => {
    // Asfalto gris medio lavado por el sol de Guayaquil (como Street View de Genaro Cucalón y Chambers)
    ctx.fillStyle = '#626870';
    ctx.fillRect(0, 0, s, s);
    // Variación tonal sutil y grano mineral
    for (let i = 0; i < 2200; i++) {
      const x = (i * 73) % s;
      const y = (i * 137) % s;
      const v = 82 + ((i * 29) % 34);
      ctx.fillStyle = `rgb(${v},${v + 2},${v + 4})`;
      ctx.fillRect(x, y, 2, 2);
    }
    // Parche de asfalto más oscuro + polvo leve en bordes
    ctx.fillStyle = 'rgba(42, 47, 54, 0.24)';
    ctx.fillRect(28, 96, 84, 62);
    ctx.fillStyle = 'rgba(180, 174, 162, 0.16)';
    ctx.fillRect(0, 0, 18, s);
    ctx.fillRect(s - 18, 0, 18, s);
    // Grietas finas reales
    ctx.strokeStyle = 'rgba(30, 35, 42, 0.42)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(22, 38);
    ctx.lineTo(80, 88);
    ctx.lineTo(138, 72);
    ctx.moveTo(164, 176);
    ctx.lineTo(226, 224);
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
    `sidewalk_gye_v2_${repeatX}_${repeatY}`,
    128,
    (ctx, s) => {
      // Acera de hormigón cálido desgastado de Guayaquil
      ctx.fillStyle = '#b6b3aa';
      ctx.fillRect(0, 0, s, s);
      ctx.strokeStyle = '#8b8a84';
      ctx.lineWidth = 2;
      ctx.strokeRect(1, 1, s - 2, s - 2);
      ctx.beginPath();
      ctx.moveTo(s / 2, 0);
      ctx.lineTo(s / 2, s);
      ctx.moveTo(0, s / 2);
      ctx.lineTo(s, s / 2);
      ctx.stroke();
      for (let i = 0; i < 220; i++) {
        ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.09)' : 'rgba(30,30,28,0.09)';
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

export function getZincRoofTexture(rusty = false): THREE.CanvasTexture {
  return makeTex(
    rusty ? 'zinc_roof_rusty' : 'zinc_roof_silver',
    128,
    (ctx, s) => {
      ctx.fillStyle = rusty ? '#8f5d42' : '#9ca5af';
      ctx.fillRect(0, 0, s, s);
      for (let x = 0; x < s; x += 8) {
        ctx.fillStyle = rusty ? '#a87456' : '#cbd5e1';
        ctx.fillRect(x, 0, 3, s);
        ctx.fillStyle = rusty ? '#633c29' : '#64748b';
        ctx.fillRect(x + 4, 0, 2, s);
      }
      ctx.fillStyle = rusty ? 'rgba(120, 48, 18, 0.36)' : 'rgba(146, 64, 14, 0.24)';
      ctx.fillRect(10, 8, 40, 52);
      ctx.fillRect(68, 56, 46, 56);
    },
    2,
    2,
  );
}

/** Puerta metálica residencial con reja protectora exterior (como las casas de La 20 y Chambers). */
export function getBarredDoorTexture(): THREE.CanvasTexture {
  return makeTex('barred_door_gye', 128, (ctx, s) => {
    ctx.fillStyle = '#d6d3cb';
    ctx.fillRect(0, 0, s, s);
    ctx.fillStyle = '#b9b4a8';
    ctx.fillRect(14, 12, s - 28, s - 20);
    // Reja metálica de seguridad con leves marcas de uso
    ctx.strokeStyle = '#4b3b34';
    ctx.lineWidth = 4;
    ctx.strokeRect(6, 6, s - 12, s - 12);
    for (let x = 22; x < s - 10; x += 18) {
      ctx.beginPath();
      ctx.moveTo(x, 6);
      ctx.lineTo(x, s - 6);
      ctx.stroke();
    }
    for (let y = 36; y < s; y += 36) {
      ctx.beginPath();
      ctx.moveTo(6, y);
      ctx.lineTo(s - 6, y);
      ctx.stroke();
    }
  });
}

/** Portón negro de hierro de garaje/patio (referencia real de Chambers 20 y). */
export function getIronGateTexture(): THREE.CanvasTexture {
  return makeTex('iron_gate_black', 128, (ctx, s) => {
    ctx.fillStyle = '#181b20';
    ctx.fillRect(0, 0, s, s);
    ctx.fillStyle = '#262b33';
    for (let x = 4; x < s; x += 16) {
      ctx.fillRect(x, 6, 10, s - 12);
    }
    ctx.fillStyle = '#0f1115';
    ctx.fillRect(s / 2 - 2, 0, 4, s);
    ctx.fillRect(0, s * 0.48, s, 5);
  });
}

/** Calcomanía frontal "MOTO TAXI" de la Tricimoto amarilla real de Guayaquil. */
export function getMotoTaxiDecalTexture(): THREE.CanvasTexture {
  const key = 'moto_taxi_decal';
  const existing = cache.get(key);
  if (existing) return existing;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#eab308';
  ctx.fillRect(0, 0, 256, 64);
  ctx.fillStyle = '#18181b';
  ctx.font = '900 36px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('MOTO TAXI', 128, 34);
  // Direccionales naranjas a los lados
  ctx.fillStyle = '#f97316';
  ctx.fillRect(6, 18, 22, 26);
  ctx.fillRect(228, 18, 22, 26);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  cache.set(key, tex);
  return tex;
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

/** Calzada terrosa/lastrada real del Callejón de Chambers (tierra compacta, ripio y parches de cemento). */
export function getDirtAlleyTexture(repeatX = 4, repeatY = 1): THREE.CanvasTexture {
  const tex = makeTex('dirt_alley_chambers_v1', 256, (ctx, s) => {
    ctx.fillStyle = '#948b79';
    ctx.fillRect(0, 0, s, s);
    // Franja central de cemento desgastado y bordes de ripio cálido (como la foto real de Chambers)
    ctx.fillStyle = 'rgba(166, 162, 152, 0.42)';
    ctx.fillRect(0, s * 0.22, s, s * 0.56);
    ctx.fillStyle = 'rgba(138, 108, 72, 0.34)';
    ctx.fillRect(0, 0, s, s * 0.22);
    ctx.fillRect(0, s * 0.78, s, s * 0.22);
    // Piedrilla, polvo y huellas de tricimoto/camioneta
    for (let i = 0; i < 2600; i++) {
      const x = (i * 67) % s;
      const y = (i * 113) % s;
      const tone = (i * 31) % 3;
      ctx.fillStyle =
        tone === 0 ? 'rgba(214, 204, 184, 0.35)' : tone === 1 ? 'rgba(92, 76, 56, 0.32)' : 'rgba(64, 62, 58, 0.24)';
      ctx.fillRect(x, y, 2 + (i % 2), 2);
    }
    ctx.fillStyle = 'rgba(72, 66, 56, 0.22)';
    ctx.fillRect(0, s * 0.34, s, 10);
    ctx.fillRect(0, s * 0.62, s, 10);
  });
  const clone = tex.clone();
  clone.needsUpdate = true;
  clone.wrapS = THREE.RepeatWrapping;
  clone.wrapT = THREE.RepeatWrapping;
  clone.repeat.set(repeatX, repeatY);
  return clone;
}

/** Fachada pastel con zócalo inferior de piedra/ladrillo rústico (casa rosada y pilar del Callejón de Chambers). */
export function getStoneWainscotWallTexture(hexColor: string): THREE.CanvasTexture {
  return makeTex(`wall_stone_${hexColor}`, 256, (ctx, s) => {
    ctx.fillStyle = hexColor;
    ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 450; i++) {
      ctx.fillStyle = i % 2 === 0 ? 'rgba(0,0,0,0.035)' : 'rgba(255,255,255,0.05)';
      ctx.fillRect((i * 59) % s, (i * 89) % s, 3, 3);
    }
    // Zócalo inferior de piedra/ladrillo ocre-café (tercio inferior de la pared)
    const startY = Math.floor(s * 0.64);
    ctx.fillStyle = '#8b5e3c';
    ctx.fillRect(0, startY, s, s - startY);
    const tones = ['#a46f48', '#7b4f31', '#b6855c', '#6e472d', '#c49870'];
    let row = 0;
    for (let y = startY; y < s; y += 16) {
      const off = (row++ % 2) * 18;
      for (let x = -18 + off; x < s; x += 36) {
        ctx.fillStyle = tones[Math.abs(x * 7 + y * 13) % tones.length];
        ctx.fillRect(x + 2, y + 2, 32, 12);
      }
    }
    // Borde superior del zócalo
    ctx.fillStyle = '#d6d3cb';
    ctx.fillRect(0, startY - 3, s, 4);
  });
}

/** Compuerta trasera clásica de camioneta roja con letras blancas "DATSUN" (foto real del Callejón). */
export function getDatsunTailgateTexture(): THREE.CanvasTexture {
  const key = 'datsun_tailgate_v1';
  const existing = cache.get(key);
  if (existing) return existing;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 96;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#7c1d24';
  ctx.fillRect(0, 0, 256, 96);
  ctx.fillStyle = '#5e141a';
  ctx.fillRect(8, 8, 240, 80);
  ctx.fillStyle = '#f8fafc';
  ctx.font = '900 38px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('DATSUN', 128, 46);
  // Luces traseras a los lados
  ctx.fillStyle = '#ef4444';
  ctx.fillRect(8, 22, 16, 46);
  ctx.fillRect(232, 22, 16, 46);
  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(8, 52, 16, 16);
  ctx.fillRect(232, 52, 16, 16);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  cache.set(key, tex);
  return tex;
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
