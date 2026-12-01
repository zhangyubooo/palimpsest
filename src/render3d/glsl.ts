/**
 * Shaders for the 3D world.
 *
 * Everything is drawn relative to the camera's focus: a point of the world
 * that sits at the scene's origin. Positions are wrapped around it, so the
 * world has no edge, and everything fades out before the wrap could be seen.
 *
 * Bodies: one draw call for every particle of every body. Each particle knows
 * which body it belongs to (aSlot) and reads that body's row from a small
 * float texture: where it is, which way it is heading, how fed it is, whether
 * it is alive. The shader does all the animation, including the fall.
 */

/** Shared by several shaders: wrap a world position around the focus. */
const WRAP = /* glsl */ `
uniform vec2 uFocus;
uniform float uWorldSize;
vec2 aroundFocus(vec2 p) {
  return mod(p - uFocus + uWorldSize * 0.5, uWorldSize) - uWorldSize * 0.5;
}`;

const FLOOR = /* glsl */ `
uniform sampler2D uSediment;
uniform float uDepth;
uniform float uRelief;
/** Height of the sea bed under a focus-relative point. */
float floorAt(vec2 rel) {
  return -uDepth + texture(uSediment, (rel + uFocus) / uWorldSize).r * uRelief;
}`;

export const BODY_VERT = /* glsl */ `
attribute float aSlot;
attribute vec4 aAnim;   // drag, wavePhase, waveAmp, breath
attribute vec4 aRand;
attribute float aSize;
attribute vec3 aColor;
attribute float aSpin;

uniform sampler2D uBodies;  // 4 texels per body, one row per slot
uniform float uTime;
uniform float uPixels;      // pixels per world unit at distance 1
uniform vec2 uFade;         // distance from the focus where things fade out
uniform float uFallSeconds;
uniform vec3 uFine;         // point size, light and hardness of edge, scaled down for a body drawn from many more points
uniform float uSkip;        // a body this draw leaves out, because it is drawn in detail elsewhere
${WRAP}
${FLOOR}

varying vec3 vColor;
varying float vAlpha;
varying float vHard;

/** How far the body's direction, s body-lengths behind the head, lags the head's. */
float lagAt(float s, float mid, float tail) {
  return s < 1.0 ? mid * s : mix(mid, tail, min(1.0, (s - 1.0) / 1.2));
}

const vec3 BONE = vec3(0.89, 0.886, 0.847);
const vec3 COOL = vec3(0.50, 0.80, 0.74);
const vec3 WARM = vec3(1.0, 0.72, 0.42);
const vec3 VITALITY = vec3(0.71, 0.86, 0.55);
const vec3 DECAY = vec3(0.80, 0.33, 0.20);
const vec3 MEMORY = vec3(0.92, 0.72, 0.38);

void main() {
  int row = int(aSlot);
  vec4 a = texelFetch(uBodies, ivec2(0, row), 0); // x, z, y, heading
  vec4 b = texelFetch(uBodies, ivec2(1, row), 0); // speed, energy, growth, tail lag
  vec4 c = texelFetch(uBodies, ivec2(2, row), 0); // state, deadFor, warmth, radius
  vec4 d = texelFetch(uBodies, ivec2(3, row), 0); // rate, phase, dim, mid lag

  float state = c.x; // -1 free, 0 living, 1 dying
  if (state < -0.5 || abs(aSlot - uSkip) < 0.5) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 0.0;
    return;
  }

  float speed = b.x, energy = b.y, growth = b.z;
  float R = c.w;
  float tt = uTime * d.x + d.y;
  vec3 scatter = normalize(aRand.xyz * 2.0 - 1.0);

  // --- The living body, in body space (+x is forward) ---
  vec3 p = position;
  // Bands, cells and dust circle the body's upright axis.
  float sa = uTime * aSpin;
  p = vec3(p.x * cos(sa) - p.z * sin(sa), p.y, p.x * sin(sa) + p.z * cos(sa));
  p.x -= speed * aAnim.x * 0.9;                                         // limbs and rear cells trail behind
  p.z += sin(tt * 1.6 - aAnim.y) * aAnim.z * (0.5 + 0.7 * speed);       // the travelling wave
  p.y += cos(tt * 1.3 - aAnim.y * 0.7) * aAnim.z * 0.35;
  p *= 1.0 + 0.07 * sin(tt * 0.7 + aRand.x * 6.283) * aAnim.w;         // breath
  // Nothing in a body is ever quite still.
  // Neighbours along a limb drift together, so a line of points stays a line.
  p += 0.03 * vec3(sin(tt * 0.9 + aAnim.y * 1.3), sin(tt * 0.7 + aAnim.y * 1.7 + 1.0), sin(tt * 1.1 + aAnim.y * 1.1 + 2.0));
  // A hungry body loosens: its particles drift further from where they belong.
  p += scatter * (1.0 - 0.9 * uFine.z) * (0.008 + 0.09 * (1.0 - energy) * (1.0 - energy)) * (0.6 + 0.4 * sin(tt * 2.0 + aRand.w * 6.283));
  // Birth: the particles gather out of the dark.
  float gathered = smoothstep(0.0, 1.0, growth);
  p = mix(scatter * (1.2 + 2.2 * aRand.w), p, gathered) * (0.55 + 0.45 * gathered);
  // The spine. The head turns first; the body behind it is still pointing where
  // the head pointed a moment ago, so a turn travels down the body as a curve.
  float back = max(0.0, -p.x);
  vec2 q = vec2(max(p.x, 0.0), 0.0);
  float ds = back / 5.0;
  for (int i = 0; i < 5; i++) {
    float th = lagAt((float(i) + 0.5) * ds, d.w, b.w);
    q -= vec2(cos(th), sin(th)) * ds;
  }
  // Whatever stands out sideways swings round a little late as well.
  float across = lagAt(back + 0.8 * abs(p.z), d.w, b.w);
  q += vec2(-sin(across), cos(across)) * p.z;

  float h = a.w;
  vec3 turned = vec3(q.x * cos(h) - q.y * sin(h), p.y, q.x * sin(h) + q.y * cos(h)) * R;
  vec2 centre = aroundFocus(a.xy);
  vec3 pos = vec3(centre.x, a.z, centre.y) + turned;

  vec3 color = aColor;
  color = mix(color, VITALITY, (1.0 - gathered) * 0.7);
  // A visitor's own lifeform, and its line, carry a warmer light.
  color = mix(color, vec3(1.0, 0.86, 0.62), c.z * 0.55);
  float alpha = (0.3 + 0.7 * energy) * d.z * (0.6 + 0.4 * gathered);
  // Light runs outward from the core, along every limb.
  alpha *= 0.72 + 0.55 * pow(max(0.0, sin(tt * 1.1 - aAnim.y)), 6.0);
  float size = aSize * (1.0 + 0.5 * c.z);

  // --- The fall ---
  if (state > 0.5) {
    float t = c.y;
    // What held the particles together lets go.
    pos = vec3(centre.x, a.z, centre.y) + turned * (1.0 + 1.6 * smoothstep(0.0, 2.5, t))
        + scatter * R * 1.1 * smoothstep(0.0, 4.0, t);
    float fallen = max(0.0, t - aRand.w * 2.4) * (2.8 + aRand.x * 2.6);
    float sway = min(1.0, fallen * 0.15);
    pos.x += sin(t * 0.9 + aRand.y * 6.283) * 0.7 * sway;
    pos.z += cos(t * 0.8 + aRand.z * 6.283) * 0.7 * sway;
    float ground = floorAt(pos.xz) + 0.12;
    pos.y = max(ground, pos.y - fallen);
    float landed = step(pos.y, ground + 0.02);

    color = t < 2.5 ? mix(color, DECAY, t / 2.5) : mix(DECAY, MEMORY, min(1.0, (t - 2.5) / 3.5));
    // On the bed it glows, then goes into the ground.
    alpha = mix(0.85, 1.0, landed) * (1.0 - smoothstep(uFallSeconds - 2.5, uFallSeconds, t));
    size *= mix(1.0, 1.25, landed);
  }

  float away = length(pos.xz);
  alpha *= 1.0 - smoothstep(uFade.x, uFade.y, away);

  vec4 mv = viewMatrix * vec4(pos, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(size * uFine.x * R * 0.066 * uPixels / max(0.1, -mv.z), 1.2, 26.0);
  vColor = color;
  // Seen from close the points are large and overlap; each gives less light, so the body keeps its shape.
  vAlpha = alpha * uFine.y * clamp(12.0 / gl_PointSize, 0.55, 1.0);
  vHard = uFine.z;
  if (uFine.z > 0.5 && state < 0.5) {
    // Drawn in detail, a body is fine dots of nearly one size: lines, not lights.
    float px = mix(1.5, 3.6, clamp(aSize / 1.6, 0.0, 1.0)) * (uPixels / 940.0) * 16.0 / max(4.0, -mv.z);
    gl_PointSize = clamp(px, 1.2, 6.0);
    vAlpha = alpha * uFine.y * (0.45 + 0.55 * clamp(aSize, 0.0, 1.0));
  }
}`;

