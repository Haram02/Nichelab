// Runs in Etsy's page context so public listing pages load like normal Etsy navigation.
(()=>{
 const requestEvent='niche-lab-public-review-request',responseEvent='niche-lab-public-review-response';
 const cache=new Map(),queued=[],waiting=new Set();let running=0;
 const validID=id=>/^\d+$/.test(String(id))&&Number.isSafeInteger(Number(id))&&Number(id)>0;
 function send(id,count){window.dispatchEvent(new CustomEvent(responseEvent,{detail:{id:String(id),count}}))}
 function listingID(value){try{return new URL(value,location.origin).pathname.match(/^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?listing\/(\d+)(?:\/|$)/i)?.[1]||null}catch{return null}}
 function reviewCount(html,id){
  const counts=new Set();
  for(const script of html.matchAll(/<script[^>]*\btype=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)){
   try{
    const data=JSON.parse(script[1]);
    for(const item of [data,...(Array.isArray(data?.['@graph'])?data['@graph']:[])]){
     const type=item?.['@type'],product=type==='Product'||Array.isArray(type)&&type.includes('Product');
     const count=item?.aggregateRating==null?0:item.aggregateRating.reviewCount;
     if(product&&listingID(item.url)===String(id)&&Number.isSafeInteger(count)&&count>=0)counts.add(count);
    }
   }catch{continue}
  }
  return counts.size===1?counts.values().next().value:null;
 }
 async function load(id){
  try{
   const response=await fetch('/listing/'+encodeURIComponent(id),{credentials:'same-origin',headers:{Accept:'text/html'},signal:AbortSignal.timeout(12000)});
   return response.ok?reviewCount(await response.text(),id):null;
  }catch{return null}
 }
 function pump(){while(running<2&&queued.length){const id=queued.shift();running++;load(id).then(count=>{cache.set(id,count);send(id,count)}).finally(()=>{running--;waiting.delete(id);pump()})}}
 window.addEventListener(requestEvent,event=>{
  const id=String(event.detail?.id||'');if(!validID(id))return;
  if(cache.has(id))return send(id,cache.get(id));
  if(waiting.has(id))return;waiting.add(id);queued.push(id);pump();
 });
})();
