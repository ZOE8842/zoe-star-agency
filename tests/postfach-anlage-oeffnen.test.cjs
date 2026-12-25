// Nur lokale Antworten. Es wird kein Fenster geöffnet.
const test=require("node:test");
const assert=require("node:assert/strict");
const ts=require("typescript");
const fileName=require.resolve("../components/AttachmentList.tsx");
const {outputText}=ts.transpileModule(require("node:fs").readFileSync(fileName,"utf8"),{
  fileName,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX},
});
const execute=new Function("exports","require","fetch","window",outputText);
const paths=["owner/123-xx-datei.pdf","owner/124-xx-bericht.txt"];
function setup(failure){
  const values=[],opened=[],requests=[];
  let index=0;
  const modules={"react/jsx-runtime":require("react/jsx-runtime"),
    react:{useState(initial){const i=index++;if(!(i in values))values[i]=initial;return [values[i],v=>values[i]=v]}}};
  const out={};
  execute(out,k=>modules[k],async url=>{
    requests.push(url);
    if(requests.length===1)return failure();
    return {ok:true,json:async()=>({url:"https://example.invalid/local"})};
  },{open:(...args)=>opened.push(args)});
  function render(){
    index=0;
    const [,list,error]=out.AttachmentList({paths}).props.children;
    return {buttons:list.props.children.map(item=>item.props.children.props),error};
  }
  return {render,opened,requests};
}
for(const [kind,failure] of [
  ["Netzabbruch",()=>{throw Error("offline")}],
  ["unlesbare Rückmeldung",()=>({ok:true,json:async()=>{throw Error("format")}})],
  ["fehlender Link",()=>({ok:true,json:async()=>({})})],
  ["nicht verfügbar",()=>({ok:false,status:404})],
]){
  test(kind+" lässt die Anlage erneut öffnen",async()=>{
    const f=setup(failure);
    const attempt=f.render().buttons[0].onClick();
    assert.ok(f.render().buttons.every(b=>b.disabled));
    await attempt;
    const view=f.render();
    assert.equal(view.error.props.role,"alert");
    assert.ok(view.buttons.every(b=>!b.disabled));assert.deepEqual(f.opened,[]);
    await view.buttons[0].onClick();
    assert.equal(f.requests[1],"/api/messages/download?path="+encodeURIComponent(paths[0]));
    assert.deepEqual(f.opened,[["https://example.invalid/local","_blank","noopener,noreferrer"]]);
    assert.ok(!f.render().error);
  });
}
