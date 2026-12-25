
/* ===== Worker：流式生成补丁 + 流式还原，文件不整份进内存 ===== */
var WASM_B64='__WASM_B64__';

/* 增量 SHA-1（Worker 内流式计算，避免整份文件进内存）*/
function SHA1(){
  this.h=[0x67452301,0xefcdab89,0x98badcfe,0x10325476,0xc3d2e1f0];
  this.buf=new Uint8Array(64);this.bufLen=0;this.lenLow=0;this.lenHigh=0;this.fin=false;this.w=new Int32Array(80);
}
SHA1.prototype.block=function(b,off){
  var w=this.w,i;
  for(i=0;i<16;i++)w[i]=(b[off+i*4]<<24)|(b[off+i*4+1]<<16)|(b[off+i*4+2]<<8)|b[off+i*4+3];
  for(i=16;i<80;i++)w[i]=this._rot(w[i-3]^w[i-8]^w[i-14]^w[i-16],1);
  var a=this.h[0],bb=this.h[1],c=this.h[2],d=this.h[3],e=this.h[4],t,f,k;
  for(i=0;i<80;i++){
    if(i<20){f=(bb&c)|((~bb)&d);k=0x5a827999;}
    else if(i<40){f=bb^c^d;k=0x6ed9eba1;}
    else if(i<60){f=(bb&c)|(bb&d)|(c&d);k=0x8f1bbcdc;}
    else{f=bb^c^d;k=0xca62c1d6;}
    t=(this._rot(a,5)+f+e+k+w[i])|0;
    e=d;d=c;c=this._rot(bb,30);bb=a;a=t;
  }
  this.h[0]=(this.h[0]+a)|0;this.h[1]=(this.h[1]+bb)|0;this.h[2]=(this.h[2]+c)|0;
  this.h[3]=(this.h[3]+d)|0;this.h[4]=(this.h[4]+e)|0;
};
SHA1.prototype._rot=function(x,n){return ((x<<n)|(x>>>(32-n)))|0;};
SHA1.prototype.update=function(data){
  var off=0,n=data.length;
  this.lenLow=(this.lenLow+n)>>>0;if(this.lenLow<n>>>0)this.lenHigh=(this.lenHigh+1)>>>0;
  if(this.bufLen){
    var take=Math.min(n,64-this.bufLen);
    this.buf.set(data.subarray(off,off+take),this.bufLen);
    this.bufLen+=take;off+=take;n-=take;
    if(this.bufLen===64){this.block(this.buf,0);this.bufLen=0;}
  }
  while(n>=64){
    this.block(data,off);
    off+=64;n-=64;
  }
  if(n){this.buf.set(data.subarray(off,off+n),0);this.bufLen=n;}
  return this;
};
SHA1.prototype.digest=function(){
  if(this.fin)return this.hex;
  var bitLow=(this.lenLow<<3)>>>0;
  var bitHigh=((this.lenHigh<<3)|(this.lenLow>>>29))>>>0;
  /* 正确补零：剩 56 字节以上要跨一块，长度字段永远在最后 8 字节。
     旧实现用 63-bufLen 少补了 64 字节，56~63 字节余数时哈希全错。 */
  var bl=this.bufLen;
  var tail=new Uint8Array(bl<56?64:128);
  tail.set(this.buf.subarray(0,bl));
  tail[bl]=0x80;
  var p=tail.length-8;
  tail[p++]=(bitHigh>>>24)&255;tail[p++]=(bitHigh>>>16)&255;tail[p++]=(bitHigh>>>8)&255;tail[p++]=bitHigh&255;
  tail[p++]=(bitLow>>>24)&255;tail[p++]=(bitLow>>>16)&255;tail[p++]=(bitLow>>>8)&255;tail[p++]=bitLow&255;
  this.block(tail,0);
  if(tail.length===128)this.block(tail,64);
  var s='';
  for(var i=0;i<5;i++){var v=this.h[i]>>>0;s+=('00000000'+v.toString(16)).slice(-8);}
  this.hex=s;this.fin=true;return s;
};

