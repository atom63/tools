import { BENT } from '../effects/bulge'

/**
 * One paper in one pass over the page; all of them are written here, and `KIND` says which is drawn. `q` is a place on the sheet in units (1200 across the short side).
 *
 * The page is read as ink films: what share of the bare sheet's light each colour lets through. A film can be thin,
 * worn or run into the fibres, and what is left without ink is the sheet itself.
 */
const FRAGMENT = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D uPicture;
uniform vec2 uSize;
uniform vec2 uPage;
uniform vec2 uUp;
uniform vec3 uGround;
uniform vec3 uInk;
uniform vec3 uStock;
uniform vec3 uWhite;
uniform vec3 uPaper;
/** Canvas px cut off the sheet on every side, its rim with them. */
uniform vec2 uTrim;
/** Sheets that lie on the page: middle and half size, then turn and opacity. */
uniform vec4 uSheet0;
uniform vec4 uSheet1;
uniform vec4 uSheet2;
uniform vec4 uSheet3;
uniform vec4 uSheet4;
uniform vec4 uSheet5;
uniform vec2 uLies0;
uniform vec2 uLies1;
uniform vec2 uLies2;
uniform vec2 uLies3;
uniform vec2 uLies4;
uniform vec2 uLies5;
${BENT}out vec4 color;

const int RISO = 0, XUAN = 1, MAP = 2, NEWSPRINT = 3, COPIER = 4, COTTON = 5, PASTE = 6, SCREEN = 7, BOARD = 8, BLACK = 9, LAID = 10,
  CORRUGATED = 11, THERMAL = 12, CARBON = 13, BLUEPRINT = 14, FORM = 15, GOLD = 16, PEARL = 17;

float unit;
vec2 sheet;
const int kind = KIND;
float amount;

/** Whole-number hash (pcg3d, Jarzynski and Olano 2020): the same sheet on every machine. */
vec3 hash(ivec2 cell, int salt) {
  uvec3 v = uvec3(uint(cell.x), uint(cell.y), uint(salt) * 131u + uint(uPaper.z));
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
  // Turned off the page's own directions, and every layer moved by its own way, so no two share their quiet places.
  vec2 p = mat2(0.8, 0.6, -0.6, 0.8) * q * 0.7 / size + vec2(0.37, 0.61) * float(salt);
  ivec2 c = ivec2(floor(p));
  vec2 f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float a = mix(slope(c, f, salt), slope(c + ivec2(1, 0), f - vec2(1.0, 0.0), salt), u.x);
  float b = mix(slope(c + ivec2(0, 1), f - vec2(0.0, 1.0), salt), slope(c + ivec2(1, 1), f - vec2(1.0, 1.0), salt), u.x);
  return mix(a, b, u.y) * 4.2;
}

/** Three sizes of it, each half the last. */
float cloud(vec2 q, float size, int salt) {
  return (noise(q, size, salt) + 0.5 * noise(q, size * 0.5, salt + 1) + 0.25 * noise(q, size * 0.25, salt + 2)) / 1.146;
}

/** Dots, at most one in a cell, in a share of the cells. */
float specks(vec2 q, float cell, float share, float least, float most, int salt) {
  float turn = float(salt);
  q = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * q;
  ivec2 c = ivec2(floor(q / cell));
  vec3 throwIt = hash(c, salt);
  if (throwIt.x > share) return 0.0;
  vec3 more = hash(c, salt + 1);
  float radius = mix(least, most, more.x * more.x);
  vec2 centre = (vec2(c) + 0.5) * cell + (throwIt.yz - 0.5) * (cell - 2.0 * radius - 1.0);
  return 1.0 - smoothstep(-0.5, 0.5, length((q - centre) * vec2(1.0, mix(0.7, 1.4, more.y))) - radius);
}

/** Curved fibres, a few from every cell; none reaches further than the next cell. */
float fibres(vec2 q, float reach, float width, int many, int salt) {
  ivec2 c = ivec2(floor(q / reach));
  float found = 0.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) for (int k = 0; k < many; k++) {
    ivec2 cell = c + ivec2(i, j);
    vec3 a = hash(cell, salt + k * 2);
    vec3 b = hash(cell, salt + k * 2 + 1);
    float turn = a.z * 6.2831853;
    vec2 along = vec2(cos(turn), sin(turn));
    vec2 from = q - (vec2(cell) + a.xy) * reach;
    vec2 local = vec2(dot(from, along), dot(from, vec2(-along.y, along.x)));
    float half_ = reach * mix(0.25, 0.8, b.x);
    float x = local.x / half_;
    if (abs(x) > 1.0) continue;
    // A bend and a wave; the slope keeps the fibre equally thin along it.
    float bend = (b.y - 0.5) * 1.1;
    float wave = (b.z - 0.5) * 0.5;
    float y = half_ * (bend * x * x + wave * sin(x * 4.0));
    float slope = 2.0 * bend * x + 4.0 * wave * cos(x * 4.0);
    float away = abs(local.y - y) / sqrt(1.0 + slope * slope);
    found = max(found, (1.0 - smoothstep(0.0, width, away)) * (1.0 - x * x) * mix(0.4, 1.0, b.z));
  }
  return found;
}

/** The page at a place; off the page there is more of its ground. */
vec3 picture(vec2 q, float blur) {
  vec2 uv = q / sheet;
  if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) return uGround;
  float px = blur * unit * uSize.x / uPage.x;
  if (px < 0.75) return textureLod(uPicture, uv, 0.0).rgb;
  // Four places around it hide the squares of the smaller picture.
  float level = max(0.0, log2(px));
  vec2 by = 0.5 * blur / sheet;
  return 0.25 * (textureLod(uPicture, uv + by, level).rgb + textureLod(uPicture, uv - by, level).rgb
    + textureLod(uPicture, uv + vec2(by.x, -by.y), level).rgb + textureLod(uPicture, uv + vec2(-by.x, by.y), level).rgb);
}

