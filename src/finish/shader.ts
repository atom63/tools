const RIPPLED = `
/** The plate, bent as the ripple bends the print. */
vec2 bent(vec2 at) {
  if (uRipple.x == 0.0) return at;
  vec2 run = vec2(cos(uRipple.z), sin(uRipple.z));
  return at + vec2(-run.y, run.x) * sin(6.2831853 * (dot(at, run) / uRipple.y - uRipple.w)) * uRipple.x;
}
`

/** The plate blurred at four widths, along one side of the page and then the other: every pressed or raised edge is shaped from it. */
export const PLATE_BLUR = `#version 300 es
precision highp float;
uniform sampler2D uPicture;
uniform vec2 uSize;
uniform vec2 uPage;
/** Which way it runs, and the channel of the plate it reads; below 0 it goes on from the first run. */
uniform vec3 uRun;
uniform vec4 uRipple;
out vec4 color;
${RIPPLED}
const vec4 WIDE = vec4(1.6, 7.0, 22.0, 60.0);
void main() {
  vec2 at = gl_FragCoord.xy * uPage / uSize;
  float unit = min(uPage.x, uPage.y) / 1200.0;
  float texel = uPage.x / float(textureSize(uPicture, 0).x);
  vec4 sum = vec4(0.0);
  float whole = 0.0;
  // Few steps are enough: each reads the mip level as wide as the step.
  for (int i = -9; i <= 9; i++) {
    float x = float(i) / 3.0;
    float share = exp(-0.5 * x * x);
    for (int k = 0; k < 4; k++) {
      vec2 from = at + uRun.xy * x * max(WIDE[k] * unit, texel);
      float level = max(0.0, log2(WIDE[k] * unit / 3.0 / texel) - 0.8);
      vec4 seen = textureLod(uPicture, (uRun.z < 0.0 ? from : bent(from)) / uPage, level);
      sum[k] += share * (uRun.z < 0.0 ? seen[k] : seen[int(uRun.z + 0.5)]);
    }
    whole += share;
  }
  color = sum / whole;
}`

/**
 * A finish over the printed sheet. Metal mirrors a room with two softboxes and a tube; a hologram splits the lamps'
 * light by the grating equation; varnish only gives the lamps back. \`q\` is a place on the page in units (1200 across
 * the short side).
 */
export const FINISH_FRAGMENT = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D uPicture;
/** The plate, and the plate blurred at four widths. */
uniform sampler2D uMask;
uniform sampler2D uBlur;
uniform vec2 uSize;
uniform vec2 uPage;
uniform vec2 uUp;
/** Kind (1 metal, 2 hologram, 3 varnish, 4 embossing, 5 metallic ink, 6 clear hologram film), pattern, whether it is the whole sheet, the plate's channel. */
uniform vec4 uWhat;
uniform vec3 uTint;
/** Height of the crisp, the soft, the wide and the widest edge, units. */
uniform vec4 uRelief;
/** Tooth of the sheet, roughness of the metal. */
uniform vec2 uFeel;
uniform vec2 uTilt;
/** Which way the light comes from. */
uniform vec2 uLight;
/** The middle of what the finish covers and half its short side, canvas px. */
uniform vec4 uCentre;
uniform vec4 uRipple;
out vec4 color;
const float TAU = 6.2831853;
float unit;
vec2 sheet;
int kind;
int pattern;
bool whole;
${RIPPLED}
/** Whole-number hash (pcg3d, Jarzynski and Olano 2020): the same sheet on every machine. */
vec3 hash(ivec2 cell, int salt) {
  uvec3 v = uvec3(uint(cell.x), uint(cell.y), uint(salt) * 131u + 7u);
  v = v * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return vec3(v >> 8u) / 16777215.0;
}
float slope(ivec2 cell, vec2 from, int salt) {
  float turn = hash(cell, salt).x * TAU;
  return dot(vec2(cos(turn), sin(turn)), from);
}
float noise(vec2 q, float size, int salt) {
  vec2 p = mat2(0.8, 0.6, -0.6, 0.8) * q * 0.7 / size + vec2(0.37, 0.61) * float(salt);
  ivec2 c = ivec2(floor(p));
  vec2 f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float a = mix(slope(c, f, salt), slope(c + ivec2(1, 0), f - vec2(1.0, 0.0), salt), u.x);
  float b = mix(slope(c + ivec2(0, 1), f - vec2(0.0, 1.0), salt), slope(c + ivec2(1, 1), f - vec2(1.0, 1.0), salt), u.x);
  return mix(a, b, u.y) * 4.2;
}
/** How a surface with bumps of a size leans, about 1. */
vec2 leans(vec2 q, float size, int salt) {
  float e = size * 0.2;
  float a = noise(q, size, salt);
  return vec2(noise(q + vec2(e, 0.0), size, salt) - a, noise(q + vec2(0.0, e), size, salt) - a) * 2.5;
}

