// Adapted from NVlabs/nanolize nano-code2video assets/capture.cjs (Apache-2.0),
// commit 2b8b148. Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES.
// Modified 2026-12-28 for AI-E: W/H/FPS/DUR from env, PATH walk instead of
// Unix which, AIE_FFMPEG_PATH / AIE_BROWSER_PATH / PLAYWRIGHT_BROWSERS_PATH,
// loopback-only server, no hardcoded scratch directory.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http')
const {spawn}=require('node:child_process'),{once}=require('node:events')
const {chromium}=require('playwright-core')
const W=Number(process.env.C2V_W||1920),H=Number(process.env.C2V_H||1080),FPS=Number(process.env.C2V_FPS||60),DUR=Number(process.env.C2V_DUR||24),N=Math.round(FPS*DUR)
const out=process.argv[2],ts=process.argv.slice(3).map(Number),pre=ts.length>0
const rw=pre?W>>1:W,rh=pre?H>>1:H,td=path.dirname(require.resolve('three')),jsm=path.join(td,'../examples/jsm')
const map={'/three.js':path.join(td,'three.module.js'),'/three.core.js':path.join(td,'three.core.js'),'/scene.js':path.join(__dirname,'scene.js')}
const html='<!doctype html><script type="importmap">{"imports":{"three":"/three.js","three/addons/":"/addons/"}}</script><script type=module src=/scene.js></script>'
const ffmpegBin=(()=>{const explicit=process.env.AIE_FFMPEG_PATH;if(explicit)return explicit;return process.platform==='win32'?'ffmpeg.exe':'ffmpeg'})()
const ff=spawn(ffmpegBin,['-v','error','-y','-f','rawvideo','-pix_fmt','rgba','-s',`${rw}x${rh}`,'-r',String(FPS),'-i','pipe:0',
 '-vf','vflip,scale=out_color_matrix=bt709:out_range=tv','-an','-threads','6',
 ...(pre?['-q:v','2',path.join(out,'f%02d.jpg')]:['-c:v','libx264','-pix_fmt','yuv420p','-preset','fast','-crf','15','-color_primaries','bt709','-colorspace','bt709','-color_trc','bt709','-movflags','+faststart',out])],{stdio:['pipe','inherit','inherit']})
ff.stdin.on('error',e=>{console.error(e);bad=true;browser?.close()})
const ffDone=once(ff,'close').then(([c])=>{if(c){process.exitCode=1;bad=true;browser?.close();console.error('ffmpeg '+c)}})
let got=0,bad=false,browser,t0=Date.now(),total=pre?ts.length:N
const srv=http.createServer((req,res)=>{
 if(req.url==='/f'&&req.method==='POST'){
  let n=0;req.on('data',c=>{n+=c.length});req.pipe(ff.stdin,{end:false})
  req.on('end',()=>{if(n!==rw*rh*4){bad=true;res.statusCode=400}else if(++got%180===0||got===total)console.error(`frame ${got}/${total} (${((Date.now()-t0)/1e3).toFixed(1)}s)`);res.end()})
 }else if(map[req.url]||req.url.startsWith('/addons/')){
  res.setHeader('Content-Type','text/javascript');fs.createReadStream(map[req.url]||path.join(jsm,req.url.slice(8))).pipe(res)
 }else if(req.url==='/'){res.setHeader('Content-Type','text/html');res.end(html)}else res.writeHead(204).end()
})
const findOnPath=(names)=>{
 const pathEnv=process.env.PATH||process.env.Path||''
 const exts=process.platform==='win32'?(process.env.PATHEXT||'.EXE;.CMD;.BAT;.COM').split(';'):['']
 for(const dir of pathEnv.split(path.delimiter)){
  if(!dir)continue
  for(const name of names){
   for(const ext of exts){
    const candidate=path.join(dir,name.toLowerCase().endsWith(ext.toLowerCase())||!ext?name:name+ext)
    try{if(fs.existsSync(candidate)&&fs.statSync(candidate).isFile())return candidate}catch{}
   }
  }
 }
 return undefined
}
const findBrowser=()=>{
 const explicit=process.env.AIE_BROWSER_PATH
 if(explicit)return explicit
 return findOnPath(['chromium','google-chrome','msedge','chrome','chromium.exe','chrome.exe','msedge.exe'])
}
const angle=process.env.AIE_ANGLE||'vulkan'
;(async()=>{
 srv.listen(0,'127.0.0.1');await once(srv,'listening')
 const exe=findBrowser()
 browser=await chromium.launch({...(exe?{executablePath:exe}:{}),headless:true,args:[
  '--headless=new','--js-flags=--expose-gc','--no-sandbox','--disable-gpu-sandbox','--disable-dev-shm-usage','--ignore-gpu-blocklist','--disable-gpu-watchdog',`--use-angle=${angle}`,'--enable-features=Vulkan','--disable-background-timer-throttling','--disable-renderer-backgrounding']})
 const page=await browser.newPage({viewport:{width:rw,height:rh}})
 page.on('pageerror',e=>{console.error(e);bad=true;browser.close()})
 page.on('console',m=>{if(m.type()==='error'){console.error(m.text());bad=true;browser.close()}})
 await page.goto('http://127.0.0.1:'+srv.address().port)
 await page.waitForFunction(()=>typeof window.initFilm==='function',null,{timeout:60000})
 const list=pre?ts:Array.from({length:N},(_,i)=>i/FPS)
 await page.evaluate(async([w,h,frames])=>{
  const {draw,gl}=await window.initFilm(w,h),bufs=[new Uint8Array(w*h*4),new Uint8Array(w*h*4)]
  let req=Promise.resolve()
  for(let i=0;i<frames.length;i++){
   draw(frames[i]);const b=bufs[i&1];gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,b)
   if(gl.isContextLost()||gl.getError())throw Error('WebGL err '+i)
   await req;req=fetch('/f',{method:'POST',body:new Blob([b])}).then(r=>{if(!r.ok)throw Error('pipe '+r.status)})
   if((i&15)===15)gc()
  }
  await req
 },[rw,rh,list])
 if(bad||got!==list.length)throw Error(`failed: ${got}/${list.length} frames, error above`)
})().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{ff.stdin.end();await Promise.allSettled([ffDone,browser?.close()]);srv.close()})
