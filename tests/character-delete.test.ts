import { afterEach, beforeEach, expect, test } from 'bun:test';
import { JSDOM } from 'jsdom';
import { mountCharacterDelete } from '../src/character-delete';
import { withHostUuid } from './host-uuid-fixture';
let dom: JSDOM, root: HTMLElement, stop: () => void, completed: number;
let granted: string[], permissionRequests: string[][];
let calls: Array<{url:string;method:string}>, response: (url: string, options: RequestInit) => Promise<any>, read: () => Promise<unknown>;
const oldDocument = globalThis.document, oldFetch = globalThis.fetch;
const settle = async () => { for(let i=0;i<30;i++) await Promise.resolve(); };
const button = (name: string) => [...root.querySelectorAll('button')].find(node=>node.textContent===name)!;
const operation = (url: string, status='completed') => ({ operationId: new URL(url,'http://localhost').searchParams.get('operation_id') ?? url.split('/').at(-1), entity:'character', entityId:'copy-2', status });
beforeEach(() => {
 dom=new JSDOM('<main></main>',{url:'http://localhost'}); globalThis.document=dom.window.document; root=document.querySelector('main')!; calls=[]; completed=0;
 read=async()=>({id:'copy-2',name:'Duplicate'}); granted=['characters']; permissionRequests=[];
 response=async(url)=>({ok:true,status:200,json:async()=>operation(url)});
 globalThis.fetch=(async(url, options={})=>{calls.push({url:String(url),method:options.method??'GET'}); return response(String(url),options);}) as typeof fetch;
 stop=mountCharacterDelete(withHostUuid({characters:{get:()=>read()},permissions:{getGranted:async()=>[...granted],request:async(names:string[])=>{permissionRequests.push(names);return [...granted];}}}) as any,root,{id:'copy-2',name:'Duplicate'},()=>{completed++;});
});
afterEach(()=>{stop();dom.window.close();globalThis.document=oldDocument;globalThis.fetch=oldFetch;});
test('opening and cancelling the selected copy confirmation never deletes anything',async()=>{
 button('Delete card').click(); expect(root.textContent).toContain('copy-2'); expect(root.textContent).toContain('its chats'); expect(root.textContent).toContain('Other saved copies'); button('Cancel').click(); await settle(); expect(calls).toEqual([]); expect(completed).toBe(0);
});
test('confirmation deletes only this record once and requires a matching completed operation',async()=>{
 response=async(url,options)=>({ok:true,status:options.method==='DELETE'?202:200,json:async()=>operation(url,options.method==='DELETE'?'accepted':'completed')});
 button('Delete card').click(); button('Delete this copy').click(); root.querySelectorAll<HTMLButtonElement>('button')[1].click(); await settle();
 expect(calls.filter(call=>call.method==='DELETE')).toHaveLength(1); expect(calls[0].url).toStartWith('/api/v1/characters/copy-2?operation_id='); expect(calls[1].url).toStartWith('/api/v1/characters/deletions/'); expect(completed).toBe(1);
});
test('a lost delete response checks the existing operation instead of deleting a second time',async()=>{
 response=async(url,options)=>{if(options.method==='DELETE')throw new Error('Lost response'); return {ok:true,status:200,json:async()=>operation(url)};};
 button('Delete card').click(); button('Delete this copy').click(); await settle(); expect(calls.map(call=>call.method)).toEqual(['DELETE','GET']); expect(completed).toBe(1);
});
test('a card that changes while confirmation is open is never deleted',async()=>{
 read=async()=>({id:'copy-1',name:'Another copy'}); button('Delete card').click(); button('Delete this copy').click(); await settle(); expect(calls).toEqual([]); expect(completed).toBe(0); expect(root.textContent).toContain('Reopen its profile');
});
test('a failed operation does not claim deletion and offers a fresh attempt',async()=>{
 response=async(url)=>({ok:true,status:200,json:async()=>operation(url,'failed')}); button('Delete card').click(); button('Delete this copy').click(); await settle(); expect(completed).toBe(0); expect(root.textContent).toContain('Deletion failed');
 expect(button('Delete this copy')).toBeDefined(); response=async(url)=>({ok:true,status:200,json:async()=>operation(url)});
 button('Delete this copy').click(); await settle(); expect(calls.filter(call=>call.method==='DELETE')).toHaveLength(2); expect(completed).toBe(1);
});
test('an unconfirmed operation keeps checking the same deletion instead of sending another DELETE',async()=>{
 response=async(url,options)=>options.method==='DELETE'?{ok:true,status:202,json:async()=>operation(url,'accepted')}:{ok:false,status:503,json:async()=>({})};
 button('Delete card').click(); button('Delete this copy').click(); await settle(); stop();
 expect(calls.filter(call=>call.method==='DELETE')).toHaveLength(1); expect(completed).toBe(0);
});
test('closing during the identity check prevents a delayed destructive request',async()=>{
 let resolve!: (value:unknown)=>void; read=()=>new Promise(done=>{resolve=done;}); button('Delete card').click(); button('Delete this copy').click(); await settle(); stop(); resolve({id:'copy-2',name:'Duplicate'}); await settle(); expect(calls).toEqual([]); expect(completed).toBe(0);
});
test('deletion without the Characters permission asks for it and never deletes when it stays disabled',async()=>{
 granted=[]; button('Delete card').click(); button('Delete this copy').click(); await settle();
 expect(permissionRequests).toEqual([['characters']]); expect(calls).toEqual([]); expect(completed).toBe(0); expect(root.textContent).toContain('Characters permission');
});
test('granting the Characters permission when asked continues the confirmed deletion',async()=>{
 granted=[]; const request=permissionRequests; permissionRequests=new Proxy(request,{get(target,key){ if(key==='push') return (names:string[])=>{granted=['characters'];return target.push(names);}; return Reflect.get(target,key); }}) as string[][];
 button('Delete card').click(); button('Delete this copy').click(); await settle();
 expect(calls.filter(call=>call.method==='DELETE')).toHaveLength(1); expect(completed).toBe(1);
});
test('a request the host never received is sent again under the same operation, once',async()=>{
 let lost=true; response=async(url,options)=>{if(options.method==='DELETE'){if(lost){lost=false;throw new Error('Offline');}return {ok:true,status:200,json:async()=>operation(url)};}return {ok:false,status:404,json:async()=>({})};};
 button('Delete card').click(); button('Delete this copy').click(); await settle();
 const sent=calls.filter(call=>call.method==='DELETE'); expect(sent).toHaveLength(2); expect(sent[1].url).toBe(sent[0].url); expect(completed).toBe(1);
});
