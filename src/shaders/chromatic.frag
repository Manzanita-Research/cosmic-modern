#version 300 es
precision highp float;

in vec2 v_uv;
out vec4 fragColor;

uniform sampler2D u_input;
uniform vec2 u_resolution;
uniform float u_offset;

void main() {
  vec2 dir = (v_uv - 0.5) * u_offset / u_resolution;
  float r = texture(u_input, v_uv + dir).r;
  float g = texture(u_input, v_uv).g;
  float b = texture(u_input, v_uv - dir).b;
  float a = texture(u_input, v_uv).a;
  fragColor = vec4(r, g, b, a);
}
