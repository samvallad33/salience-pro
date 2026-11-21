// Memory Cinema — High-DPI 60fps Volumetric Particle & Nebula Fallback Renderer.
// Guarantees Apple iOS Safari & non-WebGPU browsers receive a breathtaking live
// 3D-projected particle storm, clashing duotone nebula, shockwave detonations, and
// interactive touch/pointer parallax instead of a blank black captions screen.

import type { SemanticRole } from './storm';

const CLASH_PAIRS: Array<{ outer: [number, number, number]; inner: [number, number, number] }> = [
	{ outer: [0, 218, 255], inner: [255, 72, 38] }, // Ice vs Fire
	{ outer: [142, 255, 24], inner: [255, 22, 145] }, // Acid vs Blood
	{ outer: [255, 210, 48], inner: [164, 48, 255] }, // Gold vs Violet
	{ outer: [24, 245, 168], inner: [255, 42, 92] }, // Mint vs Crimson
	{ outer: [46, 134, 255], inner: [255, 184, 24] }, // Electric vs Gold
];

interface Particle {
	theta: number;
	phi: number;
	rBase: number;
	inner: boolean;
	phase: number;
	size: number;
	speed: number;
}

export class FallbackCinemaCanvas {
	private container: HTMLElement;
	private canvas: HTMLCanvasElement;
	private ctx: CanvasRenderingContext2D;
	private particles: Particle[] = [];
	private stars: Array<{ x: number; y: number; r: number; a: number; ph: number }> = [];
	private w = 1;
	private h = 1;
	private dpr = 1;
	private time = 0;
	private clash = 0;
	private world = 0;
	private burst = 0;
	private tension = 0.3;
	private flythrough = 0;
	private role: SemanticRole = 'anchor';
	private yaw = 0;
	private pitch = 0;
	private disposed = false;

	constructor(container: HTMLElement) {
		this.container = container;
		this.canvas = document.createElement('canvas');
		this.canvas.style.width = '100%';
		this.canvas.style.height = '100%';
		this.canvas.style.display = 'block';
		const ctx = this.canvas.getContext('2d', { alpha: false });
		if (!ctx) throw new Error('Canvas2D unavailable');
		this.ctx = ctx;
		this.container.appendChild(this.canvas);
		this.seed();
		this.resize();
	}

	private seed(): void {
		const isPhone = typeof window !== 'undefined' && window.innerWidth < 768;
		const count = isPhone ? 1200 : 2200;
		for (let i = 0; i < count; i++) {
			const inner = i % 3 === 0;
			const u = Math.random();
			const v = Math.random();
			this.particles.push({
				theta: u * Math.PI * 2,
				phi: Math.acos(2 * v - 1),
				rBase: inner ? 0.32 + Math.random() * 0.22 : 0.62 + Math.random() * 0.38,
				inner,
				phase: Math.random() * Math.PI * 2,
				size: inner ? 1.1 + Math.random() * 1.4 : 1.0 + Math.random() * 1.9,
				speed: (inner ? -0.45 : 0.28) * (0.7 + Math.random() * 0.6),
			});
		}
		for (let i = 0; i < 180; i++) {
			this.stars.push({
				x: Math.random(),
				y: Math.random(),
				r: 0.5 + Math.random() * 1.4,
				a: 0.2 + Math.random() * 0.6,
				ph: Math.random() * Math.PI * 2,
			});
		}
	}

