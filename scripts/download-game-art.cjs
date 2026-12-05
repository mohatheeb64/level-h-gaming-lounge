'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');
const covers = [
  ['fc27', 'https://image.api.playstation.com/vulcan/ap/rnd/202607/2321/fa7db8b40ed671bce4046b335beb5a0ab327c33edbca8351.jpg', 'https://www.fifplay.com/img/public/fc-27-cover-standard-edition.jpg'],
  ['gta-vi', 'https://image.api.playstation.com/vulcan/ap/rnd/202606/1818/4a35c9a8490c69fe89af0f52d4ac0249b230b4fdb12e8469.jpg', 'https://m.media-amazon.com/images/M/MV5BOWIzN2FhZDYtZGRhMS00ZGZjLTk0NDctZDM4NmJhZjg0NDc3XkEyXkFqcGc%40._V1_.jpg'],
  ['wwe-2k26', 'https://image.api.playstation.com/vulcan/ap/rnd/202601/1209/a247b6822c435aa171ba98ff1855c36ceaf8ece5918094b5.jpg', 'https://mms.businesswire.com/media/20260130185664/en/2706626/5/WWE2K26-STANDARDEDITION_AG_ESRB.jpg?download=1'],
  ['mortal-kombat-1', 'https://image.api.playstation.com/vulcan/ap/rnd/202305/1515/101ab6f4acb5f917fd61d9cc91de48f520d3986abf9bfe33.jpg', 'https://multimedia.bbycastatic.ca/multimedia/products/1500x1500/172/17204/17204443.jpg'],
  ['spider-man-2', 'https://image.api.playstation.com/vulcan/ap/rnd/202306/1219/e66c4ae18c5d8e3986a24599b293162a6f5c9eba22968d2c.jpg', 'https://www.pcrichard.com/dw/image/v2/BFXM_PRD/on/demandware.static/-/Sites-pcrichard-master-product-catalog/default/dw4b0aa084/images/hires/Z_711719567653.jpg?sh=800&sm=fit&sw=800'],
  ['gran-turismo-7', 'https://image.api.playstation.com/vulcan/ap/rnd/202511/0707/c0c7682cdba5bbfc1adacb65a149e44238b24ff6e00d4c88.jpg', 'https://www.pcrichard.com/dw/image/v2/BFXM_PRD/on/demandware.static/-/Sites-pcrichard-master-product-catalog/default/dwfe856908/images/hires/Z_711719541127.jpg?sh=800&sm=fit&sw=800'],
];
// Read JPEG frame dimensions. Reject HTML error pages, tiny thumbnails, and non-JPEG files.
function dimensions(b) {
  if (b.length < 4 || b.readUInt16BE(0) !== 0xffd8) throw Error('Not a JPEG image');
  let p = 2;
  while (p < b.length) {
    if (b[p++] !== 0xff) throw Error('Invalid JPEG marker');
    while (p < b.length && b[p] === 0xff) p++;
    const marker = b[p++];
    if (marker === 0xd9 || marker === 0xda) break;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (p + 2 > b.length) break;
    const len = b.readUInt16BE(p);
    if (len < 2 || p + len > b.length) break;
    if ([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker) && len >= 8) {
      return { width:b.readUInt16BE(p+5), height:b.readUInt16BE(p+3) };
    }
    p += len;
  }
  throw Error('JPEG dimensions not found');
}
async function fetchCover(id, urls) {
  const errors = [];
  for (const url of urls) {
    try {
      const r = await fetch(url, {signal:AbortSignal.timeout(25000), headers:{'User-Agent':'Mozilla/5.0','Accept':'image/jpeg,*/*;q=0.5'}});
      if (!r.ok) throw Error(`HTTP ${r.status}`);
      const b = Buffer.from(await r.arrayBuffer());
      const d = dimensions(b);
      if (Math.min(d.width,d.height) < 500) throw Error(`Image too small: ${d.width}x${d.height}`);
      console.log(`${id}: ${d.width}x${d.height} (${(b.length/1024).toFixed(0)} KB)`);
      return {id,b,url,d};
    } catch(e) { errors.push(`${url}: ${e.message}`); }
  }
  throw Error(`${id}: no suitable image could be downloaded.\n${errors.join('\n')}`);
}
async function main() {
  const root = path.resolve(__dirname,'..');
  await fs.access(path.join(root,'package.json'));
  const out = path.join(root,'public','images','games');
  const results = await Promise.allSettled(covers.map(([id,...urls]) => fetchCover(id,urls)));
  const failed = results.filter(x=>x.status==='rejected');
  if (failed.length) { for (const x of failed) console.error(x.reason.message); throw Error('Artwork incomplete; no files replaced. See ARTWORK-SOURCES.txt for manual installation.'); }
  await fs.mkdir(out,{recursive:true});
  for (const {value:{id,b}} of results) await fs.writeFile(path.join(out,`${id}-hd.jpg`),b);
  await fs.writeFile(path.join(out,'hd-artwork-sources.json'),JSON.stringify(results.map(({value:{id,url,d}})=>({id,url,...d})),null,2));
  console.log('All six covers saved. Review them before deploying.');
}
if(process.argv.includes('--self-test')) {
  // Synthetic frame header to test dimension parsing; not an actual cover.
  const fixture=Buffer.from([0xff,0xd8,0xff,0xc0,0,11,8,2,88,3,32,1,1,0x11,0,0xff,0xd9]);
  assert.deepEqual(dimensions(fixture),{width:800,height:600});
  assert.throws(()=>dimensions(Buffer.from('<html>')));
  assert.equal(new Set(covers.map(c=>c[0])).size,6);
  console.log('Downloader self-test passed.');
} else main().catch(e=>{console.error(e.message);process.exitCode=1;});
