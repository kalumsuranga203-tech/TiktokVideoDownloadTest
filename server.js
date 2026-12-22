import http from 'node:http';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {pathToFileURL} from 'node:url';

const html=readFileSync(new URL('./index.html',import.meta.url));
const hosts=['tikwm.com','tiktok.com','tiktokcdn.com','tiktokcdn-us.com','tiktokcdn-eu.com','tiktokv.com','tiktokv.us','byteoversea.com','ibytedtos.com'];
function safe(url,domains){
  return url.protocol==='https:' && !url.port && !url.username && !url.password &&
    domains.some(d=>url.hostname===d || url.hostname.endsWith('.'+d));
}
export function app(request=fetch){
  const tickets=new Map();
  let active=0,remaining=60,reset=Date.now()+60000;
  return http.createServer(async(req,res)=>{
    const stop=new AbortController();
    res.on('close',()=>stop.abort());
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('X-Frame-Options','DENY');
    function end(code,body=''){
      res.statusCode=code;
      res.end(body);
    }
    if(req.method==='GET' && req.url==='/'){
      res.setHeader('Content-Type','text/html; charset=utf-8');
      return end(200,html);
    }
    if(req.url==='/health')return end(200,'ok');
    if(req.headers['sec-fetch-site']==='cross-site')return end(403);
    const now=Date.now();
    if(now>=reset){remaining=60;reset=now+60000}
    for(const [key,value] of tickets)if(value.until<=now)tickets.delete(key);
    if(active>=12)return end(429);
    active++;
    try{
      if(req.method==='POST' && req.url==='/preview'){
        if(remaining--<=0)return end(429);
        if(req.headers['content-type']!=='application/json')return end(415);
        let body='';
        for await(const chunk of req){body+=chunk;if(body.length>2048)return end(413)}
        let post;
        try{post=new URL(JSON.parse(body).url)}catch{return end(400)}
        if(!safe(post,['tiktok.com'])||post.pathname==='/')return end(400);
        const api=new URL('https://www.tikwm.com/api/');
        api.search=new URLSearchParams({url:post.origin+post.pathname,hd:'1'});
        const result=await request(api,{redirect:'error',signal:AbortSignal.any([stop.signal,AbortSignal.timeout(30000)])});
        if(!result.ok)return end(502);
        const {code,data}=await result.json();
        if(Number(code)!==0||!data||data.images?.length||!/^\d{8,24}$/.test(data.id)||!(data.hdplay||data.play))return end(422);
        const media=new URL(data.hdplay||data.play,api);
        if(!safe(media,hosts))return end(502);
        const key='/download/'+randomUUID();
        tickets.set(key,{media,id:data.id,until:Date.now()+300000});
        res.setHeader('Content-Type','application/json');
        return end(200,JSON.stringify({download:key,hd:!!data.hdplay,cover:data.cover,origin_cover:data.origin_cover,ai_dynamic_cover:data.ai_dynamic_cover,author:{unique_id:data.author?.unique_id}}));
      }
      const ticket=tickets.get(req.url);
      if(req.method!=='GET'||!ticket)return end(404);
      const timeout=setTimeout(()=>stop.abort(),30000);
      let source;
      try{
        source=await request(ticket.media,{redirect:'error',signal:stop.signal,headers:{'Accept-Encoding':'identity'}});
      }finally{clearTimeout(timeout)}
      if(source.status!==200||!source.body||! /^(video\/mp4|application\/octet-stream)(;|$)/i.test(source.headers.get('content-type'))){
        stop.abort();return end(502);
      }
      const length=source.headers.get('content-length');
      if(length&&/^\d+$/.test(length)&&!source.headers.has('content-encoding'))res.setHeader('Content-Length',length);
      res.setHeader('Content-Type','video/mp4');
      res.setHeader('Content-Disposition','attachment; filename="TikTok-'+ticket.id+'.mp4"');
      res.flushHeaders();
      await pipeline(Readable.fromWeb(source.body),res);
    }catch{
      if(res.headersSent)res.destroy();else end(502);
    }finally{active--}
  });
}
if(import.meta.url===pathToFileURL(process.argv[1]).href){
  app().listen(Number(process.env.PORT||3000),process.env.RENDER?'0.0.0.0':'127.0.0.1',()=>console.log('TRY SNAP listening on port '+(process.env.PORT||3000)));
}
