import type { Plugin } from 'vite';

/**
 * Quita de Three.js lo que este juego nunca usa: realidad virtual, mapas de sombra, reflejos de entorno
 * y los programas de materiales que no aparecen en el barrio. Si algún día se usa uno, hay que sacarlo de aquí.
 */
const BLANK = ['TOON', 'MATCAP', 'NORMAL', 'PHONG'];
/** Trozos que solo entran con opciones apagadas (sombras, transmisión, iridiscencia, entorno...) */
const CHUNKS = [
  'shadowmap_pars_fragment', 'shadowmap_pars_vertex', 'shadowmap_vertex', 'transmission_pars_fragment', 'transmission_fragment',
  'cube_uv_reflection_fragment', 'iridescence_fragment', 'iridescence_pars_fragment', 'envmap_physical_pars_fragment', 'envmap_fragment',
  'envmap_common_pars_fragment', 'envmap_pars_fragment', 'envmap_pars_vertex', 'envmap_vertex', 'lights_phong_fragment', 'lights_phong_pars_fragment',
  'lights_toon_fragment', 'lights_toon_pars_fragment', 'alphahash_pars_fragment', 'alphahash_fragment', 'bumpmap_pars_fragment',
  'displacementmap_pars_vertex', 'displacementmap_vertex', 'morphinstance_vertex', 'morphcolor_vertex', 'morphnormal_vertex', 'morphtarget_pars_vertex',
  'morphtarget_vertex', 'skinbase_vertex', 'skinning_pars_vertex', 'skinning_vertex', 'skinnormal_vertex', 'clearcoat_normal_fragment_begin',
  'clearcoat_normal_fragment_maps', 'clearcoat_pars_fragment', 'gradientmap_pars_fragment', 'lightmap_pars_fragment', 'logdepthbuf_fragment',
  'logdepthbuf_pars_fragment', 'logdepthbuf_pars_vertex', 'logdepthbuf_vertex', 'batching_pars_vertex', 'batching_vertex',
  'clipping_planes_fragment', 'clipping_planes_pars_fragment', 'clipping_planes_pars_vertex', 'clipping_planes_vertex',
];

const XR = `class WebXRManager extends EventDispatcher {
  constructor() { super(); this.enabled = false; this.isPresenting = false; this.cameraAutoUpdate = false; }
  getEnvironmentBlendMode() {} getDepthSensingMesh() { return null; } hasDepthSensing() { return false; }
  setAnimationLoop() {} dispose() {} getCamera() {} updateCamera() {}
}
`;
const SHADOW = `function WebGLShadowMap() { this.enabled = false; this.autoUpdate = true; this.needsUpdate = false; this.type = 1; this.render = function () {}; }
`;
const PMREM = `class PMREMGenerator { dispose() {} }
`;

export function threeSlim(): Plugin {
  return {
    name: 'three-slim',
    apply: 'build',
    enforce: 'pre',
    transform(code, id) {
      if (!id.replace(/\\/g, '/').endsWith('three/build/three.module.js')) return null;
      const cut = (from: string, to: string, put: string) => {
        const a = code.indexOf(`\n${from}`);
        const b = code.indexOf(`\n${to}`, a + 1);
        if (a < 0 || b < 0) this.error(`three-slim: no encuentro ${from}; revisa la versión de Three.js`);
        code = `${code.slice(0, a + 1)}${put}${code.slice(b)}`;
      };
      cut('class WebXRManager extends', 'const _e1 = ', XR);
      cut('function WebGLShadowMap(', 'const reversedFuncs', SHADOW);
      cut('class PMREMGenerator {', 'function WebGLCubeUVMaps(', PMREM);
      for (const name of CHUNKS) {
        const n = code.length;
        code = code.replace(new RegExp(`\\nvar ${name} = ".*";`), `\nvar ${name} = "";`);
        if (code.length === n && !code.includes(`\nvar ${name} = "";`)) this.error(`three-slim: no encuentro ${name}`);
      }
      // Guardar escenas en archivo: el juego nunca lo hace
      code = code.replace(/\n\t(static )?(toJSON|fromJSON)\([^)]*\) \{\n[\s\S]*?\n\t\}(?=\n)/g, '');
      for (const kind of BLANK) code = code.replace(new RegExp(`= "#define ${kind}\\\\n.*";`, 'g'), '= "";');
      return { code, map: null };
    },
  };
}