function decodeB64(b64){var bin=atob(b64),a=new Uint8Array(bin.length);for(var i=0;i<bin.length;i++)a[i]=bin.charCodeAt(i);return a;}

/* 错误只回传错误码和原始细节，由主线程按当前界面语言渲染文案；错误码与页面 I18N 的 key 一致 */
function mkErr(code){var e=new Error(code);e.workerCode=code;return e;}
function postErr(e){
  var code=(e&&e.workerCode)||'err.worker';
  postMessage({cmd:'error',code:code,detail:String(e&&e.message||e)});
}

/* ---------- 生成补丁：文件留在 JS，wasm 只拿算法工作区 ---------- */
var E=null,oldF=null,newF=null,diffWrites=[],fr=new FileReaderSync();
var wasmView=null,newCache=null,oldCache=null;
var MATCH_BLOCK_STEPS=[32,64,128,256,512,1024];
var GEN_CACHE_BLOCK=64*1024,GEN_CACHE_BLOCKS=4,GEN_CACHE_MAX_READ=4096,GEN_CACHE_NEAR=64*1024,GEN_CACHE_ACTIVATE=32;
function vm(){
  var b=E.memory.buffer;
  if(!wasmView||wasmView.buffer!==b)wasmView=new Uint8Array(b);
  return wasmView;
}
function readFrom(chunks,pos,dst,len){
  var tmp=new Uint8Array(len),filled=new Uint8Array(len),i;
  for(var k=0;k<chunks.length;k++){
    var c=chunks[k];
    if(c.pos+c.data.length<=pos)continue;
    if(c.pos>=pos+len)break;
    var s=Math.max(0,pos-c.pos),e=Math.min(c.data.length,pos+len-c.pos);
    for(i=s;i<e;i++){tmp[i-s]=c.data[i];filled[i-s]=1;}
  }
  for(i=0;i<len;i++)if(!filled[i])return 0;
  vm().set(tmp,dst);return 1;
}
/* 分块流式计算文件 SHA-1（不整份载入）*/
function sha1File(file){
  var h=new SHA1(),CHUNK=1<<20,pos=0;
  while(pos<file.size){
    var end=Math.min(file.size,pos+CHUNK);
    var buf=fr.readAsArrayBuffer(file.slice(pos,end));
    h.update(new Uint8Array(buf));
    pos=end;
  }
  return h.digest();
}
/* 生成端：HDiffPatch 序列化小 cover 时会对旧/新文件发起大量 1~8 字节读。
   连续出现 32 个相距 <=64KB 的小读后，才启用 64KB 块缓存（每文件保留 4 块，固定 256KB），
   避免稀疏的几字节读被放大成整块读取；大读和孤立小读仍直读。 */
function readCached(cache,pos,dst,len){
  var file=cache.file;
  if(!file||pos<0||pos+len>file.size)return 0;
  if(!len)return 1;
  var small=len<=GEN_CACHE_MAX_READ;
  var near=small&&cache.lastSmall>=0&&Math.abs(pos-cache.lastSmall)<=GEN_CACHE_NEAR;
  if(small){
    cache.lastSmall=pos;
    if(near)cache.nearRun++;else cache.nearRun=0;
    if(cache.nearRun<GEN_CACHE_ACTIVATE)near=false;
  }
  if(!small||!near){
    var buf=fr.readAsArrayBuffer(file.slice(pos,pos+len));
    vm().set(new Uint8Array(buf),dst);return 1;
  }
  var view=vm(),at=pos,left=len,out=dst;
  while(left>0){
    var start=Math.floor(at/GEN_CACHE_BLOCK)*GEN_CACHE_BLOCK,hit=-1,i;
    for(i=0;i<cache.blocks.length;i++)if(cache.blocks[i].start===start){hit=i;break;}
    var block;
    if(hit>=0){
      block=cache.blocks.splice(hit,1)[0];
      cache.blocks.push(block);
    }else{
      var end=Math.min(file.size,start+GEN_CACHE_BLOCK);
      block={start:start,data:new Uint8Array(fr.readAsArrayBuffer(file.slice(start,end)))};
      if(cache.blocks.length>=GEN_CACHE_BLOCKS)cache.blocks.shift();
      cache.blocks.push(block);
    }
    var off=at-start,take=Math.min(left,block.data.length-off);
    view.set(block.data.subarray(off,off+take),out);
    at+=take;out+=take;left-=take;
  }
  return 1;
}
function genImports(){
  return {env:{
    hd_read_new:function(pos,dst,len){
      pos=Number(pos);len=Number(len);
      return readCached(newCache,pos,dst,len);
    },
    hd_read_old:function(pos,dst,len){
      pos=Number(pos);len=Number(len);
      return readCached(oldCache,pos,dst,len);
    },
    hd_write_diff:function(pos,src,len){
      pos=Number(pos);len=Number(len);
      var view=vm();diffWrites.push({pos:pos,data:new Uint8Array(view.subarray(src,src+len))});return 1;
    },
    hd_read_diff:function(pos,dst,len){pos=Number(pos);len=Number(len);return readFrom(diffWrites,pos,dst,len);},
    hd_write_new:function(){return 0;}
  }};
}

