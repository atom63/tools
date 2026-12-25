import { BULGE_GLSL } from './bulge'

/** One triangle over the whole target. */
export const VERTEX = `#version 300 es
void main() {
  vec2 at = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(at * 2.0 - 1.0, 0.0, 1.0);
}`

/** All the effects in one pass. Positions are canvas px from the page's top left. */
export const FRAGMENT = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D uPicture;
uniform vec2 uSize;
uniform vec2 uPage;
uniform vec2 uUp;
uniform vec3 uGround;
uniform vec4 uRipple;
uniform vec2 uChromatic;
uniform vec3 uHalftone;
uniform vec3 uGrain;
out vec4 color;

const float TAU = 6.283185307179586;

${BULGE_GLSL}
/** Page px that one px of the drawing shows here: fewer where the bulge magnifies, more at its rim. */
float dense;

vec2 along(float angle) { return vec2(cos(angle), sin(angle)); }

/** Off the page there is more of its ground, so an effect never smears the edge. */
vec3 picture(vec2 at, float blur) {
  vec2 uv = at / uPage;
  if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) return uGround;
  return textureLod(uPicture, uv, blur).rgb;
}

/** Waves run along the angle and push across it. */
vec3 rippled(vec2 at, float blur) {
  if (uRipple.x == 0.0) return picture(at, blur);
  vec2 run = along(uRipple.z);
  float wave = sin(TAU * (dot(at, run) / uRipple.y - uRipple.w));
  return picture(at + vec2(-run.y, run.x) * wave * uRipple.x, blur);
}

vec3 split(vec2 at, float blur) {
  if (uChromatic.x == 0.0) return rippled(at, blur);
  vec2 by = along(uChromatic.y) * uChromatic.x;
  return vec3(rippled(at + by, blur).r, rippled(at, blur).g, rippled(at - by, blur).b);
}

/** The ink a colour needs on this ground, 0 to 1 a channel: darker on a light ground, light on a dark one. */
vec4 inked(vec3 seen, bool dark) {
  vec3 ink = clamp(dark ? (seen - uGround) / max(1.0 - uGround, 0.004) : 1.0 - seen / max(uGround, 0.004), 0.0, 1.0);
  // What all three share is one ink of its own, so black type is one clean screen.
  float key = min(ink.r, min(ink.g, ink.b));
  return vec4(ink - key, key);
}

/** How much of a pixel the dot of one screen covers: the dot's area is the ink's share of its cell. */
float dotted(vec2 at, float angle, int channel, bool dark, float blur) {
  vec2 x = along(angle);
  vec2 y = vec2(-x.y, x.x);
  float cell = uHalftone.y;
  vec2 local = vec2(dot(at, x), dot(at, y)) / cell;
  vec2 home = floor(local) + 0.5;
  float px = dense / cell;
  float cover = 0.0;
  // A dot larger than its cell reaches into the next ones.
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 centre = home + vec2(i, j);
    float share = inked(split((centre.x * x + centre.y * y) * cell, blur), dark)[channel];
    if (share < 0.02) continue;
    // Full ink closes the gaps between the dots: their corners are 0.71 of a cell away.
    float radius = share < 0.785 ? sqrt(share / 3.14159265) : mix(0.5, 0.72, (share - 0.785) / 0.215);
    // Descending edges are undefined in smoothstep, so the edge is taken the other way round.
    cover = max(cover, 1.0 - smoothstep(-px * 0.5, px * 0.5, length(local - centre) - radius));
  }
  return cover;
}

vec3 printed(vec2 at) {
  vec3 plain = split(at, max(0.0, log2(dense * uSize.x / uPage.x)));
  if (uHalftone.x == 0.0) return plain;
  bool dark = dot(uGround, vec3(0.299, 0.587, 0.114)) < 0.5;
  // The mip level whose pixel is about half a cell.
  float blur = max(0.0, log2(uHalftone.y * uSize.x / uPage.x) - 1.0);
  // Every ink has its own angle, as in print, so the screens never lock into a pattern.
  vec3 cover = vec3(
    dotted(at, uHalftone.z + TAU / 12.0, 0, dark, blur),
    dotted(at, uHalftone.z + TAU / 6.0, 1, dark, blur),
    dotted(at, uHalftone.z + TAU / 8.0, 2, dark, blur));
  cover = max(cover, vec3(dotted(at, uHalftone.z, 3, dark, blur)));
  vec3 dots = dark ? mix(uGround, vec3(1.0), cover) : uGround * (1.0 - cover);
  return mix(plain, dots, uHalftone.x);
}