export const POINT_FRAG = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
varying float vHard;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  if (d > 1.0 || vAlpha <= 0.002) discard;
  // A soft point with a bright centre; or, for a body drawn in fine dots, a small clean disc.
  float glow = mix(pow(1.0 - d, 2.2) * 1.25, smoothstep(1.0, 0.55, d), vHard);
  gl_FragColor = vec4(vColor * glow * vAlpha, glow * vAlpha);
}`;

/** Gold rising from remains into a newborn: the gene pull, made visible. */
export const RISE_VERT = /* glsl */ `
attribute float aSlot;   // the newborn it rises into
attribute float aStart;  // uTime when it began
attribute vec4 aRand;

uniform sampler2D uBodies;
uniform float uTime;
uniform float uPixels;
uniform vec2 uFade;
${WRAP}
${FLOOR}

varying vec3 vColor;
varying float vAlpha;
varying float vHard;

void main() {
  vHard = 0.0;
  float t = (uTime - aStart) / 3.2;
  vec4 a = texelFetch(uBodies, ivec2(0, int(aSlot)), 0);
  vec4 c = texelFetch(uBodies, ivec2(2, int(aSlot)), 0);
  if (t < 0.0 || t > 1.0 || c.x < -0.5) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 0.0;
    return;
  }
  // Each particle leaves a little later than the last, so it reads as a thread.
  float k = smoothstep(0.0, 1.0, clamp((t - aRand.x * 0.4) / 0.6, 0.0, 1.0));
  vec2 from = aroundFocus(position.xy);
  vec2 to = aroundFocus(a.xy);
  vec3 start = vec3(from.x, floorAt(from) + 0.2, from.y);
  vec3 end = vec3(to.x, a.z, to.y);
  vec3 pos = mix(start, end, k);
  float swirl = (1.0 - k) * 1.4 * (0.4 + aRand.y);
  pos.x += cos(k * 9.0 + aRand.z * 6.283) * swirl;
  pos.z += sin(k * 9.0 + aRand.z * 6.283) * swirl;

  vec4 mv = viewMatrix * vec4(pos, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(0.36 * uPixels / max(0.1, -mv.z), 1.5, 40.0);
  vColor = vec3(0.95, 0.74, 0.38);
  vAlpha = sin(3.14159 * clamp(k, 0.02, 0.98)) * 0.95 * (1.0 - smoothstep(uFade.x, uFade.y, length(pos.xz)));
}`;

/** Marine snow: fine matter always sinking through the water. */
export const SNOW_VERT = /* glsl */ `
attribute vec4 aRand;
uniform float uTime;
uniform float uPixels;
uniform float uSpan;
uniform float uDepth;
uniform vec2 uFocus;
varying vec3 vColor;
varying float vAlpha;
varying float vHard;
void main() {
  vHard = 0.0;
  vec3 pos;
  pos.x = mod(position.x - uFocus.x + uSpan * 0.5, uSpan) - uSpan * 0.5;
  pos.z = mod(position.z - uFocus.y + uSpan * 0.5, uSpan) - uSpan * 0.5;
  float column = uDepth + 14.0;
  pos.y = 12.0 - mod(position.y + uTime * (0.35 + aRand.x * 0.5), column);
  pos.x += sin(uTime * 0.3 + aRand.y * 6.283) * 0.8;
  vec4 mv = viewMatrix * vec4(pos, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp((0.12 + 0.2 * aRand.z) * uPixels / max(0.1, -mv.z), 1.0, 12.0);
  vColor = vec3(0.55, 0.66, 0.62);
  vAlpha = (0.10 + 0.22 * aRand.w) * (1.0 - smoothstep(uSpan * 0.3, uSpan * 0.48, length(pos.xz)));
}`;

/** The sea bed: a surface raised by everything that has died on it. */
export const BED_VERT = /* glsl */ `
uniform vec2 uFade;
${WRAP}
${FLOOR}
varying vec3 vPos;
varying vec2 vWorld;
varying float vHeight;
void main() {
  // Vertices sit on whole world units, so the bed does not swim as the focus moves.
  vec2 rel = position.xy - fract(uFocus);
  float y = floorAt(rel);
  vPos = vec3(rel.x, y, rel.y);
  vWorld = rel + uFocus;
  vHeight = (y + uDepth) / uRelief;
  gl_Position = projectionMatrix * viewMatrix * vec4(vPos, 1.0);
}`;

export const BED_FRAG = /* glsl */ `
uniform sampler2D uSediment;
uniform float uWorldSize;
uniform vec2 uFade;
uniform float uTime;
varying vec3 vPos;
varying vec2 vWorld;
varying float vHeight;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

void main() {
  vec3 normal = normalize(cross(dFdx(vPos), dFdy(vPos)));
  if (normal.y < 0.0) normal = -normal;
  float light = 0.35 + 0.65 * max(0.0, dot(normal, normalize(vec3(0.3, 1.0, 0.2))));
  float fertile = texture(uSediment, vWorld / uWorldSize).g;

  float fresh = texture(uSediment, vWorld / uWorldSize).b;
  vec3 silt = vec3(0.034, 0.050, 0.046) * light;
  vec3 ochre = vec3(0.30, 0.22, 0.11);
  vec3 gold = vec3(0.86, 0.66, 0.34);
  // Old ground is only earth: where many have fallen it is made of them, but it
  // no longer shines. The light belongs to those who fell not long ago.
  float settled = pow(clamp(vHeight, 0.0, 1.0), 1.1);
  vec3 color = silt + ochre * settled * (0.25 + 0.75 * light);
  color += gold * fresh * fresh * (0.10 + 0.30 * light);
  color += gold * fertile * 0.05;
  // Grains that catch the light.
  float grain = hash(floor(vWorld * 2.5));
  color += gold * step(0.93, grain) * (0.2 * settled + 0.6 * fresh) * (0.5 + 0.5 * sin(uTime * 1.5 + grain * 40.0)) * 0.4;

  float fade = 1.0 - smoothstep(uFade.x, uFade.y, length(vPos.xz));
  // Far away the bed goes into the same dark as the water.
  gl_FragColor = vec4(mix(vec3(0.0157, 0.0275, 0.0235), color, fade), 1.0);
}`;

/** The trails of the living, as a faint light in the plane they swim in. */
export const HAZE_VERT = /* glsl */ `
${WRAP}
varying vec2 vWorld;
varying vec2 vRel;
void main() {
  vec2 rel = position.xy - fract(uFocus);
  vRel = rel;
  vWorld = rel + uFocus;
  gl_Position = projectionMatrix * viewMatrix * vec4(rel.x, -0.6, rel.y, 1.0);
}`;

export const HAZE_FRAG = /* glsl */ `
uniform sampler2D uTrail;
uniform float uWorldSize;
uniform vec2 uFade;
varying vec2 vWorld;
varying vec2 vRel;
void main() {
  float trail = texture(uTrail, vWorld / uWorldSize).r;
  float fade = 1.0 - smoothstep(uFade.x, uFade.y, length(vRel));
  vec3 color = vec3(0.34, 0.47, 0.44) * trail * 0.15 + vec3(0.7, 0.8, 0.76) * pow(trail, 3.0) * 0.03;
  gl_FragColor = vec4(color * fade, 1.0);
}`;