/** The light a colour's ink lets through. */
vec3 film(vec3 seen) { return clamp(seen / max(uWhite, 0.004), 0.0, 1.0); }
float grey(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
float most(vec3 c) { return max(c.r, max(c.g, c.b)); }
float least(vec3 c) { return min(c.r, min(c.g, c.b)); }
/** How far the page is from its ground there: type and pictures, on a light ground as on a dark one. */
float marked(vec2 q, float blur) { vec3 d = abs(picture(q, blur) - uGround); return most(d); }

float inside(vec2 q) { return min(min(q.x, sheet.x - q.x), min(q.y, sheet.y - q.y)) + uTrim.x / unit; }

/** The light on a slope, from the upper left. */
float lit(float here, float right, float below, float k) { return 1.0 + clamp(k * (right + below - 2.0 * here) * 0.707, -0.45, 0.35); }

float creased(vec2 q, float size, int salt, float k) {
  float e = 1.5;
  return lit(cloud(q, size, salt), cloud(q + vec2(e, 0.0), size, salt), cloud(q + vec2(0.0, e), size, salt), k * amount / e);
}

/** How well marks this many units apart show at the size drawn: smaller than a few pixels they would only shimmer. */
float fine(float size_) { return smoothstep(1.4, 2.6, size_ * unit * uSize.x / uPage.x); }

float bumps(vec2 q, float size, int salt) { return 0.55 * noise(q, 0.6 * size, salt) + 0.6 * noise(q * vec2(0.7, 1.0), 1.3 * size, salt + 1) + 0.9 * noise(q, 3.6 * size, salt + 2); }

/** The tooth of a sheet: bumps of a size with the light across them. */
float tooth(vec2 q, float size, int salt, float k) {
  float e = 0.35 * size;
  return lit(bumps(q, size, salt), bumps(q + vec2(e, 0.0), size, salt), bumps(q + vec2(0.0, e), size, salt), k * amount * fine(1.6 * size));
}

/** Short stray hairs, at most one in a cell, in a share of the cells. */
float hairs(vec2 q, float cell, float share, float long_, float width, int salt) {
  float turned = float(salt);
  q = mat2(cos(turned), sin(turned), -sin(turned), cos(turned)) * q;
  ivec2 c = ivec2(floor(q / cell));
  vec3 a = hash(c, salt);
  if (a.x > share) return 0.0;
  vec3 b = hash(c, salt + 1);
  float half_ = 0.5 * long_ * mix(0.25, 1.0, b.x * b.x);
  vec2 from = q - (vec2(c) + 0.5) * cell - (a.yz - 0.5) * (cell - 2.0 * half_ - 2.0);
  float turn = b.y * 6.2831853;
  vec2 local = vec2(cos(turn) * from.x + sin(turn) * from.y, cos(turn) * from.y - sin(turn) * from.x);
  float x = local.x / half_;
  if (abs(x) > 1.0) return 0.0;
  return (1.0 - smoothstep(0.3 * width, width, abs(local.y - half_ * (b.z - 0.5) * 0.8 * x * x))) * (1.0 - x * x * x * x);
}

const int WRINKLES = 15;
float wrinkles(vec2 q) {
  float sum = 0.0;
  for (int k = 0; k < WRINKLES; k++) {
    vec3 a = hash(ivec2(k, 0), 60);
    vec3 b = hash(ivec2(k, 1), 60);
    float turn = 1.57 + (a.z + b.z - 1.0) * 1.1;
    vec2 along = vec2(cos(turn), sin(turn));
    vec2 from = q - a.xy * sheet;
    float u = dot(from, along) / mix(90.0, 330.0, b.x);
    if (abs(u) > 2.5) continue;
    float v = dot(from, vec2(-along.y, along.x)) + noise(q, 70.0, 300 + k) * 7.0;
    sum += mix(0.6, 1.3, b.y) * exp(-v * v / 20.0 - u * u);
  }
  return sum;
}

float pressed(vec2 q) { return -5.5 * marked(q, 1.6) + 0.55 * (0.55 * cloud(q, 9.0, 50) + 0.35 * noise(q, 3.0, 54)); }

float thickness(vec2 q) { return 2.2 * (1.0 - most(film(picture(q, 1.2)))) + 0.05 * noise(q, 4.0, 88); }

float deckled(vec2 q) { return inside(q) - 14.0 - 1.9 * amount * cloud(q, 34.0, 52); }

/** How much of a place a sheet lies on, or lies within so many canvas px of. It has a paper of its own, so this one's marks stop at its edge. */
float lies(vec2 at, vec4 box, vec2 how, float round_) {
  if (how.y <= 0.0) return 0.0;
  vec2 from = at - box.xy;
  vec2 local = abs(vec2(cos(how.x) * from.x + sin(how.x) * from.y, cos(how.x) * from.y - sin(how.x) * from.x)) - box.zw;
  float away = max(local.x, local.y);
  return (round_ > 0.0 ? 1.0 - smoothstep(0.0, round_, away) : clamp(0.5 - away * uSize.x / uPage.x, 0.0, 1.0)) * how.y;
}
float covered(vec2 at, float round_) {
  if (uLies0.y + uLies1.y + uLies2.y + uLies3.y + uLies4.y + uLies5.y <= 0.0) return 0.0;
  at = bent(at);
  float most_ = lies(at, uSheet0, uLies0, round_);
  most_ = max(most_, lies(at, uSheet1, uLies1, round_));
  most_ = max(most_, lies(at, uSheet2, uLies2, round_));
  most_ = max(most_, lies(at, uSheet3, uLies3, round_));
  most_ = max(most_, lies(at, uSheet4, uLies4, round_));
  most_ = max(most_, lies(at, uSheet5, uLies5, round_));
  return most_;
}

/**
 * How much ink a place takes when the page is printed in one colour, from its ground (0) to its ink (1). A colour that lies
 * on neither is a middle tone over an area, so that type on a panel still reads, and nearly solid in small type.
 */
float single(vec2 q, float blur, float large) {
  vec3 seen = picture(q, blur);
  vec3 reach = uInk - uGround;
  float toward = dot(seen - uGround, reach) / max(dot(reach, reach), 0.01);
  float other = smoothstep(0.12, 0.4, length(seen - uGround - reach * toward));
  toward = clamp(toward, 0.0, 1.0);
  return mix(toward, mix(0.9, 0.3 + 0.3 * toward, smoothstep(0.4, 0.8, large)), other);
}

float fluted(vec2 q) { return 0.5 + 0.5 * cos(q.x / 23.0 * 6.2831853 + 0.05 * noise(q, 200.0, 140)); }

/** Flakes of leaf: torn bits of all sizes, each lying its own way to the light. */
vec2 flakes(vec2 q, float cell, float share, int salt) {
  vec2 found = vec2(0.0);
  ivec2 c = ivec2(floor(q / cell));
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    ivec2 at = c + ivec2(i, j);
    vec3 a = hash(at, salt);
    vec3 b = hash(at, salt + 1);
    if (a.z > share) continue;
    vec2 from = q - (vec2(at) + a.xy) * cell;
    float turn = b.x * 6.2831853;
    from = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * from;
    from += vec2(noise(q, cell * 0.16, salt + 2), noise(q, cell * 0.16, salt + 3)) * cell * 0.05;
    float size_ = cell * mix(0.05, 0.36, b.y * b.y * b.y);
    float away = max(abs(from.x) * mix(0.8, 1.7, b.z), max(abs(from.y), abs(from.x * 0.6 + from.y * 0.8))) - size_;
    float on = 1.0 - smoothstep(-0.5, 0.5, away);
    if (on > found.x) found = vec2(on, hash(at, salt + 4).x);
  }
  return found;
}

