import * as THREE from 'three';

export const MAX_REGIONS = 64;

export interface AnatomyPalette {
  skinTint: THREE.Color;
  skinRim: THREE.Color;
  skinOpacity: number;
  muscle: THREE.Color;
  muscleRim: THREE.Color;
  muscleOpacity: number;
  bone: THREE.Color;
  boneRim: THREE.Color;
  boneOpacity: number;
  nerve: THREE.Color;
  nervePulse: THREE.Color;
  vessel: THREE.Color;
  vesselPulse: THREE.Color;
  brain: THREE.Color;
  hover: THREE.Color;
  ring: THREE.Color;
  additive: boolean;
}

export function makePalette(dark: boolean): AnatomyPalette {
  return dark
    ? {
        skinTint: new THREE.Color('#5d7fb8'),
        skinRim: new THREE.Color('#9cc8ff'),
        skinOpacity: 0.1,
        muscle: new THREE.Color('#3b5b8f'),
        muscleRim: new THREE.Color('#7fb0ff'),
        muscleOpacity: 0.3,
        bone: new THREE.Color('#c8d8f0'),
        boneRim: new THREE.Color('#ffffff'),
        boneOpacity: 0.34,
        nerve: new THREE.Color('#2f8cff'),
        nervePulse: new THREE.Color('#bfe6ff'),
        vessel: new THREE.Color('#ff3b5c'),
        vesselPulse: new THREE.Color('#ffc2cc'),
        brain: new THREE.Color('#6fb4ff'),
        hover: new THREE.Color('#7dd3fc'),
        ring: new THREE.Color('#3b82f6'),
        additive: true,
      }
    : {
        skinTint: new THREE.Color('#eef2fb'),
        skinRim: new THREE.Color('#6f87bf'),
        skinOpacity: 0.1,
        muscle: new THREE.Color('#9fb0d4'),
        muscleRim: new THREE.Color('#3d5288'),
        muscleOpacity: 0.42,
        bone: new THREE.Color('#fbf8f1'),
        boneRim: new THREE.Color('#8e9bbd'),
        boneOpacity: 0.5,
        nerve: new THREE.Color('#1d4ed8'),
        nervePulse: new THREE.Color('#38bdf8'),
        vessel: new THREE.Color('#dc2626'),
        vesselPulse: new THREE.Color('#fb7185'),
        brain: new THREE.Color('#7c9be0'),
        hover: new THREE.Color('#2563eb'),
        ring: new THREE.Color('#3b82f6'),
        additive: false,
      };
}

