#version 300 es
precision highp float;

in vec2 v_uv;
out vec4 fragColor;

uniform sampler2D u_input;
uniform vec2 u_resolution;
uniform vec2 u_direction;
uniform float u_radius;

void main() {
  vec2 texelSize = 1.0 / u_resolution;
  vec4 result = vec4(0.0);
  float totalWeight = 0.0;

  int samples = int(u_radius);
  for (int i = -samples; i <= samples; i++) {
    float fi = float(i);
    float weight = exp(-0.5 * (fi * fi) / (u_radius * u_radius * 0.25));
    vec2 offset = u_direction * texelSize * fi;
    result += texture(u_input, v_uv + offset) * weight;
    totalWeight += weight;
  }

  fragColor = result / totalWeight;
}
