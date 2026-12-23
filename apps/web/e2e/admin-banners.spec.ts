import { test, expect } from "./export-fixture";
import type { Page } from "@playwright/test";
import { defaultHome, mobileHomeSchema, type MobileHome } from "../src/lib/admin/mobileContent";

type Row = {key:string; value:MobileHome; updated_at:string};

async function editor(page: Page, role = "super_admin", offline = false) {
  const account = { id:"00000000-0000-0000-0000-000000000004",email:"banners@example.invalid",role:"authenticated" };
  await page.addInitScript(user => localStorage.setItem("sb-athkmrvsaijwgsyvwrbp-auth-token",JSON.stringify({
    access_token:"offline",refresh_token:"offline",expires_at:Math.floor(Date.now()/1000)+3600,user,token_type:"bearer",
  })),account);
  const writes: Row[] = [];
  const uploads: string[] = [];
  let row: Row | null = null;
  await page.route("https://*.supabase.co/**", async route => {
    const req = route.request();
    const url = new URL(req.url());
    const end = url.pathname.split("/").at(-1);
    let json: unknown = [];
    if (end==="auth_context") json = {role,is_staff:true,is_super_admin:role==="super_admin",active:true,authenticated:true};
    if (end==="user") json = account;
    if (end==="profiles") json = {role};
    if (end==="staff_profiles") json = [{role:"warehouse_staff",is_super_admin:false}];
    if (end==="mobile_home") {
      if (offline) return route.fulfill({status:403,json:{code:"42501",message:"Unavailable"}});
      if (req.method()==="GET") {
        expect(url.searchParams.get("key")).toBe("eq.home_v1");
        json = row ? [row] : [];
      } else {
        expect(role).toBe("super_admin");
        const payload = req.postDataJSON();
        expect(payload.updated_at).toBeUndefined();
        if (req.method()==="POST") {
          expect(row).toBeNull();
          expect(payload.key).toBe("home_v1");
        } else {
          expect(req.method()).toBe("PATCH");
          expect(url.searchParams.get("key")).toBe("eq.home_v1");
          if (url.searchParams.get("updated_at")!== "eq."+row?.updated_at) return route.fulfill({json:[]});
        }
        row = {key:"home_v1",value:mobileHomeSchema.parse(payload.value),updated_at:new Date(1797975600000+writes.length*1000).toISOString()};
        writes.push(row);
        json = row;
      }
    }
    if (url.pathname.includes("/object/mobile-banners/")) {
      expect(req.method()).toBe("POST");
      expect(req.headers()["x-upsert"]).toBe("false");
      expect(req.postDataBuffer()?.includes(Buffer.from("WEBP"))).toBe(true);
      uploads.push(end!);
      json = {Key:"mobile-banners/"+end};
    }
    if (url.pathname.includes("/object/public/mobile-banners/")) return route.fulfill({path:"public/images/unified/recipient.webp"});
    return route.fulfill({json,headers:{"content-range":"*/1","access-control-expose-headers":"content-range"}});
  });
  await page.goto("/admin/mobile/");
  return { writes, uploads, conflict:() => { row={ key:"home_v1",value:defaultHome,updated_at:"2026-12-23T12:00:07Z" }; } };
}

test.beforeEach(()=>test.skip(process.env.E2E_OFFLINE!=="1","Synthetic staff session and isolated export only"));