	resize(): void {
		if (this.disposed) return;
		this.dpr = Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 2);
		this.w = Math.max(1, this.container.clientWidth);
		this.h = Math.max(1, this.container.clientHeight);
		this.canvas.width = Math.floor(this.w * this.dpr);
		this.canvas.height = Math.floor(this.h * this.dpr);
	}

	transitionTo(role: SemanticRole, beatIndex = 0, tension = 0.5): void {
		this.role = role;
		this.world = beatIndex % 7;
		this.clash = beatIndex % CLASH_PAIRS.length;
		this.tension = tension;
		this.burst = role === 'contradiction' ? 1.0 : 0.72;
	}

	dreamBeat(): void {
		this.world = (this.world + 1 + Math.floor(Math.random() * 4)) % 7;
		this.clash = (this.clash + 1) % CLASH_PAIRS.length;
		this.burst = 0.92;
		this.tension = 0.65;
	}

	setFlythrough(s: number): void {
		this.flythrough = Math.max(0, Math.min(1, s));
	}

	setParallax(yaw: number, pitch: number): void {
		this.yaw = yaw;
		this.pitch = pitch;
	}

	render(dt: number): void {
		if (this.disposed) return;
		const step = Math.min(Math.max(dt, 0), 0.05);
		this.time += step;
		this.burst = Math.max(0, this.burst - step * 0.55);

		const ctx = this.ctx;
		const W = this.canvas.width;
		const H = this.canvas.height;
		const cx = W * 0.5;
		const cy = H * 0.5;
		const scale = Math.min(W, H) * (0.36 + this.flythrough * 0.14);
		const pair = CLASH_PAIRS[this.clash];

		// Soft trail persistence for luminous cinema motion blur.
		ctx.globalCompositeOperation = 'source-over';
		ctx.fillStyle = `rgba(3, 3, 12, ${0.26 - this.flythrough * 0.08})`;
		ctx.fillRect(0, 0, W, H);

		// Deep volumetric nebula core + opposing rim glow.
		const grad = ctx.createRadialGradient(cx, cy, scale * 0.05, cx, cy, scale * 1.45);
		const [ir, ig, ib] = this.role === 'contradiction' ? [255, 36, 86] : pair.inner;
		const [or, og, ob] = pair.outer;
		grad.addColorStop(0, `rgba(${ir}, ${ig}, ${ib}, ${0.14 + this.burst * 0.16})`);
		grad.addColorStop(0.42, `rgba(${or}, ${og}, ${ob}, ${0.08 + this.tension * 0.06})`);
		grad.addColorStop(1, 'rgba(2, 2, 10, 0)');
		ctx.fillStyle = grad;
		ctx.fillRect(0, 0, W, H);

		// Subtle background cosmic starfield.
		ctx.globalCompositeOperation = 'lighter';
		for (const s of this.stars) {
			const tw = 0.45 + 0.55 * Math.sin(this.time * 1.1 + s.ph);
			ctx.fillStyle = `rgba(210, 220, 255, ${s.a * tw * 0.55})`;
			ctx.beginPath();
			ctx.arc(s.x * W, s.y * H, s.r * this.dpr, 0, Math.PI * 2);
			ctx.fill();
		}

		// Shockwave detonation halo ring on beat arrivals.
		if (this.burst > 0.02) {
			const ringR = scale * (0.35 + (1 - this.burst) * 1.15);
			ctx.strokeStyle = `rgba(${or}, ${og}, ${ob}, ${this.burst * 0.35})`;
			ctx.lineWidth = (1.5 + this.burst * 3.0) * this.dpr;
			ctx.beginPath();
			ctx.arc(cx, cy, ringR, 0, Math.PI * 2);
			ctx.stroke();
		}

		// 3D-projected semantic particle storm (dual counter-rotating inner/outer shells).
		const rotY = this.time * 0.24 + this.yaw * 1.8;
		const rotX = Math.sin(this.time * 0.16) * 0.35 + this.pitch * 1.4;
		const cyR = Math.cos(rotY);
		const syR = Math.sin(rotY);
		const cxR = Math.cos(rotX);
		const sxR = Math.sin(rotX);
		const fov = 2.6 - this.flythrough * 0.5;
		const chaos = this.role === 'contradiction' ? 0.24 : 0.07;

		for (let i = 0; i < this.particles.length; i++) {
			const p = this.particles[i];
			const ang = p.theta + this.time * p.speed + (this.world % 3) * 0.4 * Math.sin(p.phi * 3);
			const wave = 1 + Math.sin(this.time * 1.6 + p.phase + this.world) * chaos + this.burst * 0.32;
			const r = p.rBase * wave;
			const sp = Math.sin(p.phi);
			let x = sp * Math.cos(ang) * r;
			let y = Math.cos(p.phi) * r * (this.world === 5 ? 0.25 : 1);
			let z = sp * Math.sin(ang) * r;

			// Apply world-specific geometric modulation (galaxy / lattice / flower).
			if (this.world === 4) {
				x = Math.round(x * 5) / 5;
				y = Math.round(y * 5) / 5;
				z = Math.round(z * 5) / 5;
			} else if (this.world === 6) {
				const petal = 1 + 0.35 * Math.sin(ang * 5 + this.time);
				x *= petal;
				z *= petal;
			}

			// Rotate around Y then X.
			const x1 = x * cyR - z * syR;
			const z1 = x * syR + z * cyR;
			const y2 = y * cxR - z1 * sxR;
			const z2 = y * sxR + z1 * cxR;

			const depth = fov / Math.max(0.45, fov + z2);
			const sx = cx + x1 * scale * depth;
			const sy = cy + y2 * scale * depth;
			const rad = p.size * depth * this.dpr * (1 + this.burst * 0.35);

			const rgb = p.inner
				? this.role === 'contradiction'
					? [255, 42, 92]
					: pair.inner
				: pair.outer;
			const alpha = Math.min(0.92, (0.28 + 0.52 * depth) * (p.inner ? 0.85 : 0.72));
			ctx.fillStyle = `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})`;

			if (this.flythrough > 0.2) {
				// Velocity streak radiating outward during high-tension dive beats.
				const vx = (sx - cx) * this.flythrough * 0.06;
				const vy = (sy - cy) * this.flythrough * 0.06;
				ctx.strokeStyle = ctx.fillStyle;
				ctx.lineWidth = Math.max(0.8, rad * 0.9);
				ctx.beginPath();
				ctx.moveTo(sx, sy);
				ctx.lineTo(sx + vx, sy + vy);
				ctx.stroke();
			} else {
				ctx.fillRect(sx - rad * 0.5, sy - rad * 0.5, rad, rad);
			}
		}
	}

	dispose(): void {
		if (this.disposed) return;
		this.disposed = true;
		if (this.canvas.parentNode) {
			this.canvas.parentNode.removeChild(this.canvas);
		}
	}
}
