import test from 'node:test';
import assert from 'node:assert/strict';
import {app} from './server.js';

test('preview restricts URLs and streams only the authorized HD file',async t=>{
  const bytes=Buffer.from('0000ftypmp42');
  const hd='https://cdn.tiktokcdn.com/hd.mp4';
  let calls=0;
  const server=app(async url=>{
    calls++;
    if(url.hostname==='www.tikwm.com'){
      assert.equal(url.searchParams.get('hd'),'1');
      return Response.json({code:0,data:{id:'123456789',hdplay:hd,play:'https://cdn.tiktokcdn.com/sd.mp4'}});
    }
    assert.equal(url.href,hd);
    return new Response(bytes,{headers:{'Content-Type':'video/mp4','Content-Length':String(bytes.length)}});
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  t.after(()=>server.close());
  const origin='http://127.0.0.1:'+server.address().port;
  const preview=url=>fetch(origin+'/preview',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({url})});
  assert.equal((await preview('https://tiktok.com.example.net/a')).status,400);
  assert.equal((await fetch(origin+'/download/fake')).status,404);
  assert.equal(calls,0);
  const info=await (await preview('https://www.tiktok.com/@test/video/123456789')).json();
  assert.equal(calls,1);
  assert.equal(info.hd,true);
  assert.equal(info.hdplay,undefined);
  const video=await fetch(origin+info.download);
  assert.equal(video.headers.get('content-disposition'),'attachment; filename="TikTok-123456789.mp4"');
  assert.equal(video.headers.get('content-length'),String(bytes.length));
  assert.deepEqual(Buffer.from(await video.arrayBuffer()),bytes);
});
