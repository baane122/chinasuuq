import type { Page } from "@playwright/test";
import { stat } from "node:fs/promises";
import apk from "../../mobile/apk-manifest.json";
import { test, expect } from "./export-fixture";

async function staff(page: Page, role: "staff"|"super_admin" = "super_admin", failedDb = false, manager = false) {
  const user={id:"00000000-0000-0000-0000-000000000002",email:"settings@example.invalid",role:"authenticated"};
  await page.addInitScript(account=>localStorage.setItem("sb-athkmrvsaijwgsyvwrbp-auth-token",JSON.stringify({
    access_token:"offline",refresh_token:"offline",expires_at:Math.floor(Date.now()/1000)+3600,user:account,token_type:"bearer",
  })),user);
  const methods: string[]=[];
  await page.route("https://*.supabase.co/**",async route=>{
    const req=route.request(); const path=new URL(req.url()).pathname;
    let data:unknown=[];
    if(path.endsWith("/auth_context"))data={role,is_staff:true,is_super_admin:role==="super_admin",authenticated:true,active:true};
    if(path.endsWith("/profiles"))data={role};
    if(path.endsWith("/staff_profiles"))data=[{role:"operations_director",is_super_admin:false}];
    if(path.endsWith("/permissions") && manager)data=[{permission:"manage_roles"}];
    if(path.endsWith("/user"))data=user;
    if(path.endsWith("/marketplace-credentials"))data={ok:true,can_manage:role==="super_admin"||manager,activation:"manual_gateway_setup_required",providers:[{provider:"apish",configured:false,updated_at:null},{provider:"apify",configured:false,updated_at:null}]};
    if(path.endsWith("/ai-settings")){
      methods.push(req.method()); data={ok:true,is_configured:false,secure_key_editor:true,can_manage:role==="super_admin"||manager,tasks:[]};
    }
    if(failedDb&&path.endsWith("/landing_page"))return route.fulfill({status:503,json:{error:"unavailable"}});
    return route.fulfill({json:data,headers:{"content-range":"*/0","access-control-expose-headers":"content-range"}});
  });
  await page.route("https://export.invalid/api/admin/marketplace-usage",route=>route.fulfill({status:503,json:{error:"setup_required"}}));
  await page.route("https://export.invalid/",route=>route.request().method()==="HEAD"?route.fulfill({status:200,headers:{"content-type":"text/html"}}):route.fallback());
  await page.route("https://export.invalid/app/chinasuuq.apk?*", async route => {
    if (route.request().method() !== "HEAD") return route.fallback();
    const { size } = await stat("out/app/chinasuuq.apk");
    return route.fulfill({ status: 200, headers: { "content-length": String(size) } });
  });
  return methods;
}

test.beforeEach(()=>test.skip(process.env.E2E_OFFLINE!=="1","Synthetic staff and isolated export only"));