vec3 light(vec3 c) { return pow(c, vec3(2.2)); }
vec3 printed(vec2 q) { return light(textureLod(uPicture, clamp(q / sheet, 0.0, 1.0), 0.0).rgb); }
float covered(vec2 q) { return uWhat.w < 0.0 ? 0.0 : textureLod(uMask, bent(q * unit) / uPage, 0.0)[int(uWhat.w + 0.5)]; }
vec4 near(vec2 q) { return uWhat.w < 0.0 ? vec4(0.0) : textureLod(uBlur, q / sheet, 0.0); }
float relief(vec2 q, vec4 heights) { return dot(smoothstep(vec4(0.08, 0.08, 0.08, 0.0), vec4(0.92, 0.92, 0.92, 1.0), near(q)), heights); }
/** Which way the pressed or raised sheet leans, measured over a length that suits how wide the edges are. */
vec2 leaning(vec2 q, vec4 heights, float e) {
  return vec2(relief(q + vec2(e, 0.0), heights) - relief(q - vec2(e, 0.0), heights), relief(q + vec2(0.0, e), heights) - relief(q - vec2(0.0, e), heights)) / (2.0 * e);
}

float box(float x, float at, float wide, float soft) { return smoothstep(-soft, soft, x - at + wide) * (1.0 - smoothstep(-soft, soft, x - at - wide)); }
/** The room a mirror shows: dim walls, two softboxes and a tube, standing at a slant. */
float room(vec2 p, float rough) {
  float a = dot(p, vec2(0.90, 0.44));
  float c = dot(p, vec2(-0.44, 0.90));
  a = mod(a + 0.32, 0.64) - 0.32;
  float soft = 0.014 + rough;
  float seen = 0.15 + 0.09 * sin(a * 9.0 + 1.0) + 0.10 * c;
  seen += 2.3 * box(a, -0.12, 0.062, soft) * (1.0 - 0.35 * smoothstep(-0.1, 0.4, c));
  seen += box(a, 0.045, 0.012, soft * 0.6) / (1.0 + rough * 30.0);
  seen += 0.75 * box(a, 0.20, 0.045, soft * 1.8);
  return max(seen, 0.05);
}

vec3 bell(vec3 x) { return exp(-x * x); }
/** Colour of a wavelength, nm: a bell a channel near where the eye's three responses peak, wide enough that all of them together are near white, and nothing outside 400 to 700. */
vec3 spectrum(float nm) {
  float x = clamp((nm - 400.0) / 300.0, 0.0, 1.0);
  vec3 seen = vec3(1.0, 0.98, 0.9) * bell((x - vec3(0.70, 0.49, 0.25)) / vec3(0.19, 0.19, 0.13)) + vec3(0.14, 0.0, 0.0) * bell(vec3((x - 0.12) / 0.08));
  return seen * smoothstep(0.0, 0.12, x) * smoothstep(1.0, 0.88, x);
}
const vec2 LAMPS[4] = vec2[4](vec2(-0.52, -0.34), vec2(0.46, -0.52), vec2(0.12, 0.66), vec2(-0.70, 0.42));
/** Light sent back by grooves \`apart\` nm from each other, running across \`g\`, for a place that sees the lamps shifted by \`v\`. */
vec3 grating(vec2 v, vec2 g, float apart, float wide) {
  vec3 sum = vec3(0.0);
  for (int j = 0; j < 4; j++) {
    vec2 s = LAMPS[j] + v;
    float u = abs(dot(s, g));
    float k = dot(s, vec2(-g.y, g.x)) / wide;
    for (int n = 1; n <= 3; n++) sum += exp(-k * k) * spectrum(u * apart / float(n)) / (0.6 + 0.4 * float(n));
  }
  return sum;
}

