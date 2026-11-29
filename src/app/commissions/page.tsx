import mockups from "@/data/commission-mockups.json";
import Link from "next/link";
import { FilePlus2, ListChecks } from "lucide-react";
import { ArtistWorkCommissionBrowser, type CommissionArtwork } from "@/components/commissions/ArtistWorkCommissionBrowser";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { lockedPortfolioPreview, resolvePortfolioImage } from "@/lib/portfolio-media";

export default async function CommissionsPage() {
  const supabase = await createSupabaseServerClient();
  const [{ data: portfolioRows }, { data: serviceRows }, { data: approvedRows }] = await Promise.all([
    supabase.from("portfolios").select("id,artist_id,title,image_url,tags,category,visibility,access_price,created_at").order("created_at", { ascending: false }).limit(60),
    supabase.from("artist_services").select("id,artist_id,service_type,base_price").eq("is_active", true),
    supabase.from("artist_profiles").select("user_id,availability").eq("review_status", "approved")
  ]);

  const approved = new Map((approvedRows ?? []).map((artist) => [artist.user_id, artist.availability]));
  const serviceArtistIds = [...new Set((serviceRows ?? []).map((service) => service.artist_id))];
  const { data: profileRows } = serviceArtistIds.length
    ? await supabase.from("public_profiles").select("id,display_name").in("id", serviceArtistIds)
    : { data: [] };
  const profileMap = new Map((profileRows ?? []).map((profile) => [profile.id, profile.display_name]));
  const servicesByArtist = new Map<string, Array<{ id: string; service_type: string; base_price: number }>>();
  for (const service of serviceRows ?? []) {
    const current = servicesByArtist.get(service.artist_id) ?? [];
    current.push({ ...service, base_price: Number(service.base_price) });
    servicesByArtist.set(service.artist_id, current);
  }

  const artworks: CommissionArtwork[] = await Promise.all((portfolioRows ?? [])
    .filter((item) => approved.has(item.artist_id) && servicesByArtist.has(item.artist_id))
    .map(async (item) => {
      const services = servicesByArtist.get(item.artist_id) ?? [];
      return {
        id: item.id,
        artistId: item.artist_id,
        artistName: profileMap.get(item.artist_id) ?? "未名画师",
        title: item.title,
        imageUrl: item.visibility === "public" ? await resolvePortfolioImage(supabase, item.image_url) : lockedPortfolioPreview,
        tags: item.tags ?? [],
        category: item.category || services[0]?.service_type || "其他",
        visibility: item.visibility,
        accessPrice: Number(item.access_price ?? 0),
        serviceCount: services.length,
        startingPrice: Math.min(...services.map((service) => service.base_price)),
        availability: approved.get(item.artist_id) ?? "open"
      };
    }));

  const curated: CommissionArtwork[] = mockups.map((item) => ({
    ...item, artistId: "", artistName: "WEIMING · AI 效果示意", visibility: "public",
    accessPrice: 0, serviceCount: 0, startingPrice: 0, availability: "inspiration"
  }));

  return (
    <div className="-my-8 min-h-screen bg-[#f7f6fb] text-ink">
      <div className="mx-auto max-w-[1500px] px-4 py-10 sm:px-6 lg:px-8 lg:py-14">
        <header className="flex flex-wrap items-end justify-between gap-5">
          <div>
            <p className="text-xs font-black uppercase tracking-[0.18em] text-primary">Commission gallery</p>
            <h1 className="mt-3 font-display text-4xl font-black tracking-[-0.035em] sm:text-6xl">让你的想法，看得见效果</h1>
            <p className="mt-4 max-w-2xl text-sm font-semibold leading-6 text-muted">从头像应用到立牌、海报与设定集，先找到想要的效果，再向画师说明需求。</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href="/create" className="inline-flex min-h-11 items-center gap-2 rounded-pill bg-lime px-5 text-sm font-black text-ink transition hover:bg-primary"><FilePlus2 size={16} aria-hidden="true" />发起约稿</Link>
            <Link href="/profile/commissions" className="inline-flex min-h-11 items-center gap-2 rounded-pill border border-line bg-white px-5 text-sm font-black text-ink shadow-soft transition hover:border-primary hover:text-primary"><ListChecks size={16} aria-hidden="true" />我的约稿</Link>
          </div>
        </header>

        <ArtistWorkCommissionBrowser items={[...curated, ...artworks]} />
      </div>
    </div>
  );
}
