// Memory Cinema — 0 KB Procedural WebAudio Cinema Score.
// Synthesizes a lush, Hans-Zimmer-style warm sub-bass + fifth/ninth harmonic drone
// with tension-reactive low-pass filter sweep and beat-synchronized orchestral/bell cues.
// Fully compliant with Apple iOS Safari (webkitAudioContext + unlock on user gesture)
// and Google Chrome AudioContext policies.

import type { ScoreCue } from './auteur';

type WebAudioWindow = Window & {
	webkitAudioContext?: typeof AudioContext;
};

export class CinemaSoundtrack {
	private ctx: AudioContext | null = null;
	private master: GainNode | null = null;
	private filter: BiquadFilterNode | null = null;
	private oscs: OscillatorNode[] = [];
	private muted = false;
	private started = false;
	private disposed = false;

	/** Must be invoked synchronously inside the user's Launch click/tap gesture for iOS Safari. */
	start(muted = false): void {
		if (this.started || this.disposed || typeof window === 'undefined') return;
		this.muted = muted;
		const AudioCtor = window.AudioContext ?? (window as WebAudioWindow).webkitAudioContext;
		if (!AudioCtor) return;
		try {
			const ctx = new AudioCtor();
			if (ctx.state === 'suspended') {
				void ctx.resume().catch(() => {});
			}
			const master = ctx.createGain();
			master.gain.setValueAtTime(0.0001, ctx.currentTime);
			master.gain.exponentialRampToValueAtTime(muted ? 0.0001 : 0.16, ctx.currentTime + 1.8);

			const filter = ctx.createBiquadFilter();
			filter.type = 'lowpass';
			filter.frequency.setValueAtTime(320, ctx.currentTime);
			filter.Q.setValueAtTime(1.4, ctx.currentTime);

			filter.connect(master);
			master.connect(ctx.destination);

			// Warm cinematic A-minor / suspended-9th ambient bed (55 Hz sub + 110 Hz + 164.8 Hz + 246.9 Hz).
			const voices: Array<{ freq: number; type: OscillatorType; gain: number; detune: number }> = [
				{ freq: 55.0, type: 'sine', gain: 0.42, detune: 0 },
				{ freq: 110.0, type: 'triangle', gain: 0.22, detune: -5 },
				{ freq: 110.0, type: 'sawtooth', gain: 0.08, detune: 6 },
				{ freq: 164.81, type: 'sine', gain: 0.16, detune: -3 },
				{ freq: 246.94, type: 'sine', gain: 0.09, detune: 4 },
			];

			for (const v of voices) {
				const osc = ctx.createOscillator();
				const g = ctx.createGain();
				osc.type = v.type;
				osc.frequency.setValueAtTime(v.freq, ctx.currentTime);
				osc.detune.setValueAtTime(v.detune, ctx.currentTime);
				g.gain.setValueAtTime(v.gain, ctx.currentTime);
				osc.connect(g);
				g.connect(filter);
				osc.start();
				this.oscs.push(osc);
			}

			this.ctx = ctx;
			this.master = master;
			this.filter = filter;
			this.started = true;
		} catch {
			// AudioContext blocked or unavailable — fail silently so visuals continue uninterrupted.
		}
	}

	setMuted(muted: boolean): void {
		this.muted = muted;
		if (!this.ctx || !this.master) return;
		if (!muted && this.ctx.state === 'suspended') {
			void this.ctx.resume().catch(() => {});
		}
		const now = this.ctx.currentTime;
		this.master.gain.cancelScheduledValues(now);
		this.master.gain.setTargetAtTime(muted ? 0.0001 : 0.16, now, 0.18);
	}

	/** Open the resonant low-pass filter smoothly as shot tension climbs (0..1). */
	setTension(tension: number): void {
		if (!this.ctx || !this.filter) return;
		const clamped = Math.max(0, Math.min(1, tension));
		const cutoff = 280 + clamped * 1250;
		const q = 1.2 + clamped * 2.8;
		const now = this.ctx.currentTime;
		this.filter.frequency.setTargetAtTime(cutoff, now, 0.35);
		this.filter.Q.setTargetAtTime(q, now, 0.35);
	}

	/** Fire a beat-synchronized musical cue (motif chime, minor contradiction drop, major resolve). */
	cue(kind: ScoreCue): void {
		if (!this.ctx || !this.master || this.muted) return;
		if (this.ctx.state === 'suspended') {
			void this.ctx.resume().catch(() => {});
		}
		const ctx = this.ctx;
		const now = ctx.currentTime;

		if (kind === 'silence') {
			this.master.gain.cancelScheduledValues(now);
			this.master.gain.setTargetAtTime(0.04, now, 0.25);
			this.master.gain.setTargetAtTime(0.16, now + 1.2, 0.6);
			return;
		}

		const playTone = (freq: number, type: OscillatorType, peak: number, dur: number, delay = 0, endFreq?: number) => {
			const osc = ctx.createOscillator();
			const env = ctx.createGain();
			osc.type = type;
			osc.frequency.setValueAtTime(freq, now + delay);
			if (endFreq !== undefined) {
				osc.frequency.exponentialRampToValueAtTime(endFreq, now + delay + dur);
			}
			env.gain.setValueAtTime(0.0001, now + delay);
			env.gain.exponentialRampToValueAtTime(peak, now + delay + 0.04);
			env.gain.exponentialRampToValueAtTime(0.0001, now + delay + dur);
			osc.connect(env);
			env.connect(this.master!);
			osc.start(now + delay);
			osc.stop(now + delay + dur + 0.05);
		};

		if (kind === 'minor_drop') {
			// Dramatic sub-bass impact drop + tense minor-second shimmer.
			playTone(98.0, 'sawtooth', 0.42, 1.8, 0, 36.7);
			playTone(55.0, 'sine', 0.55, 2.2, 0, 32.7);
			playTone(233.08, 'triangle', 0.14, 1.4, 0.06);
		} else if (kind === 'major_resolve') {
			// Warm luminous A-major-9th ascending resolution swell.
			playTone(220.0, 'sine', 0.22, 3.2, 0);
			playTone(277.18, 'sine', 0.18, 3.2, 0.08);
			playTone(329.63, 'sine', 0.16, 3.4, 0.16);
			playTone(493.88, 'triangle', 0.12, 3.6, 0.28);
		} else {
			// Crystalline memory motif shimmer.
			playTone(440.0, 'sine', 0.13, 1.6, 0);
			playTone(659.25, 'sine', 0.09, 1.9, 0.12);
		}
	}

	dispose(): void {
		if (this.disposed) return;
		this.disposed = true;
		const ctx = this.ctx;
		const master = this.master;
		const oscs = this.oscs;
		this.ctx = null;
		this.master = null;
		this.filter = null;
		this.oscs = [];
		if (ctx && master) {
			try {
				const now = ctx.currentTime;
				master.gain.cancelScheduledValues(now);
				master.gain.setTargetAtTime(0.0001, now, 0.08);
				setTimeout(() => {
					for (const osc of oscs) {
						try {
							osc.stop();
						} catch {}
					}
					void ctx.close().catch(() => {});
				}, 280);
			} catch {
				void ctx.close().catch(() => {});
			}
		}
	}
}
