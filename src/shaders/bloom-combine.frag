#version 300 es
precision highp float;

in vec2 v_uv;
out vec4 fragColor;

uniform sampler2D u_input;
uniform sampler2D u_bloom;
uniform float u_intensity;

void main() {
  vec4 original = texture(u_input, v_uv);
  vec4 bloom = texture(u_bloom, v_uv);
  fragColor = original + bloom * u_intensity;
}
