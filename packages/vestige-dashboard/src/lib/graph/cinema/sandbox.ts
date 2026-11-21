// Memory Cinema — the isolated WebGPU sandbox.
//
// Boots a SEPARATE WebGPU canvas + scene on Cinema launch. The legacy WebGL
// graph (nebula, grain, every current user's experience) is never touched —
// zero regression by construction. Inside the sandbox: the SemanticComputeStorm
// + selective MRT emissive bloom, driven by the CinemaDirector's beats.
//
// Everything here is dynamically imported (three/webgpu, three/tsl, storm.ts)
// so the heavy WebGPU bundle stays out of the main app. If WebGPU is
// unavailable, isSupported() returns false and the caller falls back to the
// camera-only flythrough on the existing canvas (captions still play).

import * as THREE from 'three';
import type { SemanticRole, SemanticComputeStorm } from './storm';

// The storm lives at the world origin, permanently. The camera always looks here
// and is clamped to a safe distance band so the subject can never leave frame.
const ORIGIN = new THREE.Vector3(0, 0, 0);
// Keep the camera in a narrow, fairly FAR band so the contained storm always
// sits comfortably small and centered in frame (a closer camera makes the cloud
// fill — and spill past — the edges once the bloom halo is added).
const MIN_CAM_DIST = 30;
const MAX_CAM_DIST = 44;

export function isWebGPUSupported(): boolean {
	return typeof navigator !== 'undefined' && 'gpu' in navigator;
}

interface SandboxDeps {
	WebGPURenderer: new (params: object) => {
		init: () => Promise<void>;
		setSize: (w: number, h: number) => void;
		setPixelRatio: (r: number) => void;
		renderAsync: (scene: THREE.Scene, camera: THREE.Camera) => Promise<void>;
		computeAsync: (node: unknown) => Promise<void>;
		domElement: HTMLCanvasElement;
		dispose?: () => void;
	};
	PostProcessing: new (renderer: unknown) => { renderAsync: () => Promise<void>; outputNode: unknown };
	StormCtor: typeof SemanticComputeStorm;
	tsl: typeof import('three/tsl');
	bloomMod: { bloom: (node: unknown, strength?: number, radius?: number, threshold?: number) => unknown };
}

export class CinemaSandbox {
	private container: HTMLElement;
	private deps!: SandboxDeps;
	private renderer!: SandboxDeps['WebGPURenderer']['prototype'];
	// Scene/camera are created in boot() from the three/webgpu module so every
	// object handed to the WebGPU renderer comes from the SAME Three.js instance
	// (avoids the "multiple instances of Three.js" incompatibility — the base
	// three import is used only for the shared Vector3 math type the director
	// mutates, which is identical across instances).
	private scene!: THREE.Scene;
	private camera!: THREE.PerspectiveCamera;
	private storm!: SemanticComputeStorm;
	private starfield: THREE.Points | null = null;
	private post: { renderAsync: () => Promise<void> } | null = null;
	private booted = false;

	/** Camera target the director drives; mirrored into camera.lookAt each frame. */
	readonly target = new THREE.Vector3(0, 0, 0);

	// FLYTHROUGH — when >0, relaxes the camera-distance clamp floor so the camera
	// can plunge inside the shell, and the storm stretches sprites along the
	// apparent motion vector. Camera velocity is derived per-frame from the
	// position delta (one Vector3, no compute). 0 = no streak (reduced-motion).
	private flythrough = 0;
	private tension = 0.3;
	private elapsed = 0;
	private prevCamPos = new THREE.Vector3();
	private camVel = new THREE.Vector3();

	constructor(container: HTMLElement) {
		this.container = container;
	}

	get cameraRef(): THREE.PerspectiveCamera {
		return this.camera;
	}

