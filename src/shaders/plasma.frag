// Classic plasma — sum of sines

void main() {
  vec2 p = uv * 8.0;
  float t = u_time * 0.5;

  float v1 = sin(p.x + t);
  float v2 = sin(p.y + t * 0.7);
  float v3 = sin(p.x + p.y + t * 0.5);
  float v4 = sin(sqrt(p.x * p.x + p.y * p.y) + t);

  float v = (v1 + v2 + v3 + v4) * 0.25;

  vec3 color = vec3(
    sin(v * 3.14159) * 0.5 + 0.5,
    sin(v * 3.14159 + 2.094) * 0.5 + 0.5,
    sin(v * 3.14159 + 4.188) * 0.5 + 0.5
  );

  gl_FragColor = vec4(color, 1.0);
}