/** Whole-number hash (pcg3d, Jarzynski and Olano 2020): the same noise on every machine. */
float noise(uvec3 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return float(v.x >> 8u) / 16777215.0;
}

void main() {
  float y = uUp.x > 0.5 ? gl_FragCoord.y : uSize.y - gl_FragCoord.y;
  vec2 at = vec2(gl_FragCoord.x, y) * uPage / uSize;
  vec2 under = unbulged(at);
  dense = uPage.x / uSize.x;
  if (uBulge.w != 0.0 || uJelly.x + uJelly.y > 0.0) {
    // The share of the area, so a rim that is squeezed one way only stays readable the other way.
    vec2 across = dFdx(under);
    vec2 down = dFdy(under);
    dense = max(sqrt(abs(across.x * down.y - across.y * down.x)), dense * 0.25);
  }
  vec3 seen = printed(under);
  if (uGrain.x > 0.0) {
    uvec2 speck = uvec2(floor(at / uGrain.y));
    // Two throws make most specks faint and few strong.
    float speckle = noise(uvec3(speck, uint(uGrain.z) * 2u)) + noise(uvec3(speck, uint(uGrain.z) * 2u + 1u)) - 1.0;
    seen += speckle * uGrain.x * 0.4;
  }
  color = vec4(clamp(seen, 0.0, 1.0), 1.0);
}`

/** What is drawn over a page: one shader after the other, each on what the last one left. */
export interface EffectPass {
  vertex: string
  steps: EffectStep[]
  /** Nothing is drawn around the sheet: what lies under it shows there. */
  clear?: boolean
}

export interface EffectStep {
  fragment: string
  uniforms: Record<string, number[]>
  /** Names a picture under `public/materials` that the shader reads as `uPlate`. */
  plate?: string
  /** A drawing the size of the page that the shader reads as `uMask`, and as `uBlur` after the shaders in `blur`, each run on what the last left. */
  mask?: { svg: string; blur: Pick<EffectStep, 'fragment' | 'uniforms'>[] }
  /** A drawing on a clear ground, the size of the page, that the shader reads as `uOver`, its colours times its alpha. */
  over?: string
}

/** The plates that are loaded, by name. */
export type EffectPlates = Record<string, ImageBitmap>
/** The masks of a pass, and what lies over it, as they are drawn, by their SVG. */
export type EffectMasks = Record<string, HTMLCanvasElement>

interface EffectTools {
  picture: WebGLTexture
  between: WebGLTexture[]
  back?: WebGLTexture
  frame: WebGLFramebuffer
  programs: Record<string, WebGLProgram>
  plates: Record<string, WebGLTexture>
  masks: Record<string, WebGLTexture>
  blurs: ({ said: string; textures: WebGLTexture[] } | undefined)[]
}

/** A canvas with the programs it has used; `drawEffects` uses them again. */
export type EffectGlass = HTMLCanvasElement & { tools?: EffectTools }

/**
 * Draws a picture through the effects onto `glass`, at the picture's own size. It stands alone, with nothing
 * from outside its body: the CLI sends its source into Chromium.
 */
export function drawEffects(source: HTMLCanvasElement, { vertex, steps }: EffectPass, glass: EffectGlass, plates: EffectPlates = {}, masks: EffectMasks = {}, back?: TexImageSource): EffectGlass {
  const { width, height } = source
  const gl = glass.getContext('webgl2', { antialias: false, preserveDrawingBuffer: true })
  if (!gl) throw new Error('This browser has no WebGL 2, which the effects need.')
  if (gl.isContextLost()) throw new Error('The browser took the graphics card away; try again.')
  if (Math.max(width, height) > gl.getParameter(gl.MAX_TEXTURE_SIZE)) throw new Error(`The effects cannot draw ${width} x ${height} here; export a smaller size.`)
  if (glass.width !== width) glass.width = width
  if (glass.height !== height) glass.height = height
  // A canvas that lost its context comes back empty, and its old tools are no longer any.
  if (!glass.tools || !gl.isTexture(glass.tools.picture)) glass.tools = { picture: gl.createTexture()!, between: [], frame: gl.createFramebuffer()!, programs: {}, plates: {}, masks: {}, blurs: [] }
  const { picture, between, frame, programs, plates: held, masks: cut, blurs } = glass.tools
  const smooth = () => {
    gl.generateMipmap(gl.TEXTURE_2D)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  }
  gl.viewport(0, 0, width, height)
  gl.bindTexture(gl.TEXTURE_2D, picture)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source)
  smooth()
  if (back) {
    gl.activeTexture(gl.TEXTURE2)
    gl.bindTexture(gl.TEXTURE_2D, (glass.tools.back ??= gl.createTexture()!))
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, back)
    smooth()
    gl.activeTexture(gl.TEXTURE0)
  }
  const program = (fragment: string) => {
    if (!programs[fragment]) {
      const program = gl.createProgram()
      for (const [type, code] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
        const shader = gl.createShader(type)!
        gl.shaderSource(shader, code)
        gl.compileShader(shader)
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(`Effects: ${gl.getShaderInfoLog(shader)}`)
        gl.attachShader(program, shader)
      }
      gl.linkProgram(program)
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(`Effects: ${gl.getProgramInfoLog(program)}`)
      programs[fragment] = program
    }
    return programs[fragment]
  }
  const give = (to: WebGLProgram, uniforms: Record<string, number[]>) => {
    for (const [name, value] of Object.entries(uniforms)) {
      const at = gl.getUniformLocation(to, name)
      if (value.length === 2) gl.uniform2fv(at, value)
      else if (value.length === 3) gl.uniform3fv(at, value)
      else gl.uniform4fv(at, value)
    }
  }
  const show = (to: WebGLProgram, name: string, unit: number, texture: WebGLTexture) => {
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.uniform1i(gl.getUniformLocation(to, name), unit)
    gl.activeTexture(gl.TEXTURE0)
  }
  // A mask that stays the same is neither sent nor blurred again: only the light moves over it.
  const wanted = new Set(steps.flatMap(({ mask, over }) => [...(mask ? [`${width} ${height} ${mask.svg}`] : []), ...(over ? [`${width} ${height} ${over}`] : [])]))
  for (const key of Object.keys(cut)) {
    if (wanted.has(key)) continue
    gl.deleteTexture(cut[key])
    delete cut[key]
  }
  // Only the steps with a mask have a blur, so the list has gaps.
  for (const old of blurs.splice(wanted.size ? steps.length : 0)) for (const texture of old?.textures ?? []) gl.deleteTexture(texture)
  /** Half floats hold a slope without steps; bytes do where the card cannot draw into them. */
  const fine = wanted.size > 0 && !!gl.getExtension('EXT_color_buffer_float')
  const sent = (svg: string, clear = false) => {
    const key = `${width} ${height} ${svg}`
    if (cut[key]) return cut[key]
    if (!masks[svg]) throw new Error('The plate of a finish is not drawn.')
    cut[key] = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, cut[key])
    // Without its alpha in them, the colours of a clear ground would show at every edge.
    if (clear) gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, masks[svg])
    if (clear) gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    smooth()
    return cut[key]
  }
  const blurred = ({ svg, blur }: NonNullable<EffectStep['mask']>, index: number) => {
    const key = `${width} ${height} ${svg}`
    sent(svg)
    const said = key + JSON.stringify(blur.map(({ uniforms }) => uniforms))
    const kept = (blurs[index] ??= { said: '', textures: [] })
    if (kept.said !== said) {
      // Soft edges need no more than this many px, however large the export.
      const share = Math.min(1, 1200 / Math.min(width, height))
      const [w, h] = [Math.round(width * share), Math.round(height * share)]
      gl.viewport(0, 0, w, h)
      blur.forEach((run, at) => {
        const target = (kept.textures[at] ??= gl.createTexture()!)
        gl.bindTexture(gl.TEXTURE_2D, target)
        gl.texImage2D(gl.TEXTURE_2D, 0, fine ? gl.RGBA16F : gl.RGBA8, w, h, 0, gl.RGBA, fine ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE, null)
        gl.bindFramebuffer(gl.FRAMEBUFFER, frame)
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target, 0)
        const to = program(run.fragment)
        gl.useProgram(to)
        give(to, { ...run.uniforms, uSize: [w, h] })
        show(to, 'uPicture', 0, at ? kept.textures[at - 1] : cut[key])
        gl.drawArrays(gl.TRIANGLES, 0, 3)
        gl.bindFramebuffer(gl.FRAMEBUFFER, null)
        gl.bindTexture(gl.TEXTURE_2D, target)
        smooth()
      })
      kept.said = said
      gl.viewport(0, 0, width, height)
    }
    return [cut[key], kept.textures[blur.length - 1]]
  }
  let left = picture
  steps.forEach(({ fragment, uniforms, plate, mask, over }, index) => {
    const on = program(fragment)
    const [plain, soft] = mask ? blurred(mask, index) : []
    const print = over ? sent(over, true) : undefined
    const last = index === steps.length - 1
    let target: WebGLTexture | undefined
    if (last) gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    else {
      target = between[index] ??= gl.createTexture()!
      gl.bindTexture(gl.TEXTURE_2D, target)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
      gl.bindFramebuffer(gl.FRAMEBUFFER, frame)
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target, 0)
    }
    gl.bindTexture(gl.TEXTURE_2D, left)
    gl.useProgram(on)
    // A texture holds the page's top row first, the canvas its last.
    give(on, { ...uniforms, uSize: [width, height], uUp: [last ? 0 : 1, 0] })
    if (plain && soft) {
      show(on, 'uMask', 3, plain)
      show(on, 'uBlur', 4, soft)
    }
    if (print) show(on, 'uOver', 5, print)
    const other = gl.getUniformLocation(on, 'uBack')
    if (other) gl.uniform1i(other, back ? 2 : 0)
    if (plate) {
      gl.activeTexture(gl.TEXTURE1)
      if (held[plate]) gl.bindTexture(gl.TEXTURE_2D, held[plate])
      else {
        if (!plates[plate]) throw new Error(`The material "${plate}" is not loaded.`)
        held[plate] = gl.createTexture()!
        gl.bindTexture(gl.TEXTURE_2D, held[plate])
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, plates[plate])
        smooth()
      }
      gl.uniform1i(gl.getUniformLocation(on, 'uPlate'), 1)
      gl.activeTexture(gl.TEXTURE0)
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    if (target) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      gl.bindTexture(gl.TEXTURE_2D, target)
      smooth()
      left = target
    }
  })
  return glass
}

/**
 * Lays the effects over a 2D canvas, in place, and says whether they are there. False: the browser took the WebGL
 * context away meanwhile, which leaves the drawing empty without an error; the canvas is as it was, and the next
 * call starts with a new context. It stands alone, like `drawEffects`, which it is given.
 */
export function layEffects(canvas: HTMLCanvasElement, pass: EffectPass, kept: { glass?: EffectGlass }, draw: typeof drawEffects, plates?: EffectPlates, masks?: EffectMasks, back?: TexImageSource): boolean {
  const glass = (kept.glass ??= document.createElement('canvas'))
  const gl = glass.getContext('webgl2', { antialias: false, preserveDrawingBuffer: true })
  if (gl && !gl.isContextLost()) {
    try {
      draw(canvas, pass, glass, plates, masks, back)
    } catch (error) {
      // A shader does not compile either once the context is gone.
      if (!gl.isContextLost()) throw error
    }
    // Reading a pixel back waits for the drawing; a drawing that came to nothing has no opaque pixel.
    const pixel = new Uint8Array(4)
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
    if ((pass.clear || pixel[3] === 255) && !gl.isContextLost()) {
      const context = canvas.getContext('2d')!
      if (pass.clear) context.clearRect(0, 0, canvas.width, canvas.height)
      context.drawImage(glass, 0, 0)
      return true
    }
  } else if (!gl) draw(canvas, pass, glass, plates, masks, back)
  kept.glass = undefined
  return false
}
