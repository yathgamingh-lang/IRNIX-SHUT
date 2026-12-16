import React, { useEffect, useRef } from 'react';

export type NeuralCoreState =
  | 'idle'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'executing'
  | 'error'
  | 'success';

interface NeuralCoreProps {
  state: NeuralCoreState;
  size?: number;
  reducedMotion?: boolean;
  onInteract?: () => void;
  className?: string;
}

interface NodeParticle {
  angle: number;
  orbit: number;
  speed: number;
  radius: number;
  ruby: boolean;
}

const STATE_CONFIG: Record<
  NeuralCoreState,
  {
    label: string;
    primaryRgb: [number, number, number];
    secondaryRgb: [number, number, number];
    orbitSpeed: number;
    pulseAmp: number;
    pulseFreq: number;
  }
> = {
  idle: {
    label: 'STANDBY',
    primaryRgb: [198, 160, 82],
    secondaryRgb: [228, 199, 131],
    orbitSpeed: 0.36,
    pulseAmp: 0.03,
    pulseFreq: 1.4,
  },
  listening: {
    label: 'LISTENING',
    primaryRgb: [228, 199, 131],
    secondaryRgb: [198, 160, 82],
    orbitSpeed: 0.95,
    pulseAmp: 0.075,
    pulseFreq: 3.1,
  },
  thinking: {
    label: 'ANALYZING',
    primaryRgb: [198, 160, 82],
    secondaryRgb: [143, 117, 69],
    orbitSpeed: 1.6,
    pulseAmp: 0.05,
    pulseFreq: 4.5,
  },
  speaking: {
    label: 'RESPONDING',
    primaryRgb: [228, 199, 131],
    secondaryRgb: [244, 240, 231],
    orbitSpeed: 0.85,
    pulseAmp: 0.095,
    pulseFreq: 5.0,
  },
  executing: {
    label: 'EXECUTING',
    primaryRgb: [198, 160, 82],
    secondaryRgb: [228, 199, 131],
    orbitSpeed: 1.95,
    pulseAmp: 0.065,
    pulseFreq: 5.6,
  },
  error: {
    label: 'GATE ALERT',
    primaryRgb: [201, 91, 91],
    secondaryRgb: [143, 117, 69],
    orbitSpeed: 0.5,
    pulseAmp: 0.08,
    pulseFreq: 3.8,
  },
  success: {
    label: 'VERIFIED',
    primaryRgb: [52, 211, 153],
    secondaryRgb: [198, 160, 82],
    orbitSpeed: 0.65,
    pulseAmp: 0.055,
    pulseFreq: 2.0,
  },
};

