// Simulierte Formularereignisse, keine echten Dateien, Server- oder Netzwerkaufrufe.
const test=require("node:test");
const assert=require("node:assert/strict");
const ts=require("typescript");
function compile(source){
  const fileName=require.resolve("../"+source);
  const {outputText}=ts.transpileModule(require("node:fs").readFileSync(fileName,"utf8"),{
    fileName,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX},
  });
  const execute=new Function("exports","require","fetch","FormData",outputText);
  return (modules,fetch)=>{
    const out={};
    execute(out,k=>{assert.ok(k in modules,k);return modules[k]},fetch,class {append(){}});
    return out;
  };
}
const upload=compile("components/AttachmentField.tsx");
const hook=compile("app/portal/inbox/compose/useMessageSend.ts");
const forms={ComposeForm:compile("app/portal/inbox/compose/ComposeForm.tsx"),
  ReplyForm:compile("app/portal/inbox/[id]/ReplyForm.tsx")};
const file={path:"local/file",name:"Beispiel",size:200,mime:"text/plain"};
function nodes(tree){
  if(Array.isArray(tree))return tree.flatMap(nodes);
  if(!tree?.props)return [];
  return [tree,...nodes(tree.props.children)];
}
function setup(name,sendOutcome,uploadOutcome,props={}){
  const calls=[],routes=[],store=[],fields=[];
  let active,index;
  function reset(target){active=target;index=0}
  const react={
    useState(initial){
      const target=active,i=index++;
      if(!(i in target))target[i]=initial;
      return [target[i],v=>{target[i]=v}];
    },
    useRef(initial){const i=index++;return active[i]??={current:initial}},
    useMemo:f=>f(),
  };
  const shared={"react/jsx-runtime":require("react/jsx-runtime"),react};
  const field=upload({...shared,"@/lib/imageCompress":{compressImageIfNeeded:async x=>x}},
    async()=>uploadOutcome?uploadOutcome():{ok:true,json:async()=>file});
  const send=hook({react,"./actions":{sendMessage:async data=>{
    calls.push(data);
    return sendOutcome?sendOutcome():{success:true,id:"saved"};
  }}});
  const component=forms[name]({...shared,"./useMessageSend":send,"../compose/useMessageSend":send,
    "@/components/AttachmentField":field,"next/navigation":{useRouter:()=>({
      push:p=>routes.push(p),refresh:()=>routes.push("refresh"),
    })}})[name];
  function view(){
    reset(store);
    const tree=component({recipientId:"other",recipientName:"Beispiel",defaultSubject:"Antwort",...props});
    const all=nodes(tree),fieldNode=all.find(x=>x.type===field.AttachmentField);
    reset(fields);
    const controls=fieldNode?nodes(field.AttachmentField(fieldNode.props)):[];
    return {all,tree,controls,
      submit:()=>tree.props.onSubmit({preventDefault(){}}),
      button:all.find(x=>x.props.type==="submit"),
      input:controls.find(x=>x.props.type==="file"),
      error:[...all,...controls].find(x=>x.props.role==="alert"),
    };
  }
  view().all.find(x=>x.type==="textarea").props.onChange({target:{value:"Lokaler Entwurf"}});
  return {calls,routes,view};
}
for(const name of Object.keys(forms)){
  test(name+" wartet auf die Anlage und übermittelt auch beim Doppelklick nur einmal",async()=>{
    let resume;
    const pending=new Promise(resolve=>{resume=resolve});
    const f=setup(name,()=>pending),target={files:[file],value:"test"};
    const loading=f.view().input.props.onChange({target});
    assert.ok(f.view().button.props.disabled);
    await f.view().submit();
    assert.equal(f.calls.length,0);
    await loading;
    assert.equal(target.value,"");
    const ready=f.view();
    assert.ok(!ready.button.props.disabled);
    const a=ready.submit(),b=ready.submit();
    assert.equal(f.calls.length,1);
    assert.deepEqual(f.calls[0].attachments,[file.path]);
    assert.ok(f.view().all.find(n=>n.type==="fieldset").props.disabled);
    resume({success:true,id:"saved"});
    await Promise.all([a,b]);
    assert.deepEqual(f.routes,name==="ComposeForm"?["/portal/inbox/saved?sent=1","refresh"]:["refresh"]);
  });
  test(name+" behält Entwurf und Datei nach Verbindungsabbruch oder fehlender ID",async()=>{
    for(const result of [()=>{throw Error("intern")},()=>({success:true}),()=>({error:"Versand nicht bestätigt."})]){
      const f=setup(name,result);
      await f.view().input.props.onChange({target:{files:[file]}});
      await f.view().submit();
      const v=f.view();
      assert.equal(v.all.find(x=>x.type==="textarea").props.value,"Lokaler Entwurf");
      assert.ok(v.controls.some(x=>x.type==="li"));
      assert.match(v.error.props.children,/nicht bestätigt/);
      assert.equal(f.routes.length,0);assert.ok(!v.button.props.disabled);
    }
  });
  test(name+" löst fehlgeschlagene Uploads erst nach neuer Auswahl oder ausdrücklichem Verzicht auf",async()=>{
    for(const failure of [()=>{throw Error("offline")},()=>({ok:false,status:413}),()=>({ok:true,json:async()=>({})})]){
      let fail=true;
      const f=setup(name,null,()=>fail?failure():{ok:true,json:async()=>file});
      const target={files:[file],value:"test"};
      await f.view().input.props.onChange({target});
      const failed=f.view();
      assert.ok(failed.error);assert.ok(failed.button.props.disabled);
      assert.ok(!failed.input.props.disabled);assert.equal(target.value,"");
      await failed.submit();assert.equal(f.calls.length,0);
      const dismiss=failed.controls.find(x=>x.type==="button"&&String(x.props.children).includes("fortfahren"));
      dismiss.props.onClick();
      assert.ok(!f.view().button.props.disabled);
      fail=false;
      await f.view().input.props.onChange({target});
      assert.ok(!f.view().error);assert.ok(!f.view().button.props.disabled);
    }
  });
}

