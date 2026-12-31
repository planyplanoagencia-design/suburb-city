import * as THREE from 'three';

// Todo se dibuja por código: ninguna foto ni textura copiada del lugar real.

type Ctx = CanvasRenderingContext2D;
export type Cell = readonly [number, number, number, number];

function canvasTex(w: number, h: number, draw: (c: Ctx) => void, repeat = true): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

/** Azar repetible: el barrio sale igual en todos los celulares. */
export function seeded(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function speckle(c: Ctx, size: number, n: number, dark: number, light: number, seed: number): void {
  const r = seeded(seed);
  for (let i = 0; i < n; i++) {
    c.fillStyle = r() < 0.5 ? `rgba(0,0,0,${dark})` : `rgba(255,255,255,${light})`;
    c.fillRect(r() * size, r() * size, 1 + r() * 2.5, 1 + r() * 2.5);
  }
}

/** Enlucido con manchas de humedad. Blanco: el color lo pone cada casa. */
export const stuccoTexture = () =>
  canvasTex(128, 128, (c) => {
    c.fillStyle = '#f1f1ee';
    c.fillRect(0, 0, 128, 128);
    speckle(c, 128, 420, 0.05, 0.3, 11);
    const r = seeded(5);
    for (let i = 0; i < 9; i++) {
      c.fillStyle = 'rgba(70,60,45,0.05)';
      c.fillRect(r() * 128, r() * 128, 6 + r() * 26, 10 + r() * 40);
    }
  });

/** Bloque visto sin enlucir, con mezcla blanca: la pared más repetida del sector. */
export const blockTexture = () =>
  canvasTex(256, 256, (c) => {
    c.fillStyle = '#d9d7cf';
    c.fillRect(0, 0, 256, 256);
    const r = seeded(21);
    for (let row = 0; row < 12; row++) {
      for (let k = -1; k < 6; k++) {
        const g = 138 + Math.floor(r() * 44);
        c.fillStyle = `rgb(${g + 3},${g},${g - 8})`;
        c.fillRect(k * 51.2 + (row % 2) * 25.6 + 1.5, row * 21.33 + 1.5, 48, 18);
      }
    }
    speckle(c, 256, 900, 0.09, 0.1, 31);
  });

export const zincTexture = () =>
  canvasTex(128, 128, (c) => {
    c.fillStyle = '#b9bdbd';
    c.fillRect(0, 0, 128, 128);
    for (let x = 0; x < 128; x += 8) {
      c.fillStyle = '#d6d9d8';
      c.fillRect(x, 0, 3, 128);
      c.fillStyle = '#868d90';
      c.fillRect(x + 5, 0, 2, 128);
    }
    const r = seeded(8);
    for (let i = 0; i < 12; i++) {
      c.fillStyle = `rgba(122,68,34,${0.1 + r() * 0.2})`;
      c.fillRect(Math.floor(r() * 16) * 8, r() * 128, 8, 16 + r() * 50);
    }
  });

/** Asfalto gris gastado y parchado. En estas calles no hay línea amarilla. */
export const asphaltTexture = () =>
  canvasTex(256, 256, (c) => {
    c.fillStyle = '#6a6c6c';
    c.fillRect(0, 0, 256, 256);
    speckle(c, 256, 2600, 0.12, 0.08, 3);
    c.fillStyle = 'rgba(50,52,54,0.22)';
    c.fillRect(30, 150, 74, 46);
    c.fillRect(170, 20, 40, 88);
    c.strokeStyle = 'rgba(35,35,35,0.4)';
    c.lineWidth = 1.3;
    c.beginPath();
    c.moveTo(10, 40); c.lineTo(60, 66); c.lineTo(94, 58); c.lineTo(140, 96);
    c.moveTo(150, 230); c.lineTo(200, 196); c.lineTo(250, 210);
    c.stroke();
  });

export const sidewalkTexture = () =>
  canvasTex(128, 128, (c) => {
    c.fillStyle = '#b3afa5';
    c.fillRect(0, 0, 128, 128);
    speckle(c, 128, 520, 0.08, 0.14, 13);
    c.strokeStyle = 'rgba(80,76,68,0.6)';
    c.lineWidth = 2;
    c.strokeRect(0, 0, 128, 128);
  });

/** Tierra y cascajo de los patios, la orilla y el callejón. */
export const dirtTexture = () =>
  canvasTex(256, 256, (c) => {
    c.fillStyle = '#a3957d';
    c.fillRect(0, 0, 256, 256);
    speckle(c, 256, 2200, 0.1, 0.12, 17);
    const r = seeded(41);
    for (let i = 0; i < 26; i++) {
      c.fillStyle = `rgba(92,80,60,${0.06 + r() * 0.08})`;
      c.beginPath();
      c.ellipse(r() * 256, r() * 256, 10 + r() * 30, 6 + r() * 14, r() * 3, 0, 7);
      c.fill();
    }
  });

/** Agua verdosa y quieta del Estero Salado. */
export const esteroTexture = () =>
  canvasTex(128, 128, (c) => {
    c.fillStyle = '#55705f';
    c.fillRect(0, 0, 128, 128);
    for (let y = 4; y < 128; y += 11) {
      c.strokeStyle = y % 2 ? 'rgba(205,222,205,0.2)' : 'rgba(30,48,42,0.25)';
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(0, y);
      c.quadraticCurveTo(32, y - 5, 64, y);
      c.quadraticCurveTo(96, y + 5, 128, y);
      c.stroke();
    }
  });

// ===== Atlas de fachadas: 8 x 4 celdas de 128 px =====
const COLS = 8;
const ROWS = 4;
const cell = (i: number): Cell => {
  const x = i % COLS;
  const y = Math.floor(i / COLS);
  const p = 0.006;
  return [(x + p) / COLS, 1 - (y + 1 - p) / ROWS, (x + 1 - p) / COLS, 1 - (y + p) / ROWS];
};

export const FACADE = {
  window: cell(0),
  arch: cell(1),
  doorWhite: cell(2),
  shutter: cell(3),
  zincGate: cell(4),
  lattice: cell(5),
  balusters: cell(6),
  cage: cell(7),
  doorWood: cell(8),
  gateDark: cell(9),
  slit: cell(10),
  blueGlass: cell(11),
  stone: cell(12),
  brick: cell(13),
  tiles: cell(14),
  picket: cell(15),
  dark: cell(16),
  gateOrnate: cell(17),
  manhole: cell(18),
  planks: cell(19),
  star: cell(20),
  mural: cell(21),
} as const;

export const facadeAtlas = () =>
  canvasTex(1024, 512, (c) => {
    const S = 128;
    const at = (k: Cell, f: () => void) => {
      const i = Object.values(FACADE).indexOf(k);
      c.save();
      c.translate((i % COLS) * S, Math.floor(i / COLS) * S);
      c.beginPath();
      c.rect(0, 0, S, S);
      c.clip();
      f();
      c.restore();
    };
    const fill = (col: string, x = 0, y = 0, w = S, h = S) => {
      c.fillStyle = col;
      c.fillRect(x, y, w, h);
    };
    const bars = (col: string, stepX: number, stepY: number, lw: number) => {
      c.fillStyle = col;
      for (let x = 0; x <= S; x += stepX) c.fillRect(x - lw / 2, 0, lw, S);
      for (let y = 0; y <= S; y += stepY) c.fillRect(0, y - lw / 2, S, lw);
    };
    const frame = (col: string, w: number) => {
      c.strokeStyle = col;
      c.lineWidth = w;
      c.strokeRect(w / 2, w / 2, S - w, S - w);
    };
    const diamonds = (col: string, step: number, lw: number) => {
      c.strokeStyle = col;
      c.lineWidth = lw;
      c.beginPath();
      for (let k = -S; k <= S; k += step) {
        c.moveTo(k, 0); c.lineTo(k + S, S);
        c.moveTo(k + S, 0); c.lineTo(k, S);
      }
      c.stroke();
    };

    at(FACADE.window, () => {
      fill('#27323a');
      fill('#4d626e', 8, 8, 52, 60);
      fill('#3a4a54', 66, 40, 54, 80);
      bars('#e6e4dc', 18.3, 42.6, 4);
      frame('#f2f0e8', 9);
    });
    at(FACADE.arch, () => {
      const shape = (g: number) => {
        c.beginPath();
        c.moveTo(12 + g, S);
        c.lineTo(12 + g, 54);
        c.arc(64, 54, 52 - g, Math.PI, 0);
        c.lineTo(116 - g, S);
        c.closePath();
      };
      c.fillStyle = '#efe9da';
      shape(-9);
      c.fill();
      c.fillStyle = '#27303a';
      shape(0);
      c.fill();
      c.clip();
      bars('#101418', 17, 32, 4);
    });
    at(FACADE.doorWhite, () => {
      fill('#e9e7df');
      fill('#6f7672', 14, 14, 44, 62);
      fill('#6f7672', 70, 14, 44, 62);
      c.save();
      c.beginPath();
      c.rect(14, 14, 100, 62);
      c.clip();
      diamonds('#f4f2ea', 16, 4);
      c.restore();
      fill('#d2cfc5', 14, 84, 44, 34);
      fill('#d2cfc5', 70, 84, 44, 34);
      frame('#c9c5b8', 6);
    });
    at(FACADE.shutter, () => {
      fill('#a9aeb0');
      for (let y = 0; y < S; y += 9) {
        fill('#c3c7c8', 0, y, S, 4);
        fill('#73797c', 0, y + 7, S, 2);
      }
      frame('#6d7274', 7);
    });
    at(FACADE.zincGate, () => {
      fill('#a7adad');
      for (let x = 0; x < S; x += 8) {
        fill('#c6cbca', x, 0, 3, S);
        fill('#7a8182', x + 5, 0, 2, S);
      }
      fill('rgba(112,64,34,0.25)', 0, 92, S, 36);
      fill('#59605f', 62, 0, 4, S);
      frame('#59605f', 5);
    });
    at(FACADE.lattice, () => {
      fill('#4a4640');
      bars('#efece2', 32, 32, 9);
      c.strokeStyle = '#efece2';
      c.lineWidth = 6;
      for (let x = 16; x < S; x += 32) for (let y = 16; y < S; y += 32) {
        c.beginPath();
        c.arc(x, y, 9, 0, 7);
        c.stroke();
      }
    });
    at(FACADE.balusters, () => {
      fill('#e9e5d9', 0, 0, S, 20);
      fill('#e9e5d9', 0, 108, S, 20);
      for (let x = 12; x < S; x += 26) {
        fill('#dcd7c9', x - 4, 18, 8, 92);
        c.fillStyle = '#e9e5d9';
        c.beginPath();
        c.ellipse(x, 78, 9, 24, 0, 0, 7);
        c.fill();
      }
    });
    at(FACADE.cage, () => {
      bars('#eceae2', 16, 21.3, 4.5);
      frame('#f4f2ea', 8);
    });
    at(FACADE.doorWood, () => {
      fill('#5b3a26');
      for (const [x, y, w, h] of [[16, 14, 40, 44], [72, 14, 40, 44], [16, 70, 40, 46], [72, 70, 40, 46]]) {
        fill('#46291a', x, y, w, h);
        fill('#6d4932', x + 5, y + 5, w - 10, h - 10);
      }
      fill('#d9b25a', 108, 62, 9, 7);
    });
    at(FACADE.gateDark, () => {
      bars('#23262a', 12.8, 64, 6);
      fill('#2c3035', 0, 84, S, 44);
      frame('#1b1e21', 8);
      fill('#1b1e21', 60, 0, 8, S);
    });
    at(FACADE.slit, () => {
      c.fillStyle = '#f3f0e6';
      c.beginPath();
      c.ellipse(64, 64, 40, 62, 0, 0, 7);
      c.fill();
      c.fillStyle = '#39444a';
      c.beginPath();
      c.ellipse(64, 64, 27, 49, 0, 0, 7);
      c.fill();
      c.save();
      c.clip();
      diamonds('#dfdccf', 18, 3);
      c.restore();
    });
    at(FACADE.blueGlass, () => {
      const g = c.createLinearGradient(0, 0, S, S);
      g.addColorStop(0, '#2b62b8');
      g.addColorStop(0.5, '#1a3f86');
      g.addColorStop(1, '#4c86cf');
      c.fillStyle = g;
      c.fillRect(0, 0, S, S);
      fill('#f0efe9', 60, 0, 8, S);
      frame('#f0efe9', 11);
    });
    at(FACADE.stone, () => {
      fill('#8c7a66');
      const r = seeded(77);
      for (let i = 0; i < 70; i++) {
        c.fillStyle = ['#b0998045', '#a58a6c', '#c0a988', '#93765a', '#776354'][Math.floor(r() * 5)];
        c.beginPath();
        c.ellipse(r() * S, r() * S, 9 + r() * 9, 6 + r() * 6, r() * 3, 0, 7);
        c.fill();
      }
    });
    at(FACADE.brick, () => {
      fill('#c9b8a4');
      for (let row = 0; row < 11; row++) for (let k = -1; k < 5; k++) {
        fill(row * 3 + k * 5 & 2 ? '#b8613c' : '#c56f46', k * 30 + (row % 2) * 15 + 1, row * 11.7 + 1, 27, 9.5);
      }
    });
    at(FACADE.tiles, () => {
      fill('#a8452f');
      for (let y = 0; y < S; y += 21) for (let x = 0; x < S; x += 16) {
        fill('#c65c3f', x + 1, y, 9, 18);
        fill('#7d2f20', x + 12, y, 3, 21);
      }
    });
    at(FACADE.picket, () => {
      fill('#eeeae0', 0, 44, S, 10);
      fill('#eeeae0', 0, 96, S, 10);
      for (let x = 4; x < S; x += 21) {
        c.fillStyle = '#f7f4ec';
        c.beginPath();
        c.moveTo(x, S); c.lineTo(x, 22); c.lineTo(x + 6.5, 8); c.lineTo(x + 13, 22); c.lineTo(x + 13, S);
        c.fill();
      }
    });
    at(FACADE.dark, () => {
      fill('#2b2723');
      fill('#3b342d', 0, 90, S, 38);
    });
    at(FACADE.gateOrnate, () => {
      bars('#6d5636', 14.2, 128, 5);
      diamonds('#9a7a4a', 64, 6);
      frame('#5a4529', 9);
    });
    at(FACADE.manhole, () => {
      c.fillStyle = '#9b968b';
      c.beginPath();
      c.arc(64, 64, 62, 0, 7);
      c.fill();
      c.fillStyle = '#55524c';
      c.beginPath();
      c.arc(64, 64, 42, 0, 7);
      c.fill();
    });
    at(FACADE.planks, () => {
      for (let x = 0; x < S; x += 16) fill(x % 32 ? '#8a7455' : '#9b8463', x, 0, 14.5, S);
    });
    at(FACADE.star, () => {
      c.fillStyle = '#ffffff';
      c.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = (i * Math.PI) / 5 - Math.PI / 2;
        const r = i % 2 ? 25 : 62;
        c.lineTo(64 + Math.cos(a) * r, 66 + Math.sin(a) * r);
      }
      c.fill();
    });
    at(FACADE.mural, () => {
      fill('#67b7dc');
      fill('#4a9a5e', 0, 84, S, 44);
      c.fillStyle = '#ffd34d';
      c.beginPath();
      c.arc(96, 30, 17, 0, 7);
      c.fill();
      c.fillStyle = '#f4f4f4';
      c.beginPath();
      c.arc(44, 78, 21, 0, 7);
      c.fill();
      c.fillStyle = '#22262b';
      c.beginPath();
      c.arc(44, 78, 7, 0, 7);
      c.fill();
    });
  }, false);

// ===== Letreros: 4 x 8, todos en una sola textura =====
export interface SignDef {
  text: string;
  bg: string;
  fg: string;
}

export function signAtlas(signs: SignDef[]): { texture: THREE.CanvasTexture; cells: Map<string, Cell> } {
  const cells = new Map<string, Cell>();
  const texture = canvasTex(1024, 512, (c) => {
    signs.forEach((s, i) => {
      const x = (i % 4) * 256;
      const y = Math.floor(i / 4) * 64;
      c.fillStyle = s.bg;
      c.fillRect(x, y, 256, 64);
      c.strokeStyle = s.fg;
      c.lineWidth = 3;
      c.strokeRect(x + 5, y + 5, 246, 54);
      c.fillStyle = s.fg;
      c.font = 'bold 34px system-ui, sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(s.text, x + 128, y + 34, 232);
      cells.set(s.text, [x / 1024, 1 - (y + 64) / 512, (x + 256) / 1024, 1 - y / 512]);
    });
  }, false);
  return { texture, cells };
}
