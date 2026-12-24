import { FOLD_LINES } from './fold'

const PANELS = 2 * FOLD_LINES + 1

/**
 * The folded sheet, seen straight from above. Each pixel gathers the panels that lie over it, nearest first, and
 * then works back up from the lowest: a layer throws back a share R of the light, lets T through to what lies under
 * it, and the light that comes back passes its ink again. The deeper a layer lies, the more the paper over it
 * scatters its print. Lengths inside are canvas px; `unit` is the page's 1200th part.
 */
export const FOLD_FRAGMENT = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D uPicture;
/** The sheet's other side, as it reads once turned over top to bottom. */
uniform sampler2D uBack;
uniform vec2 uSize;
uniform vec2 uPage;
uniform vec2 uUp;
uniform vec3 uSheet;
uniform vec3 uGround;
/** The sheet's size on the page, the top and the height of what is folded, and how many panels it has. */
uniform vec4 uPlace;
/** The paper's own share of light, and whether the strips have turned over. */
uniform vec2 uFold;
/** Whether the sheet is turned over, printed on its back, drawn on nothing, and black on white. */
uniform vec4 uLies;
/** Start on the page, which way it runs, length, start on the sheet. */
uniform vec4 uPanels[${PANELS}];
/** Depth at the start, and how it grows along the panel. */
uniform vec4 uDepths[${PANELS}];
out vec4 color;

float unit;

/** Whole-number hash (pcg3d, Jarzynski and Olano 2020): the same sheet on every machine. */
float hash(ivec2 cell, int salt) {
  uvec3 v = uvec3(uint(cell.x), uint(cell.y), uint(salt));
  v = v * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return float(v.x >> 8u) / 16777215.0;
}

float noise(vec2 p, int salt) {
  ivec2 c = ivec2(floor(p));
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(c, salt), hash(c + ivec2(1, 0), salt), f.x), mix(hash(c + ivec2(0, 1), salt), hash(c + ivec2(1, 1), salt), f.x), f.y);
}

vec3 linear(vec3 seen) { return pow(seen, vec3(2.2)); }

/** What the print lets through at a place on the open sheet, scattered over a radius. */
vec3 ink(vec2 at, float radius, bool other) {
  if (other) at.y = uPage.y - at.y;
  float texel = uSize.x / uPage.x;
  float level = max(0.0, log2(max(radius * 0.55, 1.0 / uPlace.x) * texel));
  int count = radius < 0.6 * unit ? 1 : 20;
  float turn = hash(ivec2(gl_FragCoord.xy), 7) * 6.2831853;
  vec3 sum = vec3(0.0);
  for (int i = 0; i < count; i++) {
    float angle = float(i) * 2.39996 + turn;
    float reach = count == 1 ? 0.0 : sqrt((float(i) + 0.5) / float(count)) * radius * 1.5;
    vec2 from = (at + vec2(cos(angle), sin(angle)) * reach) / uPage;
    sum += linear((other ? textureLod(uBack, from, level) : textureLod(uPicture, from, level)).rgb);
  }
  return clamp(sum / float(count) / linear(uSheet), 0.012, 1.0);
}

