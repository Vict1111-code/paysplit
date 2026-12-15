"""Computed solid-background contrast assertions for selected normal-size text.
Gradient/image surfaces are deliberately excluded from this helper."""
def assert_contrast(locator, minimum=4.5):
    result=locator.evaluate("""el=>{
      const rgb=s=>{const m=s.match(/^rgba?\\(([^)]+)\\)$/);if(!m)throw Error('Unexpected color '+s);return m[1].split(',').map(Number)};
      const fg=rgb(getComputedStyle(el).color);
      let bg=[255,255,255], layers=[];
      for(let n=el;n;n=n.parentElement){
        const css=getComputedStyle(n),c=rgb(css.backgroundColor);
        if(css.backgroundImage!=='none')throw Error('Gradient/image requires separate visual check');
        layers.push(c);
        if((c[3]??1)===1)break;
      }
      for(const c of layers.reverse()){const a=c[3]??1;bg=bg.map((v,i)=>c[i]*a+v*(1-a))}
      const luminance=c=>c.slice(0,3).map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((a,v,i)=>a+v*[.2126,.7152,.0722][i],0);
      const f=luminance(fg),b=luminance(bg);
      return {foreground:fg,background:bg,ratio:(Math.max(f,b)+.05)/(Math.min(f,b)+.05)};
    }""")
    assert result["ratio"]>=minimum, result
