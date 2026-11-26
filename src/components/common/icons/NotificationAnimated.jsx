import React, { useState } from 'react';
import { motion } from 'framer-motion';

const groupVariants = {
  initial: { rotate: 0 },
  animate: {
    rotate: [0, 20, -10, 10, -5, 3, 0],
    transformOrigin: 'top center',
    transition: { duration: 0.9, ease: 'easeInOut' },
  },
};

const clapperVariants = {
  initial: { x: 0 },
  animate: {
    x: [0, -3, 2.5, -2.5, 2, -1.5, 1, 0],
    transition: { duration: 1.1, ease: 'easeInOut' },
  },
};

export default function NotificationAnimated({ size, animateOnHover = false, loop = false, className = '', ...props }) {
  const [hoverState, setHoverState] = useState('initial');
  const state = loop ? 'animate' : hoverState;
  const hoverHandlers = animateOnHover
    ? { onMouseEnter: () => setHoverState('animate'), onMouseLeave: () => setHoverState('initial') }
    : {};
  const withLoop = (v) =>
    loop ? { ...v, animate: { ...v.animate, transition: { ...v.animate.transition, repeat: Infinity, repeatDelay: 1.2 } } } : v;

  return (
    <motion.svg
      xmlns="http://www.w3.org/2000/svg"
      {...(size ? { width: size, height: size } : {})}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      className={className}
      variants={withLoop(groupVariants)}
      initial="initial"
      animate={state}
      {...hoverHandlers}
      {...props}
    >
      <motion.path
        d="M15.5 18C15.5 19.933 13.933 21.5 12 21.5C10.067 21.5 8.5 19.933 8.5 18"
        strokeLinecap="round"
        strokeLinejoin="round"
        variants={withLoop(clapperVariants)}
        initial="initial"
        animate={state}
      />
      <path
        d="M19.2311 18H4.76887C3.79195 18 3 17.208 3 16.2311C3 15.762 3.18636 15.3121 3.51809 14.9803L4.12132 14.3771C4.68393 13.8145 5 13.0514 5 12.2558V9.5C5 5.63401 8.13401 2.5 12 2.5C15.866 2.5 19 5.634 19 9.5V12.2558C19 13.0514 19.3161 13.8145 19.8787 14.3771L20.4819 14.9803C20.8136 15.3121 21 15.762 21 16.2311C21 17.208 20.208 18 19.2311 18Z"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </motion.svg>
  );
}
