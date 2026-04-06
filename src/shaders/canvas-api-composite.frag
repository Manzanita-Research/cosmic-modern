#version 300 es
precision highp float;

in vec2 v_uv;
out vec4 fragColor;

uniform vec2 u_resolution;
uniform float u_time;
uniform vec2 u_mouse;

#define MAX_ELEMENTS 16
uniform sampler2D u_elements[MAX_ELEMENTS];
uniform int u_elementCount;

vec4 cosmicShader(vec2 uv, vec2 res, float t, vec2 m) { return vec4(0.0); }

void main() {
  vec4 shaderColor = cosmicShader(v_uv, u_resolution, u_time, u_mouse);

  float mask = 0.0;
  for (int i = 0; i < MAX_ELEMENTS; i++) {
    if (i >= u_elementCount) break;
    vec4 elTex = texture(u_elements[i], v_uv);
    mask = max(mask, elTex.a);
  }

  fragColor = vec4(shaderColor.rgb * mask, mask);
}
