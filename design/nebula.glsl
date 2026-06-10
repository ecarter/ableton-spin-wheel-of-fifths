precision highp float;

/** @resolution */
uniform vec2 u_resolution;

/** @time */
uniform float u_time;

float hash(vec2 p){
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float noise(vec2 p){
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
             mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}

float fbm(vec2 p){
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 5; i++){
    v += a * noise(p);
    p *= 2.0;
    a *= 0.5;
  }
  return v;
}

float gdist(vec2 uv, vec2 c, float aspect){
  vec2 d = uv - c;
  d.x *= aspect;
  return length(d);
}

vec3 glow(vec2 uv, vec2 c, float r, vec3 col, float inten, float aspect){
  float d = gdist(uv, c, aspect);
  float g = exp(-(d * d) / (2.0 * r * r));
  return col * g * inten;
}

// Slow elliptical drift of a cloud centre so the colours are always moving.
// `s` is a per-cloud seed (0..1) giving each blob its own speed + phase.
vec2 drift(vec2 c, float s, float tm){
  return c + vec2(sin(tm * (0.09 + 0.05 * s) + s * 6.2831),
                  cos(tm * (0.07 + 0.06 * s) + s * 4.1)) * 0.06;
}

// One parallax layer of moving stars. `pan` scrolls the whole field (pixels),
// so the layer drifts as a body; each star also wanders within its cell and
// twinkles on its own random frequency/phase. New stars enter at one edge as
// others leave at the opposite one — a smooth scroll, no popping.
float starLayer(vec2 frag, float cell, float thresh, vec2 pan, float tm){
  vec2 sp = (frag + pan) / cell;
  vec2 id = floor(sp);
  float h = hash(id);
  if (h <= thresh) return 0.0;
  float b = (h - thresh) / (1.0 - thresh);
  float freq = 0.6 + hash(id + vec2(11.0, 7.0)) * 3.4;
  float phase = hash(id + vec2(23.0, 5.0)) * 6.2831;
  float tw = 0.30 + 0.70 * pow(0.5 + 0.5 * sin(tm * freq + phase), 1.5);
  vec2 wob = 0.16 * vec2(sin(tm * 0.5 + h * 30.0), cos(tm * 0.4 + h * 21.0));
  vec2 gv = fract(sp) - 0.5 - wob;
  return smoothstep(0.30, 0.0, length(gv)) * b * tw;
}

void main(){
  vec2 uv = gl_FragCoord.xy / u_resolution.xy;
  float aspect = u_resolution.x / u_resolution.y;
  float t = u_time * 0.015;
  float ct = u_time;

  vec3 col = vec3(0.018, 0.022, 0.038);

  // Drifting colour clouds (uv.y = 0 at the bottom).
  vec3 neb = vec3(0.0);
  neb += glow(uv, drift(vec2(0.38, 0.52), 0.13, ct), 0.24, vec3(0.92, 0.20, 0.55), 0.95, aspect); // magenta
  neb += glow(uv, drift(vec2(0.74, 0.82), 0.41, ct), 0.26, vec3(0.16, 0.52, 0.42), 0.70, aspect); // teal
  neb += glow(uv, drift(vec2(0.83, 0.73), 0.67, ct), 0.15, vec3(0.90, 0.62, 0.22), 0.60, aspect); // amber
  neb += glow(uv, drift(vec2(0.17, 0.10), 0.89, ct), 0.22, vec3(0.30, 0.22, 0.92), 0.85, aspect); // blue
  neb += glow(uv, drift(vec2(0.93, 0.14), 0.31, ct), 0.22, vec3(0.50, 0.26, 0.82), 0.70, aspect); // violet
  neb += glow(uv, drift(vec2(0.55, 0.38), 0.55, ct), 0.34, vec3(0.18, 0.10, 0.32), 0.55, aspect); // wash

  // Organic cloud texture (also drifting) modulates the nebula.
  float clouds = fbm(uv * vec2(aspect, 1.0) * 3.0 + vec2(t, -t * 0.6));
  clouds = 0.45 + 0.75 * clouds;
  col += neb * clouds;

  float vig = smoothstep(1.15, 0.25, length(uv - 0.5));
  col *= 0.45 + 0.55 * vig;

  float cd = gdist(uv, vec2(0.5, 0.575), aspect);
  col *= mix(0.34, 1.0, smoothstep(0.10, 0.60, cd));

  // Two parallax star layers drifting in different directions/speeds for depth.
  float stars = 0.0;
  stars += starLayer(gl_FragCoord.xy, 5.0, 0.972, vec2(u_time * 2.4, u_time * 1.1), u_time);
  stars += 0.7 * starLayer(gl_FragCoord.xy, 7.0, 0.965, vec2(-u_time * 1.3, u_time * 0.6), u_time);
  col += vec3(stars) * vec3(0.90, 0.92, 1.0);

  gl_FragColor = vec4(col, 1.0);
}
