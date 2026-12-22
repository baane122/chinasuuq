import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { BadSearch } from './marketplace-input.mjs';

const require=createRequire(import.meta.url);
// Scan only one frame, strip EXIF/GPS, and bound pixel count before exposing a JPEG.
// No files, public storage bucket, durable URL or client-provided origin.
export async function sanitizeJpeg(bytes) {
  const sharp=require('sharp');
  try {
    const input=sharp(bytes,{limitInputPixels:8_000_000,failOn:'warning'});
    if ((await input.metadata()).format!=='jpeg') throw new BadSearch();
    const out=await input.rotate().resize({width:1200,height:1200,fit:'inside',withoutEnlargement:true})
      .jpeg({quality:82}).toBuffer();
    if (out.length>1_048_576) throw new BadSearch();
    return out;
  } catch { throw new BadSearch(); }
}

export function photoVault(origin,{clock=Date.now, lifetime=120_000}={}) {
  if (!origin) return null;
  const url=new URL(origin);
  if(url.protocol!=='https:' || url.origin!==origin || url.port) throw new Error('Use an HTTPS public origin');
  // Fail during configuration, not in the middle of a customer search.
  require('sharp');
  const records=new Map();
  return {
    async publish(bytes) {
      if (records.size>=8) return null;
      const jpeg=await sanitizeJpeg(bytes);
      if (records.size>=8) return null;
      const path='/approved/'+randomBytes(32).toString('base64url')+'.jpg';
      const release=()=>{records.delete(path);clearTimeout(timer)};
      const timer=setTimeout(release,lifetime);
      timer.unref();
      records.set(path,{jpeg,expires:clock()+lifetime});
      return {url:origin+path,release};
    },
    get(path) {
      const row=records.get(path);
      if (!row || row.expires<=clock()) { records.delete(path);return null }
      return row.jpeg;
    }
  };
}