	/**
	 * Boot the WebGPU pipeline. Throws if WebGPU is unsupported or init fails —
	 * the caller treats a throw as "fall back to camera-only mode".
	 */
	async boot(): Promise<void> {
		if (this.booted) return;
		if (!isWebGPUSupported()) throw new Error('WebGPU not supported');

		// Dynamic imports keep three/webgpu out of the main bundle.
		const webgpu = (await import('three/webgpu')) as unknown as {
			WebGPURenderer: SandboxDeps['WebGPURenderer'];
			PostProcessing: SandboxDeps['PostProcessing'];
			Scene: new () => THREE.Scene;
			PerspectiveCamera: new (fov: number, aspect: number, near: number, far: number) => THREE.PerspectiveCamera;
			Color: new (hex: number) => THREE.Color;
			BufferGeometry: new () => THREE.BufferGeometry;
			Float32BufferAttribute: new (array: Float32Array, itemSize: number) => THREE.BufferAttribute;
			PointsMaterial: new (params: object) => THREE.PointsMaterial;
			Points: new (geom: THREE.BufferGeometry, mat: THREE.PointsMaterial) => THREE.Points;
		};
		const tsl = (await import('three/tsl')) as typeof import('three/tsl');
		// bloom() lives in the TSL display helpers; import the node module.
		const bloomMod = (await import(
			'three/examples/jsm/tsl/display/BloomNode.js'
		)) as unknown as SandboxDeps['bloomMod'];
		const { SemanticComputeStorm } = await import('./storm');

		this.deps = {
			WebGPURenderer: webgpu.WebGPURenderer,
			PostProcessing: webgpu.PostProcessing,
			StormCtor: SemanticComputeStorm,
			tsl,
			bloomMod,
		};

		// Fail loud if the dynamic import didn't yield the expected constructors,
		// instead of a cryptic "undefined is not a constructor" later.
		if (!webgpu.WebGPURenderer || !webgpu.Scene || !webgpu.PerspectiveCamera || !webgpu.Color) {
			throw new Error('[cinema] three/webgpu is missing expected exports');
		}

		// Build scene + camera from the SAME (webgpu) module instance the
		// renderer + storm use, so all objects are instance-compatible.
		const w = Math.max(1, this.container.clientWidth);
		const h = Math.max(1, this.container.clientHeight);
		this.scene = new webgpu.Scene();
		this.scene.background = new webgpu.Color(0x02020a);
		this.camera = new webgpu.PerspectiveCamera(60, w / h, 0.1, 2000);
		this.camera.position.set(0, 18, 60);

		const renderer = new this.deps.WebGPURenderer({ antialias: true, alpha: false });
		renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
		renderer.setSize(w, h);
		// CRITICAL FOOTGUN: WebGPU init is async. Must await before first render
		// or the canvas silently draws nothing.
		await renderer.init();
		this.container.appendChild(renderer.domElement);
		this.renderer = renderer;

		// The compute storm (150k GPU particles).
		this.storm = new this.deps.StormCtor(renderer, this.scene, {});

		// Deep cosmic 3,000-star backdrop orbiting far behind the storm so the figure
		// floats inside an infinite 3D universe instead of a flat void.
		try {
			if (webgpu.BufferGeometry && webgpu.Float32BufferAttribute && webgpu.PointsMaterial && webgpu.Points) {
				const starCount = 3000;
				const pos = new Float32Array(starCount * 3);
				const col = new Float32Array(starCount * 3);
				for (let i = 0; i < starCount; i++) {
					const u = Math.random();
					const v = Math.random();
					const theta = u * Math.PI * 2;
					const phi = Math.acos(2 * v - 1);
					const r = 140 + Math.random() * 420;
					pos[i * 3] = Math.sin(phi) * Math.cos(theta) * r;
					pos[i * 3 + 1] = Math.cos(phi) * r;
					pos[i * 3 + 2] = Math.sin(phi) * Math.sin(theta) * r;
					const tint = Math.random();
					if (tint < 0.25) { col[i * 3] = 0.65; col[i * 3 + 1] = 0.82; col[i * 3 + 2] = 1.0; }
					else if (tint < 0.45) { col[i * 3] = 1.0; col[i * 3 + 1] = 0.88; col[i * 3 + 2] = 0.68; }
					else if (tint < 0.60) { col[i * 3] = 0.82; col[i * 3 + 1] = 0.68; col[i * 3 + 2] = 1.0; }
					else { col[i * 3] = 0.92; col[i * 3 + 1] = 0.94; col[i * 3 + 2] = 1.0; }
				}
				const sGeom = new webgpu.BufferGeometry();
				sGeom.setAttribute('position', new webgpu.Float32BufferAttribute(pos, 3));
				sGeom.setAttribute('color', new webgpu.Float32BufferAttribute(col, 3));
				const sMat = new webgpu.PointsMaterial({
					size: 1.35,
					vertexColors: true,
					transparent: true,
					opacity: 0.68,
					depthWrite: false,
					sizeAttenuation: true,
				});
				this.starfield = new webgpu.Points(sGeom, sMat);
				this.scene.add(this.starfield);
			}
		} catch {
			this.starfield = null;
		}

		// Selective MRT bloom: scene pass emits an emissive MRT; bloom only the
		// emissive channel so the storm blazes against the void without washing
		// the whole frame to grey. Falls back to a plain pass if MRT setup
		// throws on a given driver.
		try {
			const { pass, mrt, output, emissive } = this.deps.tsl as unknown as {
				pass: (s: THREE.Scene, c: THREE.Camera) => {
					setMRT: (m: unknown) => void;
					getTextureNode: (name: string) => unknown;
				};
				mrt: (cfg: Record<string, unknown>) => unknown;
				output: unknown;
				emissive: unknown;
			};
			const scenePass = pass(this.scene, this.camera);
			if (typeof scenePass?.setMRT !== 'function' || typeof scenePass?.getTextureNode !== 'function') {
				throw new Error('three/tsl pass() API mismatch — setMRT/getTextureNode missing');
			}
			scenePass.setMRT(mrt({ output, emissive }));
			const outputTex = scenePass.getTextureNode('output');
			const emissiveTex = scenePass.getTextureNode('emissive');
			// Gentler bloom (strength 0.6, threshold 0.35) so it accents the bright
			// cores instead of washing the whole colored cloud to white.
			const bloomed = this.deps.bloomMod.bloom(emissiveTex, 0.6, 0.65, 0.35);
			const post = new this.deps.PostProcessing(renderer);
			(post as unknown as { outputNode: unknown }).outputNode = (
				outputTex as { add: (n: unknown) => unknown }
			).add(bloomed);
			this.post = post as unknown as { renderAsync: () => Promise<void> };
		} catch (e) {
			// MRT/bloom unavailable on this driver — render straight, no crash.
			console.warn('[cinema] selective bloom unavailable, rendering without MRT:', e);
			this.post = null;
		}

		this.booted = true;
	}

