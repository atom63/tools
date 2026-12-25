/** What the layers over a sheet are drawn with. `q` is a place on the page in units (1200 across the short side). */
export const SURFACE_HEAD = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D uPicture;
uniform vec2 uSize;
uniform vec2 uPage;
uniform vec2 uUp;
out vec4 color;

float unit;
vec2 sheet;
int seed;

/** Whole-number hash (pcg3d, Jarzynski and Olano 2020): the same marks on every machine. */
vec3 hash(ivec2 cell, int salt) {
  uvec3 v = uvec3(uint(cell.x), uint(cell.y), uint(salt) * 131u + uint(seed));
  v = v * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return vec3(v >> 8u) / 16777215.0;
}

float slope(ivec2 cell, vec2 from, int salt) {
  float turn = hash(cell, salt).x * 6.2831853;
  return dot(vec2(cos(turn), sin(turn)), from);
}

/** Smooth noise (Perlin's) with marks of a size, spread about 1 around 0. */
float noise(vec2 q, float size, int salt) {
  vec2 p = mat2(0.8, 0.6, -0.6, 0.8) * q * 0.7 / size + vec2(0.37, 0.61) * float(salt);
  ivec2 c = ivec2(floor(p));
  vec2 f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float a = mix(slope(c, f, salt), slope(c + ivec2(1, 0), f - vec2(1.0, 0.0), salt), u.x);
  float b = mix(slope(c + ivec2(0, 1), f - vec2(0.0, 1.0), salt), slope(c + ivec2(1, 1), f - vec2(1.0, 1.0), salt), u.x);
  return mix(a, b, u.y) * 4.2;
}

float cloud(vec2 q, float size, int salt) {
  return (noise(q, size, salt) + 0.5 * noise(q, size * 0.5, salt + 1) + 0.25 * noise(q, size * 0.25, salt + 2)) / 1.146;
}

vec3 picture(vec2 q, float blur) {
  float px = blur * unit * uSize.x / uPage.x;
  return textureLod(uPicture, clamp(q / sheet, 0.0, 1.0), px < 0.75 ? 0.0 : log2(px)).rgb;
}

float grey(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
float inside(vec2 q) { return min(min(q.x, sheet.x - q.x), min(q.y, sheet.y - q.y)); }

vec2 start(vec3 numbers) {
  float y = uUp.x > 0.5 ? gl_FragCoord.y : uSize.y - gl_FragCoord.y;
  unit = min(uPage.x, uPage.y) / 1200.0;
  sheet = uPage / unit;
  seed = int(numbers.z + 0.5);
  return vec2(gl_FragCoord.x, y) * uPage / uSize / unit;
}
`

/**
 * Handling: a sheet that was folded, carried and unfolded. A plate says where it was rubbed, how it leans to the light
 * and where grime settled; the grain in which ink comes off is made here, so it stays as fine as the picture is large.
 */
export const WEAR_FRAGMENT = `${SURFACE_HEAD}
/** Red: how rubbed. Green: how it leans, 0.5 is flat. Blue: how grimy. */
uniform sampler2D uPlate;
/** Dirt, wear, seed. */
uniform vec3 uWear;
/** Sheen, and where the light comes from, radians. */
uniform vec2 uLight;
/** Whether the plate is turned half round, and whether it lies on its side. */
uniform vec2 uTurned;

vec3 marks(vec2 q) {
  vec2 uv = q / sheet;
  if (uTurned.y > 0.5) uv = uv.yx;
  if (uTurned.x > 0.5) uv = 1.0 - uv;
  float across = uTurned.y > 0.5 ? uSize.y : uSize.x;
  vec3 found = textureLod(uPlate, uv, max(0.0, log2(float(textureSize(uPlate, 0).x) / across))).rgb;
  // Turned half round, what leant towards the light leans away from it.
  if (uTurned.x > 0.5) found.g = 1.0 - found.g;
  return vec3(found.r * 1.6, (found.g - 0.5) / 0.62, found.b * 1.5);
}

/** Straight hairlines: a few from every cell. */
float scratches(vec2 q, float reach, float share, int salt) {
  ivec2 c = ivec2(floor(q / reach));
  float found = 0.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    ivec2 cell = c + ivec2(i, j);
    vec3 a = hash(cell, salt);
    if (a.z > share) continue;
    vec3 b = hash(cell, salt + 1);
    // Most run the way the sheet was pushed.
    float turn = 0.5 + (b.x - 0.5) * (b.y > 0.7 ? 3.1 : 0.7);
    vec2 along = vec2(cos(turn), sin(turn));
    vec2 from = q - (vec2(cell) + a.xy) * reach;
    float u = dot(from, along) / (reach * mix(0.2, 0.9, b.z));
    if (abs(u) > 1.0) continue;
    float v = dot(from, vec2(-along.y, along.x)) - 0.03 * reach * (b.y - 0.5) * u * u;
    float wide = mix(0.35, 0.8, b.y);
    found = max(found, (1.0 - smoothstep(wide * 0.4, wide, abs(v))) * (1.0 - u * u) * mix(0.4, 1.0, a.z / share));
  }
  return found;
}

