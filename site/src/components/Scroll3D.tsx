import React, { useRef, useState } from 'react';
import { motion, useReducedMotion, useScroll, useSpring, useTransform } from 'motion/react';

/**
 * ScrollRise3D — Smoothly rises elements upward out of 3D space (translateY + rotateX + scale)
 * continuously driven by the user's scroll position. GPU-composited and reduced-motion safe.
 */
export function ScrollRise3D({
  children,
  className = '',
  distance = 90,
  tilt = 16,
  scaleFrom = 0.92,
  delay = 0,
}: {
  children: React.ReactNode;
  className?: string;
  distance?: number;
  tilt?: number;
  scaleFrom?: number;
  delay?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ['start end', 'start 0.72'],
  });
  const smooth = useSpring(scrollYProgress, {
    stiffness: 110,
    damping: 24,
    mass: 0.65,
  });

  const y = useTransform(smooth, [0, 1], [distance + delay * 28, 0]);
  const rotateX = useTransform(smooth, [0, 1], [tilt, 0]);
  const scale = useTransform(smooth, [0, 1], [scaleFrom, 1]);
  const opacity = useTransform(smooth, [0, 0.35, 1], [0.08, 0.75, 1]);

  if (reduced) {
    return <div className={className}>{children}</div>;
  }

  return (
    <div ref={ref} className={`[perspective:1200px] ${className}`}>
      <motion.div
        style={{ y, rotateX, scale, opacity, transformOrigin: '50% 100%', willChange: 'transform, opacity' }}
        className="h-full [transform-style:preserve-3d]"
      >
        {children}
      </motion.div>
    </div>
  );
}

/**
 * ScrollFloatImage3D — Makes a 3D CGI render rise dramatically upward with parallax depth
 * and subtle 3D counter-rotation as the viewport scrolls across it.
 */
export function ScrollFloatImage3D({
  src,
  alt,
  className = '',
  glowColor = 'rgba(16, 185, 129, 0.38)',
  direction = 'left',
}: {
  src: string;
  alt: string;
  className?: string;
  glowColor?: string;
  direction?: 'left' | 'right';
}) {
  const ref = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ['start end', 'end start'],
  });
  const smooth = useSpring(scrollYProgress, { stiffness: 90, damping: 22, mass: 0.7 });

  const y = useTransform(smooth, [0, 0.5, 1], [110, 0, -90]);
  const rotateX = useTransform(smooth, [0, 0.5, 1], [18, 0, -10]);
  const rotateY = useTransform(smooth, [0, 0.5, 1], direction === 'left' ? [-18, 0, 14] : [18, 0, -14]);
  const scale = useTransform(smooth, [0, 0.45, 1], [0.84, 1.03, 0.96]);
  const ringScale = useTransform(smooth, [0, 0.5, 1], [0.7, 1.08, 0.9]);
  const ringOpacity = useTransform(smooth, [0, 0.45, 0.9], [0.15, 0.85, 0.25]);

  return (
    <div ref={ref} className={`relative flex items-center justify-center [perspective:1400px] ${className}`}>
      {/* Volumetric radial glow behind 3D artwork */}
      <motion.div
        aria-hidden
        style={reduced ? undefined : { scale: ringScale, opacity: ringOpacity }}
        className="pointer-events-none absolute inset-6 rounded-full blur-3xl"
      >
        <div className="w-full h-full rounded-full" style={{ background: `radial-gradient(circle, ${glowColor} 0%, transparent 68%)` }} />
      </motion.div>

      {/* Tilted 3D holographic pedestal ring */}
      <motion.div
        aria-hidden
        style={reduced ? undefined : { scale: ringScale, opacity: ringOpacity, rotateX: 74 }}
        className="pointer-events-none absolute -bottom-2 w-[78%] aspect-square rounded-full border border-emerald-400/30 shadow-[0_0_50px_rgba(16,185,129,0.22)]"
      />
      <motion.div
        aria-hidden
        style={reduced ? undefined : { scale: ringScale, opacity: ringOpacity, rotateX: 74 }}
        className="pointer-events-none absolute -bottom-5 w-[56%] aspect-square rounded-full border border-cyan-300/25"
      />

      {/* Rising 3D Render */}
      <motion.div
        style={reduced ? undefined : { y, rotateX, rotateY, scale, willChange: 'transform' }}
        className="relative z-10 w-full max-w-[360px] sm:max-w-[420px] [transform-style:preserve-3d]"
      >
        <img
          src={src}
          alt={alt}
          loading="lazy"
          decoding="async"
          className="w-full h-auto rounded-3xl mix-blend-screen mask-radial-fade select-none pointer-events-none drop-shadow-[0_30px_50px_rgba(16,185,129,0.22)]"
        />
      </motion.div>
    </div>
  );
}

