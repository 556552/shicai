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

// 单次绘制的连续色场：低频形变保留大块柔和颜色，避免全屏多层模糊和多 octave 噪声。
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
uniform vec3 u_left_field;
uniform vec3 u_right_field;
uniform vec3 u_center_field;
uniform vec3 u_highlight;
uniform vec3 u_shadow;
uniform vec3 u_average;
varying vec2 v_uv;

vec3 artworkLinear(vec3 color) {
  return mix(pow((color + 0.055) / 1.055, vec3(2.4)), color / 12.92, step(color, vec3(0.04045)));
}
vec2 artworkCoordinate(vec2 uv) {
  vec2 cell = clamp(uv, 0.0, 1.0) * 16.0 - 0.5;
  return (floor(cell) + smoothstep(0.0, 1.0, fract(cell)) + 0.5) / 16.0;
}
vec3 artworkSample(sampler2D image, vec2 firstUv, vec2 secondUv) {
  return mix(artworkLinear(texture2D(image, firstUv).rgb), artworkLinear(texture2D(image, secondUv).rgb), 0.24);
}
vec3 displayColor(vec3 color) {
  return mix(1.055 * pow(max(color, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055, color * 12.92, step(color, vec3(0.0031308)));
}
float field(vec2 point, vec2 center, vec2 radius) {
  vec2 delta = (point - center) / radius;
  return exp(-dot(delta, delta) * 1.8);
}
void main() {
  // 宽屏仍让色场覆盖两侧；只轻度修正纵横比，不裁掉两端的来源配色。
  float aspect = clamp(u_resolution.x / max(u_resolution.y, 1.0), 0.65, 2.0);
  vec2 uv = v_uv;
  vec2 point = vec2((uv.x - 0.5) * mix(1.0, aspect, 0.25) + 0.5, uv.y);
  float t = u_time * 0.12;
  vec4 flow = mix(texture2D(u_previous_flow, uv), texture2D(u_flow, uv), u_transition);
  vec2 direction = (flow.rg * 2.0 - 1.0) * (0.015 + flow.b * 0.025);
  vec2 wave = vec2(sin(point.y * 3.4 + t), cos(point.x * 3.1 - t * 0.81));
  point += (wave * 0.075 + direction) * u_strength;
  vec2 left = vec2(0.14, 0.43) + vec2(sin(t * 0.73), cos(t * 0.67)) * 0.18 * u_strength;
  vec2 right = vec2(0.87, 0.54) + vec2(cos(t * 0.63), sin(t * 0.79)) * 0.18 * u_strength;
  vec2 center = vec2(0.51, 0.60) + vec2(sin(t * 0.51 + 2.0), cos(t * 0.59)) * 0.16 * u_strength;
  vec2 light = vec2(0.39, 0.29) + vec2(cos(t * 0.89), sin(t * 0.71)) * 0.22 * u_strength;
  vec2 dark = vec2(0.65, 0.77) + vec2(sin(t * 0.61), cos(t * 0.47)) * 0.19 * u_strength;
  float a = field(point, left, vec2(0.65, 0.78));
  float b = field(point, right, vec2(0.67, 0.72));
  float c = field(point, center, vec2(0.64, 0.65));
  float d = field(point, light, vec2(0.59, 0.58)) * 0.64;
  float e = field(point, dark, vec2(0.72, 0.69)) * 0.55;
  vec3 color = (u_left_field * a + u_right_field * b
    + u_center_field * c + u_highlight * d
    + u_shadow * e + u_average * 0.12) / (a + b + c + d + e + 0.12);
  // 低频原图场保留每张图片的局部明暗和色块，避免六个平均色将画面压成均匀渐变。
  if (max(u_artwork_mix.x, u_artwork_mix.y) > 0.0) {
    vec2 artworkUv = vec2(uv.x, 1.0 - uv.y);
    vec2 drift = vec2(sin(t * 0.71), cos(t * 0.63)) * 0.11;
    vec2 bend = vec2(sin(artworkUv.y * 4.2 + t), cos(artworkUv.x * 3.7 - t * 0.83)) * 0.13;
    vec2 firstUv = artworkCoordinate((artworkUv - 0.5) * 0.8 + 0.5 + (drift + bend) * u_strength);
    vec2 secondUv = artworkCoordinate(vec2(1.0 - artworkUv.y, artworkUv.x) * 0.8 + 0.1 - drift * u_strength);
    vec3 nextColor = color;
    vec3 previousColor = color;
    if (u_artwork_mix.y > 0.0) {
      nextColor = mix(color, artworkSample(u_artwork, firstUv, secondUv), u_artwork_mix.y);
    }
    if (u_transition < 1.0 && u_artwork_mix.x > 0.0) {
      previousColor = mix(color, artworkSample(u_previous_artwork, firstUv, secondUv), u_artwork_mix.x);
    }
    color = mix(color, mix(previousColor, nextColor, u_transition), 0.68);
  }
  // 将封面高光压回来源中间调，避免白色封边、脸部或文字变成背景中央的刺眼灯斑。
  vec3 middleTone = mix(u_average, u_center_field, 0.75);
  color = mix(middleTone, color, 0.42);
  float gray = dot(color, vec3(0.2126, 0.7152, 0.0722));
  color = mix(vec3(gray), color, clamp(u_saturation * 1.6, 0.0, 1.8));
  color = max(vec3(0.0), (color - 0.08) * min(u_contrast, 1.08) + 0.08);
  // 50 张不同封面的配色校准：压低整体曝光，以较柔和的响应曲线保留暗部层次。
  color *= u_exposure * 0.44;
  color = mix(color, color / (color + vec3(1.0)), clamp(u_tone_map, 0.0, 1.0));
  color = displayColor(color);
  color = pow(max(color, vec3(0.0)), vec3(max(u_gamma * 0.9, 0.01)));
  float edge = smoothstep(0.18, 0.78, distance(uv, vec2(0.5)));
  color *= 1.0 - edge * 0.16 - u_scrim * 0.14;
  // 固定的亚像素抖动消除低饱和渐变色带，不制造闪烁的噪点。
  float grain = fract(sin(dot(mod(gl_FragCoord.xy, vec2(64.0)), vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  gl_FragColor = vec4(clamp(color + grain / 255.0, 0.0, 1.0), 1.0);
}
`