test("banner publication checks both languages, schedule, draft recovery, history and conflicts", async ({page}) => {
  const f = await editor(page);
  const first = page.getByLabel("First line",{exact:true});
  const publish = page.getByRole("button",{name:"Publish banners"});
  const confirm = page.getByRole("button",{name:"Publish now"});
  await expect(first).toBeEnabled();
  await first.fill("  ");
  await expect(publish).toBeDisabled();
  await first.fill("Shop Yiwu");
  await page.getByRole("button",{name:"Soomaali",exact:true}).click();
  await first.fill("Ka iibso Yiwu");
  await page.getByLabel("Button destination").selectOption("yiwugo");
  await page.getByRole("button",{name:/^peach$/i}).click();
  await page.getByLabel("Preview city").selectOption("Berbera");
  await expect(page.getByRole("region",{name:"App preview"})).toContainText("ilaa Berbera.");
  await page.getByLabel("Starts",{exact:true}).fill("2030-06-05T12:25");
  await page.getByLabel("Ends",{exact:true}).fill("2030-06-04T12:25");
  await expect(publish).toBeDisabled();
  await page.getByLabel("Ends",{exact:true}).fill("2030-06-06T12:25");
  await page.getByLabel("Seconds per banner").selectOption("10");
  await page.getByLabel("Move banner 1 down").click();
  await page.reload();
  await page.getByRole("button",{name:"Resume draft"}).click();
  await page.getByLabel("Edit banner 2").click();
  await expect(first).toHaveValue("Shop Yiwu");
  await publish.click();
  await page.getByRole("button",{name:"Cancel",exact:true}).click();
  expect(f.writes).toHaveLength(0);
  await publish.click();
  await confirm.click();
  await expect(page.getByText(/Banners published in English/)).toBeVisible();
  expect(f.writes[0].value.rotationSeconds).toBe(10);
  expect(f.writes[0].value.slides[1]).toMatchObject({id:"shopper",en:{line1:"Shop Yiwu"},so:{line1:"Ka iibso Yiwu"},tone:"peach",action:"yiwugo",startsAt:"2030-06-05T09:25:00.000Z"});
  await page.getByRole("button",{name:"Restore previous to draft"}).click();
  await publish.click();
  await confirm.click();
  await expect(page.getByText(/Banners published in English/)).toBeVisible();
  expect(f.writes[1].value).toEqual(defaultHome);
  await first.fill("Another update");
  f.conflict();
  await publish.click();
  await confirm.click();
  await expect(page.getByText(/published banners changed/)).toBeVisible();
  await expect(publish).toBeDisabled();
  expect(f.writes).toHaveLength(2);
});

test("banner CRUD, custom WebP and responsive layout", async ({page}) => {
  const f = await editor(page);
  await expect(page.getByLabel("First line",{exact:true})).toBeEnabled();
  for (const width of [1440,1024,768,390,320]) {
    await page.setViewportSize({width,height:990});
    await page.evaluate(()=>document.fonts.ready);
    if (process.env.BANNER_QA) await page.screenshot({path:process.env.BANNER_QA+"/home-"+width+".png"});
    expect(await page.locator(".admin-body").evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThanOrEqual(1);
  }
  await page.getByLabel("Duplicate banner").click();
  await expect(page.getByLabel("Show banner")).not.toBeChecked();
  await page.getByLabel("Delete banner").click();
  await page.getByRole("dialog").getByRole("button",{name:"Remove",exact:true}).click();
  await page.getByRole("button",{name:"Add banner"}).click();
  await page.getByLabel("Upload banner photo").setInputFiles("public/images/unified/recipient.webp");
  await expect(page.getByRole("button",{name:"Replace",exact:true})).toBeVisible();
  expect(f.uploads[0]).toMatch(/^[a-f0-9-]{36}\.webp$/);
  await page.getByLabel("Show banner").check();
  await page.getByLabel("Auto-rotate").uncheck();
  await page.getByRole("button",{name:"Review & publish"}).click();
  await page.getByRole("button",{name:"Publish now"}).click();
  await expect(page.getByText(/Banners published in English/)).toBeVisible();
  expect(f.writes[0].value.slides).toHaveLength(4);
  expect(f.writes[0].value.autoplay).toBe(false);
  expect(f.writes[0].value.slides[3].image).toContain("/mobile-banners/"+f.uploads[0]);
});

test("banner controls reject read-only and unavailable publications", async ({page}) => {
  const f=await editor(page,"staff");
  await expect(page.getByText(/Read only. A publishing/)).toBeVisible();
  await expect(page.getByLabel("First line",{exact:true})).toBeDisabled();
  await expect(page.getByRole("button",{name:"Publish banners"})).toHaveCount(0);
  expect(f.writes).toHaveLength(0);
  const g=await editor(page,"super_admin",true);
  await expect(page.getByRole("button",{name:"Reload banners"})).toBeVisible();
  await expect(page.getByRole("button",{name:"Publish banners"})).toBeDisabled();
  expect(g.writes).toHaveLength(0);
});
