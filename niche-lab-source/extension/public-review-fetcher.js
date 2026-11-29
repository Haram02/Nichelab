// Runs in Etsy's page context so public listing pages load like normal Etsy navigation.
(()=>{
 const requestEvent='niche-lab-public-review-request',responseEvent='niche-lab-public-review-response';
 const cache=new Map(),queued=[],waiting=new Set();let running=0;
 const validID=id=>/^\d+$/.test(String(id))&&Number.isSafeInteger(Number(id))&&Number(id)>0;
 function send(id,count){window.dispatchEvent(new CustomEvent(responseEvent,{detail:{id:String(id),count}}))}
 async function load(id){
  try{
   const response=await fetch('/listing/'+encodeURIComponent(id),{credentials:'same-origin',headers:{Accept:'text/html'},signal:AbortSignal.timeout(12000)});
   if(!response.ok)return null;
   const listingID=new URL(response.url).pathname.match(/^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?listing\/(\d+)(?:\/|$)/i)?.[1];
   if(listingID!==id)return null;
   const page=new DOMParser().parseFromString(await response.text(),'text/html');
   return globalThis.NicheLabContent.visiblePageReviewCount(page);
  }catch{return null}
 }
 function pump(){while(running<2&&queued.length){const id=queued.shift();running++;load(id).then(count=>{cache.set(id,count);send(id,count)}).finally(()=>{running--;waiting.delete(id);pump()})}}
 window.addEventListener(requestEvent,event=>{
  const id=String(event.detail?.id||'');if(!validID(id))return;
  if(cache.has(id))return send(id,cache.get(id));
  if(waiting.has(id))return;waiting.add(id);queued.push(id);pump();
 });
})();
