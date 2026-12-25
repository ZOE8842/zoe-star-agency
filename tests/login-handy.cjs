const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path"),ts=require("typescript");
const { chromium }=require("playwright");
const React=require("react"),{renderToStaticMarkup}=require("react-dom/server");
const folder=path.resolve(__dirname,"..");
const fileName=path.join(folder,"app/portal/login/page.tsx");
const raw=fs.readFileSync(fileName,"utf8");
const {outputText}=ts.transpileModule(raw,{fileName,compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022}});
function view(paused){
  const mods={
    react:React,"react/jsx-runtime":require("react/jsx-runtime"),
    "next/link":{__esModule:true,default:"a"},
    "next/navigation":{useRouter:()=>({}),useSearchParams:()=>new URLSearchParams()},
    "@/lib/portal-window":{portalPaused:()=>paused},
    "@/lib/auth/error-messages":{},"@/lib/supabase/client":{},
    "@/components/zoe-ui/BrandLogo":{BrandLogo:({size,className})=>React.createElement("span",{className:"inline-block "+className,style:{display:"inline-block",width:size,height:size}})}
  };
  const page={};
  new Function("exports","require",outputText)(page,name=>{assert.ok(name in mods,name);return mods[name]});
  return renderToStaticMarkup(React.createElement(page.default));
}
test("Anmeldung auf schmalen Geräten bleibt lesbar und die Schaltfläche erreichbar",async t=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM || undefined});
  t.after(()=>browser.close());
  const config=require("tailwindcss/loadConfig")(path.join(folder,"tailwind.config.ts"));
  const css=await require("postcss")([require("tailwindcss")({...config,content:[{raw,extension:"tsx"}]})])
    .process(fs.readFileSync(path.join(folder,"styles/globals.css"),"utf8"),{from:undefined});
  for(const [width,height] of [[320,568],[360,642],[390,760],[1440,900]]){
    const p=await browser.newPage({viewport:{width,height},reducedMotion:"reduce",serviceWorkers:"block"});
    p.setDefaultTimeout(3000);
    await p.route("**/*",route=>route.abort());
    for(const paused of [true,false]){
      await p.setContent('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">'+view(paused));
      await p.addStyleTag({content:css.css});
      await p.addStyleTag({content:"*{animation:none!important;transition:none!important}"});
      const email=p.getByLabel("E-Mail",{exact:true});
      assert.equal(await email.getAttribute("placeholder"),"name@beispiel.de");
      assert.equal(await p.getByLabel("Passwort",{exact:true}).getAttribute("type"),"password");
      const b=await p.getByRole("button",{name:"Einloggen",exact:false}).boundingBox();
      const logo=await p.locator("main span").first().boundingBox();
      assert.equal(logo.width,width<640 ? 64 : 96);
      assert.equal(logo.height,logo.width);
      console.log(width,height,paused,Math.round(b.y+b.height));
      assert.ok(b.height>=44 && b.y+b.height<=height);
      if(width<640){
        const field=await p.locator("#password").boundingBox();
        // A21s mit geöffneter Tastatur: 84 px unter dem Passwortfeld.
        assert.ok(b.y + b.height - (field.y + field.height) <= 84);
      }
      assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),width);
      assert.equal(await p.locator('a[href="/portal/signup"]').count(),paused?0:1);
      await email.focus();
      await p.keyboard.press("Tab");
      assert.equal(await p.evaluate(()=>document.activeElement.id),"password");
    }
    await p.close();
  }
});
