export const VERTEX_SHADER = `
attribute vec2 a_position;
varying vec2 v_uv;

void main() {
  v_uv = a_position * 0.5 + 0.5;
  gl_Position = vec4(a_position, 0.0, 1.0);
}
`

export const IMAGE_FRAGMENT_SHADER = `
precision mediump float;

uniform sampler2D u_image;
uniform sampler2D u_flow;
uniform vec2 u_resolution;
uniform vec2 u_image_resolution;
uniform float u_time;
uniform float u_has_flow;
uniform float u_strength;
uniform float u_scrim;
uniform float u_exposure;
uniform float u_saturation;
uniform float u_contrast;
uniform float u_gamma;
uniform float u_tone_map;
uniform vec3 u_primary;
uniform vec3 u_secondary;
uniform vec3 u_accent;
varying vec2 v_uv;

float hash(vec2 point) {
  return fract(sin(dot(point, vec2(127.1, 311.7))) * 43758.5453123);
}

float noise(vec2 point) {
  vec2 cell = floor(point);
  vec2 local = fract(point);
  vec2 curve = local * local * (3.0 - 2.0 * local);
  float a = hash(cell);
  float b = hash(cell + vec2(1.0, 0.0));
  float c = hash(cell + vec2(0.0, 1.0));
  float d = hash(cell + vec2(1.0, 1.0));
  return mix(mix(a, b, curve.x), mix(c, d, curve.x), curve.y);
}

float fbm(vec2 point) {
  float value = 0.0;
  float amplitude = 0.5;
  for (int octave = 0; octave < 4; octave++) {
    value += amplitude * noise(point);
    point = point * 2.03 + vec2(11.7, 5.4);
    amplitude *= 0.52;
  }
  return value;
}

float luma(vec3 color) {
  return dot(color, vec3(0.2126, 0.7152, 0.0722));
}

vec3 srgbToLinear(vec3 color) {
  vec3 low = color / 12.92;
  vec3 high = pow((color + 0.055) / 1.055, vec3(2.4));
  return mix(high, low, step(color, vec3(0.04045)));
}

vec3 linearToSrgb(vec3 color) {
  vec3 low = color * 12.92;
  vec3 high = 1.055 * pow(max(color, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
  return mix(high, low, step(color, vec3(0.0031308)));
}

vec3 toneMap(vec3 color) {
  vec3 mapped = color / (color + vec3(1.0));
  return mix(color, mapped, clamp(u_tone_map, 0.0, 1.0));
}

vec2 coverUv(vec2 uv) {
  float screenAspect = u_resolution.x / max(u_resolution.y, 1.0);
  float imageAspect = u_image_resolution.x / max(u_image_resolution.y, 1.0);
  vec2 scale = imageAspect > screenAspect
    ? vec2(screenAspect / imageAspect, 1.0)
    : vec2(1.0, imageAspect / screenAspect);
  return (uv - 0.5) * scale + 0.5;
}

vec3 sampleSoft(vec2 uv, vec2 direction) {
  vec2 offset = direction * 0.72;
  vec3 color = texture2D(u_image, uv).rgb * 0.42;
  color += texture2D(u_image, uv + offset).rgb * 0.18;
  color += texture2D(u_image, uv - offset).rgb * 0.18;
  color += texture2D(u_image, uv + offset.yx * vec2(-0.72, 0.72)).rgb * 0.11;
  color += texture2D(u_image, uv - offset.yx * vec2(-0.72, 0.72)).rgb * 0.11;
  return color;
}

void main() {
  vec2 uv = coverUv(v_uv);
  float time = u_time * 0.068;
  vec2 flowSample = texture2D(u_flow, uv).rg * 2.0 - 1.0;
  float localChroma = texture2D(u_flow, uv).b;
  float localLuma = texture2D(u_flow, uv).a;

  vec2 noisePoint = uv * vec2(2.2, 1.6) + vec2(time, -time * 0.72);
  vec2 noiseFlow = vec2(
    fbm(noisePoint + vec2(2.7, 0.2)),
    fbm(noisePoint.yx + vec2(-1.4, 3.6))
  ) - 0.5;
  vec2 pulse = vec2(
    sin(time * 2.1 + localLuma * 4.8),
    cos(time * 1.72 + localChroma * 5.4)
  ) * 0.014;
  vec2 direction = mix(noiseFlow, flowSample, clamp(u_has_flow, 0.0, 1.0) * 0.88);
  direction = (direction * (0.06 + localChroma * 0.05) + pulse) * u_strength;

  vec3 color = srgbToLinear(clamp(sampleSoft(uv + direction, direction), 0.0, 1.0));
  vec3 palette = mix(srgbToLinear(u_primary), srgbToLinear(u_secondary), smoothstep(0.12, 0.92, fbm(uv * 1.4 + time)));
  palette = mix(palette, srgbToLinear(u_accent), smoothstep(0.42, 0.86, localChroma + noiseFlow.x * 0.34));
  color = mix(color, palette, 0.07 + u_strength * 0.04);
  float gray = luma(color);
  color = mix(vec3(gray), color, u_saturation);
  color = (color - 0.18) * u_contrast + 0.18;
  color *= u_exposure;
  color = toneMap(color);
  color = linearToSrgb(max(color, vec3(0.0)));
  color = pow(max(color, vec3(0.0)), vec3(max(u_gamma, 0.01)));
  color *= 0.92 + localLuma * 0.1;

  float vignette = smoothstep(0.9, 0.18, distance(v_uv, vec2(0.5)));
  color *= mix(0.78, 1.02, vignette);
  color = mix(color, vec3(0.02, 0.02, 0.024), u_scrim * 0.16);
  gl_FragColor = vec4(color, 1.0);
}
`