	/** Retarget the storm's MODE/ignition for a beat. The storm is permanently
	 * centered at the WORLD ORIGIN (see render) so it is always dead-center in
	 * frame — worldPos here only conveys which node, not where the storm sits.
	 * `act` lets the storm hold Act I dimmer (it opens too hot otherwise). */
	transitionTo(
		role: SemanticRole,
		_worldPos: THREE.Vector3,
		act: 'I' | 'II' | 'III' = 'II',
		beatIndex = 99
	): void {
		if (!this.booted) return;
		this.storm.transitionTo(role, ORIGIN, act, beatIndex);
	}

	/** Fire one endless-dream beat — a random crazier figure + color blast. Called
	 * on a timer after the scripted tour ends so the storm never sits idle. */
	dreamBeat(): void {
		if (!this.booted) return;
		this.storm.dreamBeat();
	}

	/** Flythrough strength 0..1. Relaxes the clamp floor so the camera can dive
	 * inside the shell, and drives the storm's velocity-stretch streak. Set to 0
	 * for reduced-motion (no streak, normal clamp). */
	setFlythrough(s: number): void {
		this.flythrough = THREE.MathUtils.clamp(s, 0, 1);
		if (this.booted) this.storm.setStreak(s);
	}

	/** Dramatic tension scalar 0..1 — modulates cinema lens FOV breathing & starfield drift. */
	setTension(t: number): void {
		this.tension = THREE.MathUtils.clamp(t, 0, 1);
	}

	/** Pass-through: set the storm streak strength directly. */
	setStreak(s: number): void {
		if (this.booted) this.storm.setStreak(s);
	}

	/** Pass-through: push view-space camera velocity to the storm. */
	setCameraVel(v: THREE.Vector3): void {
		if (this.booted) this.storm.setCameraVel(v);
	}

