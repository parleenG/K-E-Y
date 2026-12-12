export const MAX_PROVIDER_RESPONSE_BYTES=1024*1024;

function responseError(code) {
  const error=new Error('The configured AI provider returned an invalid response.');
  error.code=code;
  return error;
}

export async function readLimitedResponse(response,maxBytes=MAX_PROVIDER_RESPONSE_BYTES) {
  const lengthHeader=response.headers?.get?.('content-length');
  const length=lengthHeader==null?null:Number(lengthHeader);
  if(Number.isFinite(length)&&length>maxBytes) {
    try { await response.body?.cancel(); } catch {}
    throw responseError('PROVIDER_RESPONSE_TOO_LARGE');
  }

  if(!response.body?.getReader) {
    const bytes=Buffer.from(await response.arrayBuffer());
    if(bytes.byteLength>maxBytes) throw responseError('PROVIDER_RESPONSE_TOO_LARGE');
    return bytes;
  }

  const reader=response.body.getReader();
  const chunks=[];
  let total=0;
  try {
    while(true) {
      const {done,value}=await reader.read();
      if(done) break;
      total+=value.byteLength;
      if(total>maxBytes) {
        try { await reader.cancel(); } catch {}
        throw responseError('PROVIDER_RESPONSE_TOO_LARGE');
      }
      chunks.push(Buffer.from(value));
    }
  } catch(error) {
    if(error?.code==='PROVIDER_RESPONSE_TOO_LARGE') throw error;
    throw responseError('PROVIDER_UPSTREAM_ERROR');
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks,total);
}

export async function readProviderJson(response) {
  const bytes=await readLimitedResponse(response);
  try {
    return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
  } catch {
    throw responseError('PROVIDER_INVALID_RESPONSE');
  }
}