void main() {
  float y = uUp.x > 0.5 ? gl_FragCoord.y : uSize.y - gl_FragCoord.y;
  unit = min(uPage.x, uPage.y) / 1200.0;
  sheet = uPage / unit;
  amount = uPaper.y;
  vec2 q = vec2(gl_FragCoord.x, y) * uPage / uSize / unit;

  // Small type fills little of its surroundings; its edge is moved less, so it can still be read.
  float large = mix(0.35, 1.0, smoothstep(0.15, 0.45, marked(q, 14.0)));
  float grain = noise(q, 1.4, 1);

  float edge = kind == XUAN ? 0.6 : kind == COPIER ? 0.45 : kind == NEWSPRINT ? 0.4 : kind == COTTON ? 0.0 : 0.35;
  float rough = kind == XUAN ? 3.0 : 2.2;
  vec2 from = q + (vec2(noise(q, rough, 3), noise(q, rough, 4)) + 0.8 * vec2(noise(q, rough * 3.1, 8), noise(q, rough * 3.1, 9))) * 0.6 * edge * amount * large;
  float ridge = 0.0;
  if (kind == PASTE) {
    ridge = wrinkles(q);
    from += vec2(noise(q, 130.0, 5) * 1.4 + ridge * 2.0, ridge * 1.5) * amount;
  }

  // Nothing moves right beside a sheet, or its edge would be drawn twice.
  from = mix(from, q, covered(q * unit, 26.0));

  vec3 seen = picture(from, 0.0);
  vec3 through = film(seen);
  // Ink lighter than the sheet is opaque.
  float opaque = smoothstep(0.08, 0.25, most(seen - uWhite));
  // The same thin place shows far more in a dark ink than in a light one.
  float even = amount * mix(0.22, 1.0, smoothstep(0.0, 0.4, grey(through)));
  vec3 paper = uStock;
  float ink = 1.0;
  float shade = 1.0;
  float falloff = 0.1;

  if (kind == RISO) {
    // One drum: it stops short of the edge, and the ink lies uneven on the rough sheet.
    falloff = 0.07;
    ink = clamp((inside(q) - 26.0 + noise(q, 60.0, 5) * 0.5) / 1.5 + 0.5, 0.0, 1.0);
    ink *= clamp(1.0 - even * (0.05 - 0.022 * cloud(q, 90.0, 31) - 0.018 * noise(q, 6.0, 34)), 0.0, 1.0);
    float thick = 0.3 + 0.08 * cloud(q, 160.0, 22);
    ink *= 1.0 - min(1.0, 0.6 * amount) * max(specks(q, 5.0, thick, 0.35, 1.2, 21), specks(q, 7.3, thick, 0.4, 1.4, 25));
    paper *= 1.0 + amount * (0.012 * grain + 0.012 * cloud(q, 5.0, 2));
  } else if (kind == XUAN) {
    // Long fibres; the ink runs into the sheet, and the fibres on top take less of it.
    falloff = 0.09;
    float fibre = fibres(q, 90.0, 1.1, 5, 200);
    vec3 run = 1.0 - film(picture(from, 5.0));
    float vary = noise(q, 3.2, 6);
    vec3 taken = clamp((1.0 - through) * (1.0 - 0.1 * even) + 0.3 * amount * large * run * (0.8 + 0.5 * vary), 0.0, 1.0);
    // The run has the ink's own colour, so it never goes past the darkest ink nearby.
    through = max(1.0 - taken, min(through, 1.0 - run));
    ink = clamp((1.0 + 0.05 * even * (cloud(q, 26.0, 7) - 1.0)) * (1.0 - 0.22 * even * fibre), 0.0, 1.0);
    paper *= 1.0 + amount * (0.006 * cloud(q, 26.0, 7) + 0.055 * (fibre - 0.15) + 0.01 * grain);
    shade = creased(q, 240.0, 12, 0.7);
  } else if (kind == MAP) {
    // Folded in twelve and carried: the ink is worn off along the folds and where they cross.
    falloff = 0.16;
    float worn = 0.0;
    for (int i = 0; i < 5; i++) {
      bool upright = i < 3;
      float place = upright ? sheet.x * float(i + 1) / 4.0 : sheet.y * float(i - 2) / 3.0;
      float d = (upright ? q.x : q.y) - place - noise(q, 60.0, 80 + i) * 0.9;
      float way = (i & 1) == (upright ? 0 : 1) ? 1.0 : -1.0;
      float up = d + way * 1.5;
      float down = d - way * 1.8;
      shade += amount * (way * 0.1 * exp(-abs(d) / 55.0) * sign(d) + 0.16 * exp(-up * up / 3.0) - 0.14 * exp(-down * down / 5.0));
      worn = max(worn, exp(-d * d / 1.6) * clamp(0.45 + 0.5 * cloud(q, 16.0, 90 + i * 3), 0.0, 1.0));
      worn = max(worn, exp(-d * d / 40.0) * specks(q, 4.0, 0.12, 0.4, 1.0, 110 + i * 2));
    }
    vec2 cross_ = vec2(q.x - sheet.x / 4.0 * clamp(floor(q.x / sheet.x * 4.0 + 0.5), 1.0, 3.0), q.y - sheet.y / 3.0 * clamp(floor(q.y / sheet.y * 3.0 + 0.5), 1.0, 2.0));
    worn = max(worn, clamp(1.0 - length(cross_) / 6.0 + 0.3 * cloud(q, 6.0, 130), 0.0, 1.0));
    float rim = inside(q);
    if (rim < 9.0) worn = max(worn, clamp(1.0 - rim / 2.5 + 0.35 * cloud(q, 9.0, 55), 0.0, 1.0));
    ink = clamp(1.0 - even * (0.015 - 0.012 * cloud(q, 90.0, 71)) - 0.5 * amount * specks(q, 14.0, 0.06, 0.4, 0.9, 74), 0.0, 1.0) * (1.0 - clamp(worn * amount, 0.0, 1.0));
    shade *= creased(q, 150.0, 61, 0.5) * (1.0 + 0.012 * amount * grain);
  } else if (kind == NEWSPRINT) {
    // A thin sheet: its other side shows through, turned over.
    falloff = 0.13;
    float fibre = fibres(q, 26.0, 0.9, 3, 200);
    vec2 back = vec2(sheet.x - q.x - 80.0, q.y + 120.0);
    float behind = back.y > sheet.y ? 0.0 : marked(back, 3.0);
    ink = clamp(1.0 - even * (0.1 - 0.025 * cloud(q, 40.0, 15) - 0.03 * grain) - 0.4 * amount * specks(q, 7.0, 0.1, 0.4, 0.9, 17), 0.0, 1.0);
    paper *= (1.0 + amount * (0.008 * cloud(q, 30.0, 19) - 0.1 * (fibre - 0.1) + 0.02 * grain)) * (1.0 - min(0.2, 0.1 * amount) * behind);
    float d = q.y - sheet.y / 2.0 - noise(q, 60.0, 24) * 1.5;
    shade = 1.0 + amount * (0.07 * exp(-abs(d) / 80.0) * sign(d) + 0.1 * exp(-(d + 1.5) * (d + 1.5) / 4.0) - 0.12 * exp(-(d - 1.5) * (d - 1.5) / 5.0));
    shade *= creased(q, 330.0, 25, 0.9);
  } else if (kind == COPIER) {
    // Toner is there or it is not. Any ink counts on a light ground and any light on a dark one, so nothing is lost. A strong
    // ground is neither: how far a colour stands from it towards the ink's lightness says which side it falls on.
    falloff = 0.06;
    vec3 soft = film(picture(from, 0.8));
    vec3 ground = film(uGround);
    float reach = grey(film(uInk)) - grey(ground);
    bool dark = reach > 0.0;
    bool strong = dark ? most(ground) > 0.35 : least(ground) < 0.6;
    float toward = (grey(soft) - grey(ground)) / (abs(reach) < 0.05 ? sign(reach + 1e-4) * 0.05 : reach);
    float toner = strong ? (dark ? 1.0 - toward : toward) : dark ? 1.0 - most(soft) : 1.0 - least(soft);
    float hard = clamp((toner + 0.07 * amount * large * grain - (dark ? mix(0.62, 0.4, large) : mix(0.22, 0.36, large))) * 4.2, 0.0, 1.0);
    hard *= clamp(1.0 - amount * (0.02 - 0.012 * cloud(q, 70.0, 32) + 0.3 * specks(q, 7.0, 0.12, 0.4, 0.9, 33)), 0.0, 1.0);
    float stray = specks(q, 26.0, 0.16, 0.5, 1.5, 35);
    for (int i = 0; i < 4; i++) {
      float x = hash(ivec2(i, 0), 37).x * sheet.x;
      stray = max(stray, (1.0 - smoothstep(0.3, 0.9, abs(q.x - x))) * clamp(0.11 * noise(vec2(x, q.y), 50.0, 38) + 0.13, 0.0, 0.3));
    }
    float left = clamp(1.0 - (q.x - 3.0 - cloud(q, 40.0, 40) * 2.0) / 5.0, 0.0, 1.0) * 0.75;
    float foot = clamp(1.0 - (sheet.y - q.y - 2.0 - cloud(q, 50.0, 43) * 1.6) / 4.0, 0.0, 1.0) * 0.7;
    hard = clamp(hard + amount * (stray + (left + foot) * (0.7 + 0.2 * grain)), 0.0, 1.0);
    paper *= 1.0 + amount * (0.012 * grain + 0.006 * cloud(q, 260.0, 46));
    through = mix(vec3(1.0), vec3(0.09), hard);
    opaque = 0.0;
  } else if (kind == COTTON) {
    // Thick and soft: the type is pressed into it, and the edge is the mould's.
    falloff = 0.12;
    float e = 1.0;
    shade = lit(pressed(q), pressed(q + vec2(e, 0.0)), pressed(q + vec2(0.0, e)), 0.085 * amount);
    ink = clamp(1.0 - even * (0.07 - 0.05 * cloud(q, 9.0, 50)), 0.0, 1.0);
    shade += 0.05 * exp(-pow(deckled(q) / 5.0, 2.0));
  } else if (kind == PASTE) {
    falloff = 0.18;
    float wash = clamp(cloud(q, 170.0, 64) * 0.5 + 0.1, 0.0, 1.0);
    ink = clamp(1.0 - even * (0.02 + 0.07 * wash - 0.012 * cloud(q, 46.0, 65)), 0.0, 1.0);
    ink *= 1.0 - clamp((cloud(q, 11.0, 67) + 0.9 * ridge + 0.35 * noise(q, 120.0, 70) - 4.4 + 0.7 * amount) * 2.5, 0.0, 1.0);
    float e = 1.5;
    shade = lit(ridge, wrinkles(q + vec2(e, 0.0)), wrinkles(q + vec2(0.0, e)), 0.75 * amount / e) * creased(q, 260.0, 72, 1.1);
    paper *= 1.0 + amount * 0.03 * grain;
  } else if (kind == SCREEN) {
    // Two screens. The colours leave room for the dark plate, which lands a little beside it.
    falloff = 0.08;
    float rim = clamp(inside(q) - 30.0 + cloud(q, 70.0, 81) * 0.35 + 0.5, 0.0, 1.0);
    float plate = 1.0 - smoothstep(0.12, 0.4, most(seen));
    float room = max(0.0, smoothstep(0.12, 0.4, most(uGround)) - smoothstep(0.12, 0.4, most(picture(from - vec2(3.0, -2.0) * amount * mix(0.6, 1.0, large), 0.0))));
    float laid = clamp(1.0 - even * (0.035 - 0.03 * cloud(q, 60.0, 82) - 0.006 * sin(q.y / 2.6 + noise(q, 140.0, 85))), 0.0, 1.0);
    float black = clamp(1.0 - even * (0.035 - 0.015 * cloud(q, 12.0, 86)) - 0.5 * amount * specks(q, 14.0, 0.08, 0.4, 0.9, 89), 0.0, 1.0);
    ink = rim * mix(laid * (1.0 - 0.96 * room), black, plate);
    float e = 1.0;
    shade = lit(thickness(q), thickness(q + vec2(e, 0.0)), thickness(q + vec2(0.0, e)), 0.06 * amount);
    paper *= 1.0 + amount * (0.012 * grain + 0.01 * cloud(q, 8.0, 91));
  } else if (kind == BOARD) {
    // Pulped waste: bits of what it was once are still in it.
    falloff = 0.12;
    paper *= 1.0 + amount * (0.018 * cloud(q * vec2(0.5, 1.0), 11.0, 154) + 0.03 * grain - 0.42 * hairs(q, 30.0, 0.3, 24.0, 0.9, 200) - 0.3 * hairs(q, 19.0, 0.35, 11.0, 0.8, 203) + 0.2 * hairs(q, 23.0, 0.4, 18.0, 0.9, 206));
    float bits = 0.0;
    vec3 bit = vec3(0.0);
    for (int k = 0; k < 5; k++) {
      float on = specks(q, 21.0 + 5.0 * float(k), k < 2 ? 0.25 : 0.06, 0.35, 1.3, 240 + k * 3) * 0.75;
      if (on > bits) { bits = on; bit = k == 0 ? vec3(0.27, 0.26, 0.25) : k == 1 ? vec3(0.86, 0.85, 0.81) : k == 2 ? vec3(0.24, 0.36, 0.58) : k == 3 ? vec3(0.66, 0.29, 0.24) : vec3(0.55, 0.42, 0.26); }
    }
    paper = mix(paper, bit, bits * min(1.0, amount));
    ink = clamp(1.0 - even * (0.1 - 0.05 * cloud(q, 8.0, 155) - 0.05 * grain) - 0.35 * amount * specks(q, 9.0, 0.2, 0.4, 1.0, 157), 0.0, 1.0);
    shade = tooth(q * vec2(0.6, 1.0), 1.5, 158, 0.085) * creased(q, 60.0, 156, 0.2);
  } else if (kind == BLACK) {
    // The sheet itself is black, so all ink is opaque and lies on it. A black or a plain light ground is the bare sheet, and
    // dark ink from a light page is printed in the page's light; a coloured ground is ink.
    falloff = 0.2;
    float fibre = hairs(q, 46.0, 0.25, 26.0, 0.8, 200);
    float relief = tooth(q, 2.6, 163, 0.3);
    paper = uStock * (1.0 + amount * (0.08 * grain + 0.05 * cloud(q, 12.0, 160) + 0.5 * fibre)) * relief;
    float laid = smoothstep(0.03, 0.2, most(seen));
    if (grey(uGround) > 0.5 && most(uGround) - least(uGround) < 0.12) {
      laid = smoothstep(0.08, 0.5, most(abs(seen - uGround)));
      seen = mix(uGround, seen, smoothstep(0.35, 0.6, most(seen)) * smoothstep(0.15, 0.35, most(seen) - least(seen)));
    }
    laid *= clamp(1.0 - amount * (0.09 - 0.045 * cloud(q, 14.0, 161) - 0.05 * grain + 0.12 * fibre) - 0.6 * amount * specks(q, 8.0, 0.16, 0.4, 0.9, 162), 0.0, 1.0);
    seen *= 0.95;
    opaque = 1.0;
    ink = laid;
    through = vec3(1.0);
    float e = 1.0;
    shade = lit(1.8 * marked(q, 1.4), 1.8 * marked(q + vec2(e, 0.0), 1.4), 1.8 * marked(q + vec2(0.0, e), 1.4), -0.06 * amount) * mix(1.0, relief, 0.3 * laid);
  } else if (kind == LAID) {
    // The wires of the mould: fine lines close together, and the chains that held them, an inch apart.
    falloff = 0.1;
    float line = q.y / 5.2 + 0.1 * noise(q, 180.0, 164);
    float wire = 0.5 + 0.5 * cos(line * 6.2831853);
    float chain = abs(fract(q.x / 76.0 + 0.006 * noise(q, 90.0, 165)) - 0.5) * 76.0;
    float held = exp(-chain * chain / 5.0);
    float strong = (0.8 + 0.18 * cloud(q, 80.0, 166)) * fine(5.2);
    paper *= 1.0 + amount * (0.012 * grain + 0.005 * cloud(q, 34.0, 167) - 0.12 * hairs(q, 70.0, 0.25, 22.0, 0.8, 200));
    shade = 1.0 + amount * strong * (0.062 * sin(line * 6.2831853) - 0.035 * held * (0.5 + wire) + 0.02 * exp(-(chain - 4.0) * (chain - 4.0) / 6.0));
    shade *= tooth(q, 1.7, 169, 0.05);
    ink = clamp(1.0 - even * (0.05 + 0.3 * strong * smoothstep(0.55, 1.0, 1.0 - wire) * (0.7 + 0.4 * noise(q, 5.0, 168)) + 0.1 * held), 0.0, 1.0);
  } else if (kind == CORRUGATED) {
    // A box: the flutes behind the liner show as soft bands, and a press loses ink between them.
    falloff = 0.14;
    float flute = fluted(q);
    float at = q.x / 23.0 + 0.008 * noise(q, 200.0, 140);
    float ridge_ = (fract(at) - 0.5) * 23.0 + 0.5 * noise(q, 26.0, 142);
    // Every flute shows through the liner by its own strength, and not all the way down.
    float shows = clamp(0.5 + 0.4 * noise(vec2(floor(at) * 61.0, q.y), 150.0, 145) + 0.3 * noise(vec2(floor(at) * 47.0, q.y), 24.0, 148), 0.05, 1.2);
    paper *= 1.0 + amount * (0.008 * cloud(q, 70.0, 152) + 0.035 * grain - 0.3 * hairs(q, 17.0, 0.4, 13.0, 0.9, 200) + 0.14 * hairs(q, 21.0, 0.5, 18.0, 0.9, 203) - 0.3 * specks(q, 26.0, 0.12, 0.4, 1.0, 206));
    // It was knocked once: the liner is crushed along a wandering line.
    float d = q.y - sheet.y * mix(0.42, 0.6, hash(ivec2(0, 5), 141).x) - 5.0 * cloud(q * vec2(1.0, 0.2), 120.0, 143);
    float hit = clamp(0.6 + 0.5 * noise(q, 90.0, 146), 0.0, 1.0);
    float dent = hit * (0.13 * exp(-(d + 2.6) * (d + 2.6) / 5.0) - 0.2 * exp(-(d - 1.2) * (d - 1.2) / 3.5) - 0.05 * exp(-abs(d) / 14.0));
    shade = 1.0 + amount * (0.022 * sin(at * 6.2831853) + shows * (0.085 * exp(-(ridge_ + 2.4) * (ridge_ + 2.4) / 5.0) - 0.17 * exp(-(ridge_ - 0.6) * (ridge_ - 0.6) / 2.2)) + dent);
    shade *= tooth(q, 1.7, 150, 0.085);
    ink = clamp(1.0 - even * (0.07 + 0.3 * smoothstep(0.55, 1.0, 1.0 - flute) * shows * smoothstep(-0.6, 0.9, noise(q, 1.8, 147) + 0.5 * noise(q, 14.0, 149)) + 0.05 * smoothstep(0.6, 1.4, noise(q, 1.5, 151))), 0.0, 1.0);
  } else if (kind == THERMAL) {
    // Eighty millimetres of till roll, 576 dots across: a dot is burnt or it is not. The head has weak places and the roll fades.
    falloff = 0.05;
    float dot_ = 1200.0 / 576.0;
    ivec2 cell = ivec2(floor(q / dot_));
    vec2 middle = (vec2(cell) + 0.5) * dot_;
    float tone = single(middle, 1.4, large);
    int order = 0;
    ivec2 b = cell & 3;
    order = (((b.x ^ b.y) & 1) << 3) | ((b.y & 1) << 2) | (((b.x ^ b.y) & 2)) | ((b.y & 2) >> 1);
    float burnt = tone > 0.82 ? 1.0 : tone < 0.12 ? 0.0 : step((float(order) + 0.5) / 16.0, tone);
    vec2 in_ = abs(q - middle) / dot_;
    burnt *= 1.0 - 0.2 * smoothstep(0.3, 0.5, max(in_.x, in_.y));
    burnt = mix(single(q, 0.0, large), burnt, fine(dot_));
    float column = hash(ivec2(cell.x, 0), 170).x;
    float weak = column < 0.008 ? 0.85 : 0.1 * hash(ivec2(cell.x / 5, 0), 171).x;
    float feed = 0.14 * hash(ivec2(0, cell.y), 172).x * hash(ivec2(1, cell.y / 3), 173).x;
    float faded = 0.22 * smoothstep(-0.2, 1.6, cloud(q, 330.0, 174));
    ink = 1.0;
    float black = burnt * clamp(1.0 - amount * (weak + feed + faded), 0.0, 1.0);
    // Old dye goes from black to violet brown.
    through = mix(vec3(1.0), mix(vec3(0.36, 0.3, 0.4), vec3(0.07, 0.07, 0.1), black), min(1.0, black * 1.15));
    opaque = 0.0;
    paper = uStock * (1.0 + amount * 0.008 * grain);
    // It was folded into a pocket: one sharp crease, a softer one, and the thin sheet never lies flat again.
    shade = 1.0 + amount * 0.018 * sin(q.y / sheet.y * 9.0 + 0.6);
    for (int i = 0; i < 2; i++) {
      float d = q.y - sheet.y * mix(i == 0 ? 0.28 : 0.68, i == 0 ? 0.42 : 0.8, hash(ivec2(i, 6), 175).x) - 1.6 * cloud(q * vec2(1.0, 0.1), 140.0, 176 + i * 3);
      shade += amount * (i == 0 ? 1.0 : 0.45) * clamp(0.75 + 0.45 * noise(q, 60.0, 182 + i), 0.0, 1.0) * (0.06 * exp(-(d + 1.8) * (d + 1.8) / 2.5) - 0.2 * exp(-d * d / 1.8) - 0.035 * exp(-abs(d) / 30.0) * step(0.0, d));
    }
    shade *= creased(q * vec2(0.5, 1.0), 210.0, 177, 0.6) * tooth(q, 2.4, 185, 0.018);
  } else if (kind == CARBON) {
    // The copy under the carbon: one blue, pressed through a sheet, so its edges are soft and its body is grain.
    falloff = 0.1;
    float tone = single(from, mix(0.0, 2.2, smoothstep(0.35, 0.8, large)), large);
    float press = 0.84 + 0.14 * cloud(q, 150.0, 181);
    float hold = 0.46 + mix(0.45, 1.0, large) * (0.2 * noise(q, 1.1, 182) + 0.16 * noise(q, 2.3, 183));
    float copy = smoothstep(hold - 0.35, hold + 0.3, tone * mix(1.15, press, min(1.0, amount) * mix(0.35, 1.0, large))) * smoothstep(0.05, 0.3, tone);
    copy = mix(copy, 0.92 * tone, 0.45);
    // A second, fainter one where the sheets slipped.
    copy = max(copy, 0.26 * min(1.0, amount) * large * smoothstep(0.3, 0.9, single(from - vec2(6.0, 4.0), 3.0, large)) * step(0.45, hold));
    float rubbed = smoothstep(0.55, 2.0, cloud(q * vec2(0.45, 1.0), 120.0, 184)) * clamp(0.07 + 0.05 * noise(q, 1.3, 185), 0.0, 1.0);
    copy = clamp(max(copy, amount * rubbed), 0.0, 1.0);
    through = mix(vec3(1.0), vec3(0.13, 0.2, 0.56), copy);
    opaque = 0.0;
    paper = uStock * (1.0 + amount * (0.008 * cloud(q, 24.0, 186) + 0.016 * grain - 0.16 * hairs(q, 40.0, 0.3, 20.0, 0.8, 200)));
    shade = creased(q, 200.0, 187, 0.5) * tooth(q, 1.8, 188, 0.035);
  } else if (kind == BLUEPRINT) {
    // Light turned the sheet blue wherever the drawing did not cover it. It was washed, so the blue is cloudy, and pale at the rim.
    falloff = 0.1;
    float tone = single(from, 0.8, large);
    float line = smoothstep(0.08, 0.92, tone + 0.05 * grain * large);
    float wash = 0.5 * cloud(q, 260.0, 191) + 0.3 * cloud(q * vec2(1.0, 0.35), 90.0, 192);
    vec3 blue = uStock * (1.0 + amount * (0.06 * wash + 0.09 * grain + 0.05 * cloud(q, 5.0, 193) + 0.3 * hairs(q, 24.0, 0.4, 16.0, 0.8, 200)));
    // The coat runs thin towards the edge, more on some sides than on others.
    float rim = inside(q) / clamp(13.0 + 7.0 * cloud(q, 240.0, 194), 5.0, 26.0);
    blue = mix(blue, vec3(0.56, 0.66, 0.77), 0.5 * min(1.0, amount) * exp(-max(rim, 0.0) * 2.2));
    // Dust kept the light off, and the folds are rubbed down to the sheet.
    float bare = max(0.6 * specks(q, 9.0, 0.16, 0.3, 0.75, 210), 0.75 * specks(q, 31.0, 0.12, 0.4, 1.3, 213));
    for (int i = 0; i < 3; i++) {
      float d = (i == 0 ? q.x - 0.5 * sheet.x : q.y - sheet.y * float(i) / 3.0) - 1.2 * noise(q, 50.0, 215 + i);
      bare = max(bare, 0.6 * exp(-d * d / 0.9) * clamp(0.2 + 0.45 * noise(q, 90.0, 218 + i) + 0.5 * noise(q, 3.0, 224 + i), 0.0, 1.0));
      bare = max(bare, 0.13 * exp(-d * d / 90.0) * clamp(0.5 + 0.8 * noise(q, 2.2, 221), 0.0, 1.0));
    }
    blue = mix(blue, vec3(0.72, 0.77, 0.76), min(1.0, amount) * bare);
    paper = mix(blue, vec3(0.905, 0.9, 0.845), line * (0.92 - amount * (0.03 + 0.03 * noise(q, 1.6, 196))));
    through = vec3(1.0);
    opaque = 0.0;
    shade = creased(q, 220.0, 197, 0.5) * tooth(q, 1.8, 198, 0.06);
  } else if (kind == FORM) {
    // Fanfold paper: a green band every half inch, holes down both sides, and a ribbon struck by nine pins.
    falloff = 0.08;
    float pitch = 5.0;
    float strike = 0.5 + 0.5 * cos(q.y / pitch * 6.2831853);
    float worn = 0.75 + 0.2 * noise(vec2(q.x * 0.04, q.y), 40.0, 201) + 0.12 * noise(q, 2.0, 202);
    ink = clamp(1.0 - even * (0.12 + 0.34 * mix(0.6, 1.0, large) * fine(pitch) * smoothstep(0.5, 1.0, 1.0 - strike) + 0.35 * (1.0 - worn)), 0.0, 1.0);
    bool strip = q.x > 62.0 && q.x < sheet.x - 62.0;
    float band = strip ? smoothstep(-0.03, 0.03, sin((q.y - 31.0) / 63.0 * 3.14159265)) : 0.0;
    // The green is a screen of small dots with a thin rule above and below.
    vec2 turned = mat2(0.7071, 0.7071, -0.7071, 0.7071) * q * 6.2831853 / 3.4;
    float dots = mix(0.5, smoothstep(-0.35, 0.35, cos(turned.x) + cos(turned.y)), 0.6 * fine(3.4));
    float rule = (abs(fract((q.y - 31.0) / 63.0 + 0.5) - 0.5)) * 63.0;
    float green = max(band * dots, strip ? 0.85 * exp(-rule * rule / 0.6) : 0.0);
    paper *= mix(vec3(1.0), vec3(0.65, 0.85, 0.7), green * (0.94 + 0.06 * noise(q, 3.0, 203)));
    paper *= 1.0 + amount * (0.012 * grain - 0.1 * hairs(q, 60.0, 0.25, 18.0, 0.8, 200));
    float tear = min(abs(q.x - 62.0), abs(q.x - sheet.x + 62.0));
    shade = 1.0 - 0.3 * exp(-tear * tear / 1.2) * step(0.45, fract(q.y / 6.5));
    float d = q.y - 0.5 * sheet.y;
    shade *= 1.0 + amount * (0.04 * exp(-abs(d) / 90.0) * sign(d) - 0.16 * exp(-d * d / 3.0) * step(0.4, fract(q.x / 9.0)));
    shade *= tooth(q, 1.8, 204, 0.028);
  } else if (kind == GOLD) {
    // Xuan paper strewn with leaf: the flakes shine by the way they lie, and ink takes to them badly.
    falloff = 0.1;
    float fibre = fibres(q, 90.0, 1.1, 5, 200);
    // On a black sheet every colour would count as solid ink; its bare places are told by the ground.
    through = mix(vec3(1.0), through, smoothstep(0.0, 0.04, most(abs(seen - uGround))));
    vec3 run = 1.0 - film(picture(from, 4.0));
    run *= smoothstep(0.0, 0.04, most(abs(picture(from, 4.0) - uGround)));
    through = max(1.0 - clamp((1.0 - through) * (1.0 - 0.06 * even) + 0.22 * amount * large * run * (0.8 + 0.5 * noise(q, 3.2, 6)), 0.0, 1.0), min(through, 1.0 - run));
    ink = clamp(1.0 - 0.05 * even * fibre, 0.0, 1.0);
    paper *= 1.0 + amount * (0.012 * cloud(q, 26.0, 7) + 0.05 * (fibre - 0.15) + 0.01 * grain);
    vec2 leaf = flakes(q, 118.0, 0.62 * min(1.4, amount), 260);
    vec2 dust = flakes(q + 57.0, 25.0, 0.3 * min(1.4, amount), 270);
    if (dust.x > leaf.x) leaf = dust;
    // Beaten thin, it lies in small wrinkles, and each of them turns to the light on its own.
    float wrinkled = 1.0 - abs(noise(q, 7.0, 280)) + 0.5 * noise(q, 2.4, 281);
    float sheen = clamp(0.5 + 0.22 * (leaf.y * 2.0 - 1.0) + 0.2 * (0.5 - length(q / sheet - vec2(0.25, 0.15))) + 0.24 * (wrinkled - 0.6), 0.0, 1.0);
    vec3 metal = mix(vec3(0.55, 0.39, 0.14), mix(vec3(0.83, 0.63, 0.24), vec3(1.0, 0.92, 0.66), smoothstep(0.6, 1.0, sheen)), smoothstep(0.05, 0.65, sheen));
    paper = mix(paper, metal, leaf.x);
    // Ink lies thin on metal, in its own colour and not the one it has on the dye, so the leaf shines through it.
    through = mix(through, mix(vec3(1.0), 0.16 + 0.84 * seen, smoothstep(0.0, 0.15, most(abs(seen - uGround)))), leaf.x);
    shade = creased(q, 240.0, 12, 0.5) * mix(tooth(q, 1.9, 283, 0.045), 1.0, leaf.x);
  } else if (kind == PEARL) {
    // Mica in the coating: satin, not a mirror. It is warm where the light meets it and cool where it turns away, and
    // single flakes catch the light.
    falloff = 0.0;
    float across = dot(q / sheet - vec2(0.36, 0.3), normalize(vec2(1.0, 0.8))) + 0.05 * cloud(q, 620.0, 290);
    float meets = exp(-across * across / 0.11);
    float flow = 0.6 * cloud(q * vec2(0.5, 1.0), 34.0, 292) + 0.4 * noise(q, 2.6, 295);
    float flake = max(specks(q, 2.6, 0.45, 0.3, 0.6, 291), 0.75 * specks(q, 4.1, 0.4, 0.3, 0.75, 296)) * hash(ivec2(floor(q / 3.1)), 293).y;
    float sheen = clamp(0.2 + 0.8 * meets + amount * 0.05 * flow, 0.0, 1.3);
    vec3 satin = mix(vec3(0.735, 0.745, 0.775), vec3(0.985, 0.965, 0.925), sheen);
    float glint = min(1.0, amount) * fine(2.2) * (0.055 * flake * (0.4 + meets) + 0.022 * noise(q, 0.8, 297) * (0.5 + meets) + 0.007 * noise(q * vec2(0.3, 1.0), 2.0, 298));
    paper = uStock * mix(vec3(1.0), satin, 0.55 + 0.45 * min(1.0, amount)) + glint;
    // Colours are glazes on it; black shuts it out.
    float dense = smoothstep(0.7, 0.97, 1.0 - most(through));
    through = min(vec3(1.0), through * (1.0 + 0.7 * glint * (1.0 - dense)) + 0.35 * glint * (1.0 - dense));
    ink = 1.0 - 0.02 * even;
  }

  // The blackest ink still gives back a little light.
  vec3 done = paper * mix(vec3(1.0), 0.08 + 0.92 * through, ink);
  done = mix(done, seen, opaque * ink) * shade;

  if (kind == COTTON) {
    float on = clamp(deckled(q) / 2.0 + 0.5, 0.0, 1.0);
    float under = smoothstep(-12.0, 14.0, deckled(q - vec2(9.0, 7.0)));
    done = mix(vec3(0.788, 0.769, 0.729) * (1.0 - 0.38 * under), done, on);
  } else if (kind == PASTE) {
    // The top corner at the end is torn off, down to the wall.
    float d = (sheet.x - q.x) + q.y * 0.9 - 90.0 * min(1.0, amount) - cloud(q, 34.0, 73) * 11.0;
    float layer = clamp(d - 9.0 - 5.0 * cloud(q, 9.0, 76) + 0.5, 0.0, 1.0);
    vec3 wall = vec3(0.561, 0.541, 0.502) * (1.0 + 0.09 * cloud(q, 16.0, 79) + 0.04 * grain) * (1.0 - 0.35 * exp(-max(-d, 0.0) / 7.0));
    done = mix(uStock * (1.04 + 0.03 * grain), done, layer);
    done = mix(wall, done, clamp(d / 1.5 + 0.5, 0.0, 1.0));
  }

  done *= 1.0 + amount * (falloff * 0.5 - falloff * length(q / sheet - vec2(0.2, 0.1)));
  if (kind == FORM) {
    float hole = length(vec2(min(q.x, sheet.x - q.x) - 31.0, mod(q.y, 63.0) - 31.5)) - 10.5;
    // Through the hole: what lies under it, in the shadow of the sheet's edge.
    float under = length(vec2(min(q.x, sheet.x - q.x) - 31.0 - (q.x < 0.5 * sheet.x ? 3.0 : -3.0), mod(q.y, 63.0) - 34.5)) - 9.0;
    done = mix(vec3(0.33, 0.32, 0.3) * (1.0 - 0.6 * smoothstep(-2.5, 2.5, under)) * (1.0 + 0.05 * grain), done * (1.0 - 0.1 * exp(-max(hole, 0.0) / 2.0)), clamp(hole + 0.5, 0.0, 1.0));
  }
  float over = covered(q * unit, 0.0);
  // The same light falls on both papers. A natural stock tints what comes through; a coloured one is in the picture already.
  float tint = 0.75 * (1.0 - smoothstep(0.12, 0.3, 1.0 - least(uStock) / most(uStock)));
  vec3 lying = picture(q, 0.0);
  // A copier copied the sheet along with the page.
  if (kind == COPIER) lying = vec3(dot(lying, vec3(0.299, 0.587, 0.114)));
  if (over > 0.0) done = mix(done, lying * mix(vec3(1.0), uStock / most(uStock), tint) * (1.0 + amount * falloff * (0.5 - length(q / sheet - vec2(0.2, 0.1)))), over);
  color = vec4(clamp(done, 0.0, 1.0), 1.0);
}`

/**
 * The shader of one paper, by its place in `PAPER_KINDS`. Each has a program of its own: with all of them in one,
 * the first page took seconds to compile, long enough for a browser to take the graphics card away.
 */
export const paperFragment = (kind: number) => FRAGMENT.replace('KIND', String(kind))
