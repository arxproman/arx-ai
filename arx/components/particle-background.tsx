'use client';

import { useEffect, useRef } from 'react';
import * as THREE from 'three';

/** Always-on cinematic WebGL backdrop: a slow teal/blue particle galaxy. */
export default function ParticleBackground() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    } catch {
      canvas.style.background = 'radial-gradient(ellipse at 50% 40%, rgba(79,209,197,.10), #04060a 70%)';
      return;
    }

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x04060a, 0.055);

    const cam = new THREE.PerspectiveCamera(58, 1, 0.1, 100);
    cam.position.set(0, 0.6, 6);

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(0x04060a, 0);

    // Soft round sprite so points look like light, not squares.
    const spriteCanvas = document.createElement('canvas');
    spriteCanvas.width = spriteCanvas.height = 64;
    const sctx = spriteCanvas.getContext('2d');
    if (sctx) {
      const g = sctx.createRadialGradient(32, 32, 0, 32, 32, 32);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(0.35, 'rgba(255,255,255,.55)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      sctx.fillStyle = g;
      sctx.fillRect(0, 0, 64, 64);
    }
    const sprite = new THREE.CanvasTexture(spriteCanvas);

    const count = 1400;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const teal = new THREE.Color(0x4fd1c5);
    const blue = new THREE.Color(0x7c9dff);
    const gold = new THREE.Color(0xffd166);
    for (let i = 0; i < count; i++) {
      const arm = i % 3;
      const r = 1.2 + Math.pow(Math.random(), 0.7) * 4.6;
      const spin = r * 0.55 + (arm * Math.PI * 2) / 3;
      const spread = (Math.random() - 0.5) * (0.5 + r * 0.08);
      positions[i * 3] = Math.cos(spin) * r + spread;
      positions[i * 3 + 1] = (Math.random() - 0.5) * 1.9 + Math.sin(spin * 0.5) * 0.3;
      positions[i * 3 + 2] = Math.sin(spin) * r + spread;
      const c = Math.random() < 0.12 ? gold : Math.random() < 0.5 ? teal : blue;
      const dim = 0.35 + Math.random() * 0.65;
      colors[i * 3] = c.r * dim;
      colors[i * 3 + 1] = c.g * dim;
      colors[i * 3 + 2] = c.b * dim;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const mat = new THREE.PointsMaterial({
      size: 0.075,
      map: sprite,
      vertexColors: true,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    });
    const galaxy = new THREE.Points(geo, mat);
    scene.add(galaxy);

    // Faint wireframe core + rings give the backdrop a "reactor" feel.
    const core = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.85, 1),
      new THREE.MeshBasicMaterial({ color: 0x4fd1c5, wireframe: true, transparent: true, opacity: 0.055 }),
    );
    scene.add(core);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0x7c9dff, transparent: true, opacity: 0.05, side: THREE.DoubleSide });
    const ring1 = new THREE.Mesh(new THREE.TorusGeometry(1.5, 0.004, 4, 120), ringMat);
    ring1.rotation.x = Math.PI / 2.4;
    const ring2 = new THREE.Mesh(new THREE.TorusGeometry(2.1, 0.004, 4, 120), ringMat);
    ring2.rotation.x = Math.PI / 1.7;
    scene.add(ring1, ring2);

    const resize = () => {
      const w = canvas.clientWidth || window.innerWidth;
      const h = canvas.clientHeight || window.innerHeight;
      renderer.setSize(w, h, false);
      cam.aspect = w / h;
      cam.updateProjectionMatrix();
    };
    resize();
    window.addEventListener('resize', resize);

    let mx = 0;
    let my = 0;
    const onPointer = (e: PointerEvent) => {
      mx = (e.clientX / window.innerWidth - 0.5) * 0.6;
      my = (e.clientY / window.innerHeight - 0.5) * 0.4;
    };
    window.addEventListener('pointermove', onPointer, { passive: true });

    const clock = new THREE.Clock();
    let raf = 0;
    const render = () => {
      raf = requestAnimationFrame(render);
      const t = clock.getElapsedTime();
      galaxy.rotation.y = t * 0.018;
      galaxy.rotation.z = Math.sin(t * 0.08) * 0.03;
      core.rotation.y = -t * 0.12;
      core.rotation.x = t * 0.07;
      ring1.rotation.z = t * 0.05;
      ring2.rotation.z = -t * 0.035;
      cam.position.x += (mx - cam.position.x) * 0.02;
      cam.position.y += (0.6 - my - cam.position.y) * 0.02;
      cam.lookAt(0, 0, 0);
      renderer.render(scene, cam);
    };
    if (reduced) renderer.render(scene, cam);
    else render();

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', onPointer);
      geo.dispose();
      mat.dispose();
      sprite.dispose();
      core.geometry.dispose();
      (core.material as THREE.Material).dispose();
      renderer.dispose();
    };
  }, []);

  return <canvas ref={canvasRef} aria-hidden className="absolute inset-0 h-full w-full" />;
}
