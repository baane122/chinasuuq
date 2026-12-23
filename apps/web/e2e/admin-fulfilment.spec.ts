import {test,expect} from "./export-fixture";
const user={id:"00000000-0000-0000-0000-000000000001",email:"staff@example.invalid",role:"authenticated"};
const orderId="00000000-0000-0000-0000-000000000011";
const linkedPackage="00000000-0000-0000-0000-000000000012";
const unrelatedPackage="00000000-0000-0000-0000-000000000013";
const shipmentId="00000000-0000-0000-0000-000000000014";
const pack={id:linkedPackage,barcode:"BOX-LINKED",order_id:orderId,status:"shipped",weight_kg:null,received_at:null};
const unlinked={id:unrelatedPackage,barcode:"BOX-OTHER",order_id:null,status:"received",weight_kg:2,received_at:"2026-12-20"};
test.beforeEach(async({page})=>{
 test.skip(process.env.E2E_OFFLINE!=="1","Synthetic export only");
 await page.addInitScript(account=>localStorage.setItem("sb-athkmrvsaijwgsyvwrbp-auth-token",JSON.stringify({access_token:"offline",refresh_token:"offline",expires_at:Math.floor(Date.now()/1000)+3600,user:account,token_type:"bearer"})),user);
 await page.route("https://*.supabase.co/**",route=>{
  const path=new URL(route.request().url()).pathname; let json:unknown=[];
  if(path.endsWith("/auth_context"))json={role:"super_admin",is_super_admin:true,is_staff:true,active:true,authenticated:true};
  if(path.endsWith("/user"))json=user;
  if(path.endsWith("/profiles"))json={role:"super_admin"};
  if(path.endsWith("/admin_orders_view"))json=[{id:orderId,reference:"CS-LINKED",order_number:"CS-LINKED",status:"warehouse"}];
  if(path.endsWith("/warehouse_packages"))json=route.request().url().includes("id=in")?[pack]:[pack,unlinked];
  if(path.endsWith("/shipments"))json=[{id:shipmentId,reference:"SHIP-LINK",method:"sea",origin:"Yiwu",destination:"Hargeisa",status:"delivered",order_id:orderId,total_packages:1,created_at:"2026-12-01",estimated_arrival:"2026-12-15"}];
  if(path.endsWith("/shipment_packages"))json=[{package_id:linkedPackage,order_id:orderId}];
  return route.fulfill({json,headers:{"content-range":"*/0","access-control-expose-headers":"content-range"}});
 });
});
test("warehouse shows linked customer stage and honest unknown measurements",async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await page.goto("/admin/warehouse/");
 const row=page.getByRole("row").filter({hasText:"BOX-LINKED"});
 await expect(row.getByText("In warehouse",{exact:true})).toBeVisible();
 await expect(row.getByRole("link",{name:/CS-LINKED/})).toHaveAttribute("href","/admin/orders/?open="+orderId);
 await expect(row.locator('[data-label="Weight"]')).toHaveText("—");
 await expect(row.locator('[data-label="Received"]')).toHaveText("—");
 await page.getByRole("button",{name:/^Shipped/}).click();
 await expect(page.getByText("BOX-OTHER",{exact:true})).toHaveCount(0);
 await expect(page.getByText("BOX-LINKED",{exact:true})).toBeVisible();
 expect(await page.locator(".admin-body").evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThanOrEqual(1);
});
test("shipment manifest uses explicit assignment and keeps order review separate",async({page})=>{
 let writes=0;
 page.on("request",r=>{if(r.method()==="POST"&&r.url().includes("/admin_mutate"))writes++});
 await page.goto("/admin/shipments/");
 await page.getByRole("button",{name:"SHIP-LINK",exact:true}).first().click();
 const drawer=page.getByRole("dialog",{name:"Shipment details"});
 const manifest=drawer.getByRole("region",{name:"Warehouse manifest"});
 await expect(manifest.getByText("BOX-LINKED",{exact:true})).toBeVisible();
 await expect(manifest.getByText("BOX-OTHER",{exact:true})).toHaveCount(0);
 await expect(manifest.getByRole("link",{name:"View package"})).toHaveAttribute("href","/admin/warehouse/?package="+linkedPackage);
 await expect(drawer.getByRole("link",{name:"Review customer status"})).toHaveAttribute("href","/admin/orders/?open="+orderId);
 expect(writes).toBe(0);
});