float specks(vec2 q, float cell, float share, float least, float most, int salt) {
  ivec2 c = ivec2(floor(q / cell));
  vec3 a = hash(c, salt);
  if (a.x > share) return 0.0;
  vec3 b = hash(c, salt + 1);
  float radius = mix(least, most, b.x * b.x * b.x);
  vec2 centre = (vec2(c) + 0.5) * cell + (a.yz - 0.5) * (cell - 2.0 * radius - 1.0);
  vec2 off = q - centre;
  float ragged = radius * (1.0 + 0.35 * noise(q, max(1.0, radius), salt + 2));
  return 1.0 - smoothstep(-0.5, 0.5, length(off * vec2(1.0, mix(0.6, 1.5, b.y))) - ragged);
}

/** The tooth of the paper, about -1 to 1: fibres lie every way, in clumps, and the ink on the high ones goes first. */
float tooth(vec2 q) {
  vec2 a = vec2(0.86 * q.x + 0.5 * q.y, -0.5 * q.x + 0.86 * q.y);
  vec2 b = vec2(0.6 * q.x - 0.8 * q.y, 0.8 * q.x + 0.6 * q.y);
  float fibre = max(noise(a / vec2(3.4, 1.0), 1.25, 4), noise(b / vec2(3.4, 1.0), 1.25, 5));
  return 0.62 * fibre + 0.42 * noise(q, 0.85, 6) + 0.40 * noise(q, 2.7, 7) + 0.34 * noise(q, 8.5, 8);
}

