export async function finalizeOrReadPairingReceipt(tx, {pairRef,ownerRef,deviceRef,id,state,d,now,statusNonces,hash,deviceId,unseal,fail}){
  if(d.phase==='paired'){
    if(d.stateHash!==hash(state)||deviceId(d.jwk)!==id)fail(403,'Invalid or expired pairing');
    const device=await tx.get(deviceRef),registered=device.data();
    if(!device.exists||registered.revoked||deviceId(registered.jwk)!==id)fail(403,'Device revoked');
    tx.update(pairRef,{statusNonces});
    return {status:'paired',finalized:false};
  }
  if(d.phase!=='complete')fail(403,'Invalid or expired pairing');
  const previous=await tx.get(ownerRef),next=unseal(d.grant);
  if(previous.exists&&unseal(previous.data().grant).sub!==next.sub)fail(403,'Different Google identity');
  tx.set(ownerRef,{grant:d.grant});
  tx.set(deviceRef,{jwk:d.jwk,nonces:[],revoked:false,pairedAt:now});
  // Receipt is keyed by the hashed state (pairRef) and contains no grant or secret.
  tx.set(pairRef,{phase:'paired',stateHash:hash(state),jwk:d.jwk,id:d.id,expires:now+600000,statusNonces});
  return {status:'paired',finalized:true};
}