/**
 * Tilt3DCard — Interactive 3D perspective card with pointer-tracking specular highlight.
 */
export function Tilt3DCard({
  children,
  className = '',
  maxTilt = 7,
  dark = false,
}: {
  children: React.ReactNode;
  className?: string;
  maxTilt?: number;
  dark?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  const [style, setStyle] = useState({ rx: 0, ry: 0, gx: 50, gy: 50, active: false });

  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (reduced || e.pointerType === 'touch' || !ref.current) return;
    const rect = ref.current.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    setStyle({
      rx: (0.5 - py) * maxTilt * 2,
      ry: (px - 0.5) * maxTilt * 2,
      gx: px * 100,
      gy: py * 100,
      active: true,
    });
  };

  const onLeave = () => setStyle({ rx: 0, ry: 0, gx: 50, gy: 50, active: false });

  return (
    <div
      ref={ref}
      onPointerMove={onMove}
      onPointerLeave={onLeave}
      className={`relative [perspective:1000px] ${className}`}
    >
      <div
        style={{
          transform: reduced ? undefined : `rotateX(${style.rx.toFixed(2)}deg) rotateY(${style.ry.toFixed(2)}deg) translateZ(0)`,
          transition: style.active ? 'transform 110ms ease-out' : 'transform 480ms cubic-bezier(0.22, 1, 0.36, 1)',
          transformStyle: 'preserve-3d',
          willChange: 'transform',
        }}
        className="relative h-full w-full"
      >
        {children}
        {!reduced && (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 rounded-[inherit] transition-opacity duration-300"
            style={{
              opacity: style.active ? 1 : 0,
              background: dark
                ? `radial-gradient(360px circle at ${style.gx}% ${style.gy}%, rgba(52,211,153,0.16), transparent 60%)`
                : `radial-gradient(360px circle at ${style.gx}% ${style.gy}%, rgba(16,185,129,0.12), transparent 60%)`,
            }}
          />
        )}
      </div>
    </div>
  );
}

/**
 * Hero3DStage — Interactive & scroll-reactive floating 3D server cube centerpiece for the hero.
 */