test("Ohne nutzbare Liste kein Versand bis zur ausdrücklichen Rundnachricht",async()=>{
  for(const recipientOptions of [[],undefined]){
    const f=setup("ComposeForm",null,null,{allowBroadcast:true,recipientOptions});
    const choice=label=>f.view().all.find(n=>n.type==="button"&&String(n.props.children).includes(label));
    assert.ok(choice("Einzelner").props.disabled);
    assert.equal(choice("Broadcast").props["aria-pressed"],false);
    assert.ok(f.view().button.props.disabled);
    await f.view().submit();
    assert.deepEqual(f.calls,[]);
    choice("Broadcast").props.onClick();
    assert.equal(choice("Broadcast").props["aria-pressed"],true);
    assert.ok(!f.view().button.props.disabled);
    await f.view().submit();
    assert.deepEqual(f.calls.map(x=>[x.recipientGroup,x.recipientId]),[["all_creators",undefined]]);
  }
});
test("Gleicher Anzeigename bleibt über das Handle erkennbar, entfallene Auswahl wird gesperrt",async()=>{
  const props={allowBroadcast:true,recipientOptions:Array.from({length:13},(_,i)=>({id:"p"+i,label:"Alex",hint:"@name"+i}))};
  const f=setup("ComposeForm",null,null,props);
  assert.ok(f.view().button.props.disabled);
  f.view().all.find(n=>n.type==="button"&&String(n.props.children).includes("Weitere anzeigen")).props.onClick();
  f.view().all.find(n=>n.type==="li"&&n.key==="p12").props.children.props.onClick();
  assert.ok(f.view().all.some(n=>n.type==="span"&&String(n.props.children).includes("@name12")));
  assert.ok(!f.view().button.props.disabled);
  props.recipientOptions=props.recipientOptions.slice(0,12);
  assert.ok(f.view().button.props.disabled);
  await f.view().submit();
  assert.deepEqual(f.calls,[]);
  f.view().all.find(n=>n.type==="li"&&n.key==="p1").props.children.props.onClick();
  await f.view().submit();
  assert.deepEqual(f.calls.map(x=>[x.recipientId,x.recipientGroup]),[["p1",undefined]]);
});
