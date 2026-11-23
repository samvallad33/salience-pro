// WebGL2 backend for the ORIGINAL Engram Field. Geometry, uniforms, memories,
// salience, gold swells and flights remain owned by MindEngine.
import * as S from './shaders';
function body(source:string,name:string){const start=source.indexOf(`fn ${name}(`);if(start<0)throw new Error(`Missing shader ${name}`);const brace=source.indexOf('{',start);let depth=1,end=brace+1;for(;depth&&end<source.length;end++){if(source[end]==='{')depth++;if(source[end]==='}')depth--;}return source.slice(brace+1,end-1);}
function glsl(source:string,hints:Record<string,string>={}){
 const vector:Record<string,string>={p3:'vec3',px:'vec2',lp:'vec2',col:'vec3',q:'vec2',tint:'vec3',warm:'vec3',base:'vec3',star:'vec3',orb:'vec3',n:'vec3',l:'vec3',uv:'vec2',ts:'vec2',corr:'vec2',heartUv:'vec2',warp:'vec2',neb:'vec3',out:'vec3',hdr:'vec3',bloom:'vec3',pa:'vec2',ba:'vec2',hp:'vec2',frost:'vec3',g:'vec3',p:'vec2',i:'vec2',f:'vec2',u:'vec2',k:'int',heart:'vec2',...hints};
 return source.replace(/\/\/[^\n]*/g,'').replace(/\b(?:let|var)\s+(\w+)(?:\s*:\s*(\w+))?\s*=\s*([^;]+);/g,(_,name,type,value)=>{
  const constructor=/^(vec[234]f)\(/.exec(value.trim())?.[1];
  return `${type??constructor??vector[name]??'float'} ${name} = ${value};`;
 }).replace(/\bvar\s+(\w+)\s*:\s*(\w+)\s*;/g,'$2 $1;')
 .replace(/\bvec([234])f\b/g,'vec$1').replace(/\bf32\b/g,'float').replace(/\bu32\b/g,'int').replace(/\b(\d+)u\b/g,'$1')
 .replace(/U\.v/g,'uni').replace(/atan2\(/g,'atan(')
 .replace(/textureSampleLevel\((\w+),\s*smp,\s*(\w+),\s*0\.0\)/g,'texture($1,vec2($2.x,1.0-$2.y))')
 .replace(/\bi\.uv\b/g,'uv').replace(/\bi\.q\b/g,'vQ').replace(/\bi\.col\b/g,'vColor')
 .replace(/\bout\b/g,'resultColor');
}
const pre='#version 300 es\nprecision highp float;precision highp int;uniform vec4 uni[26];\n';
const quad='vec2 quad(int i){const vec2 q[6]=vec2[6](vec2(-1,-1),vec2(1,-1),vec2(1,1),vec2(-1,-1),vec2(1,1),vec2(-1,1));return q[i];}\n';
const common=pre+'vec2 toNdc(vec2 px){return vec2(px.x/uni[0].x*2.-1.,1.-px.y/uni[0].y*2.);}\nvec3 tone(float k){'+glsl(body(S.CELLS,'tone'))+'}\nfloat hash21(vec2 p){'+glsl(body(S.CELLS,'hash21'))+'}\n';
const full=pre+'out vec2 uv;void main(){vec2 p=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2))*2.-1.;gl_Position=vec4(p,0,1);uv=vec2(p.x*.5+.5,.5-p.y*.5); }';
const data='layout(location=0)in vec4 aData;layout(location=1)in vec4 bData;layout(location=2)in vec4 cData;';
const cellBody=body(S.CELLS,'vs').replace('let c = cells[ii];','Cell c=Cell(aData,bData,cData);').replace('var o: VO;','').replace(/o\.pos/g,'gl_Position').replace(/o\.q/g,'vQ').replace(/o\.col/g,'vColor').replace('return o;','').replace(/\bvi\b/g,'gl_VertexID');
const cellsVS=common+quad+data+'struct Cell{vec4 a;vec4 b;vec4 c;};out vec2 vQ;out vec3 vColor;void main(){'+glsl(cellBody,{f:'float',u:'float',i:'float',n:'float',l:'float',g:'float'})+'}';
const cellsFS=pre+'in vec2 vQ;in vec3 vColor;out vec4 fragColor;void main(){'+glsl(body(S.CELLS,'fs')).replace(/return vec4\(([^;]+)\);/g,'fragColor=vec4($1);')+'}';
const orbBody=body(S.ORBS,'vs').replace('let o = orbs[ii];','Orb o=Orb(aData,bData,cData);').replace('var v: VO;','vA=aData;vB=bData;vC=cData;').replace('v.i = ii;','').replace(/v\.pos/g,'gl_Position').replace(/v\.q/g,'vQ').replace(/return v;/g,'return;').replace(/\bii\b/g,'gl_InstanceID').replace(/\bvi\b/g,'gl_VertexID');
const orbsVS=common+quad+data+'struct Orb{vec4 a;vec4 b;vec4 c;};out vec2 vQ;flat out vec4 vA;flat out vec4 vB;flat out vec4 vC;const float EXTENT=3.6;void main(){'+glsl(orbBody)+'}';
const orbsFS=common+'struct Orb{vec4 a;vec4 b;vec4 c;};in vec2 vQ;flat in vec4 vA;flat in vec4 vB;flat in vec4 vC;out vec4 fragColor;void main(){'+glsl(body(S.ORBS,'fs').replace('let o = orbs[i.i];','Orb o=Orb(vA,vB,vC);'),{f:'float'}).replace(/return vec4\(([^;]+)\);/g,'fragColor=vec4($1);')+'}';
const post=(code:string)=>pre+'uniform sampler2D src;in vec2 uv;out vec4 fragColor;vec3 tap(vec2 uv){return texture(src,vec2(uv.x,1.-uv.y)).rgb;}void main(){'+glsl(body(code,'fs').replace('let ts = 1.0 / vec2f(textureDimensions(src));','let ts = 1.0 / vec2f(textureSize(src,0));'),Object.fromEntries('abcdefghijklmnop'.split('').map(n=>[n,'vec3']))).replace(/return vec4\(([^;]+)\);/g,'fragColor=vec4($1);')+'}';
const compositeGlBody=body(S.COMPOSITE,'fs')
 .replace('let uvY: vec2f = clamp(sampleUv + caDir * caMag * 0.55, vec2f(0.001), vec2f(0.999));','')
 .replace('let uvC: vec2f = clamp(sampleUv - caDir * caMag * 0.55, vec2f(0.001), vec2f(0.999));','')
 .replace('let bY: vec3f = textureSampleLevel(bloomT, smp, uvY, 0.0).rgb;','')
 .replace('let bCy: vec3f = textureSampleLevel(bloomT, smp, uvC, 0.0).rgb;','')
 .replace('let bloom = vec3f(bR.r * 0.62 + bY.r * 0.38, bY.g * 0.30 + bC.g * 0.40 + bCy.g * 0.30, bCy.b * 0.38 + bB.b * 0.62);','let bloom = vec3f(bR.r, bC.g, bB.b);');
const turbGlBody=body(S.COMPOSITE,'turb').replace('k < 8','k < 4');
const kerrWarpGl=glsl(body(S.COMPOSITE,'kerrWarpUv'),{bhUv:'vec2',corr:'vec2',uv:'vec2',rel:'vec2',dir:'vec2',tang:'vec2',shiftMetric:'vec2',warped:'vec2'});
const kerrRadGl=glsl(body(S.COMPOSITE,'kerrPhotonRadiance'),{bhUv:'vec2',corr:'vec2',uv:'vec2',rel:'vec2',tang:'vec2',blueSide:'vec3',redSide:'vec3',baseTone:'vec3'});
const composite=common+'uniform sampler2D hdrT;uniform sampler2D bloomT;uniform sampler2D physarumT;in vec2 uv;out vec4 fragColor;vec4 kerrWarpUv(vec2 uv,vec2 bhUv,vec2 corr,float rsUv,float spinA,float mass,float reduced){'+kerrWarpGl+'}vec3 kerrPhotonRadiance(vec2 uv,vec2 bhUv,vec2 corr,float rsUv,float spinA,float mass,float ringFactor,float tm){'+kerrRadGl+'}float vnoise(vec2 p){'+glsl(body(S.COMPOSITE,'vnoise'))+'}float fbm(vec2 p0){'+glsl(body(S.COMPOSITE,'fbm'),{a:'float',s:'float'})+'}float turb(vec2 p0,float tm){'+glsl(turbGlBody,{freq:'float',acc:'float',rx:'float',ry:'float'})+'}vec3 aces(vec3 x){'+glsl(body(S.COMPOSITE,'aces'))+'}void main(){'+glsl(compositeGlBody,{n:'float',n2:'float',g:'vec3',star:'float',f:'float',u:'float',l:'float',i:'float',res:'vec2',ab:'vec4',hd:'vec4',px:'float',bhUv:'vec2',kerrRes:'vec4',kerrGlow:'vec3',phys:'vec3',edrHeadroom:'vec3'}).replace(/return vec4\(([^;]+)\);/g,'fragColor=vec4($1);')+'}';
export const WEBGL_SHADER_SOURCES={cellsVS,cellsFS,orbsVS,orbsFS,composite};
type Target={texture:WebGLTexture;framebuffer:WebGLFramebuffer;w:number;h:number};
export class WebGLField{
 private gl:WebGL2RenderingContext;
 private hdrFloat=false;
 readonly halfFloatBlend:boolean;
 private programs:Record<string,WebGLProgram>={};
 private cells:WebGLVertexArrayObject;private orbs:WebGLVertexArrayObject;private orbBuffer:WebGLBuffer;
 private hdr!:Target;private mips:Target[]=[];private w=0;private h=0;private emptyTex:WebGLTexture;
 constructor(private canvas:HTMLCanvasElement,seeds:Float32Array,existingGl?:WebGL2RenderingContext){
  const g=existingGl??canvas.getContext('webgl2',{alpha:true,premultipliedAlpha:true,antialias:false,powerPreference:'high-performance'});if(!g)throw new Error('WebGL2 is unavailable');this.gl=g;
  const extHalf=!!g.getExtension('EXT_color_buffer_half_float');
  const extFull=!!g.getExtension('EXT_color_buffer_float');
  const extLin=!!g.getExtension('OES_texture_half_float_linear');
  const extBlend=!!g.getExtension('EXT_float_blend');
  this.hdrFloat=(extHalf||extFull)&&extLin&&extBlend;
  this.halfFloatBlend=this.hdrFloat;
  this.emptyTex=g.createTexture()!;g.bindTexture(g.TEXTURE_2D,this.emptyTex);g.texImage2D(g.TEXTURE_2D,0,g.RGBA8,1,1,0,g.RGBA,g.UNSIGNED_BYTE,new Uint8Array([0,0,0,0]));
  for(const [name,vs,fs] of [['cells',cellsVS,cellsFS],['orbs',orbsVS,orbsFS],['down',full,post(S.BLOOM_DOWN)],['up',full,post(S.BLOOM_UP)],['composite',full,composite]])this.programs[name]=this.program(vs,fs);
  [this.cells]=this.vertices(seeds,g.STATIC_DRAW);[this.orbs,this.orbBuffer]=this.vertices(new Float32Array(200*12),g.DYNAMIC_DRAW);
 }
 private program(vs:string,fs:string){const g=this.gl;const shader=(type:number,code:string)=>{const s=g.createShader(type)!;g.shaderSource(s,code);g.compileShader(s);if(!g.getShaderParameter(s,g.COMPILE_STATUS))throw new Error(g.getShaderInfoLog(s)??'Shader did not compile');return s;};const p=g.createProgram()!,v=shader(g.VERTEX_SHADER,vs),f=shader(g.FRAGMENT_SHADER,fs);g.attachShader(p,v);g.attachShader(p,f);g.linkProgram(p);g.deleteShader(v);g.deleteShader(f);if(!g.getProgramParameter(p,g.LINK_STATUS))throw new Error(g.getProgramInfoLog(p)??'Shader did not link');return p;}
 private vertices(data:Float32Array,usage:number):[WebGLVertexArrayObject,WebGLBuffer]{const g=this.gl,v=g.createVertexArray()!,b=g.createBuffer()!;g.bindVertexArray(v);g.bindBuffer(g.ARRAY_BUFFER,b);g.bufferData(g.ARRAY_BUFFER,data,usage);for(let i=0;i<3;i++){g.enableVertexAttribArray(i);g.vertexAttribPointer(i,4,g.FLOAT,false,48,i*16);g.vertexAttribDivisor(i,1);}g.bindVertexArray(null);return[v,b];}
 private target(w:number,h:number):Target{const g=this.gl,texture=g.createTexture()!,framebuffer=g.createFramebuffer()!;g.bindTexture(g.TEXTURE_2D,texture);g.texImage2D(g.TEXTURE_2D,0,this.hdrFloat?g.RGBA16F:g.RGBA8,w,h,0,g.RGBA,this.hdrFloat?g.HALF_FLOAT:g.UNSIGNED_BYTE,null);g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MIN_FILTER,g.LINEAR);g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MAG_FILTER,g.LINEAR);g.texParameteri(g.TEXTURE_2D,g.TEXTURE_WRAP_S,g.CLAMP_TO_EDGE);g.texParameteri(g.TEXTURE_2D,g.TEXTURE_WRAP_T,g.CLAMP_TO_EDGE);g.bindFramebuffer(g.FRAMEBUFFER,framebuffer);g.framebufferTexture2D(g.FRAMEBUFFER,g.COLOR_ATTACHMENT0,g.TEXTURE_2D,texture,0);if(g.checkFramebufferStatus(g.FRAMEBUFFER)!==g.FRAMEBUFFER_COMPLETE)throw new Error('Render target is unavailable');return{texture,framebuffer,w,h};}
 resize(w:number,h:number){if(this.w===w&&this.h===h)return;const g=this.gl;for(const t of [this.hdr,...this.mips])if(t){g.deleteTexture(t.texture);g.deleteFramebuffer(t.framebuffer);}this.w=w;this.h=h;this.canvas.width=w;this.canvas.height=h;this.hdr=this.target(w,h);this.mips=[];for(let i=0;i<5;i++){w=Math.max(1,w>>1);h=Math.max(1,h>>1);this.mips.push(this.target(w,h));}}
 private use(name:string,u:Float32Array,target:Target|null){const g=this.gl,p=this.programs[name];g.useProgram(p);g.uniform4fv(g.getUniformLocation(p,'uni[0]'),u);g.bindFramebuffer(g.FRAMEBUFFER,target?.framebuffer??null);g.viewport(0,0,target?.w??this.w,target?.h??this.h);return p;}
 private texture(p:WebGLProgram,name:string,t:Target,slot=0){const g=this.gl;g.activeTexture(g.TEXTURE0+slot);g.bindTexture(g.TEXTURE_2D,t.texture);g.uniform1i(g.getUniformLocation(p,name),slot);}
 draw(u:Float32Array,orbs:Float32Array,count:number,cells:number,physarumTex?:WebGLTexture|null,drawExtraHdr?:()=>void){
  const g=this.gl;this.resize(u[0],u[1]);g.bindFramebuffer(g.FRAMEBUFFER,this.hdr.framebuffer);g.clearColor(0,0,0,1);g.clear(g.COLOR_BUFFER_BIT);g.enable(g.BLEND);g.blendFunc(g.ONE,g.ONE);
  // Fresh target, so the original gain uses full light rather than a trail attenuation.
  const gain=u[26];u[26]=this.hdrFloat?1:.45;
  this.use('cells',u,this.hdr);g.bindVertexArray(this.cells);g.drawArraysInstanced(g.TRIANGLES,0,6,cells);
  if(drawExtraHdr)drawExtraHdr();
  if(count){this.use('orbs',u,this.hdr);g.bindVertexArray(this.orbs);g.bindBuffer(g.ARRAY_BUFFER,this.orbBuffer);g.bufferSubData(g.ARRAY_BUFFER,0,orbs);g.drawArraysInstanced(g.TRIANGLES,0,6,count);}
  g.bindVertexArray(null);g.disable(g.BLEND);
  for(let i=0;i<5;i++){const p=this.use('down',u,this.mips[i]);this.texture(p,'src',i?this.mips[i-1]:this.hdr);g.drawArrays(g.TRIANGLES,0,3);}
  g.enable(g.BLEND);g.blendFunc(g.ONE,g.ONE);for(let i=4;i>0;i--){const p=this.use('up',u,this.mips[i-1]);this.texture(p,'src',this.mips[i]);g.drawArrays(g.TRIANGLES,0,3);}g.disable(g.BLEND);
  const p=this.use('composite',u,null);this.texture(p,'hdrT',this.hdr);this.texture(p,'bloomT',this.mips[0],1);
  g.activeTexture(g.TEXTURE2);g.bindTexture(g.TEXTURE_2D,physarumTex??this.emptyTex);g.uniform1i(g.getUniformLocation(p,'physarumT'),2);
  g.drawArrays(g.TRIANGLES,0,3);u[26]=gain;
 }
 destroy(){const g=this.gl;for(const p of Object.values(this.programs))g.deleteProgram(p);for(const t of [this.hdr,...this.mips])if(t){g.deleteTexture(t.texture);g.deleteFramebuffer(t.framebuffer);}g.deleteTexture(this.emptyTex);g.deleteVertexArray(this.cells);g.deleteVertexArray(this.orbs);g.deleteBuffer(this.orbBuffer);}
}