/** The nearest seed of a field of cells: its id, and how far the border to the next cell is. */
vec3 cells(vec2 q, float size, int salt) {
  vec2 p = q / size;
  ivec2 c = ivec2(floor(p));
  float first = 9.0;
  float second = 9.0;
  ivec2 id = c;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    ivec2 cell = c + ivec2(i, j);
    vec2 o = vec2(cell) + hash(cell, salt).xy - p;
    float d = dot(o, o);
    if (d < first) { second = first; first = d; id = cell; }
    else if (d < second) second = d;
  }
  return vec3(vec2(id), (sqrt(second) - sqrt(first)) * size);
}

struct Holo { vec3 light; vec2 lean; float line; };
Holo hologram(vec2 q, vec2 v, vec2 n) {
  Holo h;
  h.lean = vec2(0.0);
  h.line = 0.0;
  vec2 g = normalize(vec2(1.0, 0.35));
  float apart = 1000.0;
  float wide = 0.7;
  if (pattern == 1) {
    g = vec2(1.0, 0.0);
    apart = 1020.0 + 190.0 * sin(q.x / 46.0) + 60.0 * sin(q.x / 17.0);
    wide = 0.62;
  } else if (pattern == 2) {
    // Two sheets of splinters over each other, each splinter a facet with grooves of its own.
    vec3 a = cells(mat2(1.0, 0.35, -0.55, 0.8) * q + 30.0 * vec2(noise(q, 400.0, 5), noise(q, 400.0, 6)), 150.0, 11);
    vec3 b = cells(mat2(0.7, -0.6, 0.5, 1.0) * q, 92.0, 12);
    vec3 r = hash(ivec2(a.xy), 13);
    vec3 s = hash(ivec2(b.xy), 14);
    float turn = (r.x + s.x * 0.35) * TAU;
    g = vec2(cos(turn), sin(turn));
    apart = mix(760.0, 1350.0, fract(r.y + s.y * 0.5));
    h.lean = (r.yz - 0.5) * 0.30 + (s.yz - 0.5) * 0.16;
    wide = 0.8;
    h.line = max(1.0 - smoothstep(0.4, 1.8, a.z), 0.55 * (1.0 - smoothstep(0.3, 1.3, b.z)));
  } else if (pattern == 3) {
    vec2 p = q / 75.0;
    p.x += mod(floor(p.y), 2.0) * 0.5;
    vec3 own = hash(ivec2(floor(p)), 9);
    vec2 f = fract(p) - 0.5;
    float r = length(f);
    // No two lenses were cut quite alike, nor lie quite flat.
    g = f / max(r, 0.01);
    h.lean = f * mix(0.34, 0.5, own.y) * step(r, 0.5) + (own.xz - 0.5) * 0.13;
    apart = 850.0 + 600.0 * own.x;
    if (r > 0.5) { g = vec2(1.0, 0.0); apart = 900.0; }
    h.line = 0.5 * (1.0 - smoothstep(0.0, 0.03, abs(r - 0.5)));
  } else if (pattern == 4) {
    ivec2 c = ivec2(floor(q / 4.2));
    vec3 r = hash(c, 21);
    g = vec2(cos(r.x * TAU), sin(r.x * TAU));
    apart = mix(800.0, 1300.0, r.y);
    h.lean = (hash(c, 22).xy - 0.5) * 0.42;
    wide = 0.35;
  } else if (pattern == 5) {
    // Rings round the middle, as on a disc: each lamp comes back as two narrow rays, its colours running out along them.
    vec2 f = (q - uCentre.xy / unit) / (uCentre.z / unit);
    float r = length(f);
    g = f / max(r, 0.001);
    float ring = r * 5.0;
    apart = 560.0 + 760.0 * r;
    vec3 rays = vec3(0.0);
    for (int j = 0; j < 7; j++) {
      vec3 a = hash(ivec2(j, 3), 61);
      float turn = (float(j) + a.x * 0.8) * TAU / 14.0;
      vec2 s = vec2(cos(turn), sin(turn)) * mix(0.55, 0.8, a.y) + (v - 2.0 * n) * 0.45;
      float k = dot(s, vec2(-g.y, g.x)) / mix(0.03, 0.085, a.z * a.z);
      float u = abs(dot(s, g));
      float shine = exp(-k * k) + 0.05 * exp(-k * k * 0.05);
      for (int m = 1; m <= 2; m++) rays += shine * spectrum(u * apart / float(m)) / float(m);
    }
    h.light = rays * 1.7;
    h.line = 0.10 * (0.5 + 0.5 * cos(ring * TAU * 9.0)) * smoothstep(0.02, 0.1, r);
    return h;
  }
  h.light = grating(v - 2.0 * (n + h.lean), g, apart, wide);
  return h;
}

