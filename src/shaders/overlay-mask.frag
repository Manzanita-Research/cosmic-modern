#version 300 es
precision highp float;

in vec2 v_uv;
out vec4 fragColor;

uniform vec2 u_resolution;
uniform float u_time;
uniform vec2 u_mouse;

#define MAX_ELEMENTS 64
uniform vec4 u_rects[MAX_ELEMENTS];
uniform float u_radii[MAX_ELEMENTS];
uniform int u_elementCount;

vec4 cosmicShader(vec2 uv, vec2 res, float t, vec2 m) { return vec4(0.0); }

float sdRoundBox(vec2 p, vec2 halfSize, float radius) {
  vec2 q = abs(p) - halfSize + radius;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - radius;
}

void main() {
  vec2 pixel = v_uv * u_resolution;
  pixel.y = u_resolution.y - pixel.y;

  float mask = 0.0;
  for (int i = 0; i < MAX_ELEMENTS; i++) {
    if (i >= u_elementCount) break;
    vec4 rect = u_rects[i];
    float radius = u_radii[i];
    vec2 center = rect.xy + rect.zw * 0.5;
    vec2 halfSize = rect.zw * 0.5;
    float d = sdRoundBox(pixel - center, halfSize, radius);
    mask = max(mask, 1.0 - smoothstep(-1.0, 1.0, d));
  }

  if (mask < 0.001) discard;

  vec4 shaderColor = cosmicShader(v_uv, u_resolution, u_time, u_mouse);
  fragColor = vec4(shaderColor.rgb, shaderColor.a * mask);
}
