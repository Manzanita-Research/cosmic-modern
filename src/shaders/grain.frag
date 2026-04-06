#version 300 es
precision highp float;

in vec2 v_uv;
out vec4 fragColor;

uniform sampler2D u_input;
uniform float u_time;
uniform float u_intensity;
uniform vec2 u_resolution;

// Hash-based noise — fast, no texture lookup
float hash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void main() {
  vec4 color = texture(u_input, v_uv);

  // Animate the grain per-frame so it shimmers
  vec2 seed = v_uv * u_resolution + u_time * 1000.0;
  float grain = hash(seed) - 0.5;

  // Apply grain proportional to luminance (brighter areas get more visible grain)
  float luma = dot(color.rgb, vec3(0.2126, 0.7152, 0.0722));
  float strength = u_intensity * mix(0.3, 1.0, luma);

  fragColor = vec4(color.rgb + grain * strength, color.a);
}
