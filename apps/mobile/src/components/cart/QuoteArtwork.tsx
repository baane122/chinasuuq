import React, { forwardRef, useEffect, useState } from "react";
import { StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { Plane, Ship } from "lucide-react-native";
import type { BasketReview } from "@/lib/basketReview";
import { COLORS, FONTS } from "@/lib/theme";

type Item = BasketReview["lines"][number];
type Props = {
  review: BasketReview;
  reference: string;
  onSettled: (id: string) => void;
};

function Photo({ item, index, onSettled, compact }: {
  item: Item; index: number; compact: boolean; onSettled: Props["onSettled"];
}) {
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const src = item.imageOptions[attempt];
  useEffect(() => {
    if (!src || loaded) { onSettled(item.id); return; }
    const timer = setTimeout(() => setAttempt(attempt + 1), 5500);
    return () => clearTimeout(timer);
  }, [attempt, item.id, loaded, onSettled, src]);
  return (
    <View style={[s.photo, compact && s.small]}>
      {src ? <Image key={attempt} source={typeof src === "string" ? { uri: src } : src}
        style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="memory-disk" transition={0}
        onLoad={() => setLoaded(true)} onError={() => setAttempt(attempt + 1)} />
        : <Text style={s.tag}>#{index + 1}</Text>}
    </View>
  );
}

// Only this view becomes the shareable image. Delivery notes, phone numbers,
// payment accounts and the surrounding controls are kept outside the capture.
export const QuoteArtwork = forwardRef<React.ComponentRef<typeof View>, Props>(function QuoteArtwork({ review, reference, onSettled }, ref) {
  const { lines, pieces, title, payment, city, mode, method, so, rows, subtotalWithFee, freight } = review;
  const { width, fontScale } = useWindowDimensions();
  const compact = width < 370 || fontScale > 1.2;
  const l = (en: string, somali: string) => so ? somali : en;
  const Vehicle = mode === "air" ? Plane : Ship;
  const amount = freight === null ? subtotalWithFee : rows[3][1];
  const before = l("Before freight", "Ka hor rarista");
  return (
    <View ref={ref} collapsable={false} testID="quote-artwork" style={s.paper}>
      <LinearGradient colors={["#FFF8EF", "#FFE5CA", "#FFD3AC"]} start={{x:0,y:0}} end={{x:1,y:1}} style={s.head}>
        <View style={s.line}>
          <View style={s.brand}>
            <Image source={require("../../../assets/images/icon.png")} style={s.logo} contentFit="contain" transition={0}/>
            <Text style={s.word}>China<Text style={{color:COLORS.primary}}>Suuq</Text></Text>
          </View>
          <View style={s.badge}><Text style={s.tag}>{l("UNPAID","LAMA BIXIN")}</Text></View>
        </View>
        <View style={s.line}>
          <Text style={s.title}>{title}</Text>
          <Text style={s.ref}>{reference}</Text>
        </View>
        <View style={s.lane}>
          <Text style={s.route}>{l("China", "Shiinaha")}</Text>
          <View style={s.track}/><Vehicle size={18} color="#AC4200" strokeWidth={2.2}/><View style={s.track}/>
          <Text style={s.route}>{city}</Text>
        </View>
      </LinearGradient>
      <View style={s.body}>
        <View style={s.line}>
          <Text style={s.tag}>{review.supplierUnits
            ? lines.length + " " + l(lines.length === 1 ? "PRODUCT" : "PRODUCTS", "NOOC")
            : pieces + " " + l(pieces === 1 ? "PIECE" : "PIECES", "XABBO")}</Text>
          <Text style={s.muted}>{method} · USD</Text>
        </View>
        {lines.map((item, index) => (
          <View key={item.id} style={s.row}>
            <Photo item={item} index={index} compact={compact} onSettled={onSettled}/>
            <View style={s.grow}>
              <Text style={s.product}>{item.title}</Text>
              {!!(item.source || item.variant) && <Text style={s.muted}>{[item.source,item.variant].filter(Boolean).join(" · ")}</Text>}
              <View style={s.line}>
                <Text style={s.meta}>{item.quantity} × {item.approximate ? "≈" : ""}{item.each}</Text>
                <Text style={s.price}>{item.amount}</Text>
              </View>
            </View>
          </View>
        ))}
        <View style={s.totals}>
          {rows.slice(0,3).map(([label,value]) => (
            <View key={label} style={s.line}>
              <Text style={[s.meta, s.shrink]}>{label}</Text>
              <Text style={s.price}>{value}</Text>
            </View>
          ))}
          {!!payment && <View style={s.line}><Text style={s.meta}>{l("Preferred payment","Habka la doorbiday")}</Text><Text style={s.price}>{payment}</Text></View>}
          {freight !== null && !!subtotalWithFee && <View style={s.line}><Text style={s.meta}>{before}</Text><Text style={s.price}>{subtotalWithFee}</Text></View>}
        </View>
        <LinearGradient colors={["#FFE7CF","#FFCF9F"]} start={{x:0,y:0}} end={{x:1,y:1}} style={s.sum}>
          <Text style={s.label}>{freight === null && subtotalWithFee ? before : rows[3][0]}</Text>
          <Text style={s.total}>{amount || rows[3][1]}</Text>
        </LinearGradient>
        <Text style={s.muted}>{l("Please confirm availability, prices and freight.","Fadlan xaqiiji helitaanka, qiimaha iyo rarista.")}</Text>
      </View>
      <View style={s.foot}><Text style={s.site}>chinasuuq.com</Text><Text style={s.tag}>{reference}</Text></View>
    </View>
  );
});

const s=StyleSheet.create({
  paper:{backgroundColor:"#fff",borderRadius:22,borderWidth:1,borderColor:"#EADCCE",overflow:"hidden"},
  head:{padding:16,gap:13},
  line:{flexDirection:"row",justifyContent:"space-between",alignItems:"center",gap:6,flexWrap:"wrap"},
  brand:{flexDirection:"row",alignItems:"center",gap:6},
  word:{fontSize:20,letterSpacing:-1.1,fontFamily:FONTS.bold,color:COLORS.black},
  logo:{width:32,height:32,borderRadius:9},
  badge:{backgroundColor:"#FFFFFFCA",paddingHorizontal:9,paddingVertical:5,borderRadius:14},
  tag:{fontSize:11,letterSpacing:0.5,fontFamily:FONTS.bold,color:"#943C04"},
  title:{fontFamily:FONTS.bold,fontSize:19,letterSpacing:-0.6,color:COLORS.black,flexShrink:1},
  ref:{fontFamily:FONTS.medium,fontSize:12,color:"#704329"},
  lane:{flexDirection:"row",alignItems:"center",gap:6},
  route:{fontFamily:FONTS.semibold,fontSize:14,color:"#623116",flexShrink:1},
  track:{flex:1,height:1,backgroundColor:"#D68950"},
  body:{paddingHorizontal:14,paddingTop:13,paddingBottom:10,gap:11},
  row:{flexDirection:"row",alignItems:"center",gap:11,paddingBottom:11,borderBottomColor:"#F0E7DF",borderBottomWidth:1},
  grow:{flex:1,gap:4},shrink:{flexShrink:1},
  photo:{width:76,height:76,borderRadius:15,backgroundColor:"#FBF5ED",alignItems:"center",justifyContent:"center",overflow:"hidden"},
  small:{width:58,height:58},
  product:{fontFamily:FONTS.bold,fontSize:15,letterSpacing:-0.35,color:COLORS.black},
  price:{fontFamily:FONTS.bold,fontSize:15,letterSpacing:-0.25,color:COLORS.black,fontVariant:["tabular-nums"]},
  muted:{fontFamily:FONTS.medium,fontSize:12,lineHeight:17,color:"#716458"},
  meta:{fontFamily:FONTS.medium,fontSize:14,color:"#594D43"},
  totals:{gap:7,paddingTop:2},
  sum:{flexDirection:"row",flexWrap:"wrap",justifyContent:"space-between",alignItems:"center",borderRadius:14,gap:5,paddingHorizontal:12,paddingVertical:11},
  label:{fontFamily:FONTS.semibold,fontSize:14,color:"#552A12"},
  total:{fontFamily:FONTS.bold,fontSize:22,letterSpacing:-0.9,color:"#321D0E"},
  foot:{flexDirection:"row",alignItems:"center",justifyContent:"space-between",padding:14,flexWrap:"wrap",gap:6,backgroundColor:"#FFF6EA"},
  site:{color:"#5B3320",fontSize:12,fontFamily:FONTS.bold},
});
