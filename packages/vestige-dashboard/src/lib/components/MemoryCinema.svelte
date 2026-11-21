<script lang="ts">
	// Memory Cinema — the orchestration layer (Phase 4).
	//
	// Ties the three tiers together into one fullscreen experience:
	//   Tier 3 (always): BFS pathfinder + camera director drive the flythrough.
	//   Tier 2 (default): local structured captions from real node/edge data.
	//   Tier 1 (opt-in / when available): richer narration from a backend LLM
	//     endpoint, or the opt-in on-device model (lazy-loaded only on click).
	//   WebGPU storm renders if supported; otherwise camera + captions still play.
	//
	// Launches in an isolated overlay with its own canvas — the WebGL graph
	// underneath is never touched.

	import { onDestroy } from 'svelte';
	import * as THREE from 'three';
	import type { GraphNode, GraphEdge } from '$types';
	import { planCinemaPath, type CinemaPath, type CinemaBeat } from '$lib/graph/cinema/pathfinder';
	import { CinemaDirector } from '$lib/graph/cinema/director';
	import {
		resolveNarration,
		localCaptions,
		type CinemaNarration,
		type BeatNarration,
	} from '$lib/graph/cinema/narrator';
	import { computeSignals } from '$lib/graph/cinema/topology';
	import {
		planShotsDeterministic,
		resolveShots,
		type DirectorPlan,
		type ResolvedShot,
		type StormMode,
	} from '$lib/graph/cinema/auteur';
	import type { SemanticRole } from '$lib/graph/cinema/storm';
	import type { CinemaSandbox } from '$lib/graph/cinema/sandbox';
	import { CinemaSoundtrack } from '$lib/graph/cinema/soundtrack';
	import { FallbackCinemaCanvas } from '$lib/graph/cinema/fallback-canvas';

	interface Props {
		nodes: GraphNode[];
		edges: GraphEdge[];
		centerId: string;
		/** Optional Tier-1 backend narration fetcher (passed when backend supports it). */
		fetchBackendNarration?: () => Promise<BeatNarration[] | null>;
	}
	let { nodes, edges, centerId, fetchBackendNarration }: Props = $props();

	let open = $state(false);
	let stage = $state<'idle' | 'planning' | 'playing' | 'done'>('idle');
	let caption = $state('');
	let chip = $state('');
	let progress = $state(0);
	let beatIndex = $state(0);
	let totalBeats = $state(0);
	let narrationSource = $state<CinemaNarration['source'] | null>(null);
	let webgpuActive = $state(false);
	let fallbackActive = $state(false);
	let voiceOn = $state(false);
	let scoreOn = $state(true);
	let letterboxOn = $state(true);
	let paused = $state(false);
	let localAiOn = $state(false);
	// Hide all UI chrome (top bar + captions) for a clean demo capture. Toggle
	// with H. Default on; flip to off to record the pure storm with nothing
	// blocking the visuals.
	let cinemaChrome = $state(true);
	let statusLine = $state('');
	// Auteur (director) state surfaced in the overlay.
	let directorNote = $state(''); // the current shot's "why" (cites a real metric)
	let act = $state<'I' | 'II' | 'III'>('I');
	let tension = $state(0); // 0..1 for the tension sparkline
	let logline = $state('');
	let plan = $state<DirectorPlan | null>(null);
	// Dramatic Act Title Card & Anamorphic Optical Cut Flash state.
	let actCardTitle = $state('');
	let actCardSub = $state('');
	let cutFlashTone = $state<'none' | 'gold' | 'crimson'>('none');

	let canvasHost = $state<HTMLDivElement | undefined>(undefined);
	let sandbox: CinemaSandbox | null = null;
	let fallbackCanvas: FallbackCinemaCanvas | null = null;
	let soundtrack: CinemaSoundtrack | null = null;
	let director: CinemaDirector | null = null;
	let path: CinemaPath | null = null;
	let narration: CinemaNarration | null = null;
	let rafId = 0;
	let lastFrame = 0;
	let typeTimer: ReturnType<typeof setInterval> | null = null;
	let actCardTimer: ReturnType<typeof setTimeout> | null = null;
	let cutFlashTimer: ReturnType<typeof setTimeout> | null = null;
	let lastActShown = '';
	let renderFailures = 0;
	// ENDLESS DREAM MODE — after the tour ends, fire a new random crazier figure
	// on this timer so the storm never sits idle. ($state so the template's
	// "∞ dreaming" indicator reacts when it starts/stops.)
	let dreamTimer = $state<ReturnType<typeof setInterval> | null>(null);

	const reducedMotion =
		typeof window !== 'undefined' &&
		window.matchMedia('(prefers-reduced-motion: reduce)').matches;

	// ── INTERACTIVE PARALLAX ────────────────────────────────────────────────
	// Pointer/scroll/touch nudge the camera around the storm so the overlay feels
	// like a live toy, then converge back to 0 when idle so the scripted film is
	// never broken. None of this state is read in the template, so plain let/const
	// is correct (no $state needed). Frame-rate-independent easing via `damp`.
	const damp = (cur: number, tgt: number, lambda: number, dt: number) =>
		cur + (tgt - cur) * (1 - Math.exp(-lambda * dt));
	const pointer = { x: 0, y: 0 };
	const camOff = { yaw: 0, pitch: 0 };
	let zoomTarget = 0,
		zoomLive = 0;
	let lastInputAt = 0; // performance.now() of the last pointer/scroll/touch input
	const IDLE_MS = 2500,
		MAX_YAW = 0.35,
		MAX_PITCH = 0.22;
	const markInput = () => {
		lastInputAt = performance.now();
	};

	// Deterministic layout: spread path nodes on a gentle spiral so the camera
	// has distinct world positions to fly between (independent of the WebGL
	// graph's internal coordinates — keeps the sandbox isolated).
	// Lay the beat nodes out on a TIGHT, BOUNDED shell centered on the origin —
	// fixed radius, no per-beat growth. Earlier this grew (22 + i*6) so each beat
	// sat farther out and the camera+storm marched off into space ("flying off").
	// A bounded shell keeps the whole composition centered; cinematic variety
	// comes from the camera angle/move/standoff, not from translating across a
	// huge volume. The focused node is always re-centered by recenterOn() below.
	const SHELL_RADIUS = 14;
	function layoutPositions(p: CinemaPath): Map<string, THREE.Vector3> {
		const pos = new Map<string, THREE.Vector3>();
		const n = p.beats.length;
		for (let i = 0; i < n; i++) {
			// Distribute beats evenly on a sphere (golden-angle spiral) so they
			// never clump and never exceed SHELL_RADIUS from center.
			const t = n > 1 ? i / (n - 1) : 0.5;
			const y = 1 - t * 2; // 1..-1
			const r = Math.sqrt(Math.max(0, 1 - y * y));
			const theta = i * 2.399963; // golden angle
			pos.set(
				p.beats[i].nodeId,
				new THREE.Vector3(
					Math.cos(theta) * r * SHELL_RADIUS,
					y * SHELL_RADIUS * 0.5,
					Math.sin(theta) * r * SHELL_RADIUS
				)
			);
		}
		return pos;
	}


	function speak(text: string) {
		if (!voiceOn || typeof speechSynthesis === 'undefined') return;
		try {
			speechSynthesis.cancel();
			const u = new SpeechSynthesisUtterance(text);
			u.rate = 0.98;
			u.pitch = 1.0;
			speechSynthesis.speak(u);
		} catch {
			/* voice unavailable — captions carry it */
		}
	}

	// Typewriter caption stream so text "arrives" with the camera.
	function streamCaption(text: string) {
		if (typeTimer) clearInterval(typeTimer);
		caption = '';
		if (reducedMotion) {
			caption = text;
			return;
		}
		let i = 0;
		typeTimer = setInterval(() => {
			caption = text.slice(0, ++i);
			if (i >= text.length && typeTimer) {
				clearInterval(typeTimer);
				typeTimer = null;
			}
		}, 18);
	}

	// Map the director's StormMode to the storm runtime's SemanticRole. 'surprise'
	// is a Phase-3 storm mode; until then it reads as 'connection'.
	function stormRole(mode: StormMode): SemanticRole {
		return mode === 'surprise' ? 'connection' : mode;
	}

	const ACT_SUBTITLES: Record<'I' | 'II' | 'III', string> = {
		I: 'AWAKENING',
		II: 'FRACTURE',
		III: 'RESOLUTION',
	};

	function flashActCard(title: string, sub: string) {
		if (reducedMotion) return;
		if (actCardTimer) clearTimeout(actCardTimer);
		actCardTitle = title;
		actCardSub = sub;
		actCardTimer = setTimeout(() => {
			actCardTitle = '';
			actCardSub = '';
		}, 2100);
	}

	function triggerCutFlash(tone: 'gold' | 'crimson') {
		if (reducedMotion) return;
		if (cutFlashTimer) clearTimeout(cutFlashTimer);
		cutFlashTone = tone;
		cutFlashTimer = setTimeout(() => {
			cutFlashTone = 'none';
		}, 520);
	}

	function onBeat(beat: CinemaBeat, index: number, shot: ResolvedShot | null) {
		beatIndex = index + 1;
		const text = narration?.beats[index]?.text ?? beat.node.label ?? '';
		chip = narration?.beats[index]?.chip ?? '';
		streamCaption(text);
		speak(text);
		// Surface the director's intent for this shot — the "why", act, tension.
		if (shot) {
			directorNote = shot.why;
			act = shot.act;
			tension = shot.tension;
			soundtrack?.setTension(shot.tension);
			soundtrack?.cue(shot.scoreCue);
			if (shot.act !== lastActShown) {
				lastActShown = shot.act;
				flashActCard(`ACT ${shot.act}`, ACT_SUBTITLES[shot.act]);
			}
			if (shot.cut === 'hard_cut' || shot.stormMode === 'contradiction') {
				triggerCutFlash('crimson');
			} else if (shot.cut === 'match_cut' || shot.stormMode === 'surprise') {
				triggerCutFlash('gold');
			}
		}
		const mode: StormMode = shot?.stormMode ?? 'connection';
		const energy = shot?.tension ?? 0;
		if (sandbox && webgpuActive) {
			const wp = currentPositions?.get(beat.nodeId);
			if (wp) {
				// Pass act + 0-based beat index so the storm holds Act I dimmer AND
				// fades in extra-soft on beats 0/1 (which otherwise wash to white).
				sandbox.transitionTo(stormRole(mode), wp, shot?.act ?? 'I', index);
			}
			sandbox.setTension(energy);
			// Drive flythrough strength from beat energy: high-tension beats fly
			// THROUGH the storm (relaxed clamp + streak); reduced-motion = no streak.
			sandbox.setFlythrough(reducedMotion ? 0 : energy * 0.85);
		} else if (fallbackCanvas && fallbackActive) {
			fallbackCanvas.transitionTo(stormRole(mode), index, energy);
			fallbackCanvas.setFlythrough(reducedMotion ? 0 : energy * 0.85);
		}
	}

	let currentPositions: Map<string, THREE.Vector3> | null = null;

	async function launch() {
		// Tear down any prior run so Replay never inherits stale state.
		cancelAnimationFrame(rafId);
		stopDreamMode();
		if (typeTimer) clearInterval(typeTimer);
		if (actCardTimer) clearTimeout(actCardTimer);
		if (cutFlashTimer) clearTimeout(cutFlashTimer);
		director?.stop();
		sandbox?.dispose();
		sandbox = null;
		fallbackCanvas?.dispose();
		fallbackCanvas = null;
		soundtrack?.dispose();
		soundtrack = null;
		director = null;
		narration = null;
		renderFailures = 0;
		directorNote = '';
		logline = '';
		plan = null;
		act = 'I';
		tension = 0;
		paused = false;
		lastActShown = '';
		actCardTitle = '';
		actCardSub = '';
		cutFlashTone = 'none';

		// Boot procedural Cinema Score synchronously inside the Launch tap gesture (iOS Safari compliant!).
		soundtrack = new CinemaSoundtrack();
		soundtrack.start(!scoreOn);

		open = true;
		stage = 'planning';
		statusLine = 'Planning a path through your memory…';
		caption = '';
		chip = '';
		progress = 0;
		beatIndex = 0;

		// Tier 3: plan the path (always works).
		path = planCinemaPath(nodes, edges, centerId, 7);
		totalBeats = path.beats.length;
		if (totalBeats === 0) {
			statusLine = 'Not enough memory to compose a tour yet.';
			stage = 'done';
			return;
		}
		currentPositions = layoutPositions(path);

		// THE AUTEUR: read the graph's dramatic structure and direct the film.
		// Tier 2 (deterministic) ships the hero; Tier 1 (LLM) lands in Phase 4.
		const signals = computeSignals(nodes, edges);
		plan = planShotsDeterministic(path, signals);
		logline = plan.logline;
		const shots = resolveShots(plan, path);
		act = shots[0]?.act ?? 'I';
		tension = shots[0]?.tension ?? 0;

		// Tiers 1/2: resolve narration (backend LLM → local captions).
		narration = await resolveNarration(path, localAiOn ? localAiFetcher() : fetchBackendNarration);
		narrationSource = narration.source;

		// Try the WebGPU storm; fall back to high-DPI procedural volumetric canvas on iOS Safari / non-WebGPU.
		webgpuActive = false;
		fallbackActive = false;
		if (canvasHost) {
			try {
				const { CinemaSandbox, isWebGPUSupported } = await import('$lib/graph/cinema/sandbox');
				if (isWebGPUSupported()) {
					sandbox = new CinemaSandbox(canvasHost);
					await sandbox.boot();
					webgpuActive = true;
				}
			} catch (e) {
				console.warn('[cinema] WebGPU sandbox unavailable, booting volumetric fallback:', e);
				sandbox = null;
				webgpuActive = false;
			}
			if (!webgpuActive) {
				try {
					fallbackCanvas = new FallbackCinemaCanvas(canvasHost);
					fallbackActive = true;
				} catch {
					fallbackCanvas = null;
					fallbackActive = false;
				}
			}
		}

		// Director drives the camera (sandbox camera if WebGPU, else a virtual one).
		const fallbackAspect =
			canvasHost && canvasHost.clientHeight > 0
				? canvasHost.clientWidth / canvasHost.clientHeight
				: 16 / 9;
		const cam = sandbox?.cameraRef ?? new THREE.PerspectiveCamera(60, fallbackAspect, 0.1, 2000);
		const target = sandbox?.target ?? new THREE.Vector3();
		director = new CinemaDirector(cam, target, currentPositions, path, {
			onBeat,
			onProgress: (t) => (progress = t),
			onComplete: () => {
				stage = 'done';
				statusLine =
					reducedMotion || (!webgpuActive && !fallbackActive)
						? 'End of tour.'
						: '∞ Dreaming — endless generative figures';
				if (!reducedMotion && (webgpuActive || fallbackActive)) {
					flashActCard('∞', 'ENDLESS DREAM');
				}
				startDreamMode();
			},
		}, { reducedMotion, shots, centerOnOrigin: webgpuActive });

		stage = 'playing';
		statusLine = webgpuActive
			? 'Rendering 150k-particle semantic storm on WebGPU…'
			: fallbackActive
				? 'Rendering volumetric cinema storm (iOS / WebGL-safe)…'
				: 'Cinematic flythrough (captions mode).';
		lastFrame = performance.now();
		director.start();
		loop();
	}

	// BACK-PRESSURED FRAME LOOP. The WebGPU render of 150k particles + compute +
	// bloom can exceed a 16ms frame; the old loop fired requestAnimationFrame
	// IMMEDIATELY and never awaited render(), so rAF callbacks queued faster than
	// the GPU could drain them. Frames piled up → the camera (and the user's
	// parallax) visibly lagged behind the input. The fix: AWAIT the render, THEN
	// schedule the next frame. This caps the loop to the GPU's real throughput, so
	// every frame reflects the latest pointer position with no backlog.
	async function loop() {
		const now = performance.now();
		const dt = paused ? 0 : Math.max(0, Math.min(0.05, (now - lastFrame) / 1000));
		lastFrame = now;
		// The camera director is the bulletproof core — it must advance every
		// frame regardless of whether the WebGPU render succeeds.
		if (!paused) {
			try {
				director?.update(dt);
			} catch (e) {
				console.warn('[cinema] director error:', e);
			}
		}
		// Compose interactive parallax ON TOP of the director's camera.
		if (!reducedMotion && (sandbox || fallbackCanvas)) {
			const idle = performance.now() - lastInputAt > IDLE_MS;
			const yawT = idle ? 0 : pointer.x * MAX_YAW;
			const pitchT = idle ? 0 : pointer.y * MAX_PITCH;
			const lam = idle ? 1.5 : 9.0;
			const stepDt = dt || 0.016;
			camOff.yaw = damp(camOff.yaw, yawT, lam, stepDt);
			camOff.pitch = damp(camOff.pitch, pitchT, lam, stepDt);
			if (idle) zoomTarget = damp(zoomTarget, 0, 1.2, stepDt);
			zoomLive = damp(zoomLive, zoomTarget, 8.0, stepDt);
			if (sandbox && webgpuActive) {
				const cam = sandbox.cameraRef;
				const dir = cam.position.clone();
				const sph = new THREE.Spherical().setFromVector3(dir);
				sph.theta += camOff.yaw;
				sph.phi = THREE.MathUtils.clamp(sph.phi + camOff.pitch, 0.2, Math.PI - 0.2);
				sph.radius *= 1 - zoomLive * 0.35;
				dir.setFromSpherical(sph);
				cam.position.copy(dir);
			} else if (fallbackCanvas && fallbackActive) {
				fallbackCanvas.setParallax(camOff.yaw, camOff.pitch);
			}
		}
		// Snapshot the sandbox so the async catch can't act on a sandbox that
		// close() nulled out while the render promise was in flight.
		const sb = sandbox;
		if (sb && webgpuActive) {
			try {
				await sb.render(dt); // ← AWAIT: back-pressure, no frame pile-up
				renderFailures = 0;
			} catch (e) {
				// A render failure must never stall the tour. Fall back to volumetric canvas.
				if (++renderFailures >= 3 && sandbox === sb) {
					console.warn('[cinema] WebGPU render failing, switching to volumetric fallback:', e);
					webgpuActive = false;
					sb.dispose();
					sandbox = null;
					if (canvasHost && !fallbackCanvas) {
						try {
							fallbackCanvas = new FallbackCinemaCanvas(canvasHost);
							fallbackActive = true;
						} catch {}
					}
				}
			}
		} else if (fallbackCanvas && fallbackActive) {
			fallbackCanvas.render(dt);
		}
		// Schedule the NEXT frame only after this one's render resolved.
		rafId = requestAnimationFrame(loop);
	}

	function startDreamMode() {
		if (reducedMotion || (!webgpuActive && !fallbackActive)) return;
		stopDreamMode();
		if (!reducedMotion) {
			sandbox?.setFlythrough(0.65);
			fallbackCanvas?.setFlythrough(0.55);
		}
		sandbox?.dreamBeat();
		fallbackCanvas?.dreamBeat();
		soundtrack?.setTension(0.55);
		caption = '';
		chip = 'Dreaming';
		dreamTimer = setInterval(() => {
			if (paused) return;
			if (!webgpuActive && !fallbackActive) {
				stopDreamMode();
				return;
			}
			sandbox?.dreamBeat();
			fallbackCanvas?.dreamBeat();
			soundtrack?.cue('motif');
		}, 5500);
	}

	function stopDreamMode() {
		if (dreamTimer) {
			clearInterval(dreamTimer);
			dreamTimer = null;
		}
	}

	function close() {
		cancelAnimationFrame(rafId);
		stopDreamMode();
		if (typeTimer) clearInterval(typeTimer);
		if (actCardTimer) clearTimeout(actCardTimer);
		if (cutFlashTimer) clearTimeout(cutFlashTimer);
		if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
		if (sandbox) sandbox.setFlythrough?.(0);
		camOff.yaw = camOff.pitch = 0;
		zoomTarget = zoomLive = 0;
		director?.stop();
		sandbox?.dispose();
		sandbox = null;
		fallbackCanvas?.dispose();
		fallbackCanvas = null;
		soundtrack?.dispose();
		soundtrack = null;
		director = null;
		open = false;
		stage = 'idle';
		paused = false;
		webgpuActive = false;
		fallbackActive = false;
		actCardTitle = '';
		actCardSub = '';
		cutFlashTone = 'none';
	}

	// Sync Score mute checkbox to live procedural soundtrack.
	$effect(() => {
		soundtrack?.setMuted(!scoreOn);
	});

	// Resize WebGPU & fallback canvas cleanly on window resize / iOS orientation flip.
	$effect(() => {
		if (!open || typeof window === 'undefined') return;
		const onResize = () => {
			sandbox?.resize();
			fallbackCanvas?.resize();
		};
		window.addEventListener('resize', onResize, { passive: true });
		return () => window.removeEventListener('resize', onResize);
	});

	// a11y: Escape closes; H hides chrome; L toggles 2.39:1 letterbox; Space pauses/resumes.
	let closeBtn = $state<HTMLButtonElement | undefined>(undefined);
	function onOverlayKeydown(e: KeyboardEvent) {
		if (e.key === 'Escape') {
			e.preventDefault();
			close();
		} else if (e.key === 'h' || e.key === 'H') {
			e.preventDefault();
			cinemaChrome = !cinemaChrome;
		} else if (e.key === 'l' || e.key === 'L') {
			e.preventDefault();
			letterboxOn = !letterboxOn;
		} else if (e.key === ' ' && stage === 'playing') {
			e.preventDefault();
			paused = !paused;
			if (!paused) lastFrame = performance.now();
		}
	}
	$effect(() => {
		if (open && closeBtn) closeBtn.focus();
	});

	// Tag <body> while Cinema is open so the graph page can hide its bottom-stats
	// pill (which lives behind us in a separate stacking context). Cleaned up when
	// Cinema closes or the component unmounts.
	$effect(() => {
		if (typeof document === 'undefined') return;
		document.body.classList.toggle('cinema-open', open);
		return () => document.body.classList.remove('cinema-open');
	});

	// Interactive parallax listeners — only while the overlay is open, motion is
	// allowed, and the canvas host exists. Reduced-motion fully disables them
	// (no listeners attached at all). Cleanup removes everything on close/unmount.
	$effect(() => {
		if (!open || reducedMotion || !canvasHost) return;
		const host = canvasHost;
		const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
		host.style.touchAction = 'none';

		const onPointerMove = (e: PointerEvent) => {
			pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
			pointer.y = -(e.clientY / window.innerHeight) * 2 + 1;
			markInput();
		};
		const onWheel = (e: WheelEvent) => {
			e.preventDefault();
			zoomTarget = clamp(zoomTarget + e.deltaY * 0.0008, -1, 1);
			markInput();
		};
		let pinchPrev: number | null = null;
		const onTouchMove = (e: TouchEvent) => {
			if (e.touches.length === 1) {
				pointer.x = (e.touches[0].clientX / window.innerWidth) * 2 - 1;
				pointer.y = -(e.touches[0].clientY / window.innerHeight) * 2 + 1;
				markInput();
			} else if (e.touches.length === 2) {
				const dx = e.touches[0].clientX - e.touches[1].clientX;
				const dy = e.touches[0].clientY - e.touches[1].clientY;
				const dist = Math.hypot(dx, dy);
				if (pinchPrev !== null) {
					zoomTarget = clamp(zoomTarget + (dist - pinchPrev) * 0.002, -1, 1);
				}
				pinchPrev = dist;
				markInput();
			}
		};
		const onTouchEnd = () => {
			pinchPrev = null;
		};

		host.addEventListener('pointermove', onPointerMove, { passive: true });
		host.addEventListener('wheel', onWheel, { passive: false });
		host.addEventListener('touchmove', onTouchMove, { passive: true });
		host.addEventListener('touchend', onTouchEnd);

		return () => {
			host.removeEventListener('pointermove', onPointerMove);
			host.removeEventListener('wheel', onWheel);
			host.removeEventListener('touchmove', onTouchMove);
			host.removeEventListener('touchend', onTouchEnd);
		};
	});

	// Opt-in on-device narration. Lazy-loads @huggingface/transformers ONLY when
	// the user enables "Local AI" and launches — never downloads a model
	// unprompted. Runs a small instruction model in-browser on WebGPU to rewrite
	// each beat's structured caption into richer prose. Returns null (→ Tier-2
	// local captions) ONLY if the package is absent or generation genuinely fails
	// — a real implementation with a real fallback, not a placeholder.
	type TransformersPipeline = (
		input: string,
		opts?: Record<string, unknown>
	) => Promise<Array<{ generated_text?: string }>>;
	function localAiFetcher(): () => Promise<BeatNarration[] | null> {
		return async () => {
			if (!path) return null;
			try {
				statusLine = 'Loading on-device model (first run downloads weights)…';
				// Computed specifier so TS/Vite don't resolve the optional,
				// un-bundled package at build time.
				const pkg = '@huggingface/transformers';
				const mod = (await import(/* @vite-ignore */ pkg).catch(() => null)) as {
					pipeline?: (task: string, model: string, opts?: Record<string, unknown>) => Promise<TransformersPipeline>;
				} | null;
				if (!mod?.pipeline) return null;

				const generate = await mod.pipeline(
					'text-generation',
					'onnx-community/Qwen2.5-0.5B-Instruct',
					{ device: 'webgpu', dtype: 'q4' }
				);

				// Seed from the deterministic local captions, then enrich each beat.
				const base = localCaptions(path);
				statusLine = 'Narrating with the on-device model…';
				const out: BeatNarration[] = [];
				for (const b of base.beats) {
					const prompt =
						`You are narrating a cinematic tour of an AI's memory graph. ` +
						`In one vivid sentence, narrate this beat: "${b.text}"`;
					const res = await generate(prompt, { max_new_tokens: 48, temperature: 0.7, do_sample: true });
					const text = res?.[0]?.generated_text?.replace(prompt, '').trim();
					out.push({ nodeId: b.nodeId, chip: b.chip, text: text && text.length > 4 ? text : b.text });
				}
				return out;
			} catch (e) {
				console.warn('[cinema] on-device narration failed, using local captions:', e);
				return null;
			}
		};
	}

	onDestroy(close);