test("platform controls reach real existing editors and health separates failures from defaults",async({page})=>{
  await staff(page,"super_admin",true);
  await page.setViewportSize({width:375,height:812});
  await page.goto("/admin/settings/");
  await page.getByRole("button",{name:"App & Website",exact:true}).click();
  const controls=page.getByRole("region",{name:"App and website controls"});
  if(process.env.SETTINGS_QA){await page.screenshot({path:process.env.SETTINGS_QA+"/settings-mobile.png",fullPage:true}); await page.setViewportSize({width:1440,height:980}); await page.screenshot({path:process.env.SETTINGS_QA+"/settings-desktop.png",fullPage:true}); await page.setViewportSize({width:375,height:812});}
  for(const [name,href] of [["Mobile home","/admin/mobile/"],["Website studio","/admin/landing/"],["WhatsApp templates","/admin/whatsapp/"],["Unified search","/admin/market-search/"]]){
    await expect(controls.getByRole("link",{name:new RegExp(name)})).toHaveAttribute("href",href);
  }
  await page.getByRole("button",{name:"System Health",exact:true}).click();
  await page.getByRole("button",{name:"Run health check"}).click();
  const health=page.getByRole("region",{name:"Platform health"});
  // Health results appear together after the slowest check (10 second timeout).
  await expect(health.getByText("Download · build " + apk.androidVersionCode, { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(health.getByText("Download is available · " + (apk.bytes / 1_000_000).toFixed(1) + " MB")).toBeVisible();
  await expect(health.getByText("Database read failed.")).toBeVisible();
  await expect(health.getByText("Publication store could not be read.")).toBeVisible();
  await expect(health.getByText("Built-in defaults · no custom publication yet.").first()).toBeVisible();
  await expect(health.getByText("Gateway setup or server connection still required.")).toBeVisible();
  await expect(health.getByText("Not measured",{exact:true}).first()).toBeVisible();
  expect(await page.locator(".admin-body").evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThanOrEqual(1);
});

test("active superadmin can enter a first AI provider after an explicit metadata GET",async({page})=>{
  const methods=await staff(page);
  await page.goto("/admin/settings/?tab=ai%20provider");
  await expect(page.getByLabel("Global Default Provider API key",{exact:true})).toBeVisible();
  await expect(page.getByLabel("Global Default Provider API key",{exact:true})).toHaveAttribute("type","password");
  expect(methods).toEqual(["GET"]);
});

test("existing database permissions preserve provider status but keep new secrets out of the editor",async({page})=>{
  const methods=await staff(page);
  await page.route("**/functions/v1/ai-settings", route=>route.fulfill({json:{ok:true,is_configured:true,model:"configured-model",tasks:[]}}));
  await page.goto("/admin/settings/?tab=ai%20provider");
  await expect(page.getByText("Configured · not tested",{exact:true})).toBeVisible();
  await expect(page.getByText("Model: configured-model")).toBeVisible();
  await expect(page.getByLabel("Global Default Provider API key",{exact:true})).toHaveCount(0);
  await expect(page.getByText(/New credential entry is paused/)).toBeVisible();
  expect(methods).toEqual([]);
});

test("authorized staff can enter a provider key without exposing a stored value",async({page})=>{
  await staff(page,"staff",false,true);
  await page.goto("/admin/settings/?tab=ai%20provider");
  const key=page.getByLabel("Global Default Provider API key",{exact:true});
  await expect(key).toBeVisible();
  await expect(key).toHaveValue("");
});

test("marketplace key editor saves protected key without activating a provider",async({page})=>{
  await staff(page,"staff",false,true);
  let saves=0;
  await page.route("**/functions/v1/marketplace-credentials",route=>{
    const req=route.request();
    const data={ok:true,can_manage:true,activation:"manual_gateway_setup_required"};
    if(req.method()==="POST"){
      expect(req.postDataJSON()).toEqual({provider:"apish",api_key:"synthetic-only-key"});
      saves++;
      return route.fulfill({json:{...data,providers:[{provider:"apish",configured:true,updated_at:"2026-12-23T05:00:00Z"}]}});
    }
    return route.fulfill({json:{...data,providers:[{provider:"apish",configured:false,updated_at:null},{provider:"apify",configured:false,updated_at:null}]}});
  });
  await page.goto("/admin/settings/?tab=api%20provider");
  const editor=page.getByRole("region",{name:"Marketplace API credentials"});
  const key=editor.getByLabel("API.SH API key",{exact:true});
  await expect(key).toHaveAttribute("type","password");
  await key.fill("synthetic-only-key");
  await editor.getByRole("button",{name:"Save API.SH key",exact:true}).click();
  await expect(editor.getByText("Key stored",{exact:true})).toBeVisible();
  await expect(key).toHaveValue("");
  await expect(editor.getByText(/activation and budget limits remain unchanged/)).toBeVisible();
  expect(saves).toBe(1);
});