void main() {
  vec2 q = start(uWear);
  float dirt = uWear.x;
  float wear = uWear.y;
  vec3 seen = picture(q, 0.0);
  vec3 mark = marks(q);
  float grain = tooth(q);

  // Ink goes where the sheet was rubbed, the high fibres first; what is left there is thinner.
  float rubbed = mark.r * (0.25 + 0.75 * min(wear, 2.0)) * step(0.001, wear);
  float line = scratches(q, 300.0, 0.30, 24) + 0.7 * scratches(q, 110.0, 0.12, 28);
  float bare = smoothstep(0.0, 0.32, rubbed * 1.25 + 0.55 * grain - 0.93);
  bare = max(bare, 0.75 * line * min(1.0, wear) * smoothstep(-0.6, 0.5, grain + 0.35));
  float thin = 0.30 * smoothstep(0.05, 1.1, rubbed);
  vec3 core = vec3(0.925, 0.905, 0.865) * (1.0 + 0.045 * grain);
  // On a pale sheet the core hardly shows; there a rub is fluffed and holds a little grey.
  float pale = smoothstep(0.6, 0.95, grey(seen));
  vec3 done = mix(seen, mix(core, seen * vec3(0.93, 0.915, 0.89) * (1.0 + 0.05 * grain), pale), clamp(max(bare, thin), 0.0, 0.96));

  // Grime stains bare paper most and hardly shows on dark ink, where it is dust.
  float grime = dirt * max(0.0, mark.b * (0.85 + 0.30 * grain) + 0.05);
  float dark = 1.0 - smoothstep(0.05, 0.35, grey(done));
  vec3 stained = done * mix(vec3(1.0), vec3(0.66, 0.55, 0.40), clamp(grime * 0.72, 0.0, 0.9));
  done = mix(stained, mix(done, vec3(0.47, 0.44, 0.39), clamp(grime * 0.16, 0.0, 0.4)), dark);
  done = mix(done, vec3(0.16, 0.13, 0.10), max(specks(q, 60.0, 0.16 * dirt, 0.3, 1.9, 70), 0.8 * specks(q, 13.0, 0.03 * dirt, 0.25, 0.6, 74)) * 0.75);
  done = mix(done, vec3(0.86, 0.84, 0.8), specks(q, 25.0, 0.10 * dirt, 0.25, 0.9, 78) * 0.55);

  // The sheet leans at every fold and crumple: towards the light it is paler, away from it in shade.
  float lean = mark.g * min(1.6, 0.25 + 0.75 * wear) * step(0.001, wear) + 0.035 * grain * (0.4 + bare);
  done *= 1.0 + (lean < 0.0 ? 0.52 : 0.30) * clamp(lean, -0.95, 1.0);
  // Ink is smoother than its paper, so it catches the lamp, most where it leans to it.
  vec2 to = vec2(cos(uLight.y), sin(uLight.y));
  vec2 lamp = (q - 0.5 * sheet) / length(0.5 * sheet) - to * 0.45;
  float across = dot(lamp, vec2(-to.y, to.x));
  float glance = exp(-(dot(lamp, lamp) - 0.5 * across * across) / 0.55) * 0.10 + 0.20 * smoothstep(0.08, 0.75, lean);
  done += uLight.x * vec3(1.0, 0.985, 0.95) * glance * (1.0 - 0.85 * bare) * (0.35 + 0.65 * (1.0 - pale)) * (1.0 + 0.25 * grain);
  color = vec4(clamp(done, 0.0, 1.0), 1.0);
}`

/**
 * Plastic film over the whole page: nothing under it moves or shrinks, the film only adds its veil and its light. The
 * film is one surface with a height, made of creases of many sizes, and what is seen is that surface mirroring a dark
 * room with a few lamps: thin lines where it turns fast, grey panes where it lies towards a lamp, nothing where it is flat.
 */
export const FILM_FRAGMENT = `${SURFACE_HEAD}
/** The light on a film over black, all of it: the folds and what they mirror. */
uniform sampler2D uPlate;
/** How creased it is, and how bright. */
uniform vec2 uFilm;
/** The part of the plate that lies over the page: its corner and its size, 0 to 1. */
uniform vec4 uTaken;
/** Whether the plate is turned half round, and whether it lies on its side. */
uniform vec2 uTurned;

float lit(vec2 q, float blur) {
  vec2 uv = q / sheet;
  if (uTurned.y > 0.5) uv = uv.yx;
  uv = uTaken.xy + uv * uTaken.zw;
  if (uTurned.x > 0.5) uv = 1.0 - uv;
  return textureLod(uPlate, uv, blur).r;
}

void main() {
  vec2 q = start(vec3(0.0));
  // The mip level that fits the picture, so a small one does not sparkle.
  float fit = max(0.0, log2(float(textureSize(uPlate, 0).x) * uTaken.z / (uTurned.y > 0.5 ? uSize.y : uSize.x)));
  float here = lit(q, fit);
  // The slow light belongs to the film however flat it lies; the folds come and go with the amount.
  float slow = lit(q, 6.5);
  float light = max(0.0, min(slow, here) + (here - min(slow, here)) * uFilm.x);
  light = mix(light, here, step(abs(uFilm.x - 1.0), 0.001));
  // A fold bends what is under it: towards its bright side, by a few px.
  float e = 4.0;
  float level = fit + 2.0;
  vec2 tilt = vec2(lit(q + vec2(e, 0.0), level) - lit(q - vec2(e, 0.0), level), lit(q + vec2(0.0, e), level) - lit(q - vec2(0.0, e), level));
  vec3 under = picture(q + clamp(tilt * 9.0, -3.0, 3.0) * min(uFilm.x, 1.5), 0.0);
  // A film takes a little of the light that comes back through it, more where it is folded over itself.
  under *= 0.985 - 0.10 * smoothstep(0.05, 0.5, slow) * min(uFilm.x, 1.0);
  vec3 done = 1.0 - (1.0 - under) * (1.0 - clamp(light * uFilm.y, 0.0, 0.97) * vec3(0.98, 0.99, 1.0));
  color = vec4(clamp(done, 0.0, 1.0), 1.0);
}`
