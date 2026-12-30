import { seededUnitFloat } from '@video-ai-engine/timeline';

export type ParticlePresetName = 'sparkles' | 'data-dust' | 'confetti' | 'pulse-rings';

export interface ParticleEmitterConfig {
  readonly preset: ParticlePresetName;
  readonly seed: number;
  readonly sceneIndex: number;
  readonly emitterIndex: number;
  readonly maxCount: number;
  readonly width: number;
  readonly height: number;
  readonly durationFrames: number;
  readonly lifetimeFrames: number;
}

export interface EvaluatedParticle {
  readonly index: number;
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly alpha: number;
  readonly rotationDeg: number;
  readonly colorIndex: number;
}

/**
 * Stateless analytic particle evaluator per docs/ANIMATION.md §5 & BR-M2-005.
 * Zero physics integration, zero mutable RNG: identical from cold state, seek backwards, or chunk boundary.
 */
export function evaluateParticles(
  config: ParticleEmitterConfig,
  localFrame: number,
): readonly EvaluatedParticle[] {
  const count = Math.max(0, Math.min(500, Math.floor(config.maxCount)));
  const lifetime = Math.max(1, config.lifetimeFrames);
  const out: EvaluatedParticle[] = [];

  for (let i = 0; i < count; i++) {
    const r0 = seededUnitFloat(config.seed, config.sceneIndex, config.emitterIndex, i, 1);
    const r1 = seededUnitFloat(config.seed, config.sceneIndex, config.emitterIndex, i, 2);
    const r2 = seededUnitFloat(config.seed, config.sceneIndex, config.emitterIndex, i, 3);
    const r3 = seededUnitFloat(config.seed, config.sceneIndex, config.emitterIndex, i, 4);

    const birthFrame = Math.floor(r0 * Math.max(1, config.durationFrames - 1));
    const age = localFrame - birthFrame;
    if (age < 0 || age >= lifetime) continue;

    const lifeT = age / lifetime;
    const colorIndex = Math.floor(r3 * 4);

    switch (config.preset) {
      case 'sparkles': {
        out.push({
          index: i,
          x: r1 * config.width,
          y: r2 * config.height - lifeT * 24,
          radius: 2 + r3 * 4 * (1 - Math.abs(lifeT * 2 - 1)),
          alpha: Math.sin(lifeT * Math.PI),
          rotationDeg: lifeT * 90,
          colorIndex,
        });
        break;
      }
      case 'data-dust': {
        out.push({
          index: i,
          x: (r1 * config.width + lifeT * 120 * (r3 > 0.5 ? 1 : -1) + config.width) % config.width,
          y: r2 * config.height,
          radius: 1.5 + r3 * 2.5,
          alpha: Math.sin(lifeT * Math.PI) * 0.45,
          rotationDeg: 0,
          colorIndex,
        });
        break;
      }
      case 'confetti': {
        const vx = (r1 - 0.5) * 180;
        const g = 260;
        out.push({
          index: i,
          x: config.width * 0.5 + vx * lifeT,
          y: config.height * 0.12 + 40 * lifeT + 0.5 * g * lifeT * lifeT,
          radius: 6 + r3 * 4,
          alpha: 1 - Math.pow(lifeT, 3),
          rotationDeg: (r2 * 360 + lifeT * 540) % 360,
          colorIndex,
        });
        break;
      }
      case 'pulse-rings': {
        out.push({
          index: i,
          x: config.width * (0.2 + r1 * 0.6),
          y: config.height * (0.2 + r2 * 0.6),
          radius: 12 + lifeT * 110,
          alpha: (1 - lifeT) * 0.55,
          rotationDeg: 0,
          colorIndex,
        });
        break;
      }
    }
  }

  return out;
}
