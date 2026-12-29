// Color adjustments, run on the GPU. Nothing here touches the document;
// it takes a canvas plus slider values and returns a new, adjusted canvas.

// The open picture's color space: 'srgb', or 'display-p3' for iPhone photos and anything else with colors sRGB can't hold.
let space = 'srgb';

// Color ranges for the per-color sliders: [name, hue in degrees, swatch]
const COLOR_RANGES = [['Reds', 0, '#e5484d'], ['Oranges', 30, '#f08c2e'], ['Yellows', 60, '#ecd444'], ['Greens', 120, '#4cae4f'], ['Aquas', 180, '#3fc1c4'], ['Blues', 240, '#4666e5'], ['Purples', 275, '#8e4ec6'], ['Magentas', 315, '#d6409f']];
const ADJ_DEFAULT = Object.freeze({
  brightness: 0, exposure: 0, contrast: 0, highlights: 0, shadows: 0,
  saturation: 0, vibrance: 0, hue: 0, temperature: 0, tint: 0, sepia: 0,
  sharpness: 0, blur: 0, grain: 0, vignette: 0, fade: 0,
  black: 0, mid: 0.5, white: 1, // levels: black point, midpoint (fraction between), white point
  curve: '', curveR: '', curveG: '', curveB: '', // curves, as text: "x,y;x,y" from 0 to 1 ('' is a straight line)
  ...Object.fromEntries(COLOR_RANGES.flatMap((_, i) => [[`mixH${i}`, 0], [`mixS${i}`, 0], [`mixL${i}`, 0]])), // hue, saturation and brightness per color range
});
const isNeutral = a => Object.keys(ADJ_DEFAULT).every(k => a[k] === ADJ_DEFAULT[k]);
const isCurve = k => k.startsWith('curve');
/** Slider values from a saved project or preset, with anything missing or out of range put right. */
function cleanAdj(o) {
  return Object.fromEntries(Object.entries(ADJ_DEFAULT).map(([k, d]) => [k, isCurve(k) ? cleanCurve(o?.[k]) : Number.isFinite(o?.[k]) ? Math.min(1, Math.max(-1, o[k])) : d]));
}

/* ---------- curves ---------- */
const CURVE_MAX = 16; // points per curve
const curvePoints = s => (s ? s.split(';').map(p => p.split(',').map(Number)) : [[0, 0], [1, 1]]);
const curveText = pts => { const t = pts.map(p => p.map(v => +v.toFixed(4)).join()).join(';'); return t === '0,0;1,1' ? '' : t; };
function cleanCurve(s) {
  if (typeof s !== 'string' || !s) return ''; const p = curvePoints(s.slice(0, 600));
  return p.length >= 2 && p.length <= CURVE_MAX && p.every((q, i) => q.length === 2 && q.every(v => v >= 0 && v <= 1) && (!i || q[0] > p[i - 1][0])) ? curveText(p) : '';
}
/** A smooth function through a curve's points. It never bulges past them, so tones can't reverse by accident. */
function curveFn(s) {
  const p = curvePoints(s), n = p.length, h = [], d = [], m = [];
  for (let i = 0; i < n - 1; i++) { h[i] = Math.max(1e-6, p[i + 1][0] - p[i][0]); d[i] = (p[i + 1][1] - p[i][1]) / h[i]; }
  for (let i = 0; i < n; i++) m[i] = i === 0 ? d[0] : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : 3 * (h[i - 1] + h[i]) / ((2 * h[i] + h[i - 1]) / d[i - 1] + (h[i] + 2 * h[i - 1]) / d[i]);
  return x => {
    if (x <= p[0][0]) return p[0][1]; if (x >= p[n - 1][0]) return p[n - 1][1];
    let i = 0; while (x > p[i + 1][0]) i++; const t = (x - p[i][0]) / h[i], u = 1 - t;
    return Math.min(1, Math.max(0, u * u * (1 + 2 * t) * p[i][1] + t * u * u * h[i] * m[i] + t * t * (3 - 2 * t) * p[i + 1][1] - t * t * u * h[i] * m[i + 1]));
  };
}

