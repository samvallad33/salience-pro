import {beforeEach,expect,it,vi} from 'vitest';
import {onRequestPost} from '../functions/api/generate';
const run=vi.fn<(model:string,input:unknown)=>Promise<{response?:unknown}>>();
const reserve=vi.fn<()=>Promise<{count:number}|null>>();
beforeEach(()=>{run.mockReset().mockResolvedValue({response:'hello'});reserve.mockReset().mockResolvedValue({count:1});});
const env=()=>({AI_FREE_CONFIRMED:'true',AI:{run},LIMITS:{prepare:()=>({bind:()=>({first:async<T>()=>await reserve() as T|null})})}});
const request=(value:unknown)=>new Request('https://stara.test/api/generate',{method:'POST',headers:{'Content-Type':'application/json','Origin':'https://stara.test'},body:JSON.stringify(value)});
it.each([null,{},[],{messages:[]},{messages:[null]},{messages:[{role:'user',content:3}]}])('refuses malformed input without inference (%j)',async value=>{
 const response=await onRequestPost({request:request(value),env:env()});expect(response.status).toBe(400);expect(run).not.toHaveBeenCalled();expect(reserve).not.toHaveBeenCalled();
});
it('fails closed when quota storage is unavailable',async()=>{
 reserve.mockRejectedValue(new Error('Database unavailable'));
 const response=await onRequestPost({request:request({messages:[{role:'user',content:'Hello'}]}),env:env()});
 expect(response.status).toBe(503);expect(run).not.toHaveBeenCalled();
});
it('stops at the shared connection quota before model inference',async()=>{
 reserve.mockResolvedValue(null);
 const response=await onRequestPost({request:request({messages:[{role:'user',content:'Hello'}]}),env:env()});
 expect(response.status).toBe(429);expect(run).not.toHaveBeenCalled();
 const result=await response.json();expect(result.code).toBe('hosted_quota');expect(result.error).toContain('on-device model');expect(result.error).not.toMatch(/come back tomorrow/i);
});
it('returns an actionable shared-quota error without running inference',async()=>{
 reserve.mockResolvedValueOnce({count:1}).mockResolvedValueOnce(null);
 const response=await onRequestPost({request:request({messages:[{role:'user',content:'Hello'}]}),env:env()});
 expect(response.status).toBe(429);expect(await response.json()).toMatchObject({code:'hosted_quota'});expect(run).not.toHaveBeenCalled();
});
it('keeps a successful hosted turn bounded and uncached with thinking OFF by default',async()=>{
 const response=await onRequestPost({request:request({messages:[{role:'user',content:'Hello'}]}),env:env()});
 expect(response.status).toBe(200);expect(response.headers.get('Cache-Control')).toBe('no-store');
 expect(run.mock.calls[0][0]).toBe('@cf/google/gemma-4-26b-a4b-it');
 expect(run.mock.calls[0][1]).toMatchObject({max_tokens:600,chat_template_kwargs:{enable_thinking:false}});
});
it('caps gated thinking (+450 tokens) when deterministic Vestige signals set thinking=true',async()=>{
 const response=await onRequestPost({request:request({messages:[{role:'user',content:'Compare all three plans'}],max_tokens:600,thinking:true}),env:env()});
 expect(response.status).toBe(200);
 expect(run.mock.calls[0][1]).toMatchObject({max_tokens:1050,chat_template_kwargs:{enable_thinking:true}});
});
it('keeps enable_thinking=true when schema is present and strips Gemma 4 <|channel>thought...<channel|> cleanly',async()=>{
 run.mockResolvedValueOnce({
  choices:[{
   message:{
    reasoning_content:'User wants to quit; garage pitch memory is a direct resilience contrast.',
    content:'<|channel>thought\nChecking garage resilience memory.\n<channel|>{"reply":"You kept building in that garage even after the first pitch got turned down.","memory":"","kind":"note","tags":[],"health":false,"came_back":[{"id":"mem-garage","reason":"Doubt now links to resilience after first rejection"}]}'
   }
  }]
 } as any);
 const response=await onRequestPost({
  request:request({
   messages:[{role:'user',content:'i wanna quit'}],
   schema:{type:'object'},
   max_tokens:650,
   thinking:true
  }),
  env:env()
 });
 expect(response.status).toBe(200);
 expect(run.mock.calls[0][1]).toMatchObject({
  max_tokens:1100,
  chat_template_kwargs:{enable_thinking:true},
  response_format:{type:'json_schema'}
 });
 const body=await response.json();
 expect(body.text).not.toContain('<|channel>thought');
 expect(JSON.parse(body.text).came_back[0].id).toBe('mem-garage');
});
it('routes 90/10 thinking gate purely from Vestige deterministic signals',async()=>{
 const {shouldEnableThinking}=await import('../src/lib/web/model');
 const base:any={came_back:[],reconsolidated_neighbors:[],h2sk_context:{superseded_graveyard:[]},rsb_receipts:[],initial_surprisal_s0:0.4};
 expect(shouldEnableThinking(base,20)).toBe(false);
 expect(shouldEnableThinking({...base,came_back:[{id:'a'},{id:'b'},{id:'c'}]},40)).toBe(true);
 expect(shouldEnableThinking({...base,h2sk_context:{superseded_graveyard:['old-1']}},40)).toBe(true);
 expect(shouldEnableThinking({...base,initial_surprisal_s0:0.9},220)).toBe(true);
});
it('retries Gemma 4 26B without response_format if schema fails instead of falling back to Llama 8B',async()=>{
 run.mockRejectedValueOnce(new Error('Schema unsupported')).mockResolvedValueOnce({response:'{"reply":"Warm hello!"}'});
 const response=await onRequestPost({request:request({messages:[{role:'user',content:'Hello'}],schema:{type:'object'}}),env:env()});
 expect(response.status).toBe(200);
 const body=await response.json();
 expect(body.model).toBe('@cf/google/gemma-4-26b-a4b-it');
 expect(run).toHaveBeenCalledTimes(2);
 expect(run.mock.calls[1][0]).toBe('@cf/google/gemma-4-26b-a4b-it');
 expect((run.mock.calls[1][1] as Record<string,unknown>).response_format).toBeUndefined();
});