/* ---------- 流式还原：旧文件随机读、补丁顺序读、新文件顺序写给 JS ---------- */
var patchF=null,patchOff=0,outSize=0,outParts=null,outBuf=null,outLen=0,outWrote=0,outSHA=null,lastProgress=0,verifyOnly=false;
var PATCH_CACHE_SIZE=256*1024,patchCache=null,patchCachePos=0,patchCacheLen=0;
var OUT_CHUNK=4<<20; // 4MB：每次 flushed 成一个小 Blob，最后拼成复合 Blob，避免再复制整份新文件
function flushOut(){
  if(!outLen)return;
  outParts.push(new Blob([outBuf.subarray(0,outLen)]));
  outBuf=null;outLen=0;
}
function applyReadOld(pos,dst,len){
  pos=Number(pos);len=Number(len);
  if(!oldF||pos<0||pos+len>oldF.size)return 0;
  var buf=fr.readAsArrayBuffer(oldF.slice(pos,pos+len));
  vm().set(new Uint8Array(buf),dst);return 1;
}
function applyReadPatch(pos,dst,len){
  pos=Number(pos);len=Number(len);
  var p=patchOff+pos;
  if(!patchF||p<0||p+len>patchF.size)return 0;
  if(!len)return 1;
  if(len<=PATCH_CACHE_SIZE&&patchCache&&p>=patchCachePos&&p+len<=patchCachePos+patchCacheLen){
    vm().set(patchCache.subarray(p-patchCachePos,p-patchCachePos+len),dst);return 1;
  }
  var start=p,end,data;
  if(len>PATCH_CACHE_SIZE){
    end=p+len;data=new Uint8Array(fr.readAsArrayBuffer(patchF.slice(start,end)));
  }else{
    end=Math.min(patchF.size,p+PATCH_CACHE_SIZE);
    data=new Uint8Array(fr.readAsArrayBuffer(patchF.slice(start,end)));
    patchCache=data;patchCachePos=start;patchCacheLen=end-start;
  }
  vm().set(data.subarray(p-start,p-start+len),dst);return 1;
}
function applyWriteNew(pos,src,len){
  pos=Number(pos);len=Number(len);
  if(pos!==outWrote||outWrote+len>outSize)return 0;
  var view=vm();
  outSHA.update(view.subarray(src,src+len));
  /* 一键校验只算 SHA-1，不攒输出块：不生成 Blob，也不多占一份新文件大小的内存 */
  if(!verifyOnly){
    var off=0;
    while(off<len){
      var n=Math.min(len-off,OUT_CHUNK-outLen);
      if(!outBuf)outBuf=new Uint8Array(OUT_CHUNK);
      outBuf.set(view.subarray(src+off,src+off+n),outLen);
      outLen+=n;off+=n;
      if(outLen===OUT_CHUNK)flushOut();
    }
  }
  outWrote+=len;
  var step=Math.max(4<<20,outSize>>5);
  if(outWrote-lastProgress>=step||outWrote===outSize){
    lastProgress=outWrote;
    postMessage({cmd:'progress',pct:Math.floor(outWrote*100/outSize)});
  }
  return 1;
}
function applyImports(){
  return {env:{
    hd_read_new:function(){return 0;},
    hd_read_old:applyReadOld,
    hd_read_diff:applyReadPatch,
    hd_write_diff:function(){return 0;},
    hd_write_new:applyWriteNew
  }};
}

