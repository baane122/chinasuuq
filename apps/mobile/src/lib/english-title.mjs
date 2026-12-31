// Fast, conservative English labels for common supplier titles. Keep identical
// to the search worker's copy (the Expo archive includes only apps/mobile).
// Unknown or ambiguous products go to the normal translation path on device.
const kinds = [
  [/鞋带/, "shoelaces"], [/鞋垫/, "insoles"], [/鞋架/, "shoe rack"], [/鞋柜/, "shoe cabinet"],
  [/鞋刷/, "shoe brush"], [/鞋套/, "shoe covers"], [/鞋盒/, "shoe box"], [/鞋袋/, "shoe bag"],
  [/篮球鞋/, "basketball shoes"], [/足球鞋/, "football boots"], [/登山鞋/, "hiking shoes"],
  [/跑步鞋|跑鞋/, "running shoes"], [/运动鞋|德训鞋|板鞋|老爹鞋|网鞋/, "sneakers"],
  [/凉鞋/, "sandals"], [/拖鞋/, "slippers"], [/高跟鞋/, "heels"], [/休闲鞋/, "casual shoes"],
  [/雪地靴|短靴|长靴|靴子/, "boots"], [/女鞋|男鞋|童鞋|鞋子/, "shoes"],
  [/电脑包/, "laptop bag"], [/化妆包/, "makeup bag"], [/书包/, "school bag"],
  [/双肩包|背包/, "backpack"], [/斜挎包/, "crossbody bag"], [/单肩包/, "shoulder bag"],
  [/托特包/, "tote bag"], [/手提包|女包|手挽包/, "handbag"], [/旅行包/, "travel bag"],
  [/钱包/, "wallet"], [/拉杆箱|行李箱/, "suitcase"], [/购物袋/, "shopping bag"],
  [/耳机保护套|耳机盒/, "earphone case"], [/手机壳|手机保护套/, "phone case"],
  [/手机支架/, "phone stand"], [/充电宝/, "power bank"], [/数据线/, "data cable"],
  [/充电器/, "charger"], [/蓝牙耳机/, "Bluetooth earphones"], [/头戴式耳机/, "headphones"],
  [/无线耳机/, "wireless earphones"], [/蓝牙音箱/, "Bluetooth speaker"],
  [/表带/, "watch strap"], [/智能手表/, "smartwatch"], [/手表/, "watch"],
  [/连衣裙/, "dress"], [/半身裙/, "skirt"], [/牛仔裤/, "jeans"], [/短裤/, "shorts"],
  [/卫衣/, "sweatshirt"], [/夹克/, "jacket"], [/外套/, "coat"], [/衬衫/, "shirt"],
  [/T恤/i, "T-shirt"], [/太阳镜|墨镜/, "sunglasses"], [/耳环/, "earrings"],
  [/项链/, "necklace"], [/保温杯/, "insulated cup"], [/水壶/, "water bottle"],
  [/炒锅/, "wok"], [/平底锅/, "frying pan"], [/电饭煲/, "rice cooker"],
  [/太阳能板|太阳能电池板/, "solar panel"], [/潜水泵/, "submersible pump"], [/水泵/, "water pump"],
];

const han = /[\u3400-\u9fff\uf900-\ufaff]/u;
const describe = [
  [/减震|缓震/, "cushioned"], [/轻便|轻量/, "lightweight"], [/大码/, "large sizes"],
  [/透气/, "breathable"], [/防滑/, "non-slip"], [/大容量/, "large capacity"],
  [/可折叠|折叠式/, "foldable"], [/长袖/, "long sleeves"], [/短袖/, "short sleeves"],
  [/可调节/, "adjustable"], [/拉链/, "zip closure"],
];
const capitalize = value => value.charAt(0).toUpperCase() + value.slice(1);

export function englishLabel(value) {
  if (typeof value !== "string" || !han.test(value) || /配件|专用|适用|替换|维修|收纳袋|包装|清洗|清洁|模型|图案|玩具|钥匙扣|制作材料|不含|不带|非防滑/.test(value)) return null;
  const kind = kinds.find(([pattern]) => pattern.test(value))?.[1];
  if (!kind) return null;
  const female = /女鞋|女装|女款|女士|女包|女式|女童/.test(value);
  const male = /男鞋|男装|男款|男士|男包|男式|男童/.test(value);
  const audience = /儿童|童鞋|童装|女童|男童/.test(value) ? "Kids’"
    : /男女|情侣/.test(value) || female && male ? "Unisex"
    : female ? "Women’s" : male ? "Men’s" : "";
  const style = /shoes|sneakers|sandals|slippers|boots/.test(kind) && /厚底/.test(value) ? "platform"
    : /飞织|针织/.test(value) ? "knit" : /帆布/.test(value) ? "canvas" : "";
  const name = capitalize([audience, style, kind].filter(Boolean).join(" "));
  const details = describe.filter(([pattern]) => pattern.test(value)).slice(0, 3).map(([, text]) => text);
  return details.length ? name + " · " + capitalize(details.join(", ")) : name;
}

export function englishListings(items) {
  return items.map(item => {
    const title = englishLabel(item.title);
    return title ? { ...item, title, originalTitle: item.originalTitle || item.title } : item;
  });
}
