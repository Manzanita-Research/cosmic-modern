// Iridescence — thin-film interference simulation

void main() {
  vec2 p = uv * 2.0 - 1.0;
  float angle = atan(p.y, p.x);
  float dist = length(p);

  float film = sin(dist * 8.0 - u_time * 0.5 + angle * 3.0) * 0.5 + 0.5;
  float iridAngle = film * 6.2831 + u_time * 0.3;

  vec3 a = vec3(0.5, 0.5, 0.5);
  vec3 b = vec3(0.5, 0.5, 0.5);
  vec3 c = vec3(1.0, 1.0, 1.0);
  vec3 d = vec3(0.00, 0.33, 0.67);

  vec3 color = a + b * cos(6.2831 * (c * film + d) + iridAngle);

  float shimmer = sin(p.x * 20.0 + u_time) * sin(p.y * 20.0 - u_time * 0.7) * 0.1;
  color += shimmer;

  gl_FragColor = vec4(color, 1.0);
}
