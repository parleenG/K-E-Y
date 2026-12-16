import { motion, AnimatePresence } from 'framer-motion';

/**
 * AnimationManager
 * Encapsulates character transitions.
 * API: animateCharacter(state)
 */
export const AnimationManager = {
  variants: {
    idle: { scale: 1, opacity: 1 },
    speaking: { scale: 1.05, transition: { yoyo: Infinity } },
    thinking: { rotate: [0, 5, -5, 0], transition: { duration: 2, repeat: Infinity } }
  }
};

export const Character = ({ state, children }) => (
  <AnimatePresence>
    <motion.div
      key={state}
      variants={AnimationManager.variants}
      initial="idle"
      animate={state}
      exit="idle"
    >
      {children}
    </motion.div>
  </AnimatePresence>
);
