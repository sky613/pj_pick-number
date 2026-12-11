'use client';
import { motion,useReducedMotion } from 'framer-motion';

export function HeroCopy({children}:{children:React.ReactNode}) {
  const reduced=useReducedMotion();
  return <motion.div className="hero-copy" initial={false} animate={reduced?undefined:{translateY:[5,0]}} transition={{duration:.22,ease:'easeOut'}}>
    {children}
  </motion.div>;
}

