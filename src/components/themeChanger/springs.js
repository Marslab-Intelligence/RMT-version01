/* Sintonía · Moxen */
/**
 * Spring physics engine for Sintonía components.
 * Converts damped harmonic oscillator springs into hardware-accelerated
 * CSS linear(...) easing curves or drives JavaScript requestAnimationFrame animations.
 */

export const SPRING_PRESETS = {
  default: { k: 220, c: 24 }, // Responsive & snappy
  bouncy: { k: 280, c: 18 },  // Playful with slight overshoot
  gentle: { k: 140, c: 18 },  // Smooth and relaxed
  stiff: { k: 340, c: 30 },   // Precise and rapid
};

/**
 * Creates a numeric spring state
 */
export function createSpring(initial = 0, k = 220, c = 24) {
  return {
    x: initial,
    v: 0,
    target: initial,
    k,
    c,
  };
}

/**
 * Advances a spring by delta time h (in seconds)
 */
export function stepSpring(spring, h = 0.016) {
  const force = spring.k * (spring.target - spring.x) - spring.c * spring.v;
  spring.v += force * h;
  spring.x += spring.v * h;
  return spring.x;
}

/**
 * Pre-computes a spring into a standard CSS linear() easing curve string.
 * This runs on the browser's compositor thread with zero JS overhead during the transition!
 */
export function springToCssLinear(k = 220, c = 24, samples = 36) {
  const points = [0];
  let x = 0;
  let v = 0;
  const h = 0.016;

  for (let i = 0; i < samples; i++) {
    v += (k * (1 - x) - c * v) * h;
    x += v * h;
    points.push(Number(x.toFixed(3)));
  }
  points.push(1);

  return `linear(${points.join(', ')})`;
}

/**
 * Pre-computed default spring curve for instant CSS usage
 */
export const SINTONIA_SPRING_EASING = springToCssLinear(220, 24);