const FRESNEL_VERT = /* glsl */ `
  varying vec3 vN;
  varying vec3 vV;
  varying vec3 vW;
  #ifdef USE_REGION
    attribute vec4 color;
    attribute float aBorder;
    varying float vRegion;
    varying float vBorder;
  #endif
  #ifdef USE_ATLAS
    varying vec2 vAtlasUv;
  #endif
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vW = wp.xyz;
    vN = normalize(mat3(modelMatrix) * normal);
    vV = normalize(cameraPosition - wp.xyz);
    #ifdef USE_REGION
      vRegion = floor(color.r * 255.0 + 0.5);
      vBorder = aBorder;
    #endif
    #ifdef USE_ATLAS
      // where this skin vertex sits on the 2D body map (baked by register_regions.py)
      vAtlasUv = uv;
    #endif
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const FRESNEL_FRAG = /* glsl */ `
  uniform vec3 uTint;
  uniform vec3 uRim;
  uniform float uOpacity;
  uniform float uPower;
  uniform float uTime;
  uniform float uScan;
  uniform float uHeight;
  uniform float uFocus;
  uniform float uFill;
  varying vec3 vN;
  varying vec3 vV;
  varying vec3 vW;
  #ifdef USE_REGION
    uniform vec4 uRegion[${MAX_REGIONS}];
    uniform float uHover;
    uniform vec3 uHoverColor;
    uniform float uOutline;
    varying float vRegion;
    varying float vBorder;
  #endif
  #ifdef USE_ATLAS
    uniform sampler2D uAtlasFront;
    uniform sampler2D uAtlasBack;
    uniform float uAtlasSide[${MAX_REGIONS}];
    uniform float uAtlasMix;
    uniform float uGlass;
    varying vec2 vAtlasUv;
  #endif
  void main() {
    vec3 n = normalize(vN);
    if (!gl_FrontFacing) n = -n;
    float ndv = clamp(dot(n, normalize(vV)), 0.0, 1.0);
    float fres = pow(1.0 - ndv, uPower);
    vec3 col = mix(uTint, uRim, fres);
    // uFill > 0 gives solid tissue (organs in the glass body) instead of an edge-only glass shell
    float a = uOpacity * (0.35 + 1.65 * fres) + uFill;
    col = mix(col, uTint * 1.15 + uRim * fres * 0.35, clamp(uFill * 1.4, 0.0, 1.0));
    // soft key light so tissue reads as volume rather than a flat X-ray
    float key = clamp(dot(n, normalize(vec3(0.35, 0.8, 0.6))) * 0.5 + 0.5, 0.0, 1.0);
    col *= 0.78 + 0.32 * key;
    if (uScan > 0.0) {
      float y = vW.y / uHeight;
      float band = smoothstep(0.018, 0.0, abs(fract(uTime * 0.07) - y));
      col += uRim * band * 0.7 * uScan;
      a += band * 0.18 * uScan;
    }
    #ifdef USE_REGION
      int ri = int(vRegion + 0.5);
      vec4 paint = uRegion[ri];
      // vBorder is 1 on seam vertices and fades to 0 one triangle inwards: a thin part outline.
      float border = smoothstep(0.62, 1.0, vBorder) * uOutline;
      bool hovered = abs(vRegion - uHover) < 0.5;
      #ifdef USE_ATLAS
        // the clinician's 2D muscle map: each skin point shows the very spot of the drawing it was registered to
        if (uAtlasMix > 0.0) {
          float sd = uAtlasSide[ri];
          // Faces that join two regions interpolate the region id (0 inside a region, 0.5 on the seam).
          // The nearest region's artwork runs up to the seam and blends softly into fascia, with a
          // thin warm line in the middle, so neighbouring regions meet without jagged blocks.
          float sdist = abs(vRegion - floor(vRegion + 0.5));
          vec4 tx = vec4(0.0);
          if (sd > 0.5) {
            vec2 auv = clamp(vAtlasUv, 0.0, 1.0);
            tx = sd < 1.5 ? texture2D(uAtlasFront, auv) : texture2D(uAtlasBack, auv);
          }
          // Muscle shading in the style of medical atlases: studio lights anchored to the camera
          // (front and back views read the same), a wet specular sheen on the bellies, cavities
          // darkened like ambient occlusion, and a warm subsurface rim. Seams become shadowed
          // grooves between muscles instead of pale fascia lines.
          vec3 V = normalize(vV);
          vec3 R = normalize(cross(vec3(0.0, 1.0, 0.0), V) + vec3(1e-4));
          vec3 L1 = normalize(V * 0.8 + vec3(0.0, 0.75, 0.0) + R * 0.35);   // key, above-right of camera
          vec3 L2 = normalize(V * 0.6 - R * 0.75 + vec3(0.0, 0.1, 0.0));    // cool fill from the left
          float d1 = max(dot(n, L1), 0.0);
          float d2 = max(dot(n, L2), 0.0);
          float hemi = n.y * 0.5 + 0.5;
          vec3 ambient = mix(vec3(0.30, 0.18, 0.18), vec3(0.60, 0.56, 0.58), hemi);
          float spec = pow(max(dot(n, normalize(L1 + V)), 0.0), 46.0);
          float wrap = pow(1.0 - ndv, 2.6);
          vec3 fascia = vec3(0.60, 0.29, 0.24);
          vec3 tex = tx.rgb;
          tex = mix(vec3(dot(tex, vec3(0.299, 0.587, 0.114))), tex, 1.15);
          float art = tx.a * (1.0 - smoothstep(0.08, 0.40, sdist));
          vec3 base = mix(fascia, tex, art);
          float groove = smoothstep(0.28, 0.5, sdist);
          base *= 1.0 - groove * 0.45;
          if (uGlass > 0.5) {
            // Glass body: the same 2D muscle map, rendered as translucent steel-blue glass so organs,
            // skeleton, nerves and vessels stay visible inside. Fibre detail comes from the map's
            // brightness; separations between muscles read as darker lines; edges glow.
            float lum = dot(tx.rgb, vec3(0.299, 0.587, 0.114));
            float fib = clamp(mix(0.3, 1.0, art * lum * 1.7), 0.0, 1.0);
            vec3 steel = mix(vec3(0.06, 0.11, 0.22), vec3(0.50, 0.66, 0.96), fib);
            steel *= 1.0 - groove * 0.55;
            vec3 glassCol = steel * (0.42 + 0.72 * d1 + vec3(0.18, 0.22, 0.30) * d2)
                          + vec3(0.62, 0.80, 1.0) * (spec * 0.45 + fres * 0.6);
            col = mix(col, glassCol, uAtlasMix);
            a = mix(a, clamp(0.14 + 0.3 * art * fib + 0.52 * fres + spec * 0.2, 0.0, 0.8), uAtlasMix);
          } else {
            vec3 lit = base * (ambient * 0.5 + vec3(d1 * 0.66) + d2 * vec3(0.14, 0.18, 0.24))
                     + vec3(1.0, 0.95, 0.92) * spec * 0.26 * (1.0 - groove)
                     + vec3(0.92, 0.36, 0.28) * wrap * 0.2
                     + uRim * fres * 0.06;
            col = mix(col, lit, uAtlasMix);
            a = mix(a, max(a, 0.95), uAtlasMix);
          }
          border *= 1.0 - 0.95 * uAtlasMix;
        }
      #endif
      if (paint.a > 0.0) {
        float pulse = 0.82 + 0.18 * sin(uTime * 2.6);
        col = mix(col, paint.rgb, clamp(paint.a * 0.85, 0.0, 0.9));
        a = max(a, 0.2 + paint.a * 0.45 * pulse + fres * 0.3);
      }
      if (hovered) {
        float glow = 0.5 + 0.5 * sin(uTime * 4.0);
        col = mix(col, uHoverColor, 0.62) + uHoverColor * fres * 0.35;
        a = max(a, 0.42 + fres * 0.35 + glow * 0.06);
      }
      col = mix(col, hovered ? vec3(1.0) : uRim, border * (hovered ? 0.85 : 0.45));
      a = max(a, border * (hovered ? 0.9 : 0.3));
    #endif
    a *= uFocus;
    gl_FragColor = vec4(col, clamp(a, 0.0, 1.0));
  }
