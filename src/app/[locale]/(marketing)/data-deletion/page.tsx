import { ROUTES } from "@/config/routes";
import { DeletionStatusLookup } from "@/features/postvera";
import { getLocale, getT } from "@/i18n/server";
import { pageMetadata } from "@/lib/metadata";

export async function generateMetadata() {
  const t = await getT();
  return pageMetadata(t("deletion.title"), t("deletion.intro"), ROUTES.dataDeletion, await getLocale());
}

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ code?: string | string[] }>;
}) {
  const t = await getT();
  const { code } = await searchParams;
  return (
    <main className="mx-auto grid max-w-3xl gap-4 px-4 py-12">
      <h1 className="font-heading text-3xl font-bold">{t("deletion.title")}</h1>
      <p>{t("deletion.intro")}</p>
      <p>{t("deletion.meta")}</p>
      <p>{t("deletion.account", { days: 7 })}</p>
      <p>{t("deletion.retention")}</p>
      <DeletionStatusLookup initialCode={typeof code === "string" ? code : ""} />
    </main>
  );
}
