import React from 'react';
import { motion } from 'framer-motion';

/*
 * AnimatedIcon — a lucide-react icon wrapped in a small hover/tap micro-interaction.
 * Not a per-icon morphing animation (that needs bespoke per-icon SVG keyframes, like
 * Hugeicons/animate-ui ship), but gives the same "icons feel alive" effect with zero
 * extra dependencies, on top of lucide-react + the framer-motion we already use.
 */
const PRESETS = {
  scale: { whileHover: { scale: 1.3 }, whileTap: { scale: 0.85 } },
  rotate: { whileHover: { rotate: 18, scale: 1.22 }, whileTap: { scale: 0.88 } },
  bounce: { whileHover: { y: -4, scale: 1.22 }, whileTap: { y: 0, scale: 0.9 } },
  wiggle: { whileHover: { rotate: [0, -14, 12, -9, 5, 0], scale: 1.15 }, whileTap: { scale: 0.88 } },
  pulse: { whileHover: { scale: [1, 1.3, 1.12] }, whileTap: { scale: 0.88 } },
};

export default function AnimatedIcon({
  icon: Icon,
  preset = 'scale',
  className = '',
  iconClassName = 'w-4 h-4',
  ...props
}) {
  const anim = PRESETS[preset] || PRESETS.scale;
  return (
    <motion.span
      className={`inline-flex items-center justify-center shrink-0 ${className}`}
      {...anim}
      transition={{ type: 'spring', stiffness: 500, damping: 13 }}
    >
      <Icon className={iconClassName} {...props} />
    </motion.span>
  );
}