export const NeuralCore: React.FC<NeuralCoreProps> = ({
  state,
  size = 280,
  reducedMotion = false,
  onInteract,
  className = '',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pointerRef = useRef<{ x: number; y: number; active: boolean }>({ x: 0, y: 0, active: false });
  const stateRef = useRef<NeuralCoreState>(state);
  stateRef.current = state;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReduced =
      reducedMotion ||
      (typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

    const particles: NodeParticle[] = Array.from({ length: 22 }, (_, i) => ({
      angle: (Math.PI * 2 * i) / 22,
      orbit: 0.44 + (i % 3) * 0.16,
      speed: (i % 2 === 0 ? 1 : -0.82) * (0.28 + (i % 5) * 0.08),
      radius: i % 4 === 0 ? 2.1 : 1.35,
      ruby: i % 5 === 0,
    }));

    let rafId = 0;
    let phase = 0;
    let lastTime = performance.now();

    const drawFrame = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const targetPx = Math.round(size * dpr);
      if (canvas.width !== targetPx || canvas.height !== targetPx) {
        canvas.width = targetPx;
        canvas.height = targetPx;
      }

      const cfg = STATE_CONFIG[stateRef.current] || STATE_CONFIG.idle;
      if (!prefersReduced) {
        phase += dt * cfg.orbitSpeed;
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, size, size);

      const cx = size / 2 + (pointerRef.current.active ? pointerRef.current.x * 5 : 0);
      const cy = size / 2 + (pointerRef.current.active ? pointerRef.current.y * 5 : 0);
      const baseR = size * 0.38;

      const pulse = prefersReduced
        ? 1
        : 1 + Math.sin(now * 0.001 * cfg.pulseFreq) * cfg.pulseAmp;

      const [pr, pg, pb] = cfg.primaryRgb;
      const [sr, sg, sb] = cfg.secondaryRgb;

      // Subtle atmospheric obsidian vignette behind the core
      const bgGrad = ctx.createRadialGradient(cx, cy, baseR * 0.08, cx, cy, baseR * 1.25);
      bgGrad.addColorStop(0, `rgba(${pr}, ${pg}, ${pb}, 0.14)`);
      bgGrad.addColorStop(0.55, `rgba(${sr}, ${sg}, ${sb}, 0.04)`);
      bgGrad.addColorStop(1, 'rgba(8, 9, 9, 0)');
      ctx.fillStyle = bgGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, baseR * 1.25, 0, Math.PI * 2);
      ctx.fill();

      // Precision outer calibration ring with micro ticks
      ctx.strokeStyle = `rgba(255, 255, 255, 0.1)`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cx, cy, baseR * 1.06, 0, Math.PI * 2);
      ctx.stroke();

      const tickCount = 36;
      for (let i = 0; i < tickCount; i++) {
        const a = (Math.PI * 2 * i) / tickCount + phase * 0.12;
        const inner = baseR * (i % 6 === 0 ? 0.99 : 1.025);
        const outer = baseR * 1.06;
        ctx.strokeStyle =
          i % 18 === 0
            ? `rgba(${sr}, ${sg}, ${sb}, 0.72)`
            : i % 6 === 0
              ? `rgba(${pr}, ${pg}, ${pb}, 0.55)`
              : 'rgba(255, 255, 255, 0.12)';
        ctx.lineWidth = i % 6 === 0 ? 1.4 : 0.8;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
        ctx.lineTo(cx + Math.cos(a) * outer, cy + Math.sin(a) * outer);
        ctx.stroke();
      }

      // Three rotating concentric neural orbitals
      const orbits = [
        { rx: baseR * 0.92 * pulse, ry: baseR * 0.36 * pulse, rot: phase * 0.7, ruby: false, width: 1.35 },
        { rx: baseR * 0.84, ry: baseR * 0.4 * pulse, rot: -phase * 0.55 + Math.PI / 3, ruby: true, width: 1.1 },
        { rx: baseR * 0.72 * pulse, ry: baseR * 0.68, rot: phase * 0.4 + (2 * Math.PI) / 3, ruby: false, width: 1 },
      ];

      for (const orb of orbits) {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(orb.rot);
        ctx.strokeStyle = orb.ruby
          ? `rgba(${sr}, ${sg}, ${sb}, 0.48)`
          : `rgba(${pr}, ${pg}, ${pb}, 0.45)`;
        ctx.lineWidth = orb.width;
        ctx.beginPath();
        ctx.ellipse(0, 0, orb.rx, orb.ry, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Neural particle nodes + dynamic synaptic connections
      const points = particles.map((p, idx) => {
        const theta = p.angle + phase * p.speed;
        const tilt = idx % 2 === 0 ? 0.58 : -0.64;
        const r = baseR * p.orbit * (idx % 3 === 0 ? pulse : 1);
        const px = Math.cos(theta) * r;
        const py = Math.sin(theta) * r * Math.cos(tilt);
        const rot = phase * (idx % 2 === 0 ? 0.25 : -0.2);
        const x = cx + px * Math.cos(rot) - py * Math.sin(rot);
        const y = cy + px * Math.sin(rot) + py * Math.cos(rot);
        return { x, y, radius: p.radius, ruby: p.ruby };
      });

      for (let i = 0; i < points.length; i++) {
        for (let j = i + 1; j < points.length; j++) {
          const dx = points[i].x - points[j].x;
          const dy = points[i].y - points[j].y;
          const dist = Math.hypot(dx, dy);
          if (dist < size * 0.2) {
            const alpha = (1 - dist / (size * 0.2)) * 0.28;
            ctx.strokeStyle =
              points[i].ruby || points[j].ruby
                ? `rgba(${sr}, ${sg}, ${sb}, ${alpha})`
                : `rgba(${pr}, ${pg}, ${pb}, ${alpha})`;
            ctx.lineWidth = 0.8;
            ctx.beginPath();
            ctx.moveTo(points[i].x, points[i].y);
            ctx.lineTo(points[j].x, points[j].y);
            ctx.stroke();
          }
        }
      }

      for (const pt of points) {
        ctx.fillStyle = pt.ruby
          ? `rgba(${sr}, ${sg}, ${sb}, 0.9)`
          : `rgba(${pr}, ${pg}, ${pb}, 0.92)`;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.radius, 0, Math.PI * 2);
        ctx.fill();
      }

      // Central Energy Core
      const coreR = baseR * 0.26 * pulse;
      const coreGrad = ctx.createRadialGradient(cx, cy, 1, cx, cy, coreR * 1.4);
      coreGrad.addColorStop(0, `rgba(255, 255, 255, 0.95)`);
      coreGrad.addColorStop(0.28, `rgba(${pr}, ${pg}, ${pb}, 0.9)`);
      coreGrad.addColorStop(0.75, `rgba(${sr}, ${sg}, ${sb}, 0.25)`);
      coreGrad.addColorStop(1, 'rgba(8, 9, 9, 0)');
      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, coreR * 1.4, 0, Math.PI * 2);
      ctx.fill();

      // Core Inner Iris Ring
      ctx.strokeStyle = `rgba(${pr}, ${pg}, ${pb}, 0.85)`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(cx, cy, coreR * 0.72, 0, Math.PI * 2);
      ctx.stroke();

      ctx.restore();

      if (!prefersReduced) {
        rafId = requestAnimationFrame(drawFrame);
      }
    };

    rafId = requestAnimationFrame(drawFrame);
    return () => cancelAnimationFrame(rafId);
  }, [size, reducedMotion]);

  const activeCfg = STATE_CONFIG[state] || STATE_CONFIG.idle;

  return (
    <div
      className={`relative inline-flex flex-col items-center justify-center select-none ${className}`}
      onMouseMove={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        const nx = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
        const ny = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
        pointerRef.current = { x: nx, y: ny, active: true };
      }}
      onMouseLeave={() => {
        pointerRef.current = { x: 0, y: 0, active: false };
      }}
    >
      <button
        type="button"
        onClick={onInteract}
        aria-label={`IRNIX Neural-Core — state: ${activeCfg.label}`}
        className="group relative flex items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-[#C6A052]"
        style={{ width: size, height: size }}
      >
        <canvas
          ref={canvasRef}
          style={{ width: size, height: size }}
          className="block rounded-full"
        />
      </button>
      <div className="mt-1 flex items-center gap-2 font-mono text-[11px] tracking-[0.16em] uppercase">
        <span
          className={
            state === 'error'
              ? 'text-[#E8A3A3]'
              : state === 'success'
                ? 'text-[#34D399]'
                : 'text-[#C6A052]'
          }
        >
          {activeCfg.label}
        </span>
      </div>
    </div>
  );
};
