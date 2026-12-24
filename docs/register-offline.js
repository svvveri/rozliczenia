if(window.ROZLICZENIA_BACKEND&&'serviceWorker' in navigator){
  navigator.serviceWorker.register('./sw.js',{scope:'./'}).catch(()=>{});
}