/* ---------- how far an adjustment reads around each pixel ---------- */
const blurSize = (adj, long) => Math.max(.3, adj.blur * adj.blur * long * .02);
const adjReach = (adj, long) => (adj.blur > 0 ? Math.ceil(blurSize(adj, long) * 3) + 1 : 0) + (adj.sharpness ? Math.ceil(Math.max(1, long / 2500)) + 1 : 0);

const VERT = `#version 300 es
void main(){ vec2 p = vec2((gl_VertexID<<1)&2, gl_VertexID&2); gl_Position = vec4(p*2.-1.,0,1); }`;

const BLUR = `#version 300 es
precision highp float;
uniform sampler2D uTex; uniform vec2 uSize, uDir; uniform float uSigma; out vec4 o;
void main(){
  vec2 uv = gl_FragCoord.xy/uSize; float stepPx = max(1., uSigma*3./24.);
  vec4 sum = vec4(0); float tot = 0.;
  for(int i=-24;i<=24;i++){ float d=float(i)*stepPx, w=exp(-d*d/(2.*uSigma*uSigma)); sum+=texture(uTex,uv+uDir*d/uSize)*w; tot+=w; }
  o = sum/tot;
}`;

const MAIN = `#version 300 es
precision highp float; precision highp int;
uniform sampler2D uTex, uLut; uniform vec2 uSize, uOff; uniform vec4 uArea; uniform float uTileH; uniform bool uCurve; // uSize: the whole picture; uArea: which piece of it this texture is
uniform float brightness, exposure, contrast, highlights, shadows, saturation, temperature, tint, sepia, sharpness, grain, vignette, fade, black, mid, white;
uniform bool uMix; uniform float hue, vibrance, mixH[8], mixS[8], mixL[8];
const float CENTER[9] = float[9](0., 30., 60., 120., 180., 240., 275., 315., 360.);
out vec4 o;
float luma(vec3 c){ return dot(c, vec3(.2126,.7152,.0722)); }
float rnd(uvec2 v){ v = v*1664525u+1013904223u; v.x+=v.y*1664525u; v.y+=v.x*1664525u; v^=v>>16u; v.x+=v.y*1664525u; v.y+=v.x*1664525u; v^=v>>16u; return float(v.x>>8u)/16777215.; }
void main(){
  vec2 px = vec2(gl_FragCoord.x, uTileH-gl_FragCoord.y) + uOff, uv = px/uArea.zw, at = (px+uArea.xy)/uSize;
  float longSide = max(uSize.x,uSize.y);
  vec4 t = texture(uTex,uv);
  if(t.a<=0.){ o=vec4(0); return; }
  vec3 c = t.rgb/t.a;
  if(sharpness!=0.){
    vec2 e = max(1., longSide/2500.)/uArea.zw; vec4 s = vec4(0);
    for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++) s += texture(uTex, uv+vec2(x,y)*e);
    vec3 b = s.rgb/max(s.a,.001);
    c = sharpness>0. ? c+(c-b)*sharpness*2. : mix(c,b,-sharpness);
  }
  c *= exp2(vec3(.5*temperature+.3*tint, -.3*tint, -.5*temperature+.3*tint));
  c *= exp2(exposure*2./2.2);
  c = max(c,0.);
  float l = min(luma(c),1.), n = l;
  float hw = smoothstep(.4,1.,l), sw = 1.-smoothstep(0.,.6,l);
  n += highlights<0. ? highlights*.3*hw : highlights*.8*hw*(1.-l);
  n += (shadows>0. ? 1.2 : .8)*shadows*l*sw;
  c *= n/max(l,.0001);
  if(brightness!=0.) c = pow(c, vec3(exp2(-1.2*brightness))); // bends the midtones; black stays black and white stays white
  c = (c-.5)*(contrast>0. ? 1.+contrast*1.5 : 1.+contrast*.8)+.5;
  if(uMix){
    c = clamp(c,0.,1.);
    float hi = max(c.r,max(c.g,c.b)), lo = min(c.r,min(c.g,c.b)), ch = hi-lo;
    if(ch>.0001){
      float h = hi==c.r ? mod((c.g-c.b)/ch,6.) : hi==c.g ? (c.b-c.r)/ch+2. : (c.r-c.g)/ch+4.; h *= 60.;
      float shift = 0., sat = 0., lum = 0.;
      for(int i=0;i<8;i++) if(h>=CENTER[i] && h<=CENTER[i+1]){ // blend smoothly between neighbouring ranges
        float f = (h-CENTER[i])/(CENTER[i+1]-CENTER[i]); int j = (i+1)%8;
        shift = mix(mixH[i],mixH[j],f); sat = mix(mixS[i],mixS[j],f); lum = mix(mixL[i],mixL[j],f); break;
      }
      float w = smoothstep(.02,.12,ch); // leave near-grays alone
      float turn = hue*180. + shift*45.*w;
      if(turn!=0.) c = (hi+lo)*.5 + (clamp(abs(mod((h+turn)/60.+vec3(0,4,2),6.)-3.)-1.,0.,1.)-.5)*ch;
      sat *= w; c = mix(vec3(luma(c)), c, sat>0. ? 1.+sat*1.5 : 1.+sat);
      c *= exp2(lum*smoothstep(.02,.3,ch));
    }
  }
  if(vibrance!=0.){ // strongest on dull colors, gentler on skin tones
    vec3 k = clamp(c,0.,1.); float hi = max(k.r,max(k.g,k.b)), lo = min(k.r,min(k.g,k.b)), dull = 1.-(hi-lo)/max(hi,.001);
    float skin = k.r>=k.g && k.g>=k.b ? 1.-.5*smoothstep(.1,.35,(k.g-k.b)/max(hi-lo,.001))*(1.-smoothstep(.75,1.,(k.g-k.b)/max(hi-lo,.001))) : 1.;
    c = mix(vec3(luma(k)), k, 1.+vibrance*dull*skin*(vibrance>0. ? 1.5 : 1.));
  }
  c = mix(vec3(luma(c)), c, saturation>0. ? 1.+saturation*1.5 : 1.+saturation);
  c = clamp((c-black)/max(white-black,.004),0.,1.);
  if(mid!=.5) c = pow(c, vec3(log(.5)/log(mid)));
  if(uCurve){ vec3 k = c*(1023./1024.)+.5/1024.; c = vec3(texture(uLut,vec2(k.r,.5)).r, texture(uLut,vec2(k.g,.5)).g, texture(uLut,vec2(k.b,.5)).b); }
  if(sepia>0.) c = mix(c, min(vec3(dot(c,vec3(.393,.769,.189)),dot(c,vec3(.349,.686,.168)),dot(c,vec3(.272,.534,.131))),1.), sepia);
  c = mix(c, c*.72+.16, fade);
  if(grain>0.){ uvec2 g = uvec2((px+uArea.xy)/max(1.,longSide/1800.)); c += (rnd(g)+rnd(g+9871u)-1.)*grain*.28; }
  if(vignette!=0.){ float d = smoothstep(.35,1.05,length((at-.5)*1.45)); c = vignette>0. ? c*(1.-d*vignette*.85) : mix(c,vec3(1),-d*vignette); }
  o = vec4(clamp(c,0.,1.)*t.a, t.a);
}`;

