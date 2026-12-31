import { useMemo } from "react";
import ImageCarousel from "@/components/product/ImageCarousel";

type Props = { images: string[]; title: string };

// Supplier detail rows have no local illustrations or sample photos. Keep the
// cover first and reuse the catalogue viewer for swiping, thumbnails and zoom.
export function ListingGallery({ images, title }: Props) {
  const photos = useMemo(() => Array.from(new Set(
    images.filter(uri => typeof uri === "string" && /^https:\/\//i.test(uri)),
  )).slice(0, 12), [images]);

  return <ImageCarousel images={photos} title={title} inset={false} />;
}
