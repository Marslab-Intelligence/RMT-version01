import React, { forwardRef, useEffect, useRef, useCallback, useState, useImperativeHandle } from 'react';
import { motion, useMotionValue, useTransform, animate } from 'framer-motion';

/*
 * CountUp — counts a number up from 0 to a target value with several animation types.
 *
 * Variants (prop `type`):
 *   linear     — constant speed from start to finish
 *   ease-in    — starts slow, accelerates toward the end
 *   ease-out   — starts fast, decelerates toward the end
 *   ease-in-out— slow start and end, fast middle
 *   bounce     — overshoots the target then settles back
 *   elastic    — springy oscillation that settles on the target
 *   spring     — physics-driven spring (stiffness/damping/mass)
 *   step       — instant jump to the target (no animation)
 *
 * Formatting:
 *   prefix/suffix  — text wrapped around the number (currency symbol, unit, %)
 *   decimals       — fixed decimal places (default 0)
 *   separator      — thousands separator (default ','; set false to disable)
 *   duration       — animation length in seconds (default 1.2)
 *   delay          — start delay in seconds (default 0)
 *
 * Behavior:
 *   auto (default)   — starts counting when the component mounts
 *   manual           — call `ref.current.start()` to trigger, or gate with `isActive`
 *
 * Respects prefers-reduced-motion (snaps to target instantly).
 */

const EASES = {
  linear: 'linear',
  easeIn: [0.55, 0.085, 0.68, 0.53],
  easeOut: [0.23, 1, 0.32, 1],
  easeInOut: [0.645, 0.045, 0.355, 1],
  bounce: [0.68, -0.55, 0.265, 1.55],
  elastic: [0.175, 0.885, 0.32, 1.275],
};

const SPRING_CFG = { type: 'spring', stiffness: 300, damping: 30, mass: 1 };

const reduced = () =>
  typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

const formatNumber = (value, { decimals, separator }) => {
  const parts = Math.max(0, value).toFixed(Math.max(0, decimals)).split('.');
  if (separator !== false) {
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, separator);
  }
  return parts.join('.');
};

const CountUp = forwardRef(function CountUp({
  target = 0,
  prefix = '',
  suffix = '',
  decimals = 0,
  separator = ',',
  duration = 1.2,
  type = 'ease-out',
  auto = true,
  isActive,
  className = '',
  style,
  children,
  delay = 0,
}, ref) {
  const progress = useMotionValue(0);
  const display = useTransform(progress, [0, 1], [0, target]);
  const [animated, setAnimated] = useState(0);
  const frame = useRef(null);
  const started = useRef(false);

  const start = useCallback(() => {
    if (started.current) return;
    started.current = true;

    if (reduced() || type === 'step') {
      setAnimated(target);
      progress.set(1);
      return;
    }

    let controls;
    if (type === 'spring') {
      controls = animate(progress, 1, { ...SPRING_CFG, delay });
    } else {
      const ease = EASES[type] || EASES.easeOut;
      controls = animate(progress, 1, { delay, duration, ease });
    }

    return () => {
      controls?.stop?.();
    };
  }, [type, duration, delay, target, progress]);

  // render loop: paint the interpolated value every frame while animating
  useEffect(() => {
    const paint = () => {
      setAnimated(display.get());
      frame.current = requestAnimationFrame(paint);
    };
    frame.current = requestAnimationFrame(paint);
    return () => cancelAnimationFrame(frame.current);
  }, [display]);

  // auto-start on mount
  useEffect(() => {
    if (!auto) return undefined;
    const cleanup = start();
    return () => cleanup && cleanup();
  }, [auto, start]);

  // manual gate via isActive
  useEffect(() => {
    if (auto || started.current) return undefined;
    const active = isActive != null ? isActive : true;
    if (active) {
      const cleanup = start();
      return () => cleanup && cleanup();
    }
    return undefined;
  }, [isActive, auto, start]);

  // reset when target changes
  useEffect(() => {
    started.current = false;
    progress.set(0);
    setAnimated(0);
  }, [target, progress]);

  useImperativeHandle(ref, () => ({ start }));

  return (
    <span
      className={`count-up inline-block select-none ${className}`}
      style={style}
      aria-live="polite"
    >
      {typeof children === 'function'
        ? children(formatNumber(animated, { decimals, separator }), prefix, suffix)
        : `${prefix}${formatNumber(animated, { decimals, separator })}${suffix}`}
    </span>
  );
});

CountUp.displayName = 'CountUp';
export default CountUp;