/** Have the graphics chip work in the picture's own colors. A change only takes effect once its drawing surface is made again, so that gets a new size too. */
function matchSpace(gl) { if (gl.drawingBufferColorSpace === space) return false; gl.unpackColorSpace = gl.drawingBufferColorSpace = space; const c = gl.canvas; c.width = c.width === 1 ? 2 : 1; return true; }
class Adjuster {
  constructor() {
    this.cv = document.createElement('canvas');
    const gl = this.gl = this.cv.getContext('webgl2', { premultipliedAlpha: true, antialias: false });
    if (!gl) throw new Error('This browser has WebGL turned off, so adjustments are unavailable.');
    this.main = this.program(MAIN); this.blur = this.program(BLUR);
    gl.bindVertexArray(gl.createVertexArray());
    this.cv.addEventListener('webglcontextlost', () => { this.lost = true; });
  }
  program(fs) {
    const gl = this.gl, p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    const loc = {}; return { p, u: n => (n in loc ? loc[n] : (loc[n] = gl.getUniformLocation(p, n))) };
  }
  texture() {
    const gl = this.gl, t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    return t;
  }
  /** Curves as a lookup texture: each channel's own curve first, then the RGB one. */
  curves(adj) {
    const gl = this.gl, key = [adj.curveR, adj.curveG, adj.curveB, adj.curve].join('|'); gl.activeTexture(gl.TEXTURE1); this.lut ??= this.texture(); gl.bindTexture(gl.TEXTURE_2D, this.lut);
    if (this.lutKey !== key) {
      const all = curveFn(adj.curve), own = [adj.curveR, adj.curveG, adj.curveB].map(curveFn), d = new Float32Array(4096).fill(1);
      for (let i = 0; i < 1024; i++) for (let c = 0; c < 3; c++) d[i * 4 + c] = all(own[c](i / 1023));
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, 1024, 1, 0, gl.RGBA, gl.FLOAT, d); this.lutKey = key;
    }
    gl.activeTexture(gl.TEXTURE0);
  }
  /** full: when src is only a piece of the picture, where it sits (x, y) and how big the picture is (w, h). Blur, grain and vignette then match the whole. */
  render(src, adj, full = { x: 0, y: 0, w: src.width, h: src.height }) {
    const gl = this.gl, w = src.width, h = src.height;
    if (matchSpace(gl)) this.src = null;
    if (this.src !== src || this.ver !== src._v) {
      if (this.tex) gl.deleteTexture(this.tex);
      this.tex = this.texture();
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
      this.src = src; this.ver = src._v;
    }
    let tex = this.tex; const temp = [];
    if (adj.blur > 0) {
      const { p, u } = this.blur; gl.useProgram(p);
      gl.uniform2f(u('uSize'), w, h); gl.uniform1f(u('uSigma'), blurSize(adj, Math.max(full.w, full.h)));
      for (const dir of [[1, 0], [0, 1]]) {
        const out = this.texture(), fb = gl.createFramebuffer();
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, out, 0);
        gl.viewport(0, 0, w, h); gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.uniform2f(u('uDir'), ...dir); gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.deleteFramebuffer(fb); temp.push(out); tex = out;
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
    const out = mk(w, h), ctx = cx(out), T = 4096; // tiles: browsers cap very large GL canvases
    const { p, u } = this.main, curved = Object.keys(ADJ_DEFAULT).some(k => isCurve(k) && adj[k]); gl.useProgram(p); if (curved) this.curves(adj); gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform2f(u('uSize'), full.w, full.h); gl.uniform4f(u('uArea'), full.x, full.y, w, h); gl.uniform1i(u('uTex'), 0); gl.uniform1i(u('uLut'), 1); gl.uniform1i(u('uCurve'), curved);
    for (const k of Object.keys(ADJ_DEFAULT)) if (k !== 'blur' && !isCurve(k)) gl.uniform1f(u(k), adj[k]);
    const mix = p => COLOR_RANGES.map((_, i) => adj[p + i]);
    gl.uniform1fv(u('mixH'), mix('mixH')); gl.uniform1fv(u('mixS'), mix('mixS')); gl.uniform1fv(u('mixL'), mix('mixL'));
    gl.uniform1i(u('uMix'), adj.hue !== 0 || [...mix('mixH'), ...mix('mixS'), ...mix('mixL')].some(v => v !== 0));
    for (let y = 0; y < h; y += T) for (let x = 0; x < w; x += T) {
      const tw = Math.min(T, w - x), th = Math.min(T, h - y);
      if (this.cv.width !== tw || this.cv.height !== th) { this.cv.width = tw; this.cv.height = th; }
      gl.viewport(0, 0, tw, th); gl.uniform2f(u('uOff'), x, y); gl.uniform1f(u('uTileH'), th);
      gl.drawArrays(gl.TRIANGLES, 0, 3); ctx.drawImage(this.cv, x, y);
    }
    temp.forEach(t => gl.deleteTexture(t));
    return out;
  }
  static get(which) { // one for full-size work, one for the histogram, so their cached textures don't fight
    this.pool ??= {};
    if (!this.pool[which] || this.pool[which].lost) this.pool[which] = new Adjuster();
    return this.pool[which];
  }
}