void main() {
  unit = min(uPage.x, uPage.y) / 1200.0;
  float down = uUp.x > 0.5 ? gl_FragCoord.y : uSize.y - gl_FragCoord.y;
  vec2 at = vec2(gl_FragCoord.x, down) * uPage / uSize;
  float scale = uPlace.x;
  float x = (at.x - uPage.x * 0.5) / scale + uPage.x * 0.5;
  float y = (at.y - uPage.y * 0.5) / scale + uPlace.z * 0.5 + uPlace.y;
  float edge = 0.7 * uPage.x / uSize.x / scale;
  bool turned = uFold.y > 0.5;
  int count = int(uPlace.w);
  bool flipped = uLies.x > 0.5;
  bool backed = uLies.y > 0.5;
  // The sheet's own top edge is the start of its first panel, and that one lies last once the sheet is turned over.
  int head = flipped ? count - 1 : 0;
  int foot = flipped ? 0 : count - 1;

  // What is printed on the face that looks up, and on the one that looks down.
  vec3 upper[${PANELS}];
  vec3 lower[${PANELS}];
  float covers[${PANELS}];
  float lights[${PANELS}];
  int found = 0;
  float near = 0.0;
  float open = 1.0;
  for (int i = 0; i < count; i++) {
    vec4 panel = uPanels[i];
    float run = panel.y;
    if (abs(run) < 0.01) continue;
    float along = (y - panel.x) / run;
    float depth = uDepths[i].x + along * uDepths[i].y;
    float gap = found == 0 ? 0.0 : abs(depth - near);
    float scatter = found == 0 ? 0.0 : float(found) * 1.5 * unit + gap * 0.11;
    float soft = max(edge, scatter);
    // A cut edge is never quite straight.
    float waver = (noise(vec2(y / unit * 0.012, float(i) * 7.0), 1) - 0.5) * 3.0 * unit;
    float cover = smoothstep(-soft, soft, min(x + waver, uPage.x - x - waver));
    float inside = min(along, panel.z - along) * abs(run);
    // Panels that have not turned over meet at the fold; only the sheet's own ends are edges.
    if (!turned) {
      if (i != head && along < 0.0 || i != foot && along >= panel.z) continue;
      inside = min(i == head ? along : 1e6, i == foot ? panel.z - along : 1e6) * abs(run);
    }
    cover *= smoothstep(-soft, soft, inside);
    if (cover < 0.004) continue;
    if (found == 0) near = depth;
    bool up = run > 0.0;
    float light = mix(0.55, 1.0, abs(run));
    float bent = turned ? 0.35 : 1.0;
    if (i != head) light *= 1.0 - bent * 0.2 * exp(-max(along, 0.0) / (55.0 * unit));
    if (i != foot) light *= 1.0 + bent * 0.05 * exp(-max(panel.z - along, 0.0) / (40.0 * unit));
    if (!turned && i != head) light = mix(light, 1.12, 0.7 * exp(-pow(along / (1.3 * unit), 2.0)));
    if (turned) {
      // A panel throws a shadow past its edges, on what lies under it.
      for (int j = 0; j < i; j++) {
        float a = uPanels[j].x;
        float b = a + uPanels[j].y * uPanels[j].z;
        float above = abs(uDepths[j].x - depth);
        float past = y - max(a, b);
        if (past > 0.0) light *= 1.0 - 0.42 * exp(-past / (4.0 * unit + above * 0.12));
        past = min(a, b) - y;
        if (past > 0.0) light *= 1.0 - 0.2 * exp(-past / (3.0 * unit + above * 0.12));
      }
    }
    vec2 spot = vec2(x, panel.w + along);
    // The far side's print is seen through the paper.
    upper[found] = up || backed ? ink(spot, scatter, !up) : vec3(1.0);
    lower[found] = !up || backed ? ink(spot, scatter + 1.1 * unit, up) : vec3(1.0);
    covers[found] = cover;
    lights[found] = light;
    open *= 1.0 - cover;
    found++;
  }
  if (found == 0) {
    color = uLies.z > 0.5 ? vec4(0.0) : vec4(uGround, 1.0);
    return;
  }

  vec2 grain = vec2(x, y) / unit;
  float cloud = noise(grain * 0.035, 2) * 0.6 + noise(grain * 0.11, 3) * 0.4 - 0.5;
  float R = uFold.x * (1.0 + cloud * 0.16);
  float T = 0.95 - R;
  vec3 back = vec3(0.8);
  for (int i = found - 1; i >= 0; i--) {
    // Print on the far side of a sheet dims what comes through it; on the near side, all of it.
    vec3 under = back * lower[i];
    vec3 seen = (R + T * T * under / (1.0 - R * under)) * upper[i];
    back = mix(back, seen * lights[i], covers[i]);
  }
  // One open sheet has the page's own colours.
  float bare = 0.95 - uFold.x;
  back /= uFold.x + bare * bare * 0.8 / (1.0 - 0.8 * uFold.x);
  back *= 1.0 + (noise(grain * vec2(0.9, 0.22), 4) - 0.5) * 0.035 + (hash(ivec2(floor(grain * 1.7)), 5) - 0.5) * 0.035;
  if (turned) {
    for (int i = 0; i < count - 1; i += 2) {
      // The fold itself, where it lies on top.
      if (abs(uDepths[i].x - near) > 0.5) continue;
      float off = y - (flipped ? uPanels[i].x : uPanels[i].x + uPanels[i].z);
      back *= mix(vec3(1.0), vec3(0.62, 0.58, 0.52), exp(-pow(off / (1.5 * unit), 2.0)));
    }
  }
  vec3 lit = back * linear(uSheet);
  // A white sheet in cool light.
  if (uLies.w > 0.5) lit = dot(back, vec3(0.2126, 0.7152, 0.0722)) * vec3(1.02, 1.03, 1.09);
  vec3 sheet = pow(clamp(lit, 0.0, 1.0), vec3(1.0 / 2.2));
  color = uLies.z > 0.5 ? vec4(sheet * (1.0 - open), 1.0 - open) : vec4(mix(sheet, uGround, open), 1.0);
}`
