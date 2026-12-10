import { setTimeout as delay } from 'node:timers/promises';

export const PROVIDER_CONFIG={
  openai:{name:'OpenAI',baseUrl:'https://api.openai.com/v1'},
  anthropic:{name:'Anthropic',baseUrl:'https://api.anthropic.com/v1'},
  gemini:{name:'Google Gemini',baseUrl:'https://generativelanguage.googleapis.com/v1beta'},
  deepseek:{name:'DeepSeek',baseUrl:'https://api.deepseek.com/v1'},
  groq:{name:'Groq',baseUrl:'https://api.groq.com/openai/v1'},
  mistral:{name:'Mistral',baseUrl:'https://api.mistral.ai/v1'},
  openrouter:{name:'OpenRouter',baseUrl:'https://openrouter.ai/api/v1'}
};

export function getProviderBaseUrl(provider,storedUrl) {
  const row={provider,base_url:storedUrl};
    const config=PROVIDERS[row.provider];
    if(!config||row.base_url!==config.baseUrl) {
      const error=new Error('Provider endpoint is not in the supported allowlist.');
      error.status=400;error.code='UNSUPPORTED_PROVIDER_ENDPOINT';throw error;
    }
    return config.baseUrl;
  }

function providerRequestHeaders(provider,secret) {
    if(provider==='gemini') return {'Content-Type':'application/json','x-goog-api-key':secret};
    if(provider==='anthropic') return {'Content-Type':'application/json','x-api-key':secret,'anthropic-version':'2023-06-01'};
    return {'Content-Type':'application/json','Authorization':'Bearer '+secret};
  }

export async function fetchProviderModels(provider,baseUrl,secret) {
    const headers=providerRequestHeaders(provider,secret);
    const response=await fetchImpl(baseUrl+'/models',{
      method:'GET',headers,redirect:'error',signal:AbortSignal.timeout(12000)
    });
    if(!response.ok) throw new Error('Provider model endpoint rejected validation.');
    const data=await response.json();
    if(provider==='gemini') {
      return (data.models||[])
        .filter((model)=>(model.supportedGenerationMethods||[]).includes('generateContent'))
        .map((model)=>({
          id:String(model.name||'').split('/').pop(),
          name:model.displayName||model.name,
          contextWindow:model.inputTokenLimit||null
        })).filter((model)=>model.id);
    }
    return (data.data||[]).map((model)=>({
      id:model.id,name:model.display_name||model.id,contextWindow:model.context_length||null
    })).filter((model)=>model.id);
  }

export function upstreamError() {
    const error=new Error('The provider rejected the request or is temporarily unavailable.');
    error.status=502;error.code='PROVIDER_UPSTREAM_ERROR';return error;
  }

export async function runProviderChat(provider,baseUrl,secret,{modelId,systemPrompt,userPrompt,jsonMode}) {
    const startedAt=Date.now();
    const headers=providerRequestHeaders(provider,secret);
    let response,data,text,inputTokens=null,outputTokens=null;
    try {
      if(provider==='gemini') {
        const body={
          contents:[{role:'user',parts:[{text:userPrompt}]}],
          ...(systemPrompt?{systemInstruction:{parts:[{text:systemPrompt}]}}:{}),
          generationConfig:{maxOutputTokens:4096,...(jsonMode?{responseMimeType:'application/json'}:{})}
        };
        response=await fetchImpl(baseUrl+'/models/'+encodeURIComponent(modelId)+':generateContent',{
          method:'POST',headers,body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(60000)
        });
        if(!response.ok) throw upstreamError();
        data=await response.json();
        text=(data.candidates?.[0]?.content?.parts||[]).map((part)=>part.text||'').join('');
        inputTokens=data.usageMetadata?.promptTokenCount??null;
        outputTokens=data.usageMetadata?.candidatesTokenCount??null;
      } else if(provider==='anthropic') {
        const body={model:modelId,max_tokens:4096,messages:[{role:'user',content:userPrompt}],...(systemPrompt?{system:systemPrompt}:{})};
        response=await fetchImpl(baseUrl+'/messages',{
          method:'POST',headers,body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(60000)
        });
        if(!response.ok) throw upstreamError();
        data=await response.json();
        text=(data.content||[]).map((part)=>part.text||'').join('');
        inputTokens=data.usage?.input_tokens??null;
        outputTokens=data.usage?.output_tokens??null;
      } else {
        const body={
          model:modelId,
          max_tokens:4096,
          messages:[...(systemPrompt?[{role:'system',content:systemPrompt}]:[]),{role:'user',content:userPrompt}],
          ...(jsonMode?{response_format:{type:'json_object'}}:{})
        };
        response=await fetchImpl(baseUrl+'/chat/completions',{
          method:'POST',headers,body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(60000)
        });
        if(!response.ok) throw upstreamError();
        data=await response.json();
        const content=data.choices?.[0]?.message?.content;
        text=typeof content==='string'?content:Array.isArray(content)?content.map((part)=>part.text||'').join(''):'';
        inputTokens=data.usage?.prompt_tokens??null;
        outputTokens=data.usage?.completion_tokens??null;
      }
    } catch(error) {
      if(error.code==='PROVIDER_UPSTREAM_ERROR') throw error;
      throw upstreamError();
    }
    if(typeof text!=='string'||!text.trim()) throw upstreamError();
    return {
      text,inputTokens,outputTokens,tokensReported:inputTokens!==null||outputTokens!==null,
      latencyMs:Date.now()-startedAt
    };
  }