	/** Render one frame. The storm is pinned to the origin and the camera always
	 * looks at the origin, so the storm CANNOT leave the frame. The director
	 * varies only the camera's orbital position/angle (set via cameraRef), and we
	 * clamp that to a safe distance band here as a final guarantee. */
	async render(deltaSeconds: number): Promise<void> {
		if (!this.booted) return;
		const dtSafe = Math.max(0, Math.min(deltaSeconds, 0.05));
		this.elapsed += dtSafe;

		// Dynamic anamorphic cinema lens FOV breathing (56° calm → 70° warp plunge).
		const speedMag = this.camVel.length();
		const targetFov = THREE.MathUtils.clamp(56 + this.flythrough * 10 + this.tension * 4 + Math.min(speedMag * 0.12, 4), 52, 74);
		if (Math.abs(this.camera.fov - targetFov) > 0.02) {
			this.camera.fov += (targetFov - this.camera.fov) * (1 - Math.exp(-dtSafe * 3.2));
			this.camera.updateProjectionMatrix();
		}

		// Slowly drift the cosmic starfield so the whole universe breathes.
		if (this.starfield) {
			this.starfield.rotation.y += dtSafe * (0.012 + this.tension * 0.018);
			this.starfield.rotation.x = Math.sin(this.elapsed * 0.06) * 0.08;
		}

		// Camera velocity (world units / sec) from the position delta this frame —
		// one Vector3 subtract, no compute. Captured BEFORE the clamp so it tracks
		// the director's intended move (the clamp only rescues runaway distances).
		this.camVel.copy(this.camera.position).sub(this.prevCamPos).divideScalar(Math.max(deltaSeconds, 1e-3));
		this.prevCamPos.copy(this.camera.position);

		// Hard guarantee: clamp the camera into a distance band from origin so a
		// runaway director move can never push the subject out of view, then look
		// dead at the origin where the storm lives. Flythrough relaxes the floor
		// toward 6 so the camera can plunge inside the shell; the MAX clamp stands.
		const minDist = THREE.MathUtils.lerp(MIN_CAM_DIST, 6, this.flythrough);
		const distToOrigin = this.camera.position.length();
		if (distToOrigin < minDist || distToOrigin > MAX_CAM_DIST || !Number.isFinite(distToOrigin)) {
			const d = Math.min(MAX_CAM_DIST, Math.max(minDist, distToOrigin || MAX_CAM_DIST));
			if (distToOrigin > 1e-3) this.camera.position.setLength(d);
			else this.camera.position.set(0, 12, d);
		}
		this.camera.lookAt(ORIGIN);

		// Push view-space apparent particle velocity to the storm (negated world
		// camera velocity transformed into view space → the direction sprites
		// appear to streak). matrixWorldInverse is the previous frame's (the
		// renderer refreshes it during renderAsync below) — a one-frame lag that is
		// imperceptible for a streak direction.
		const camVelView = this.camVel
			.clone()
			.applyMatrix3(new THREE.Matrix3().setFromMatrix4(this.camera.matrixWorldInverse))
			.negate();
		this.storm.setCameraVel(camVelView);

		// Size the containment sphere to the camera's VERTICAL FOV at the origin
		// (the limiting dimension on a landscape frame). 0.82 lets the storm fill
		// most of the frame; the storm's internal shell sits well inside this and
		// the hard boundary snap keeps the bloom halo from spilling past the edge.
		const dist = this.camera.position.length();
		const vfov = (this.camera.fov * Math.PI) / 180;
		const fitRadius = Math.tan(vfov / 2) * dist * 0.82;
		this.storm.setContainRadius(fitRadius);

		await this.storm.update(deltaSeconds);
		if (this.post) await this.post.renderAsync();
		else await this.renderer.renderAsync(this.scene, this.camera);
	}

	resize(): void {
		if (!this.booted) return;
		const w = Math.max(1, this.container.clientWidth);
		const h = Math.max(1, this.container.clientHeight);
		this.camera.aspect = w / h;
		this.camera.updateProjectionMatrix();
		this.renderer.setSize(w, h);
	}

	dispose(): void {
		if (!this.booted) return;
		if (this.starfield) {
			this.scene.remove(this.starfield);
			this.starfield.geometry?.dispose();
			(this.starfield.material as THREE.Material | undefined)?.dispose?.();
			this.starfield = null;
		}
		this.storm?.dispose();
		this.renderer?.dispose?.();
		if (this.renderer?.domElement?.parentNode) {
			this.renderer.domElement.parentNode.removeChild(this.renderer.domElement);
		}
		this.booted = false;
	}
}