// 单次绘制的感知色场：来源分析在换图时完成，连续剪切形变只推动有界小纹理。
export const APPLE_AMBIENT_FRAGMENT_SHADER = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform sampler2D u_flow;
uniform sampler2D u_previous_flow;
uniform sampler2D u_artwork;
uniform sampler2D u_previous_artwork;
uniform vec2 u_artwork_mix;
uniform vec2 u_resolution;
uniform float u_time;
uniform float u_transition;
uniform float u_strength;
uniform float u_scrim;
uniform float u_exposure;
uniform float u_saturation;
uniform float u_contrast;
uniform float u_gamma;
uniform float u_tone_map;
uniform float u_destination_p3;
// 六个色板与小纹理使用统一 D65 OKLab，不随屏幕色域切换而改变含义。
uniform vec3 u_left_field;
uniform vec3 u_right_field;
uniform vec3 u_center_field;
uniform vec3 u_highlight;
uniform vec3 u_shadow;
uniform vec3 u_average;
varying vec2 v_uv;
vec2 artworkCoordinate(vec2 uv) {
  vec2 cell = clamp(uv, 0.0, 1.0) * 16.0 - 0.5;
  return (floor(cell) + smoothstep(0.0, 1.0, fract(cell)) + 0.5) / 16.0;
}
vec3 artworkSample(sampler2D image, vec2 firstUv, vec2 secondUv) {
  vec3 encodedField = mix(texture2D(image, firstUv).rgb, texture2D(image, secondUv).rgb, 0.24);
  // 128/255 is the exact representable neutral, so grayscale never acquires a green/magenta cast.
  return vec3(encodedField.r, (encodedField.gb - vec2(128.0 / 255.0)) * 0.8);
}
vec3 destinationLinear(vec3 lab) {
  vec3 lms = vec3(lab.x + 0.3963377774 * lab.y + 0.2158037573 * lab.z,
    lab.x - 0.1055613458 * lab.y - 0.0638541728 * lab.z,
    lab.x - 0.0894841775 * lab.y - 1.2914855480 * lab.z);
  lms = lms * lms * lms;
  vec3 rgb = vec3(dot(lms, vec3(4.0767416621, -3.3077115913, 0.2309699292)),
    dot(lms, vec3(-1.2684380046, 2.6097574011, -0.3413193965)),
    dot(lms, vec3(-0.0041960863, -0.7034186147, 1.7076147010)));
  if (u_destination_p3 > 0.5) {
    rgb = vec3(dot(rgb, vec3(0.8224619687, 0.1775380313, 0.0)),
      dot(rgb, vec3(0.0331941989, 0.9668058011, 0.0)),
      dot(rgb, vec3(0.0170826307, 0.0723974407, 0.9105199286)));
  }
  // Continuous compression toward the same neutral luminance prevents per-channel hard clipping.
  float neutral = lab.x * lab.x * lab.x;
  vec3 delta = rgb - vec3(neutral);
  float low = min(min(rgb.r, rgb.g), rgb.b);
  float high = max(max(rgb.r, rgb.g), rgb.b);
  float scale = min(1.0, min(neutral / max(neutral - low, 0.000001), (1.0 - neutral) / max(high - neutral, 0.000001)));
  return vec3(neutral) + delta * scale;
}
vec3 displayColor(vec3 color) {
  return mix(1.055 * pow(max(color, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055, color * 12.92, step(color, vec3(0.0031308)));
}
float field(vec2 point, vec2 center, vec2 radius) {
  vec2 delta = (point - center) / radius;
  return exp(-dot(delta, delta) * 1.8);
}
vec3 fallbackField(vec2 uv, float clock) {
  float aspect = clamp(u_resolution.x / max(u_resolution.y, 1.0), 0.65, 2.0);
  vec2 point = vec2((uv.x - 0.5) * mix(1.0, aspect, 0.25) + 0.5, uv.y);
  point += vec2(sin(point.y * 3.4 + clock), cos(point.x * 3.1 - clock * 0.81)) * 0.075 * u_strength;
  vec2 left = vec2(0.14, 0.43) + vec2(sin(clock * 0.73), cos(clock * 0.67)) * 0.18 * u_strength;
  vec2 right = vec2(0.87, 0.54) + vec2(cos(clock * 0.63), sin(clock * 0.79)) * 0.18 * u_strength;
  vec2 center = vec2(0.51, 0.60) + vec2(sin(clock * 0.51 + 2.0), cos(clock * 0.59)) * 0.16 * u_strength;
  float a = field(point, left, vec2(0.65, 0.78));
  float b = field(point, right, vec2(0.67, 0.72));
  float c = field(point, center, vec2(0.64, 0.65));
  return (u_left_field * a + u_right_field * b + u_center_field * c + u_average * 0.18) / (a + b + c + 0.18);
}
void main() {
  vec2 uv = v_uv;
  float clock = u_time * 0.14;
  // Composed low-frequency shears bend coherent color areas; no accumulated simulation state or feedback texture.
  vec2 p = (vec2(uv.x, 1.0 - uv.y) - 0.5) * 0.76;
  p.x += (sin(p.y * 5.2 + clock) * 0.14 + cos(p.y * 2.9 - clock * 0.618) * 0.07) * u_strength;
  p.y += (sin(p.x * 4.4 - clock * 0.819 + 1.4) * 0.14 + sin(p.x * 2.7 + clock * 0.414) * 0.06) * u_strength;
  p.x += sin(p.y * 3.1 + clock * 0.733 + 2.8) * 0.07 * u_strength;
  vec2 q = vec2(-p.y, p.x) * 0.88;
  q += vec2(sin(clock * 0.527 + 1.7), cos(clock * 0.707 - 0.8)) * 0.10 * u_strength;
  vec2 firstUv = artworkCoordinate(p + 0.5);
  vec2 secondUv = artworkCoordinate(q + 0.5);
  vec3 local;
  // The image path avoids evaluating redundant Gaussian fields once the real artwork is available.
  if (min(u_artwork_mix.x, u_artwork_mix.y) >= 1.0 || (u_transition >= 1.0 && u_artwork_mix.y >= 1.0)) {
    vec3 next = artworkSample(u_artwork, firstUv, secondUv);
    local = u_transition < 1.0 ? mix(artworkSample(u_previous_artwork, firstUv, secondUv), next, u_transition) : next;
  } else {
    vec3 fallback = fallbackField(uv, clock);
    vec3 previous = u_artwork_mix.x > 0.0 ? mix(fallback, artworkSample(u_previous_artwork, firstUv, secondUv), u_artwork_mix.x) : fallback;
    vec3 next = u_artwork_mix.y > 0.0 ? mix(fallback, artworkSample(u_artwork, firstUv, secondUv), u_artwork_mix.y) : fallback;
    local = mix(previous, next, u_transition);
  }
  // 以来源中心与整体颜色锚定基调，局部变化独立叠加，避免混色向灰白或橙色漂移。
  vec3 anchor = mix(u_average, u_center_field, 0.75);
  vec3 lab = anchor + (local - u_average) * vec3(0.5 * min(u_contrast, 1.1), 0.5, 0.5);
  lab.x = (0.13 + lab.x * 0.5) * sqrt(max(u_exposure, 0.01) / 1.02);
  lab.x = pow(max(lab.x, 0.0), max(u_gamma / 0.96, 0.01));
  lab.yz *= 0.9 * clamp(u_saturation / 1.2, 0.75, 1.25);
  float edge = smoothstep(0.22, 0.88, length(uv - 0.5));
  lab.x = max(0.0, lab.x - edge * 0.015 - max(0.0, u_scrim - 0.26) * 0.32);
  vec3 color = displayColor(destinationLinear(lab));
  // Stationary subpixel dither reduces banding without animating a noisy layer.
  float grain = fract(sin(dot(mod(gl_FragCoord.xy, vec2(64.0)), vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  gl_FragColor = vec4(clamp(color + grain / 255.0, 0.0, 1.0), 1.0);
}
`