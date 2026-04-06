// Synth — parametric oscillating color field
// Ported from Jem's Synesthesia shader. Per-channel control
// over contrast, oscillation frequency, and phase offset.

uniform vec3 u_contrast;
uniform vec3 u_osc;
uniform vec3 u_phase;

void main() {
  vec2 p = uv * 2.0 - 1.0;
  float dist = length(p);
  float angle = atan(p.y, p.x);

  // Base pattern: radial + angular interference
  float wave = dist * 6.0 - u_time * 0.4;
  float spiral = angle * 2.0 + dist * 4.0 - u_time * 0.3;

  // Per-channel oscillation with independent frequencies and phases
  vec3 t = vec3(wave) + u_phase + u_time * u_osc * 0.5;
  vec3 color = vec3(
    sin(t.r + spiral * u_osc.r),
    sin(t.g + spiral * u_osc.g * 1.3),
    sin(t.b + spiral * u_osc.b * 0.7)
  );

  // Remap from [-1,1] to [0,1] with contrast shaping
  color = color * 0.5 + 0.5;
  color = mix(vec3(0.5), color, u_contrast);

  // Add shimmer from interference
  float shimmer = sin(p.x * 15.0 + u_time * 0.8) * sin(p.y * 15.0 - u_time * 0.6);
  color += shimmer * 0.08 * u_contrast;

  // Slight vignette falloff for glow-friendliness
  color *= 1.0 - dist * 0.15;

  gl_FragColor = vec4(color, 1.0);
}
