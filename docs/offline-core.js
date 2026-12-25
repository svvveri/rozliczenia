(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.RozliczeniaOffline=api;})(globalThis,function(){
  'use strict';
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  // Whole-document, three-way merge. Never guess when the same client changed
  // on two devices. Keep base, local and remote for manual reconciliation.
  function rebase(C,base,local,remote){
    const result=new Map(remote),collisions=[];
    for(const k of new Set([...base.keys(),...local.keys(),...remote.keys()])){
      const b=base.get(k),l=local.get(k),r=remote.get(k);
      if(same(b,l)||same(l,r))continue;
      if(!same(b,r)){collisions.push(k);continue;}
      if(l===undefined)result.delete(k);else result.set(k,l);
    }
    if(collisions.length){const e=Error('Konflikt edycji na dwóch urządzeniach. Zachowano obie wersje.');e.conflict=true;e.keys=collisions;throw e;}
    return C.toMap(C.asDocs(result));
  }
  function diff(C,base,next){
    const ops=[];
    for(const k of new Set([...base.keys(),...next.keys()])){
      const b=base.get(k),n=next.get(k);if(same(b,n))continue;
      const d=n||b;ops.push(n?{kind:'set',collection:d.collection,id:d.id,data:C.clone(d.data)}:{kind:'delete',collection:d.collection,id:d.id});
    }
    return ops;
  }
  return {rebase,diff,same};
});