</script>

<button
	class="cinema-launch glass rounded-full px-4 py-2 text-sm text-bright flex items-center gap-2 hover:scale-[1.03] transition"
	onclick={launch}
	aria-label="Start Memory Cinema — an AI-narrated flythrough of your memory"
>
	<span aria-hidden="true">🎬</span> Memory Cinema
</button>

{#if open}
	<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
	<div
		class="cinema-overlay"
		role="dialog"
		aria-modal="true"
		aria-label="Memory Cinema"
		tabindex="-1"
		onkeydown={onOverlayKeydown}
	>
		<div class="cinema-canvas" bind:this={canvasHost}></div>

		<!-- Filmic 35mm optical vignette + micro-grain + anamorphic cut-flash sweep -->
		<div class="cinema-vignette" aria-hidden="true"></div>
		{#if cutFlashTone !== 'none'}
			<div class="cinema-cut-flash {cutFlashTone}" aria-hidden="true"></div>
		{/if}

		<!-- 2.39:1 Anamorphic Cinema Letterbox Bars (toggleable with L) -->
		{#if letterboxOn}
			<div class="cinema-bar cinema-bar-top" aria-hidden="true"></div>
			<div class="cinema-bar cinema-bar-bottom" aria-hidden="true"></div>
		{/if}

		<!-- Dramatic Act Interstitial Title Card -->
		{#if actCardTitle}
			<div class="cinema-act-card" aria-hidden="true">
				<span class="cinema-act-rule"></span>
				<div class="cinema-act-roman">{actCardTitle}</div>
				<div class="cinema-act-sub">{actCardSub}</div>
				<span class="cinema-act-rule"></span>
			</div>
		{/if}

		<!-- Press H to hide all chrome for a clean demo capture. A tiny restore hint
		     shows while hidden so it's never a trap. -->
		{#if !cinemaChrome}
			<button class="cinema-restore" onclick={() => (cinemaChrome = true)} title="Show UI (H)">
				press H to show UI
			</button>
		{/if}

		{#if cinemaChrome}
		<!-- Top bar: status + close -->
		<div class="cinema-top glass-subtle">
			<div class="flex items-center gap-2 text-xs text-dim">
				<span class="cinema-dot" class:active={stage === 'playing' && !paused}></span>
				<span>{paused ? 'Paused (Space to resume)' : statusLine}</span>
				{#if plan}
					<span class="cinema-badge" title="Who directed this film">
						{plan.source === 'deterministic' ? 'Auteur (local)' : 'Auteur (AI)'}
					</span>
				{/if}
				{#if narrationSource}
					<span class="cinema-badge">{narrationSource === 'backend-llm' ? 'AI narration' : 'Live captions'}</span>
				{/if}
				{#if webgpuActive}<span class="cinema-badge cinema-badge-gpu">WebGPU 150K</span>
				{:else if fallbackActive}<span class="cinema-badge cinema-badge-gpu">Volumetric 2D</span>{/if}
				{#if stage === 'playing'}<span class="cinema-act">Act {act}</span>{/if}
			</div>
			<div class="flex items-center gap-2">
				<label class="cinema-toggle" title="Procedural ambient cinema soundtrack">
					<input type="checkbox" bind:checked={scoreOn} /> Score
				</label>
				<label class="cinema-toggle" title="2.39:1 anamorphic cinema letterbox (L)">
					<input type="checkbox" bind:checked={letterboxOn} /> 2.39:1
				</label>
				<label class="cinema-toggle" title="Speak narration aloud">
					<input type="checkbox" bind:checked={voiceOn} /> Voice
				</label>
				<label class="cinema-toggle" title="Use an on-device model for narration (downloads weights on first use)">
					<input type="checkbox" bind:checked={localAiOn} /> Local AI
				</label>
				<button bind:this={closeBtn} class="cinema-close" onclick={close} aria-label="Close Memory Cinema (Esc)">✕</button>
			</div>
		</div>

		<!-- Pre-roll DIRECTOR'S PLAN card: the AI states its film before rolling. -->
		{#if stage === 'planning' && logline}
			<div class="cinema-plan-card glass-panel">
				<div class="cinema-plan-kicker">Director's plan</div>
				<p class="cinema-plan-logline">{logline}</p>
			</div>
		{/if}

		<!-- Bottom: narration captions + director's note + progress -->
		<div class="cinema-caption-wrap">
			{#if chip}<div class="cinema-chip">{chip}</div>{/if}
			<p class="cinema-caption">{caption}</p>
			{#if directorNote && stage === 'playing'}
				<p class="cinema-note" title="Why the director chose this shot">▸ {directorNote}</p>
			{/if}
			<div class="cinema-progress" aria-hidden="true">
				<div
					class="cinema-progress-fill"
					style="width:{progress * 100}%; --tension:{tension}"
				></div>
			</div>
			<div class="cinema-beatcount text-dim text-xs">
				{#if stage === 'done' && dreamTimer}<span class="cinema-dream">∞ dreaming</span>
				{:else if totalBeats > 0}Beat {beatIndex} / {totalBeats}{/if}
				{#if stage === 'done'}<button class="cinema-replay" onclick={launch}>↻ Replay</button>{/if}
			</div>
		</div>
		{/if}
	</div>
{/if}

<style>
	.cinema-overlay {
		position: fixed;
		inset: 0;
		z-index: 200; /* above the graph page's bottom-stats pill + all nav chrome */
		background: radial-gradient(circle at 50% 40%, #05050f 0%, #010108 100%);
		display: flex;
		flex-direction: column;
	}
	/* While Cinema is open, hide the graph page's bottom-stats pill (it lives in a
	   separate stacking context on the page behind us and would otherwise bleed
	   through into a demo capture). Toggled by the .cinema-open class we add to
	   <body> on mount. */
	:global(body.cinema-open .graph-stats-pill) {
		display: none;
	}
	.cinema-canvas {
		position: absolute;
		inset: 0;
		z-index: 0;
	}
	/* 35mm optical vignette framing the viewport edges */
	.cinema-vignette {
		position: absolute;
		inset: 0;
		z-index: 1;
		pointer-events: none;
		background: radial-gradient(ellipse at 50% 50%, transparent 52%, rgba(2, 2, 10, 0.72) 100%);
	}
	/* Anamorphic horizontal optical lens flare sweep on dramatic hard/match cuts */
	.cinema-cut-flash {
		position: absolute;
		inset: 0;
		z-index: 3;
		pointer-events: none;
		animation: cinema-flare-sweep 0.52s cubic-bezier(0.16, 1, 0.3, 1) forwards;
	}
	.cinema-cut-flash.crimson {
		background: radial-gradient(ellipse 90% 10% at 50% 50%, rgba(255, 45, 85, 0.55) 0%, rgba(255, 30, 80, 0.16) 45%, transparent 75%);
	}
	.cinema-cut-flash.gold {
		background: radial-gradient(ellipse 95% 9% at 50% 50%, rgba(255, 214, 102, 0.58) 0%, rgba(167, 139, 250, 0.18) 48%, transparent 78%);
	}
	@keyframes cinema-flare-sweep {
		0% { opacity: 0; transform: scaleX(0.35); }
		22% { opacity: 1; transform: scaleX(1.15); }
		100% { opacity: 0; transform: scaleX(1.6); }
	}
	/* 2.39:1 Anamorphic Cinema Letterbox Bars */
	.cinema-bar {
		position: absolute;
		left: 0;
		right: 0;
		height: clamp(28px, 6.2vh, 66px);
		background: linear-gradient(180deg, #010105 0%, rgba(1, 1, 6, 0.96) 100%);
		z-index: 2;
		pointer-events: none;
		animation: cinema-bar-in 0.7s cubic-bezier(0.22, 1, 0.36, 1) both;
	}
	.cinema-bar-top {
		top: 0;
		border-bottom: 1px solid rgba(167, 139, 250, 0.12);
	}
	.cinema-bar-bottom {
		bottom: 0;
		border-top: 1px solid rgba(167, 139, 250, 0.12);
	}
	@keyframes cinema-bar-in {
		from { transform: scaleY(0); opacity: 0; }
		to { transform: scaleY(1); opacity: 1; }
	}
	/* Dramatic Act Interstitial Title Card */
	.cinema-act-card {
		position: absolute;
		inset: 0;
		z-index: 4;
		pointer-events: none;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 0.45rem;
		animation: cinema-act-fade 2.1s cubic-bezier(0.22, 1, 0.36, 1) both;
	}
	.cinema-act-rule {
		width: min(180px, 36vw);
		height: 1px;
		background: linear-gradient(90deg, transparent, rgba(255, 224, 150, 0.7), transparent);
	}
	.cinema-act-roman {
		font-size: clamp(0.75rem, 1.4vw, 0.95rem);
		letter-spacing: 0.42em;
		text-transform: uppercase;
		color: rgba(255, 217, 138, 0.92);
		text-shadow: 0 0 24px rgba(255, 200, 90, 0.55);
	}
	.cinema-act-sub {
		font-size: clamp(1.35rem, 3.6vw, 2.4rem);
		font-weight: 300;
		letter-spacing: 0.32em;
		text-transform: uppercase;
		color: #fff;
		text-shadow: 0 4px 36px rgba(0, 0, 0, 0.92), 0 0 28px rgba(167, 139, 250, 0.45);
	}
	@keyframes cinema-act-fade {
		0% { opacity: 0; transform: scale(0.96); letter-spacing: 0.2em; }
		20% { opacity: 1; transform: scale(1); }
		75% { opacity: 1; transform: scale(1.02); }
		100% { opacity: 0; transform: scale(1.05); }
	}
	.cinema-top {
		position: relative;
		z-index: 5;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
		padding: max(0.75rem, env(safe-area-inset-top)) 1rem 0.75rem;
		flex-wrap: wrap;
	}
	.cinema-badge {
		font-size: 0.65rem;
		padding: 0.1rem 0.45rem;
		border-radius: 999px;
		border: 1px solid rgba(129, 140, 248, 0.4);
		color: var(--color-synapse-glow);
	}
	.cinema-badge-gpu {
		border-color: rgba(20, 232, 198, 0.5);
		color: #14e8c6;
	}
	.cinema-act {
		font-size: 0.6rem;
		letter-spacing: 0.12em;
		text-transform: uppercase;
		color: var(--color-dream-glow);
		opacity: 0.85;
	}
	/* Pre-roll director's plan card — centered, the AI's statement of intent. */
	.cinema-plan-card {
		position: absolute;
		z-index: 3;
		top: 50%;
		left: 50%;
		transform: translate(-50%, -50%);
		max-width: 520px;
		padding: 1.5rem 1.75rem;
		border-radius: 16px;
		text-align: center;
		animation: cinema-plan-in 0.5s ease both;
	}
	@keyframes cinema-plan-in {
		from { opacity: 0; transform: translate(-50%, -46%); }
		to { opacity: 1; transform: translate(-50%, -50%); }
	}
	.cinema-plan-kicker {
		font-size: 0.65rem;
		letter-spacing: 0.18em;
		text-transform: uppercase;
		color: var(--color-synapse-glow);
		margin-bottom: 0.5rem;
	}
	.cinema-plan-logline {
		font-size: clamp(1.05rem, 2.2vw, 1.4rem);
		line-height: 1.5;
		color: var(--color-bright);
		margin: 0;
	}
	.cinema-note {
		font-size: 0.78rem;
		color: var(--color-synapse-glow);
		opacity: 0.85;
		margin: 0 0 0.6rem;
		font-style: italic;
	}
	.cinema-dot {
		width: 8px;
		height: 8px;
		border-radius: 50%;
		background: var(--color-muted);
	}
	.cinema-dot.active {
		background: #14e8c6;
		box-shadow: 0 0 10px #14e8c6;
	}
	.cinema-toggle {
		font-size: 0.7rem;
		color: var(--color-dim);
		display: flex;
		align-items: center;
		gap: 0.3rem;
		cursor: pointer;
	}
	.cinema-close {
		background: transparent;
		border: 1px solid rgba(255, 255, 255, 0.15);
		color: var(--color-text);
		border-radius: 8px;
		width: 32px;
		height: 32px;
		cursor: pointer;
	}
	.cinema-caption-wrap {
		position: relative;
		z-index: 5;
		margin-top: auto;
		padding: 1rem 1.25rem max(1.25rem, env(safe-area-inset-bottom));
		max-width: 720px;
	}
	.cinema-chip {
		display: inline-block;
		font-size: 0.65rem;
		text-transform: uppercase;
		letter-spacing: 0.08em;
		color: var(--color-dream-glow);
		margin-bottom: 0.35rem;
	}
	.cinema-caption {
		font-size: clamp(1.05rem, 2.4vw, 1.6rem);
		line-height: 1.45;
		color: var(--color-bright);
		text-shadow: 0 2px 24px rgba(0, 0, 0, 0.9);
		min-height: 2.6em;
		margin: 0 0 0.75rem;
	}
	.cinema-progress {
		height: 3px;
		background: rgba(255, 255, 255, 0.1);
		border-radius: 3px;
		overflow: hidden;
	}
	.cinema-progress-fill {
		height: 100%;
		/* Tint shifts toward crimson as the shot's tension rises (--tension 0..1). */
		background: linear-gradient(
			90deg,
			var(--color-synapse),
			color-mix(in oklch, var(--color-dream), #ff2d55 calc(var(--tension, 0) * 100%))
		);
		transition: width 0.2s linear, background 0.4s ease;
	}
	.cinema-beatcount {
		margin-top: 0.4rem;
		display: flex;
		gap: 0.75rem;
		align-items: center;
	}
	.cinema-replay {
		background: transparent;
		border: 1px solid rgba(129, 140, 248, 0.4);
		color: var(--color-synapse-glow);
		border-radius: 999px;
		padding: 0.15rem 0.7rem;
		cursor: pointer;
		font-size: 0.75rem;
	}
	.cinema-dream {
		color: var(--color-dream-glow);
		letter-spacing: 0.08em;
		animation: cinema-dream-pulse 3s ease-in-out infinite;
	}
	/* Tiny restore hint shown while chrome is hidden (demo-capture mode). */
	.cinema-restore {
		position: absolute;
		bottom: 0.6rem;
		right: 0.8rem;
		z-index: 95;
		background: rgba(10, 10, 26, 0.5);
		border: 1px solid rgba(129, 140, 248, 0.25);
		color: var(--color-muted);
		border-radius: 999px;
		padding: 0.2rem 0.7rem;
		font-size: 0.7rem;
		letter-spacing: 0.04em;
		cursor: pointer;
		opacity: 0.4;
		transition: opacity 0.2s ease;
	}
	.cinema-restore:hover {
		opacity: 1;
	}
	@keyframes cinema-dream-pulse {
		0%, 100% { opacity: 0.55; }
		50% { opacity: 1; }
	}
	@media (prefers-reduced-motion: reduce) {
		.cinema-progress-fill {
			transition: none;
		}
	}
</style>
