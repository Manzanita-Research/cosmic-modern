#version 300 es
precision highp float;

in vec2 v_uv;
out vec4 fragColor;

uniform sampler2D u_input;
uniform float u_threshold;

void main() {
  vec4 color = texture(u_input, v_uv);
  float brightness = dot(color.rgb, vec3(0.2126, 0.7152, 0.0722));
  // Soft extraction — everything above threshold contributes,
  // with a smooth ramp so the glow feels natural, not clipped.
  float soft = smoothstep(u_threshold * 0.5, u_threshold + 0.4, brightness);
  fragColor = color * soft;
}
