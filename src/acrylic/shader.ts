import { SURFACE_HEAD } from '../surface/shader'

/**
 * One acrylic sheet over what is drawn so far, then what is printed on it. A frosted face scatters the light that
 * comes through it, so what touches it is sharp and what is further away is soft and milky. Hairlines light up where they
 * run round the lamp, as they do on any polished plate; grease fills the frost and lets the page through again.
 */
export const ACRYLIC_FRAGMENT = `${SURFACE_HEAD}
/** The sheet's outline, and the outline blurred at 1.6, 7, 22 and 60 units. */
uniform sampler2D uMask;
uniform sampler2D uBlur;
/** What is printed on it, its colours times its alpha. */
uniform sampler2D uOver;
/** Whether anything is. */
uniform vec2 uPrinted;
/** Upper half: hairlines by the way they run (x, y, the diagonal). Lower half: fingerprints, wipes, dust. */
uniform sampler2D uPlate;
/** Frost, gap, thickness, shine. */
uniform vec4 uHow;
/** Scratches, prints, seed. */
uniform vec3 uWorn;
/** The colour, and how much of it. */
uniform vec4 uTint;
/** Middle and half size, canvas px. */
uniform vec4 uBox;
/** Its turn, and its scale. */
uniform vec2 uTurn;
/** The edge that touches the page, or nothing. */
uniform vec2 uTouch;
/** Where the lamp stands, radians, and where it has moved to, -1 to 1. */
uniform vec2 uLight;
/** Whether the plate is turned half round, and whether it lies on its side. */
uniform vec2 uTurned;

const int TAPS = 40;

vec2 spun(vec2 v, float by) { float c = cos(by); float s = sin(by); return vec2(c * v.x - s * v.y, s * v.x + c * v.y); }
vec4 printedOn(vec2 q, float level) { return uPrinted.x > 0.5 ? textureLod(uOver, q / sheet, level) : vec4(0.0); }
vec4 near(vec2 q) { return textureLod(uBlur, clamp(q / sheet, 0.0, 1.0), 0.0); }

/** The page scattered over a bell \`wide\` units wide: a golden spiral of taps, each on the mip level as wide as its
 * share, turned anew for every grain of the frost, or the taps would show as a weave. */
vec3 scattered(vec2 q, float wide) {
  float px = wide * unit * uSize.x / uPage.x;
  if (px < 0.4) return picture(q, 0.0);
  vec3 sum = vec3(0.0);
  float level = max(0.0, log2(px * 0.5));
  float spin = hash(ivec2(floor(q * 1.6)), 13).x * 6.2831853;
  for (int i = 0; i < TAPS; i++) {
    float share = (float(i) + 0.5) / float(TAPS);
    float turn = float(i) * 2.39996323 + spin;
    vec2 from = q + wide * sqrt(-2.0 * log(1.0 - share * 0.97)) * vec2(cos(turn), sin(turn));
    vec3 seen = textureLod(uPicture, clamp(from / sheet, 0.0, 1.0), level).rgb;
    sum += seen * seen;
  }
  return sqrt(sum / float(TAPS));
}

/** The plate, laid on the sheet at its own scale; one larger than the plate stretches it. */
vec2 onPlate(vec2 p, vec2 size) {
  if (uTurned.y > 0.5) { p = p.yx; size = size.yx; }
  float grown = max(1.0, max(size.x / 1200.0, size.y / 1500.0));
  vec2 room = 1.0 - size / grown / vec2(1200.0, 1500.0);
  vec2 slid = (hash(ivec2(3, 5), 40).xy - 0.5) * room;
  vec2 uv = 0.5 + p / grown / vec2(1200.0, 1500.0) + slid;
  return uTurned.x > 0.5 ? 1.0 - uv : uv;
}
vec3 plate(vec2 uv, float reach, float level) {
  float rim = exp2(level) * 0.5 / float(textureSize(uPlate, 0).x);
  uv = clamp(uv, vec2(rim), 1.0 - vec2(rim));
  return textureLod(uPlate, vec2(uv.x, (uv.y + reach) * 0.5), level).rgb;
}

float bar(float x, float at, float wide, float soft) { return smoothstep(at - wide - soft, at - wide + soft, x) * (1.0 - smoothstep(at + wide - soft, at + wide + soft, x)); }

void main() {
  vec2 q = start(uWorn);
  vec3 plain = picture(q, 0.0);
  vec4 over = printedOn(q, 0.0);
  float on = textureLod(uMask, q / sheet, 0.0).r;
  vec4 around = near(q);
  float frost = uHow.x;
  float thick = uHow.z;
  vec2 middle = uBox.xy / unit;
  vec2 reach = max(uBox.zw / unit, vec2(1.0));
  vec2 to = vec2(cos(uLight.x), sin(uLight.x));

  // Its shadow on the page, away from the lamp. A clear sheet hardly throws one but at its edges.
  float stands = uHow.y;
  vec2 fall = -to * (5.0 + 5.0 * thick + 26.0 * stands);
  vec4 dark = near(q - fall);
  float shade = mix(dark.y, dark.z, smoothstep(0.0, 0.6, stands));
  shade = mix(shade, dark.w, smoothstep(0.6, 2.0, stands));
  float ring = clamp(4.0 * dark.y * (1.0 - dark.y), 0.0, 1.0);
  float weight = mix(0.10 + 0.16 * ring, 0.34, max(frost, 0.7 * uTint.a));
  vec3 stain = mix(vec3(0.0), uTint.rgb, 0.75 * uTint.a * (1.0 - 0.5 * frost));
  vec3 outside = plain * mix(vec3(1.0), stain, weight * shade);
  if (on <= 0.0) {
    color = vec4(outside * (1.0 - over.a) + over.rgb, 1.0);
    return;
  }

  vec2 p = spun(q - middle, -uTurn.x);
  float leans = dot(uTouch, uTouch) > 0.5 ? clamp(0.5 - 0.5 * dot(p / reach, uTouch), 0.0, 1.0) : 1.0;
  float gap = stands * leans;

  vec2 uv = onPlate(p, reach * 2.0);
  float fit = max(0.0, log2(float(textureSize(uPlate, 0).x) / 1200.0 / unit * uPage.x / uSize.x));
  vec3 lines = plate(uv, 0.0, fit);
  vec3 marks = plate(uv, 1.0, fit) * uWorn.y;
  if (uTurned.y > 0.5) lines = lines.grb;
  float grease = clamp(marks.r + 0.45 * marks.g, 0.0, 1.0);

  // Which way the edge falls off, and how far in from it: the polished side of the sheet, seen from a little in front.
  float e = 2.0;
  vec2 slope = vec2(near(q + vec2(e, 0.0)).y - near(q - vec2(e, 0.0)).y, near(q + vec2(0.0, e)).y - near(q - vec2(0.0, e)).y);
  vec2 inward = slope / max(length(slope), 1e-4);
  // How far in from the edge, units: the blurred outline is a bell's sum, so this undoes the bell. It holds to about 14.
  float within = clamp(around.y, 0.02, 0.985);
  float depth = 7.0 * 0.58 * log(within / (1.0 - within));
  float broad = 5.5 * thick;
  float side = (1.0 - smoothstep(broad * 0.75, broad + 0.8, depth)) * min(1.0, thick * 4.0);
  float lip = (1.0 - smoothstep(0.62, 0.98, around.x)) * min(1.0, thick * 3.0);
  float crease = bar(depth, broad + 0.6, 0.5, 0.9) * min(1.0, thick * 2.0);

  // What is under it: bent at the side, darkened by the shadow of what is printed on top, scattered by the frost.
  vec2 from = q + inward * side * (2.0 + 5.0 * thick);
  float matt = frost * (1.0 - 0.8 * grease);
  float wide = matt * (1.6 + 34.0 * gap);
  vec3 under = scattered(from, wide);
  vec2 thrown = to * (3.0 + 20.0 * gap);
  float px = (2.0 + 9.0 * gap + wide) * unit * uSize.x / uPage.x;
  float ghost = printedOn(q + thrown, max(0.0, log2(px))).a;
  under *= 1.0 - 0.42 * ghost * (1.0 - 0.3 * matt);

  // Dyed through and through: light goes in and out again, so a dye multiplies twice; a bright one also glows by itself.
  vec3 dye = max(uTint.rgb, 0.02);
  under *= mix(vec3(1.0), pow(dye, vec3(1.15)), uTint.a);
  under += dye * uTint.a * (0.07 + 0.10 * matt);
  // Nothing lets everything through: about 8 in 100 goes back at the two faces.
  under *= 0.955;
  // The milk of a frosted face, thicker the further the page is.
  vec3 milk = mix(vec3(0.93, 0.945, 0.955), min(vec3(1.0), dye * 0.75 + 0.35), uTint.a);
  vec2 across = (q - 0.5 * sheet) / length(0.5 * sheet);
  float falls = dot(across, to);
  float day = 0.80 + 0.17 * falls;
  float veil = matt * (0.05 + 0.26 * smoothstep(0.0, 1.5, gap));
  vec3 done = mix(under, milk * day, veil);
  float fine = hash(ivec2(floor(q * 1.6)), 11).x + hash(ivec2(floor(q * 0.8)), 12).x - 1.0;
  done += fine * 0.022 * matt;

  // The print on its face is under the gloss and the marks.
  done = done * (1.0 - over.a) + over.rgb;

  // The room it mirrors: a window and a tube, not quite straight, as no cast sheet is flat.
  vec2 lamp = to * (0.62 - 0.35 * abs(uLight.y)) + vec2(-to.y, to.x) * uLight.y * 0.85;
  vec2 warp = vec2(noise(q, 520.0, 61), noise(q, 610.0, 62));
  float slant = dot(across + 0.035 * warp, normalize(vec2(0.86, 0.50))) - uLight.y * 0.9;
  float down = dot(across, vec2(-0.50, 0.86));
  float blurry = 0.012 + 0.5 * frost * frost + 0.14 * frost;
  float window = bar(slant, -0.40, 0.155, blurry) * (1.0 - 0.75 * bar(slant, -0.385, 0.006, blurry * 0.6)) * smoothstep(0.75, -0.7, down);
  float tube = bar(slant, 0.33, 0.028, blurry) * smoothstep(-0.9, 0.7, down);
  float glare = (0.17 * window + 0.11 * tube) * (1.0 - 0.72 * frost);
  float satin = exp(-dot(across - lamp, across - lamp) / 0.55);
  glare += satin * (0.035 + 0.10 * frost);
  // Grease dulls what is mirrored and scatters it.
  float lit = glare * (1.0 - 0.45 * grease) + 0.012;

  // Hairlines: a line glints where it runs across the way to the lamp.
  vec2 way = spun(across - lamp, -uTurn.x);
  float far = length(way);
  vec2 along = vec2(-way.y, way.x) / max(far, 1e-3);
  float all = lines.r + lines.g;
  float faces = lines.r * along.x * along.x + lines.g * along.y * along.y + (2.0 * lines.b - all) * along.x * along.y;
  float turned = clamp(faces / max(all, 0.02), 0.0, 1.0);
  float scratch = all * min(uWorn.x, 1.0) * (1.0 + 0.8 * max(0.0, uWorn.x - 1.0));
  float glint = scratch * (0.16 + 1.9 * pow(turned, 5.0) * exp(-far * far / 1.1) + 0.45 * turned * turned + 1.6 * glare);
  float bright = grey(done);
  // On a pale page a line shows by its own shadow.
  done *= 1.0 - 0.34 * scratch * smoothstep(0.45, 0.95, bright);
  done *= 1.0 - (0.20 * marks.r + 0.08 * marks.g) * smoothstep(0.35, 0.95, bright) * (1.0 - 0.6 * frost);
  float greasy = (marks.r * (0.24 + 1.5 * glare) + marks.g * (0.10 + 0.7 * glare)) * (1.0 - 0.85 * frost);
  float dust = marks.b * (0.30 + 0.8 * satin);
  float light = lit * uHow.w + glint * (0.4 + 0.6 * min(1.0, uHow.w)) + greasy + dust;

  // The edge: a bright lip where it is lit, and light that ran through the sheet coming out all round, in its colour.
  float facing = dot(inward, -to);
  vec3 glow = mix(vec3(0.90, 0.97, 0.98), min(vec3(1.0), dye * 1.25 + 0.16), uTint.a);
  done *= 1.0 - 0.22 * side * (0.6 - 0.4 * facing) - 0.20 * crease;
  done = mix(done, glow, side * (0.13 + 0.46 * uTint.a + 0.22 * max(0.0, -facing) + 0.10 * max(0.0, facing)));
  light += lip * (0.20 + 0.62 * max(0.0, facing) + 0.34 * max(0.0, -facing));
  done = 1.0 - (1.0 - clamp(done, 0.0, 1.0)) * (1.0 - clamp(light, 0.0, 0.96));
  color = vec4(clamp(mix(outside * (1.0 - over.a) + over.rgb, done, on), 0.0, 1.0), 1.0);
}`
