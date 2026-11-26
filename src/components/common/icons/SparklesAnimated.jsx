import React, { useState } from 'react';
import { motion } from 'framer-motion';

/*
 * A local, dependency-free port of animate-ui's Hugeicons "Sparkles" (default variant):
 * same two paths, same keyframes, driven by plain framer-motion instead of
 * @animate-ui/react/icons (which needs React 19 — this app is on React 18).
 */
const variants = {
  group: {
    initial: { scale: 1 },
    animate: { scale: [1, 0.9, 1.1, 1], transition: { duration: 0.6, ease: 'easeInOut' } },
  },
  path2: {
    initial: { scale: 1, rotate: 0 },
    animate: {
      scale: [1, 0.7, 1.2, 1],
      rotate: [0, 90],
      transition: { duration: 0.6, ease: 'easeInOut', delay: 0.15 },
    },
  },
};

export default function SparklesAnimated({
  size = 24,
  animateOnHover = false,
  loop = false,
  className = '',
  ...props
}) {
  const [hoverState, setHoverState] = useState('initial');
  const state = loop ? 'animate' : hoverState;
  const hoverHandlers = animateOnHover
    ? {
        onMouseEnter: () => setHoverState('animate'),
        onMouseLeave: () => setHoverState('initial'),
      }
    : {};
  const withLoop = (v) =>
    loop
      ? { ...v, animate: { ...v.animate, transition: { ...v.animate.transition, repeat: Infinity, repeatDelay: 0.4 } } }
      : v;
  const loopedVariants = { group: withLoop(variants.group), path2: withLoop(variants.path2) };

  return (
    <motion.svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      className={className}
      {...hoverHandlers}
      {...props}
    >
      <motion.g variants={loopedVariants.group} initial="initial" animate={state}>
        <path
          d="M15 2L15.5387 4.39157C15.9957 6.42015 17.5798 8.00431 19.6084 8.46127L22 9L19.6084 9.53873C17.5798 9.99569 15.9957 11.5798 15.5387 13.6084L15 16L14.4613 13.6084C14.0043 11.5798 12.4202 9.99569 10.3916 9.53873L8 9L10.3916 8.46127C12.4201 8.00431 14.0043 6.42015 14.4613 4.39158L15 2Z"
          strokeLinejoin="round"
        />
      </motion.g>
      <motion.path
        d="M7 12L7.38481 13.7083C7.71121 15.1572 8.84275 16.2888 10.2917 16.6152L12 17L10.2917 17.3848C8.84275 17.7112 7.71121 18.8427 7.38481 20.2917L7 22L6.61519 20.2917C6.28879 18.8427 5.15725 17.7112 3.70827 17.3848L2 17L3.70827 16.6152C5.15725 16.2888 6.28879 15.1573 6.61519 13.7083L7 12Z"
        strokeLinejoin="round"
        variants={loopedVariants.path2}
        initial="initial"
        animate={state}
      />
    </motion.svg>
  );
}
