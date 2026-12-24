/**
 * Guards the motion rule (docs/DEMO_VIDEOS.md, src/motion/tokens.ts): things that move together read one curve
 * and one length from the motion token. The recorder's own checks (`verifyMotion` from evertake:
 * no per-call camera timing in the scenes, point-to-point legs of one length, zoom and pan in step, the ffmpeg
 * camera matching) run on the studio's token, plus the studio's side: its camera track interpolates exactly
 * like the videos' camera, and its timeline's smooth ease reads the same token.
 */
import { readFileSync } from 'node:fs'
import { verifyMotion } from 'evertake/verify'
import { MOTION } from '../src/motion/tokens'
import { cameraBetween } from '../src/tools/camera'
import { applyEase } from '../src/tools/timeline'

const failures = verifyMotion({ motion: MOTION.camera, sceneFiles: ['scripts/demo/scenes.ts'], appBetween: cameraBetween })
if (!/MOTION\.ease\.at/.test(readFileSync('src/motion/curves.ts', 'utf8')) || [0, 0.1, 0.25, 0.5, 0.8, 1].some((x) => applyEase('smooth', x) !== MOTION.ease.at(x))) failures.push('the timeline\'s smooth ease does not read MOTION.ease')
const config = readFileSync('demo.config.ts', 'utf8')
if (!/motion:\s*MOTION\.camera/.test(config)) failures.push('demo.config.ts does not pass MOTION.camera to the recorder')

if (failures.length) {
  console.error(failures.map((f) => `✗ ${f}`).join('\n'))
  process.exit(1)
}
console.log(`✓ motion: one token (${MOTION.camera.ease.id}, ${MOTION.camera.seconds} s) for camera, cursor and timeline; zoom and pan in step; ffmpeg camera matches the studio's`)