onmessage=function(ev){
  var d=ev.data;
  try{
    if(d.cmd==='gen'){
      oldF=d.old;newF=d.new;diffWrites=[];
      oldCache={file:oldF,blocks:[],lastSmall:-1,nearRun:0};
      newCache={file:newF,blocks:[],lastSmall:-1,nearRun:0};
      var headroom=Number(d.headroom)||0;
      var mb=Number(d.mb);if(MATCH_BLOCK_STEPS.indexOf(mb)<0)mb=64;
      if(headroom<30)throw mkErr('err.badHeadroom');
      /* 先流式算新文件 SHA-1 */
      var digest=sha1File(newF);
      /* 空新文件：wasm 仍会写出 24 字节 diff 头，还原端会判「大小 0 却带 diff」而拒绝，这里直接给空 diff */
      if(!newF.size){
        var empty=new Uint8Array(headroom);
        postMessage({cmd:'done',patch:empty.buffer,rawLen:0,digest:digest,mem:0},[empty.buffer]);
        return;
      }
      WebAssembly.instantiate(decodeB64(WASM_B64),genImports()).then(function(r){
        E=r.instance.exports;E.hd_set_heap(E.hd_heap_base());
        if(!E.hd_diff_jsstream(BigInt(newF.size),BigInt(oldF.size),mb))throw mkErr('err.diffFailed');
        var total=0;for(var k=0;k<diffWrites.length;k++)total=Math.max(total,diffWrites[k].pos+diffWrites[k].data.length);
        /* 补丁壳头的位置先空出来，diff 直接写在 headroom 之后；不再先拼 raw 再复制 */
        var out=new Uint8Array(headroom+total);
        for(var k=0;k<diffWrites.length;k++)out.set(diffWrites[k].data,headroom+diffWrites[k].pos);
        diffWrites.length=0;
        /* 所有权转移给主线程：不产生结构化克隆的额外一份 */
        postMessage({cmd:'done',patch:out.buffer,rawLen:total,digest:digest,mem:Math.round(E.memory.buffer.byteLength/1048576)},[out.buffer]);
      }).catch(function(e){postErr(e);});
      return;
    }
    if(d.cmd==='apply'){
      oldF=d.old;patchF=d.patch;patchOff=Number(d.off)||0;outSize=Number(d.size)||0;
      verifyOnly=!!d.verifyOnly;
      patchCache=null;patchCachePos=0;patchCacheLen=0;
      outParts=[];outBuf=null;outLen=0;outWrote=0;outSHA=new SHA1();lastProgress=0;
      if(!oldF||!patchF)throw mkErr('err.invalidFile');
      WebAssembly.instantiate(decodeB64(WASM_B64),applyImports()).then(function(r){
        E=r.instance.exports;E.hd_set_heap(E.hd_heap_base());
        if(!E.hd_patch_jsstream(BigInt(oldF.size),BigInt(patchF.size-patchOff),BigInt(outSize),0))
          throw mkErr('err.applyFailed');
        if(outWrote!==outSize)throw mkErr('err.sizeMismatch');
        if(verifyOnly){
          /* 只回报 SHA-1：主线程不需要新文件，也不会拿到 Blob */
          postMessage({cmd:'done',verifyOnly:true,digest:outSHA.digest(),wrote:outWrote,mem:Math.round(E.memory.buffer.byteLength/1048576)});
          return;
        }
        flushOut();
        var blob=outParts.length===1?outParts[0]:new Blob(outParts);
        postMessage({cmd:'done',blob:blob,digest:outSHA.digest(),wrote:outWrote,mem:Math.round(E.memory.buffer.byteLength/1048576)});
      }).catch(function(e){postErr(e);});
      return;
    }
  }catch(e){postErr(e);}
};
