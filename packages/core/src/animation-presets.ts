export interface AnimationPreset {
  name: string;
  label: string;
  description: string;
  speedX: number;
  speedY: number;
  speedZ: number;
  durationSec: number;
}

export const ANIMATION_PRESETS: AnimationPreset[] = [
  {
    name: 'default',
    label: 'Default',
    description: 'Standard rotation',
    speedX: 1,
    speedY: 1,
    speedZ: 0,
    durationSec: 6
  },
  {
    name: 'slow-rotate',
    label: 'Slow Rotate',
    description: 'Gentle, slow rotation',
    speedX: 0.3,
    speedY: 0.5,
    speedZ: 0,
    durationSec: 10
  },
  {
    name: 'fast-spin',
    label: 'Fast Spin',
    description: 'Quick energetic spin',
    speedX: 1.8,
    speedY: 1.5,
    speedZ: 0.5,
    durationSec: 4
  },
  {
    name: 'wobble',
    label: 'Wobble',
    description: 'Asymmetric wobbling motion',
    speedX: 0.7,
    speedY: 0.3,
    speedZ: 0.15,
    durationSec: 8
  },
  {
    name: 'tumble',
    label: 'Tumble',
    description: 'Full three-axis tumble',
    speedX: 1,
    speedY: 0.8,
    speedZ: 0.6,
    durationSec: 7
  },
  {
    name: 'gentle-yaw',
    label: 'Gentle Yaw',
    description: 'Smooth Y-axis only rotation',
    speedX: 0,
    speedY: 0.6,
    speedZ: 0,
    durationSec: 9
  },
  {
    name: 'barrel-roll',
    label: 'Barrel Roll',
    description: 'Z-axis dominant roll',
    speedX: 0.2,
    speedY: 0.2,
    speedZ: 1.4,
    durationSec: 5
  },
  {
    name: 'orbit',
    label: 'Orbit',
    description: 'Smooth orbital path',
    speedX: 0.5,
    speedY: 1.2,
    speedZ: 0.1,
    durationSec: 8
  }
];

export const getAnimationPreset = (name: string): AnimationPreset | undefined =>
  ANIMATION_PRESETS.find(p => p.name === name);
