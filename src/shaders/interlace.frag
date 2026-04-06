#version 300 es
precision highp float;

in vec2 v_uv;
out vec4 fragColor;

uniform sampler2D u_input;
uniform vec2 u_resolution;
uniform float u_time;
uniform float u_lineWidth;
uniform float u_opacity;

void main() {
  vec4 color = texture(u_input, v_uv);
  float line = mod(gl_FragCoord.y, u_lineWidth * 2.0);
  float scanline = step(u_lineWidth, line);
  float darken = mix(1.0, 1.0 - u_opacity, scanline);
  fragColor = vec4(color.rgb * darken, color.a);
}
