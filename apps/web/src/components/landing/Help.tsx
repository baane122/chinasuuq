"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowUpRight, Minus, Plus } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { WHATSAPP_NUMBER } from "@/lib/whatsapp";
import { useSupportLink } from "@/lib/whatsappPublished";

const questions = [
  {
    en: ["Can I buy a single item or order in bulk?", "Yes. The minimum is $150 in goods across your cart. You can combine items from different sellers. We’ll confirm each supplier’s minimum quantity in your quote."],
    so: ["Hal shay ama jumlo ma iibsan karaa?", "Haa. Qiimaha guud ee alaabtu waa inuu gaaro ugu yaraan $150. Waxaad isku dari kartaa alaab iibiyeyaal kala duwan ka timid. Waxaan kuu xaqiijin doonnaa tirada ugu yar ee iibiye kastaa kaa rabo."],
  },
  {
    en: ["How do I pay?", "Requesting a quote is free. Once you approve the price, you can pay by ZAAD, EVC Plus, Sahal or bank transfer. Ask us on WhatsApp about other methods available in your city."],
    so: ["Sideen u bixiyaa lacagta?", "Codsiga qiimuhu waa bilaash. Markaad oggolaato qiimaha, ku bixi ZAAD, EVC Plus, Sahal ama bangi. WhatsApp naga weydii hababka kale ee magaaladaada laga isticmaalo."],
  },
  {
    en: ["How much is the service fee?", "We apply one rate to all the goods in your cart. It’s 8% for $150–$500, 6% for $500.01–$2,000 and 5% above $2,000. We calculate freight separately."],
    so: ["Waa imisa khidmadda adeeggu?", "Hal boqolley ayaan ku xisaabinnaa wadarta qiimaha alaabta. Khidmaddu waa 8% haddii qiimuhu yahay $150–$500, 6% haddii uu yahay $500.01–$2,000 iyo 5% haddii uu ka badan yahay $2,000. Rarista si gaar ah ayaan u xisaabinnaa."],
  },
  {
    en: ["What if something is wrong with my order?", "We check your items in China and contact you about any issues before shipping. If you spot a problem after delivery, send us photos and your order number within seven days so we can review your options."],
    so: ["Haddii alaabtu cilad leedahay maxaan sameeyaa?", "Shiinaha ayaan ku hubinnaa alaabta, wixii cillad ahna waan kuu sheegaynaa ka hor rarista. Haddii aad cilad aragto markaad hesho, toddoba maalmood gudahood noogu soo dir sawirro iyo lambarka dalabka."],
  },
  {
    en: ["Are customs fees included?", "Fees depend on the product and its value. Ask for the estimated customs cost when you request a quote. Customs officials determine the final amount on arrival."],
    so: ["Canshuurta kastamku ma ku jirtaa qiimaha?", "Canshuurtu waxay ku xiran tahay nooca alaabta iyo qiimaheeda. Weydii qiyaasta marka aad qiimaha codsanayso. Kastamka ayaa go’aamiya qadarka ugu dambeeya marka alaabtu timaaddo."],
  },
  {
    en: ["How do I follow my delivery?", "Open Track Order and enter the order reference on your receipt. You can also find it under My Orders in the ChinaSuuq app."],
    so: ["Sideen ula socdaa dalabkayga?", "Fur Raac dalabka oo geli lambarka ku qoran rasiidkaaga. Waxa kale oo aad ka heli kartaa qaybta Dalabyadayda ee abka ChinaSuuq."],
  },
  {
    en: ["How do I place an order?", "Describe your products, quantity and destination in a quote request, or shop in the Android app. We send you a price in US dollars before buying from the supplier."],
    so: ["Sideen u dalbadaa?", "Noo sheeg nooca alaabta, tirada iyo magaalada aad rabto in laguu geeyo ama ka iibso abka Android. Qiimaha doolarka ayaan kuu soo diraynaa ka hor inta aanan iibsan."],
  },
  {
    en: ["Can I ship any product?", "Some items are restricted by carriers or customs. Check with our team before buying if you’re unsure whether your item can ship."],
    so: ["Alaab kasta ma soo rari karaa?", "Shirkadaha rarka ama kastamka ayaa xaddida alaabta qaarkeed. Haddii aadan hubin, nala soo xiriir ka hor iibsiga."],
  },
];

export default function Help({ standalone = false }: { standalone?: boolean }) {
  const { locale } = useI18n();
  const supportLink = useSupportLink();
  const so = locale === "so";
  const [open, setOpen] = useState<number | null>(null);
  const Heading = standalone ? "h1" : "h2";

  return (
    <section id="help" className="sf-wrap sf-section sf-columns sf-reveal">
      <div>
        <Heading className="sf-title">{so ? "Su’aalaha guud" : "Common questions"}<em>.</em></Heading>
        <p className="sf-body">{so ? "Waad nagula hadli kartaa Soomaali ama Ingiriisi." : "Talk to our team in Somali or English."}</p>
        <a href={supportLink} target="_blank" rel="noopener noreferrer" className="sf-text-link">
          {so ? "Nagala hadal WhatsApp" : "Chat on WhatsApp"} <ArrowUpRight />
        </a>
        {!standalone && (
          <Link className="sf-quote-browse" href="/help">
            {so ? "Dhammaan su’aalaha" : "See all questions"}
          </Link>
        )}
        {standalone && (
          <div className="mt-4 grid justify-items-start gap-2 text-sm font-medium">
            <a href={`tel:+${WHATSAPP_NUMBER}`}>+{WHATSAPP_NUMBER}</a>
            <a href="mailto:support@chinasuuq.com">support@chinasuuq.com</a>
          </div>
        )}
      </div>
      <div className="sf-steps sf-faq">
        {questions.slice(0, standalone ? questions.length : 5).map((question, index) => (
          <div key={question.en[0]}>
            <h3>
              <button aria-expanded={open === index} aria-controls={`faq-${index}`}
                onClick={() => setOpen(open === index ? null : index)}>
                {question[locale][0]}
                {open === index ? <Minus /> : <Plus />}
              </button>
            </h3>
            <div id={`faq-${index}`} className="sf-answer" aria-hidden={open !== index}>
              <div><p>{question[locale][1]}</p></div>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