export function Hero3DStage() {
  const stageRef = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  const [tilt, setTilt] = useState({ rx: 0, ry: 0 });
  const { scrollY } = useScroll();
  const smoothScroll = useSpring(scrollY, { stiffness: 100, damping: 24 });
  const scrollYShift = useTransform(smoothScroll, [0, 700], [0, -110]);
  const scrollRotateX = useTransform(smoothScroll, [0, 700], [0, 14]);
  const scrollScale = useTransform(smoothScroll, [0, 700], [1, 1.08]);

  const handleMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (reduced || e.pointerType === 'touch' || !stageRef.current) return;
    const r = stageRef.current.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width - 0.5;
    const py = (e.clientY - r.top) / r.height - 0.5;
    setTilt({ rx: -py * 16, ry: px * 18 });
  };

  return (
    <div
      ref={stageRef}
      onPointerMove={handleMove}
      onPointerLeave={() => setTilt({ rx: 0, ry: 0 })}
      className="relative mx-auto w-full max-w-[440px] lg:max-w-[500px] aspect-square flex items-center justify-center [perspective:1400px] select-none"
    >
      {/* Multi-layer ambient glow */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-4 rounded-full blur-3xl opacity-80"
        style={{
          background:
            'radial-gradient(circle at 50% 45%, rgba(16,185,129,0.34), rgba(6,182,212,0.18) 45%, transparent 72%)',
        }}
      />

      {/* Orbital 3D rings */}
      <div
        aria-hidden
        className="pointer-events-none absolute w-[88%] h-[88%] rounded-full border border-emerald-400/20 animate-spin-slower"
        style={{ transform: 'rotateX(68deg) rotateY(-14deg)' }}
      />
      <div
        aria-hidden
        className="pointer-events-none absolute w-[72%] h-[72%] rounded-full border border-dashed border-cyan-300/25 animate-spin-reverse-slower"
        style={{ transform: 'rotateX(72deg) rotateY(16deg)' }}
      />

      {/* Main scroll-rising + mouse-tilting 3D cube */}
      <motion.div
        style={reduced ? undefined : { y: scrollYShift, rotateX: scrollRotateX, scale: scrollScale }}
        initial={reduced ? undefined : { opacity: 0, y: 60, scale: 0.88 }}
        animate={reduced ? undefined : { opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
        className="relative w-full h-full flex items-center justify-center [transform-style:preserve-3d]"
      >
        <div
          style={{
            transform: reduced ? undefined : `rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`,
            transition: tilt.rx === 0 && tilt.ry === 0 ? 'transform 600ms cubic-bezier(0.22,1,0.36,1)' : 'transform 120ms ease-out',
            transformStyle: 'preserve-3d',
          }}
          className="relative w-[84%] sm:w-[86%] aspect-square flex items-center justify-center"
        >
          <img
            src="/3d-server-cube.webp"
            alt="سرور ابری سه‌بعدی اَبرین — NVMe SSD آمریکا"
            width={768}
            height={768}
            fetchPriority="high"
            className="w-full h-full object-contain mix-blend-screen mask-radial-fade animate-float-slow drop-shadow-[0_28px_55px_rgba(16,185,129,0.28)]"
          />

          {/* Orbiting 3D Glass Telemetry Chips */}
          <div
            style={{ transform: 'translateZ(55px)' }}
            className="animate-float-delayed absolute top-5 right-0 sm:-right-3 rounded-2xl bg-[#0B1320]/85 backdrop-blur-xl border border-emerald-400/35 px-3.5 py-2.5 shadow-[0_14px_35px_rgba(0,0,0,0.45)]"
          >
            <div className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
              <span className="text-[11px] font-black text-white">US-East Ohio</span>
            </div>
            <div className="text-[10px] text-emerald-300 font-semibold mt-0.5 ltr text-right">IPv4 + IPv6 Dual-Stack</div>
          </div>

          <div
            style={{ transform: 'translateZ(70px)' }}
            className="animate-float-slow absolute bottom-10 -left-1 sm:-left-4 rounded-2xl bg-[#0B1320]/88 backdrop-blur-xl border border-cyan-400/35 px-3.5 py-2.5 shadow-[0_14px_35px_rgba(0,0,0,0.45)]"
          >
            <div className="text-[10px] text-slate-400 font-semibold">شروع قیمت ماهیانه</div>
            <div className="text-sm font-black text-emerald-300 tabular-nums mt-0.5">۱,۵۵۰,۰۰۰ تومان</div>
            <div className="text-[10px] text-cyan-300 font-bold">۵۰٪ ارزان‌تر از بازار</div>
          </div>

          <div
            style={{ transform: 'translateZ(42px)' }}
            className="hidden sm:block animate-float-delayed absolute bottom-2 right-6 rounded-xl bg-white/10 backdrop-blur-xl border border-white/20 px-3 py-1.5 shadow-xl"
          >
            <span className="text-[11px] font-extrabold text-white">Linux &amp; Windows • ۹۹.۹۵٪</span>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