/** Rolls off by the brightest channel, so a bright gold stays gold; past that it goes white, as a lamp does. */
vec3 tone(vec3 c) {
  float a = max(c.r, max(c.g, c.b));
  float to = a * (1.0 + a / 10.0) / (1.0 + a * 0.55);
  return mix(c * to / max(a, 1e-4), vec3(to), smoothstep(1.7, 3.8, a) * 0.42);
}

void main() {
  float y = uUp.x > 0.5 ? gl_FragCoord.y : uSize.y - gl_FragCoord.y;
  unit = min(uPage.x, uPage.y) / 1200.0;
  sheet = uPage / unit;
  kind = int(uWhat.x + 0.5);
  pattern = int(uWhat.y + 0.5);
  whole = uWhat.z > 0.5;
  vec2 q = vec2(gl_FragCoord.x, y) * uPage / uSize / unit;
  vec3 ink = printed(q);
  float plate = covered(q);
  float on = whole ? 1.0 : plate;
  // White ink under the print keeps the metal from showing through it.
  float white = whole ? plate : 0.0;
  vec4 around = whole ? vec4(1.0) : near(q);
  // Away from the plate the sheet stays as it is, to the bit.
  if (on == 0.0 && around.a < 0.003) {
    color = vec4(textureLod(uPicture, q / sheet, 0.0).rgb, 1.0);
    return;
  }

  vec2 grad = whole ? vec2(0.0) : leaning(q, vec4(uRelief.xy, 0.0, 0.0), max(0.8, uPage.x / uSize.x / unit)) + (uRelief.z > 0.0 ? leaning(q, vec4(0.0, 0.0, uRelief.z, 0.0), 6.0) + leaning(q, vec4(0.0, 0.0, 0.0, uRelief.w), 18.0) : vec2(0.0));
  vec2 edge = -grad / sqrt(1.0 + dot(grad, grad));
  vec2 toLight = normalize(uLight - uTilt * 2.2);
  // Towards the eye.
  vec2 seen = (sheet * 0.5 - q) / 2600.0;

  // The bare sheet round a pressed or raised place takes the light on its slopes. White paper cannot shine brighter
  // than it is, so round an embossing it is a little darker and the lit slopes have room.
  float shade = 1.0 + clamp(dot(edge, toLight) * (kind == 4 ? 1.55 : 0.9), -0.62, 0.32);
  float lift = max(uRelief.x + uRelief.y + uRelief.z, 0.0);
  float shadow = lift > 0.0 && !whole ? smoothstep(0.1, 0.95, near(q + toLight * lift * 1.5).g) * (1.0 - on) * min(0.42, lift * 0.035) : 0.0;
  vec3 bare = ink * (kind == 4 ? 1.0 - 0.10 * smoothstep(0.0, 0.5, around.b) : 1.0) * shade * (1.0 - shadow);

  float tooth = uFeel.x;
  float rough = uFeel.y;
  float calm = pattern == 5 && kind == 2 ? 0.35 : whole && kind == 1 ? 0.6 : 1.0;
  vec2 wave = calm * (0.016 * leans(q, 260.0, 31) + 0.007 * leans(q, 70.0, 32) + tooth * (0.008 * leans(q, 9.0, 33) + 0.013 * leans(q, 2.2, 34)));
  vec2 n = edge * 0.9 + wave;
  vec2 p = -seen + 2.0 * n + uTilt;

  vec3 done = bare;
  if (kind == 1) {
    // A board is milled and not polished: its lights are soft and its darks are never deep.
    float r = whole ? mix(0.55, room(p, rough), 0.6) : room(p, rough);
    vec3 metal = tone(mix(uTint * uTint, uTint, smoothstep(0.05, 0.9, r)) * r * 1.25);
    // The print on a board is clear ink.
    if (whole) metal = mix(metal * mix(ink, vec3(1.0), 0.02), ink * 0.93, white);
    // On a rough sheet the foil misses the deepest pits.
    float pit = tooth > 0.0 && !whole ? tooth * smoothstep(2.05, 2.35, noise(q, 2.6, 41) + 0.35 * noise(q, 30.0, 42)) : 0.0;
    done = mix(bare, metal, on * (1.0 - pit * 0.8));
  } else if (kind == 2) {
    Holo h = hologram(q, seen + uTilt * 0.9, n);
    float r = room(p + 2.0 * h.lean, rough + 0.035);
    // More colour than the sum has: the lamps' white is taken out of it first.
    float least = min(h.light.r, min(h.light.g, h.light.b));
    vec3 foil = uTint * (0.06 + 0.24 * r) + (h.light - least * 0.62) * mix(vec3(1.0), uTint, 0.35) * (0.55 + 0.42 * min(r, 2.0)) + h.line * (0.10 + 0.35 * r);
    foil = tone(foil * 1.15);
    if (whole) foil = mix(foil * mix(ink, vec3(1.0), 0.015), ink * 0.93, white);
    done = mix(bare, foil, on);
  } else if (kind == 3) {
    // Clear and wet: colours go deeper, and only the lamps come back.
    float thick = smoothstep(0.0, 4.0, uRelief.y);
    vec3 under = printed(q - edge * 9.0 * thick);
    // Darker ink gets deeper; the varnish on bare white paper stays white.
    under *= mix(0.80, 1.0, smoothstep(0.4, 0.85, min(under.r, min(under.g, under.b))));
    // The far side of a thick drop gathers light, the near side is in shade.
    under *= 1.0 + thick * clamp(-dot(edge, toLight) * 1.5, -0.35, 0.9);
    float r = room(mix(p, -seen * 1.3 + 1.1 * edge + uTilt + wave * 1.8, thick), rough);
    float mirror = 0.05 + 0.5 * pow(clamp(length(edge), 0.0, 1.0), 3.0);
    vec3 gloss = under + vec3(0.95, 0.98, 1.0) * max(0.0, r - 0.38) * mirror * mix(4.16, 3.2, thick);
    done = mix(bare, gloss, on);
  } else if (kind == 5) {
    // Flakes in ink: grey metal that never mirrors a shape, only lighter and darker.
    float r = room(p, 0.16);
    vec3 fine = hash(ivec2(floor(q / 1.1)), 51);
    float glint = 0.80 + 0.34 * fine.x + 0.16 * hash(ivec2(floor(q / 2.3)), 52).x + 0.9 * step(0.994, fine.y) * r;
    float lay = 1.0 + 0.05 * noise(q, 60.0, 53) + 0.03 * noise(q, 9.0, 54);
    done = mix(bare, tone(uTint * 0.86 * (0.20 + 0.52 * r) * glint * lay), on * clamp(0.94 + 0.05 * noise(q, 2.0, 55), 0.0, 1.0));
  } else if (kind == 6) {
    Holo h = hologram(q, seen + uTilt * 0.9, wave);
    float r = room(p + 2.0 * h.lean, 0.06);
    done = ink * 0.90 + h.light * (0.08 + 0.13 * r) + vec3(0.05) * r * r + h.line * 0.05;
  }
  color = vec4(pow(clamp(done, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
}`
