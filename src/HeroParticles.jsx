import { useEffect, useRef } from "react";

const PARTICLE_COLORS = [
  "#f7a8c4",
  "#c3b0ff",
  "#a8c4ff",
  "#8fd6ff",
  "#9fe3c4",
  "#f7d38a",
  "#f6b48f",
];

// A slow drifting field of soft rainbow dashes behind the hero copy.
export default function HeroParticles() {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const context = canvas.getContext("2d");
    if (!context) return undefined;

    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let frame = 0;
    let particles = [];
    let running = true;

    const build = () => {
      const { width, height } = canvas.getBoundingClientRect();
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      context.setTransform(dpr, 0, 0, dpr, 0, 0);

      const count = Math.round(
        Math.min(170, Math.max(44, (width * height) / 6200))
      );
      particles = Array.from({ length: count }, () => ({
        x: Math.random() * width,
        y: Math.random() * height,
        length: 3.5 + Math.random() * 8,
        width: 1 + Math.random() * 1.7,
        angle: Math.random() * Math.PI,
        spin: (Math.random() - 0.5) * 0.004,
        speed: 0.12 + Math.random() * 0.4,
        drift: (Math.random() - 0.5) * 0.22,
        color: PARTICLE_COLORS[Math.floor(Math.random() * PARTICLE_COLORS.length)],
        alpha: 0.3 + Math.random() * 0.45,
      }));
    };

    const draw = () => {
      const { width, height } = canvas.getBoundingClientRect();
      context.clearRect(0, 0, width, height);
      context.lineCap = "round";
      for (const particle of particles) {
        context.save();
        context.translate(particle.x, particle.y);
        context.rotate(particle.angle);
        context.globalAlpha = particle.alpha;
        context.strokeStyle = particle.color;
        context.lineWidth = particle.width;
        context.beginPath();
        context.moveTo(-particle.length / 2, 0);
        context.lineTo(particle.length / 2, 0);
        context.stroke();
        context.restore();
      }
      context.globalAlpha = 1;
    };

    const step = () => {
      if (!running) return;
      const { width, height } = canvas.getBoundingClientRect();
      for (const particle of particles) {
        particle.y -= particle.speed;
        particle.x += particle.drift;
        particle.angle += particle.spin;
        if (particle.y < -12) {
          particle.y = height + 12;
          particle.x = Math.random() * width;
        }
        if (particle.x < -12) particle.x = width + 12;
        if (particle.x > width + 12) particle.x = -12;
      }
      draw();
      frame = window.requestAnimationFrame(step);
    };

    build();
    draw();
    if (!reduceMotion) frame = window.requestAnimationFrame(step);

    const handleResize = () => {
      build();
      draw();
    };
    const handleVisibility = () => {
      running = document.visibilityState === "visible";
      window.cancelAnimationFrame(frame);
      if (running && !reduceMotion) frame = window.requestAnimationFrame(step);
    };

    window.addEventListener("resize", handleResize);
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      running = false;
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", handleResize);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, []);

  return <canvas ref={canvasRef} className="hero-particles" aria-hidden="true" />;
}
