import { expect,test } from "./export-fixture";
test("finance desk reports booked vs target and persists only internal cost fields",async({page})=>{
 test.skip(process.env.E2E_OFFLINE!=="1","Needs isolated mocked staff session");
 const user={id:"00000000-0000-0000-0000-000000000001",email:"finance@example.invalid",role:"authenticated",user_metadata:{full_name:"Finance staff"}};
 const o={id:"00000000-0000-0000-0000-000000000010",reference:"CS-FINANCE-1",status:"delivered",payment_status:"confirmed",currency:"USD",subtotal_usd:500,service_fee_usd:25,total_usd:555,amount_paid_usd:555,shipping_estimate_usd:30,created_at:new Date().toISOString()};
 let cost:Record<string,unknown>|null=null;const writes:string[]=[];
 await page.setViewportSize({width:320,height:800});
 await page.addInitScript(u=>localStorage.setItem("sb-athkmrvsaijwgsyvwrbp-auth-token",JSON.stringify({access_token:"offline",refresh_token:"offline",expires_at:Math.floor(Date.now()/1000)+3600,user:u,token_type:"bearer"})),user);
 await page.route("https://*.supabase.co/**",async route=>{
  const req=route.request(),url=new URL(req.url()),name=url.pathname.split("/").pop();
  let json:unknown=[];
  if(name==="auth_context")json={role:"super_admin",is_staff:true,is_super_admin:true,active:true,authenticated:true};
  if(name==="user")json=user;
  if(name==="profiles")json={role:"super_admin"};
  if(name==="can_manage_order_profit")json=true;
  if(name==="orders"&&req.method()==="GET"&&url.searchParams.get("select")?.replaceAll(" ","").startsWith("id,reference,status,payment_status"))json=[o];
  if(name==="order_profit_costs"){
    if(req.method()==="POST"||req.method()==="PATCH"){
      writes.push(req.method());cost={...req.postDataJSON(),order_id:o.id,updated_at:"2026-12-23T05:00:00Z"};json={order_id:o.id};
    }else if(req.method()==="DELETE"){writes.push("DELETE");cost=null;json={order_id:o.id};}
    else json=cost?[cost]:[];
  }
  if(url.pathname.includes("/rest/v1/orders")&&req.method()!=="GET"&&req.method()!=="HEAD")throw Error("No order writes permitted");
  return route.fulfill({json,headers:{"content-range":"*/"+(Array.isArray(json)?json.length:1),"access-control-expose-headers":"content-range"}});
 });
 await page.goto("/admin/revenue/");
 await expect(page.getByRole("heading",{name:"Revenue & profitability"})).toBeVisible();
 await expect(page.getByText(/Booked fee differs from target by -\$15.00/)).toBeVisible();
 await page.getByRole("button",{name:"Add costs"}).click();
 await page.getByLabel("Actual supplier cost").fill("500");
 await page.getByLabel("Freight, duties & delivery paid").fill("25");
 await page.getByLabel("Payment / FX fees").fill("3");
 await page.getByLabel("Handling, staff & allocated overhead").fill("7");
 await page.getByLabel("Refunds / credits / discounts not in order total").fill("0");
 await page.getByRole("button",{name:"Save costs"}).click();
 await expect(page.getByRole("button",{name:"Edit costs"})).toBeVisible();
 expect(writes).toEqual(["POST"]);
 await expect(page.getByText("$20.00",{exact:true}).first()).toBeVisible();
 await page.getByRole("button",{name:"Edit costs"}).click();
 await page.getByLabel("Payment / FX fees").fill("4");
 await page.getByRole("button",{name:"Save costs"}).click();
 await expect(page.getByText("$19.00",{exact:true}).first()).toBeVisible();
 expect(writes).toEqual(["POST","PATCH"]);
 await page.getByRole("button",{name:"Edit costs"}).click();
 await page.getByRole("button",{name:"Clear cost record"}).click();
 await page.getByRole("button",{name:"Yes, clear"}).click();
 await expect(page.getByRole("button",{name:"Add costs"})).toBeVisible();
 expect(writes).toEqual(["POST","PATCH","DELETE"]);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.getByLabel("Merchandise (USD)").fill("2500");
 await expect(page.getByText("$125.00",{exact:true})).toBeVisible();
 await page.setViewportSize({width:1366,height:900});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
