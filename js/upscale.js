// Enlarging that follows edges, so they stay crisp instead of going blurry or jagged.
// It can't recover detail that was never in the photo.

const ENLARGE = `#version 300 es
precision highp float; precision highp int;
uniform sampler2D uTex; uniform vec2 uSrc, uDst, uOff; uniform float uTileH; out vec4 o;
const float PI = 3.14159265;
float kernel(float r){ if(r<.0001) return 1.; if(r>=2.) return 0.; float a = PI*r; return sin(a)/a*sin(a*.5)/(a*.5); }
void main(){
  vec2 p = (vec2(gl_FragCoord.x, uTileH-gl_FragCoord.y)+uOff)/uDst*uSrc-.5, f = fract(p);
  ivec2 b = ivec2(floor(p)), top = ivec2(uSrc)-1; vec4 s[36]; float l[36];
  for(int y=0;y<6;y++) for(int x=0;x<6;x++){ vec4 c = texelFetch(uTex, clamp(b+ivec2(x-2,y-2), ivec2(0), top), 0); s[y*6+x] = c; l[y*6+x] = dot(c.rgb, vec3(.299,.587,.114))+c.a*.5; }
  // Which way does the edge run here, and how definite is it?
  float xx=0., yy=0., xy=0.;
  for(int y=1;y<5;y++) for(int x=1;x<5;x++){
    int i=y*6+x; float gx=l[i+1]-l[i-1], gy=l[i+6]-l[i-6]; vec2 d=vec2(x-2,y-2)-f; float w=exp(-dot(d,d)*.6); xx+=gx*gx*w; yy+=gy*gy*w; xy+=gx*gy*w;
  }
  float e = xx+yy, k = sqrt((xx-yy)*(xx-yy)+4.*xy*xy)/(e+.0002); k *= k*smoothstep(.0004,.006,e);
  float a = .5*atan(2.*xy, xx-yy+1e-9); vec2 n = vec2(cos(a),sin(a)); // n points across the edge
  vec4 sum=vec4(0); float tot=0.;
  for(int y=0;y<6;y++) for(int x=0;x<6;x++){
    vec2 d = vec2(x-2,y-2)-f; float r = length(vec2(dot(d,n), dot(d,vec2(-n.y,n.x))/(1.+.45*k))); float w = kernel(r); sum += s[y*6+x]*w; tot += w;
  }
  vec4 c = sum/tot, lo = min(min(s[14],s[15]),min(s[20],s[21])), hi = max(max(s[14],s[15]),max(s[20],s[21])), m = (hi-lo)*.12; // limit halos
  c = clamp(clamp(c, lo-m, hi+m), 0., 1.); o = vec4(min(c.rgb, c.a), c.a);
}`;
const CRISP = `#version 300 es
precision highp float;
uniform sampler2D uTex; uniform vec2 uDst, uOff; uniform float uTileH, uStep, uAmount; out vec4 o;
void main(){
  vec2 uv = (vec2(gl_FragCoord.x, uTileH-gl_FragCoord.y)+uOff)/uDst, e = uStep/uDst; vec4 c = texture(uTex,uv), lo = c, hi = c, sum = c*2.; float tot = 2.;
  for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++) if(x!=0||y!=0){ vec4 t = texture(uTex, uv+vec2(x,y)*e); float w = x==0||y==0 ? 1.5 : 1.; lo=min(lo,t); hi=max(hi,t); sum+=t*w; tot+=w; }
  vec4 s = c+(c-sum/tot)*uAmount, m = (hi-lo)*.04; // sharpen (opacity too, or cutouts get dark rims), but never far past the colors nearby
  s = clamp(clamp(s, lo-m, hi+m), 0., 1.); o = vec4(min(s.rgb, s.a), s.a);
}`;

class Enlarger {
  constructor() {
    this.cv = document.createElement('canvas'); const gl = this.gl = this.cv.getContext('webgl2', { premultipliedAlpha: true, antialias: false });
    if (!gl) throw new Error('This browser has WebGL turned off, so upscaling is unavailable.');
    const make = Adjuster.prototype.program.bind(this); this.enlarge = make(ENLARGE); this.crisp = make(CRISP); gl.bindVertexArray(gl.createVertexArray());
    this.cv.addEventListener('webglcontextlost', () => { this.lost = true; });
  }
  pass({ p, u }, src, w, h, set) {
    const gl = this.gl, out = mk(w, h), g = cx(out), T = 2048, tex = Adjuster.prototype.texture.call(this); matchSpace(gl);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
    gl.useProgram(p); set(gl, u); gl.uniform2f(u('uDst'), w, h);
    for (let y = 0; y < h; y += T) for (let x = 0; x < w; x += T) {
      const tw = Math.min(T, w - x), th = Math.min(T, h - y); if (this.cv.width !== tw || this.cv.height !== th) { this.cv.width = tw; this.cv.height = th; }
      gl.viewport(0, 0, tw, th); gl.uniform2f(u('uOff'), x, y); gl.uniform1f(u('uTileH'), th); gl.drawArrays(gl.TRIANGLES, 0, 3); g.drawImage(this.cv, x, y);
    }
    gl.deleteTexture(tex); if (gl.getError() || gl.isContextLost()) { this.lost = true; throw new Error('Your graphics chip ran out of room for that size. Try a smaller one.'); }
    return out;
  }
}
/** Return a larger copy of a canvas. crisp runs from 0 (soft) to 1 (sharpest); big enlargements get less, or textures look painted. */
function enlarge(src, w, h, crisp = .5) {
  if (!enlarge.gpu || enlarge.gpu.lost) enlarge.gpu = new Enlarger();
  const g = enlarge.gpu, scale = Math.max(w / src.width, h / src.height), amount = crisp * Math.min(1, 2 / scale);
  const c = g.pass(g.enlarge, src, w, h, (gl, u) => gl.uniform2f(u('uSrc'), src.width, src.height));
  return amount <= 0 ? c : g.pass(g.crisp, c, w, h, (gl, u) => { gl.uniform1f(u('uStep'), Math.max(1, scale * .55)); gl.uniform1f(u('uAmount'), amount * 2); });
}
const isLarger = (c, w, h) => w >= c.width && h >= c.height && w * h > c.width * c.height;
