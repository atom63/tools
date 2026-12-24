/*
 * The bulge: the page swells over a ball, and jumps like a belly that laughs. A few shakes die away one after the
 * other, then it takes one deep breath. All of it is one map from a place on the page to where the picture is read,
 * so type, pictures and the dots of the screen bend together, and a finish stays on what it covers. Its amount is the
 * strength of the ball, the shakes and the breath alike: at 0 the page is flat and still.
 */

/** Seconds. The shakes follow each other closely; the breath waits until the last of them is nearly gone. */
const FIRST = 0.12
const BEAT = 0.46
const CALM = 0.96
const BREATH = 1.8
const REST = 0.2
/** How long the last shake takes to be too small to see. */
const FADES = 1.6
/** How fast a shake dies away, and its swings in a second. */
const DECAY = 4.6
const SWINGS = 2.15
/** The last of several shakes is the hardest. */
const HARDEST = 1.25
/** How much larger the middle gets at the most, in a shake and in the breath. */
const SHAKE = 0.7
const DEEP = 0.6

export interface BulgeValues {
  amount: number
  radius: number
  x: number
  y: number
  shake: number
  shakes: number
  breath: number
}

/** Where the breath starts, s; at the start of the loop when nothing shakes. */
const breathes = ({ shake, shakes }: BulgeValues) => (shake > 0 ? FIRST + BEAT * (shakes - 1) + CALM : 0)

/** Seconds of the movement at a loop position. A loop too short for all of it plays it faster; a longer one rests at the end. */
function clock(bulge: BulgeValues, seconds: number, t: number): number {
  const needs = bulge.breath > 0 ? breathes(bulge) + BREATH + REST : FIRST + BEAT * (bulge.shakes - 1) + FADES
  return t * Math.max(seconds, needs)
}

/** The shake at which what follows the movement is whole; the slow breath counts half. */
const WHOLE = 0.21

/** How much the middle moves at a loop position, 0 at rest to 1; undefined when it never does. */
export function stirredAt(bulge: BulgeValues | undefined, seconds: number, t: number): number | undefined {
  if (!bulge || (!bulge.shake && !bulge.breath)) return undefined
  const now = clock(bulge, seconds, t)
  let sum = 0
  for (let i = 0; bulge.shake > 0 && i < bulge.shakes; i += 1) {
    const since = now - FIRST - BEAT * i
    if (since > 0) sum += (i > 0 && i === bulge.shakes - 1 ? HARDEST : 1) * Math.exp(-DECAY * since) * Math.sin(2 * Math.PI * SWINGS * since)
  }
  const breath = (now - breathes(bulge)) / BREATH
  const deep = breath > 0 && breath < 1 ? 0.5 - 0.5 * Math.cos(2 * Math.PI * breath) : 0
  return Math.min(1, (Math.abs(bulge.amount) * Math.max(Math.abs(sum) * bulge.shake * SHAKE, (deep * bulge.breath * DEEP) / 2)) / WHOLE)
}

export function bulgeUniforms(bulge: BulgeValues | undefined, page: { width: number; height: number }, seconds: number, t: number): Record<string, number[]> {
  if (!bulge) return { uBulge: [0, 0, 1, 0], uJelly: [0, 0, 0, 0], uBreath: [0, 1] }
  return {
    uBulge: [bulge.x * page.width, bulge.y * page.height, bulge.radius, bulge.amount],
    uJelly: [Math.abs(bulge.amount) * bulge.shake * SHAKE, Math.abs(bulge.amount) * bulge.breath * DEEP, clock(bulge, seconds, t), bulge.shakes],
    uBreath: [breathes(bulge), BREATH],
  }
}

const float = (value: number) => (Number.isInteger(value) ? `${value}.0` : String(value))

/** `unbulged`: the place on the flat page that is seen at a place on the bulged one. */
export const BULGE_GLSL = `
/** The middle and the radius of the ball, canvas px, and how far the page has swelled. */
uniform vec4 uBulge;
/** How far a shake and the breath go, the time in s, how many shakes. */
uniform vec4 uJelly;
/** When the breath starts and how long it takes, s. */
uniform vec2 uBreath;

float shaken(float now) {
  float sum = 0.0;
  for (int i = 0; i < int(uJelly.w + 0.5); i++) {
    float since = now - ${float(FIRST)} - ${float(BEAT)} * float(i);
    if (since > 0.0) sum += (i > 0 && i == int(uJelly.w + 0.5) - 1 ? ${float(HARDEST)} : 1.0) * exp(-${float(DECAY)} * since) * sin(6.2831853 * ${float(SWINGS)} * since);
  }
  return sum;
}

/** How far the jelly has carried a place, both from the middle. It is soft in the middle, and the push takes a moment to get out. */
vec2 carried(vec2 from) {
  float far = length(from) / uBulge.z;
  float soft = exp(-far * far / 0.19);
  float shake = uJelly.x * shaken(uJelly.z - 0.19 * far);
  float breath = (uJelly.z - 0.09 * far - uBreath.x) / uBreath.y;
  float deep = breath > 0.0 && breath < 1.0 ? uJelly.y * (0.5 - 0.5 * cos(6.2831853 * breath)) : 0.0;
  return soft * (from * (shake + deep) - vec2(0.0, 0.15 * shake * uBulge.z));
}

vec2 unbulged(vec2 at) {
  if (uBulge.w == 0.0 && uJelly.x == 0.0 && uJelly.y == 0.0) return at;
  vec2 seen = at - uBulge.xy;
  vec2 from = seen;
  // The jelly says where a place goes; where one comes from is found by closing in on it.
  if (uJelly.x + uJelly.y > 0.0) for (int i = 0; i < 16; i++) from = seen - carried(from);
  float far = length(from) / uBulge.z;
  if (far > 0.0 && far < 1.0) from *= mix(1.0, asin(far) / 1.5707963 / far, uBulge.w);
  return uBulge.xy + from;
}
`

/** For what has to stay with the print: `bent` is the place on the flat page that the bulge and the ripple show at a place. */
export const BENT = `${BULGE_GLSL}
uniform vec4 uRipple;
vec2 bent(vec2 at) {
  at = unbulged(at);
  if (uRipple.x == 0.0) return at;
  vec2 run = vec2(cos(uRipple.z), sin(uRipple.z));
  return at + vec2(-run.y, run.x) * sin(6.2831853 * (dot(at, run) / uRipple.y - uRipple.w)) * uRipple.x;
}
`
