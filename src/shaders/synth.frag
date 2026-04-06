// Synth — parametric oscillating color field with mirror symmetry
// Per-channel control over contrast, oscillation frequency, and phase offset.
// abs() folds UV space for kaleidoscopic mirroring.

uniform vec3 u_contrast;
uniform vec3 u_osc;
uniform vec3 u_phase;

void main() {
  // Mirror fold — abs() creates 4-way symmetry
  vec2 p = abs(uv * 2.0 - 1.0);
  float dist = length(p);
  float angle = atan(p.y, p.x);

  // Layered interference on the folded space
  float wave1 = sin(dist * 10.0 - u_time * 1.2 + angle * 3.0);
  float wave2 = sin(p.x * 8.0 - u_time * 0.7 + p.y * 6.0);
  float wave3 = cos(angle * 5.0 + dist * 7.0 - u_time * 0.9);
  float pattern = (wave1 + wave2 + wave3) / 3.0;

  // Per-channel color with independent oscillation and phase
  vec3 color = vec3(
    cos(pattern * 6.2831 * u_osc.r + u_time * 0.4 + u_phase.r),
    cos(pattern * 6.2831 * u_osc.g + u_time * 0.5 + u_phase.g),
    cos(pattern * 6.2831 * u_osc.b + u_time * 0.6 + u_phase.b)
  );

  // Remap [-1,1] → [0,1] then apply contrast
  color = color * 0.5 + 0.5;
  color = pow(color, 1.0 / (u_contrast + 0.01));

  // Saturate — push colors further from gray
  float luma = dot(color, vec3(0.2126, 0.7152, 0.0722));
  color = mix(vec3(luma), color, 1.5);

  gl_FragColor = vec4(clamp(color, 0.0, 1.0), 1.0);
}
