#version 300 es
precision highp float;

in vec2 v_uv;
out vec4 fragColor;

uniform sampler2D u_input;
uniform sampler2D u_glow;
uniform float u_intensity;
uniform float u_softness;

void main() {
  vec4 original = texture(u_input, v_uv);
  vec4 glow = texture(u_glow, v_uv);

  // Screen blend: light wraps around without overexposing.
  // This is the key to the diffusion filter look — additive bloom
  // blows out highlights, but screen blend saturates gently.
  vec3 glowScaled = glow.rgb * u_intensity;
  vec3 screened = 1.0 - (1.0 - original.rgb) * (1.0 - glowScaled);

  // Slight contrast reduction in the mix — diffusion filters
  // lift shadows and soften the overall image.
  vec3 lifted = mix(original.rgb, screened, 0.5 + 0.5 * u_softness);

  fragColor = vec4(lifted, max(original.a, glow.a * u_intensity));
}
