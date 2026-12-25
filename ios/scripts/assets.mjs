// Render the exact same Cburnett pieces and knight mark as the web release.
import { Resvg } from '@resvg/resvg-js';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
process.chdir(fileURLToPath(new URL('../..',import.meta.url)));
const root='ios/App/Assets.xcassets';
const catalog=(dir,images)=>{
  mkdirSync(dir,{recursive:true});
  writeFileSync(dir+'/Contents.json',JSON.stringify({info:{version:1,author:'xcode'},images}));
};
catalog(root);
const pieces=readFileSync('public/vendor/assets/chessground.cburnett.css','utf8');
const codes={pawn:'p',knight:'n',bishop:'b',rook:'r',queen:'q',king:'k'};
const found=new Set();
for(const [,name,side,data] of pieces.matchAll(/piece\.(\w+)\.(white|black)\s*\{[^}]*?base64,([\w+/=]+)/g)){
  const id=side[0]+codes[name];
  found.add(id);
  const dir=root+'/'+id+'.imageset';
  catalog(dir,[{idiom:'universal',scale:'1x',filename:'piece.png'}]);
  writeFileSync(dir+'/piece.png',new Resvg(Buffer.from(data,'base64'),{fitTo:{mode:'width',value:240}}).render().asPng());
}
if(found.size!==12)throw Error('Missing pieces');
const mark=readFileSync('public/mark.svg','utf8');
const icon=root+'/AppIcon.appiconset';
catalog(icon,[{idiom:'universal',platform:'ios',size:'1024x1024',filename:'Icon.png'}]);
// Apple requires opaque icons. Encode as RGB after compositing the existing mark.
const pixels=new Resvg(mark,{background:'#364ff0',fitTo:{mode:'width',value:1024}}).render().pixels;
import {deflateSync,crc32} from 'node:zlib';
const u32=n=>{const b=Buffer.alloc(4);b.writeUInt32BE(n);return b};
function chunk(name,data){const body=Buffer.concat([Buffer.from(name),data]);return Buffer.concat([u32(data.length),body,u32(crc32(body))])}
const rgb=Buffer.alloc(1024*(1+1024*3));
for(let p=0,i=0;i<1024;i++){
  p++;
  for(let j=0;j<1024;j++)for(let k=0;k<3;k++)rgb[p++]=pixels[(i*1024+j)*4+k];
}
writeFileSync(icon+'/Icon.png',Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),
  chunk('IHDR',Buffer.concat([u32(1024),u32(1024),Buffer.from([8,2,0,0,0])])),
  chunk('IDAT',deflateSync(rgb)),chunk('IEND',Buffer.alloc(0))]));
