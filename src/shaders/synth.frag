// Synth — radial interference pattern with iq palette coloring.
// Per-channel contrast, oscillation, and phase uniforms.

uniform vec3 u_contrast;
uniform vec3 u_osc;
uniform vec3 u_phase;

const float PI = 3.14159265359;

vec3 palette(in float t, in vec3 a, in vec3 b, in vec3 c, in vec3 d) {
  return a + b * cos(6.28318 * (c * t + d));
}

float wave(float value) {
  return (sin(value) + 1.0) * 0.5;
}

vec2 rot(vec2 p, float a) {
  float c = cos(a);
  float s = sin(a);
  return vec2(c * p.x - s * p.y, s * p.x + c * p.y);
}

void main() {
  vec2 fragCoord = uv * u_resolution;
  vec2 p = (fragCoord - u_resolution.xy / 2.0) / u_resolution.y;
  p = rot(p, PI);
  p = abs(p);
  p.x += 0.75;
  p.y += 0.75;

  vec2 st = vec2(length(p), atan(p.x, p.y));

  float d = wave(st.x * 30.0 + u_time * -0.5);

  float angleMod = 90.0;
  d += ((0.25 * st.y * st.y * st.y) * angleMod);

  float pattern = length(p - vec2(0.0, 0.2)) - 0.2;
  pattern = min(pattern, length(rot(p, 0.25) - vec2(0.0, 0.4)) - 0.2);
  pattern = min(pattern, length(p) - 0.2);
  pattern = cos(pattern * 20.0);

  float n = d;

  vec3 brightness = vec3(0.5);
  vec3 phaseSpeed = vec3(0.0, -0.125, 0.125);

  vec3 col = palette(n, brightness, u_contrast, u_osc, u_phase + u_time * phaseSpeed);

  gl_FragColor = vec4(col, 1.0);
}