`;

export interface GlassOptions {
  tint: THREE.Color;
  rim: THREE.Color;
  opacity: number;
  power?: number;
  regions?: boolean;
  scan?: number;
  height?: number;
  side?: THREE.Side;
  additive?: boolean;
  atlas?: boolean;
}

export function createGlassMaterial(o: GlassOptions) {
  const uniforms: Record<string, THREE.IUniform> = {
    uTint: { value: o.tint.clone() },
    uRim: { value: o.rim.clone() },
    uOpacity: { value: o.opacity },
    uPower: { value: o.power ?? 2.2 },
    uTime: { value: 0 },
    uScan: { value: o.scan ?? 0 },
    uHeight: { value: o.height ?? 1.65 },
    uFocus: { value: 1 },
    uFill: { value: 0 },
  };
  if (o.regions) {
    uniforms.uRegion = { value: Array.from({ length: MAX_REGIONS }, () => new THREE.Vector4(0, 0, 0, 0)) };
    uniforms.uHover = { value: -1 };
    uniforms.uHoverColor = { value: new THREE.Color('#3b82f6') };
    uniforms.uOutline = { value: 1 };
  }
  if (o.atlas) {
    uniforms.uAtlasFront = { value: null };
    uniforms.uAtlasBack = { value: null };
    uniforms.uAtlasSide = { value: new Array(MAX_REGIONS).fill(0) };
    uniforms.uAtlasMix = { value: 0 };
    uniforms.uGlass = { value: 0 };
  }
  return new THREE.ShaderMaterial({
    uniforms,
    vertexShader: FRESNEL_VERT,
    fragmentShader: FRESNEL_FRAG,
    defines: { ...(o.regions ? { USE_REGION: '' } : {}), ...(o.atlas ? { USE_ATLAS: '' } : {}) },
    transparent: true,
    depthWrite: false,
    side: o.side ?? THREE.FrontSide,
    blending: o.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
}

/** Organ material: tinted, lit, semi-opaque so organs read as solid inside the glass body. */
export function createOrganMaterial(color: string, dark: boolean) {
  return createGlassMaterial({
    tint: new THREE.Color(color),
    rim: new THREE.Color(color).lerp(new THREE.Color(dark ? '#ffffff' : '#ffe4e6'), 0.55),
    opacity: dark ? 0.5 : 0.55,
    power: 1.6,
    additive: false,
  });
}

const TUBE_VERT = /* glsl */ `
  attribute float aT;
  attribute float aSeed;
  varying float vT;
  varying float vSeed;
  varying vec3 vN;
  varying vec3 vV;
  void main() {
    vT = aT;
    vSeed = aSeed;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vN = normalize(mat3(modelMatrix) * normal);
    vV = normalize(cameraPosition - wp.xyz);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const TUBE_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform vec3 uPulse;
  uniform float uTime;
  uniform float uOpacity;
  uniform float uSpeed;
  varying float vT;
  varying float vSeed;
  varying vec3 vN;
  varying vec3 vV;
  void main() {
    float core = pow(clamp(abs(dot(normalize(vN), normalize(vV))), 0.0, 1.0), 0.6);
    float phase = fract(vT * 2.0 - uTime * uSpeed + vSeed);
    float pulse = smoothstep(0.0, 0.08, phase) * smoothstep(0.22, 0.08, phase);
    vec3 col = mix(uColor, uPulse, pulse);
    float a = uOpacity * (0.45 + 0.55 * core) + pulse * 0.6;
    gl_FragColor = vec4(col * (1.0 + pulse * 1.6), clamp(a, 0.0, 1.0));
  }
`;

export function createTubeMaterial(color: THREE.Color, pulse: THREE.Color, additive: boolean, speed = 0.35) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: color.clone() },
      uPulse: { value: pulse.clone() },
      uTime: { value: 0 },
      uOpacity: { value: additive ? 0.55 : 0.78 },
      uSpeed: { value: speed },
    },
    vertexShader: TUBE_VERT,
    fragmentShader: TUBE_FRAG,
    transparent: true,
    depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
}

const RING_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uTime;
  varying vec2 vUv;
  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    float rings = 0.0;
    rings += smoothstep(0.012, 0.0, abs(r - 0.96)) * 0.9;
    rings += smoothstep(0.008, 0.0, abs(r - 0.78)) * 0.55;
    rings += smoothstep(0.006, 0.0, abs(r - 0.6)) * 0.35;
    float wave = smoothstep(0.03, 0.0, abs(r - fract(uTime * 0.25))) * (1.0 - r);
    float disc = smoothstep(1.0, 0.0, r) * 0.22;
    float ang = atan(p.y, p.x);
    float ticks = step(0.92, fract(ang * 18.0 / 6.2831853)) * smoothstep(0.02, 0.0, abs(r - 0.87)) * 0.6;
    float a = (rings + wave * 0.8 + disc + ticks) * smoothstep(1.02, 0.94, r);
    gl_FragColor = vec4(uColor, a);
  }
`;

export function createRingMaterial(color: THREE.Color, additive: boolean) {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: color.clone() }, uTime: { value: 0 } },
    vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: RING_FRAG,
    transparent: true,
    depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
}
