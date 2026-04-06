#version 300 es
precision highp float;

in vec2 v_uv;
out vec4 fragColor;

uniform vec2 u_resolution;
uniform float u_time;
uniform vec2 u_mouse;

// WebGL requires constant indices for sampler arrays, so we declare
// individual samplers and manually unroll the lookup.
uniform sampler2D u_element0;
uniform sampler2D u_element1;
uniform sampler2D u_element2;
uniform sampler2D u_element3;
uniform sampler2D u_element4;
uniform sampler2D u_element5;
uniform sampler2D u_element6;
uniform sampler2D u_element7;
uniform int u_elementCount;

vec4 cosmicShader(vec2 uv, vec2 res, float t, vec2 m) { return vec4(0.0); }

vec4 sampleElement(int idx, vec2 uv) {
  if (idx == 0) return texture(u_element0, uv);
  if (idx == 1) return texture(u_element1, uv);
  if (idx == 2) return texture(u_element2, uv);
  if (idx == 3) return texture(u_element3, uv);
  if (idx == 4) return texture(u_element4, uv);
  if (idx == 5) return texture(u_element5, uv);
  if (idx == 6) return texture(u_element6, uv);
  if (idx == 7) return texture(u_element7, uv);
  return vec4(0.0);
}

void main() {
  vec4 shaderColor = cosmicShader(v_uv, u_resolution, u_time, u_mouse);

  // When elements are provided, use their alpha as mask.
  // When no elements, render shader fullscreen (for debugging / no-mask mode).
  if (u_elementCount == 0) {
    fragColor = shaderColor;
    return;
  }

  float mask = 0.0;
  for (int i = 0; i < 8; i++) {
    if (i >= u_elementCount) break;
    vec4 elTex = sampleElement(i, v_uv);
    mask = max(mask, elTex.a);
  }

  fragColor = vec4(shaderColor.rgb * mask, mask);
}
